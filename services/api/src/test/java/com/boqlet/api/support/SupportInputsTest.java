package com.boqlet.api.support;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.AnnouncementInput;
import com.boqlet.contract.model.AnnouncementLevel;
import com.boqlet.contract.model.SendSupportMessageRequest;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

/** Review D-57: what the support form and an announcement accept. */
class SupportInputsTest {
    private final JdbcTemplate database = mock(JdbcTemplate.class);

    private static HttpStatus status(Runnable call) {
        try {
            call.run();
        } catch (ApiException refused) {
            return refused.status();
        }
        return HttpStatus.OK;
    }

    @Test
    void aMessageKeepsOnlyAnAppPathAsItsPage() {
        assertThat(SupportMessages.page(" /studio/projects ")).isEqualTo("/studio/projects");
        assertThat(SupportMessages.page("https://evil.example/x")).isNull();
        assertThat(SupportMessages.page("//evil.example/x")).isNull();
        assertThat(SupportMessages.page("/a\\b")).isNull();
        assertThat(SupportMessages.page(null)).isNull();
    }

    @Test
    void aMessageNeedsASubjectAndABodyWithinTheirLimits() {
        assertThat(SupportMessages.text("  Hello  ", 200, "a subject")).isEqualTo("Hello");
        assertThat(status(() -> SupportMessages.text("   ", 200, "a subject"))).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(status(() -> SupportMessages.text("x".repeat(201), 200, "a subject"))).isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    void aMessageAboutAnOrgTheSenderIsNotInIsNotFoundAndNothingIsStored() {
        var messages = new SupportMessages(database);
        UUID user = UUID.randomUUID();
        UUID org = UUID.randomUUID();
        when(database.queryForObject(anyString(), eq(Integer.class), eq(org), eq(user))).thenReturn(0);
        var request = new SendSupportMessageRequest("Help", "The export is empty.").orgId(org);
        assertThat(status(() -> messages.send(user, request))).isEqualTo(HttpStatus.NOT_FOUND);
        verify(database, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void aMessageIsStoredAndQueuedForTheOperator() {
        var messages = new SupportMessages(database);
        UUID user = UUID.randomUUID();
        var at = OffsetDateTime.parse("2026-12-01T10:00:00Z");
        when(database.queryForObject(anyString(), eq(OffsetDateTime.class), any(), eq(user), any(), eq("Help"), eq("Body"), eq("/help")))
                .thenReturn(at);
        var receipt = messages.send(user, new SendSupportMessageRequest(" Help ", " Body ").page("/help"));
        assertThat(receipt.getCreatedAt()).isEqualTo(at);
        verify(database).update(org.mockito.ArgumentMatchers.contains("'support_message'"), any(), eq(receipt.getId()));
    }

    @Test
    void anAnnouncementLinkIsAnAppPathOrAWebAddress() {
        assertThat(Announcements.link("/help")).isEqualTo("/help");
        assertThat(Announcements.link(" https://status.example.com/incidents/1 ")).isEqualTo("https://status.example.com/incidents/1");
        assertThat(Announcements.link("  ")).isNull();
        for (String bad : new String[] {"javascript:alert(1)", "//evil.example", "ftp://files.example.com", "https://", "/a b", "status page"}) {
            assertThat(status(() -> Announcements.link(bad))).as(bad).isEqualTo(HttpStatus.BAD_REQUEST);
        }
    }

    @Test
    void anAnnouncementEndsAfterItStarts() {
        var start = OffsetDateTime.parse("2026-12-01T10:00:00Z");
        var ok = Announcements.Value.of(new AnnouncementInput(" Maintenance tonight ", AnnouncementLevel.WARNING, start, start.plusHours(2)));
        assertThat(ok.text()).isEqualTo("Maintenance tonight");
        assertThat(ok.level()).isEqualTo("warning");
        assertThat(status(() -> Announcements.Value.of(new AnnouncementInput("x", AnnouncementLevel.INFO, start, start))))
                .isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(status(() -> Announcements.Value.of(new AnnouncementInput("x".repeat(501), AnnouncementLevel.INFO, start, start.plusHours(1)))))
                .isEqualTo(HttpStatus.BAD_REQUEST);
    }

    @Test
    void creatingAnAnnouncementThatHasAlreadyEndedIsRefused() {
        var announcements = new Announcements(database);
        var past = OffsetDateTime.now(java.time.ZoneOffset.UTC).minusDays(2);
        assertThat(status(() -> announcements.create(UUID.randomUUID(), new AnnouncementInput("Old", AnnouncementLevel.INFO, past, past.plusHours(1)))))
                .isEqualTo(HttpStatus.BAD_REQUEST);
        verify(database, never()).update(anyString(), any(Object[].class));
    }

    @Test
    void dismissingAnUnknownAnnouncementIsNotFound() {
        var announcements = new Announcements(database);
        UUID id = UUID.randomUUID();
        when(database.update(anyString(), any(), eq(id))).thenReturn(0);
        when(database.queryForObject(anyString(), eq(Integer.class), eq(id))).thenReturn(0);
        assertThat(status(() -> announcements.dismiss(UUID.randomUUID(), id))).isEqualTo(HttpStatus.NOT_FOUND);
    }
}
