package com.boqlet.api.support;

import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RateLimits;
import com.boqlet.api.identity.FormTokens;
import com.boqlet.api.identity.HumanVerification;
import com.boqlet.contract.api.ContactApi;
import com.boqlet.contract.model.ContactForm;
import com.boqlet.contract.model.SendContactMessageRequest;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Map;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

/**
 * The public site's contact form (no session; the Origin check of state-changing requests still applies). Abuse
 * controls, in order: every request counts against 5 an hour per source address; the fields are checked; 3 an hour per
 * sender email; the signed form token (`FormTokens`, purpose `contact`: a form sent within 3 s of being issued is a
 * bot's) and the hidden `website` field: a bot's message is answered `202` and dropped; then the human check when the
 * operator turned one on: refused is `400 human_check_failed`, unreachable is let through under 3 an hour per source
 * address (`HumanVerification`).
 */
@RestController
class ContactController implements ContactApi {
    private final ContactMessages messages;
    private final FormTokens forms;
    private final HumanVerification humans;
    private final RateLimits limits;
    private final HttpServletRequest request;

    ContactController(ContactMessages messages, FormTokens forms, HumanVerification humans, RateLimits limits, HttpServletRequest request) {
        this.messages = messages;
        this.forms = forms;
        this.humans = humans;
        this.limits = limits;
        this.request = request;
    }

    @Override
    public ResponseEntity<ContactForm> getContactForm() {
        String token = forms.issue(FormTokens.CONTACT);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(token == null ? new ContactForm() : new ContactForm().formToken(token));
    }

    @Override
    public ResponseEntity<Void> sendContactMessage(SendContactMessageRequest body) {
        String source = hash(request.getRemoteAddr());
        // Outside any transaction, so a refused attempt still counts (RateLimits).
        limits.take("contact-source:" + source, ContactMessages.PER_SOURCE_PER_HOUR, Duration.ofHours(1));
        if ((body.getWebsite() != null && body.getWebsite().length() > 200)
                || (body.getChallengeResponse() != null && body.getChallengeResponse().length() > 4000)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", "Reload the page and try again.", Map.of());
        }
        var fields = ContactMessages.validate(body);
        limits.take("contact-email:" + hash(fields.email()), ContactMessages.PER_EMAIL_PER_HOUR, Duration.ofHours(1));
        // Without a signing secret there are no tokens to check (GET /contact gives none); the other controls remain.
        boolean tooFast = forms.available() && forms.check(FormTokens.CONTACT, body.getFormToken()) == FormTokens.Verdict.TOO_FAST;
        boolean honeypot = body.getWebsite() != null && !body.getWebsite().isEmpty();
        if (tooFast || honeypot) return accepted();
        var human = humans.verify("contact", body.getChallengeResponse(), request.getRemoteAddr());
        if (human == HumanVerification.Outcome.FAILED) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "human_check_failed", "Complete the check and send the form again.", Map.of());
        }
        if (human == HumanVerification.Outcome.UNCHECKED) {
            limits.take("contact-unchecked:" + source, HumanVerification.UNCHECKED_PER_HOUR, Duration.ofHours(1));
        }
        messages.store(fields, HumanVerification.stored(human));
        return accepted();
    }

    private static ResponseEntity<Void> accepted() {
        return ResponseEntity.status(HttpStatus.ACCEPTED).cacheControl(CacheControl.noStore()).build();
    }

    static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(String.valueOf(value).getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException failure) {
            throw new IllegalStateException(failure);
        }
    }
}
