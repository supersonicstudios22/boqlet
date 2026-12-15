package com.boqlet.api.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.startsWith;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RateLimits;
import com.boqlet.api.identity.FormTokens;
import com.boqlet.api.identity.HumanVerification;
import com.boqlet.contract.model.Attribution;
import com.boqlet.contract.model.ContactTopic;
import com.boqlet.contract.model.SendContactMessageRequest;
import java.time.Duration;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;

/**
 * The public contact form's checks and abuse controls, without the database (runs without Docker): every request
 * counts against the per-address limit before anything else; the fields are checked with the field to correct;
 * the sender email has its own limit; a filled hidden field or a form sent too fast is answered 202 and dropped; a
 * refused human check is `400 human_check_failed`; an unreachable provider lets the message through under a
 * stricter limit, and the message records how it was checked.
 */
class ContactFormTest {
    private ContactMessages messages;
    private FormTokens forms;
    private HumanVerification humans;
    private RateLimits limits;
    private ContactController controller;

    @BeforeEach
    void setUp() {
        messages = mock(ContactMessages.class);
        forms = mock(FormTokens.class);
        humans = mock(HumanVerification.class);
        limits = mock(RateLimits.class);
        var request = new MockHttpServletRequest();
        request.setRemoteAddr("203.0.113.9");
        controller = new ContactController(messages, forms, humans, limits, request);
        when(forms.available()).thenReturn(true);
        when(forms.check(FormTokens.CONTACT, "token")).thenReturn(FormTokens.Verdict.PERSON);
        when(humans.verify(eq("contact"), any(), eq("203.0.113.9"))).thenReturn(HumanVerification.Outcome.OFF);
    }

    private static SendContactMessageRequest valid() {
        return new SendContactMessageRequest(" Ana Example ", "Ana@Example.COM", ContactTopic.DEMO, " We would like a demo. ", true)
                .company("Example Engineering").country("Austria").locale("de-AT").page("/de/contact").formToken("token")
                .attribution(new Attribution().utmSource("newsletter").ref(""));
    }

    private static void refusedFor(Runnable call, String field) {
        assertThatThrownBy(call::run).isInstanceOfSatisfying(ApiException.class, e -> {
            assertThat(e.status()).isEqualTo(HttpStatus.BAD_REQUEST);
            assertThat(e.body().code()).isEqualTo("invalid_body");
            assertThat(e.body().details()).containsEntry("field", field);
        });
    }

    @Test
    void theFieldsAreCheckedAndStripped() {
        var fields = ContactMessages.validate(valid());
        assertThat(fields.name()).isEqualTo("Ana Example");
        assertThat(fields.email()).isEqualTo("ana@example.com");
        assertThat(fields.message()).isEqualTo("We would like a demo.");
        assertThat(fields.locale()).isEqualTo("de-AT");
        assertThat(fields.page()).isEqualTo("/de/contact");
        assertThat(fields.attribution()).isEqualTo("{\"utmSource\":\"newsletter\"}");

        refusedFor(() -> ContactMessages.validate(valid().name(" ")), "name");
        refusedFor(() -> ContactMessages.validate(valid().name("x".repeat(121))), "name");
        refusedFor(() -> ContactMessages.validate(valid().name("Ana\r\nBcc: x@example.com")), "name");
        refusedFor(() -> ContactMessages.validate(valid().email("not an email")), "email");
        refusedFor(() -> ContactMessages.validate(valid().company("x".repeat(201))), "company");
        refusedFor(() -> ContactMessages.validate(valid().country("x".repeat(101))), "country");
        refusedFor(() -> ContactMessages.validate(valid().topic(null)), "topic");
        refusedFor(() -> ContactMessages.validate(valid().message("x".repeat(5001))), "message");
        refusedFor(() -> ContactMessages.validate(valid().message("  ")), "message");
        refusedFor(() -> ContactMessages.validate(valid().consent(false)), "consent");
        refusedFor(() -> ContactMessages.validate(valid().consent(null)), "consent");
        refusedFor(() -> ContactMessages.validate(valid().attribution(new Attribution().utmCampaign("x".repeat(101)))), "attribution.utmCampaign");

        // Optional fields may be left out; an unusable language or page is dropped, not refused.
        var bare = ContactMessages.validate(new SendContactMessageRequest("Ana", "ana@example.com", ContactTopic.OTHER, "Hi", true)
                .company(" ").locale("not a locale!").page("https://elsewhere.example.com/"));
        assertThat(bare.company()).isNull();
        assertThat(bare.country()).isNull();
        assertThat(bare.locale()).isNull();
        assertThat(bare.page()).isNull();
        assertThat(bare.attribution()).isNull();
    }

