package com.boqlet.api.audit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

import com.boqlet.api.db.Lenient;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionOperations;
import tools.jackson.databind.ObjectMapper;

/** Review D-49: a refused call is audited once a minute per person, method and route; never with the ids tried. */
class DeniedAccessAuditTest {
    private final AtomicLong now = new AtomicLong(1_000_000);
    private final Clock clock = new Clock() {
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochMilli(now.get()); }
    };
    private final AuditWriter audit = mock(AuditWriter.class);
    private final DeniedAccessAudit denied = new DeniedAccessAudit(audit, Lenient.mapper(), TransactionOperations.withoutTransaction(), clock);

    @Test
    void aCrossOrgProbeWritesOneRowPerMinutePerActorAndRoute() {
        UUID actor = UUID.randomUUID();
        for (int i = 0; i < 5; i++) denied.denied(actor, "GET", "/api/v1/boqs/{boqId}", 404, "not_found");
        verify(audit, times(1)).record(any(), eq(AuditWriter.ActorKind.USER), isNull(), eq("access.denied"), eq("boqs"), isNull(), any());
        denied.denied(actor, "GET", "/api/v1/projects/{projectId}", 404, "not_found");    // another route: its own row
        verify(audit, times(2)).record(any(), any(), any(), eq("access.denied"), any(), any(), any());
        now.addAndGet(DeniedAccessAudit.WINDOW_MS);
        denied.denied(actor, "GET", "/api/v1/boqs/{boqId}", 404, "not_found");            // the next minute
        verify(audit, times(3)).record(any(), any(), any(), eq("access.denied"), any(), any(), any());
    }

    @Test
    void aFailedWriteDoesNotUseUpTheMinute() {                                        // gap G-002
        UUID actor = UUID.randomUUID();
        doThrow(new IllegalStateException("database down")).doNothing()
                .when(audit).record(any(), any(), any(), eq("access.denied"), any(), any(), any());
        assertThatThrownBy(() -> denied.denied(actor, "GET", "/api/v1/boqs/{boqId}", 404, "not_found"))
                .hasMessage("database down");
        denied.denied(actor, "GET", "/api/v1/boqs/{boqId}", 404, "not_found");            // tries again, and writes
        denied.denied(actor, "GET", "/api/v1/boqs/{boqId}", 404, "not_found");            // now the minute is used
        verify(audit, times(2)).record(any(), any(), any(), eq("access.denied"), any(), any(), any());
    }

    @Test
    void theResourceTypeIsTheRoutesFirstSegment() {
        assertThat(DeniedAccessAudit.resource("/api/v1/boqs/{boqId}/overrides")).isEqualTo("boqs");
        assertThat(DeniedAccessAudit.resource("/api/v1/orgs")).isEqualTo("orgs");
        assertThat(DeniedAccessAudit.resource("/health")).isEqualTo("health");
    }
}