    @Test
    void aPersonsMessageIsKeptWithHowItWasChecked() {
        assertThat(controller.sendContactMessage(valid()).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        var order = inOrder(limits, messages);
        order.verify(limits).take(startsWith("contact-source:"), eq(ContactMessages.PER_SOURCE_PER_HOUR), eq(Duration.ofHours(1)));
        order.verify(limits).take(startsWith("contact-email:"), eq(ContactMessages.PER_EMAIL_PER_HOUR), eq(Duration.ofHours(1)));
        order.verify(messages).store(any(), eq("off"));
        // The address is hashed in the bucket name, never kept as it is.
        verify(limits, never()).take(eq("contact-source:203.0.113.9"), anyInt(), any());
    }

    @Test
    void everyRequestCountsBeforeItsFieldsAreChecked() {
        doThrow(RateLimits.tooMany(60)).when(limits).take(startsWith("contact-source:"), anyInt(), any());
        assertThatThrownBy(() -> controller.sendContactMessage(valid().name("")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.status()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        verify(messages, never()).store(any(), anyString());
    }

    @Test
    void oneSenderHasItsOwnLimit() {
        doThrow(RateLimits.tooMany(60)).when(limits).take(startsWith("contact-email:"), anyInt(), any());
        assertThatThrownBy(() -> controller.sendContactMessage(valid()))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.body().code()).isEqualTo("rate_limited"));
        verify(messages, never()).store(any(), anyString());
    }

    @Test
    void aBotsMessageIsAnsweredAsUsualAndDropped() {
        assertThat(controller.sendContactMessage(valid().website("https://spam.example.com")).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        when(forms.check(FormTokens.CONTACT, "fast")).thenReturn(FormTokens.Verdict.TOO_FAST);
        assertThat(controller.sendContactMessage(valid().formToken("fast")).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        verify(messages, never()).store(any(), anyString());
        verify(humans, never()).verify(any(), any(), any());
    }

    @Test
    void aMissingOrAlteredFormTokenIsRefused() {
        when(forms.check(FormTokens.CONTACT, null)).thenThrow(new ApiException(HttpStatus.BAD_REQUEST, "invalid_form", "Reload.", Map.of()));
        assertThatThrownBy(() -> controller.sendContactMessage(valid().formToken(null)))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.body().code()).isEqualTo("invalid_form"));
        // Without a signing secret there are no tokens to check.
        when(forms.available()).thenReturn(false);
        assertThat(controller.sendContactMessage(valid().formToken(null)).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        verify(messages).store(any(), eq("off"));
    }

    @Test
    void aRefusedHumanCheckIsSaidSoAndAnUnreachableOneIsLetThroughUnderAStricterLimit() {
        when(humans.verify(eq("contact"), eq("bad"), any())).thenReturn(HumanVerification.Outcome.FAILED);
        assertThatThrownBy(() -> controller.sendContactMessage(valid().challengeResponse("bad")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.body().code()).isEqualTo("human_check_failed"));
        verify(messages, never()).store(any(), anyString());

        when(humans.verify(eq("contact"), eq("down"), any())).thenReturn(HumanVerification.Outcome.UNCHECKED);
        assertThat(controller.sendContactMessage(valid().challengeResponse("down")).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        verify(limits).take(startsWith("contact-unchecked:"), eq(HumanVerification.UNCHECKED_PER_HOUR), eq(Duration.ofHours(1)));
        verify(messages).store(any(), eq("unavailable"));

        when(humans.verify(eq("contact"), eq("good"), any())).thenReturn(HumanVerification.Outcome.PASSED);
        controller.sendContactMessage(valid().challengeResponse("good"));
        verify(messages).store(any(), eq("passed"));
    }

    @Test
    void theFormTokenComesFromTheContactPurpose() {
        when(forms.issue(FormTokens.CONTACT)).thenReturn("issued");
        assertThat(controller.getContactForm().getBody().getFormToken()).isEqualTo("issued");
        when(forms.issue(FormTokens.CONTACT)).thenReturn(null);
        assertThat(controller.getContactForm().getBody().getFormToken()).isNull();
    }
}
