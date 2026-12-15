package com.boqlet.api.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

import com.boqlet.api.audit.AuditWriter;
import org.junit.jupiter.api.Test;

/**
 * What the human check's verdict means for a public form: off lets everything through without asking anyone; the
 * provider's refusal fails closed; an unreachable provider lets the request through, written to the audit log (the
 * caller applies its stricter limit). No database: runs without Docker.
 */
class HumanVerificationTest {
    private static HumanCheck answering(HumanCheck.Verdict verdict) {
        return new HumanCheck() {
            @Override public String provider() { return "turnstile"; }
            @Override public Verdict verify(String response, String remoteAddress) { return verdict; }
        };
    }

    @Test
    void offAsksNobody() {
        var audit = mock(AuditWriter.class);
        var off = new HumanVerification(HumanCheck.OFF, audit);
        assertThat(off.enabled()).isFalse();
        assertThat(off.verify("sign_up", null, "203.0.113.9")).isEqualTo(HumanVerification.Outcome.OFF);
        verify(audit, never()).record(any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void theProvidersVerdictDecides() {
        var audit = mock(AuditWriter.class);
        assertThat(new HumanVerification(answering(HumanCheck.Verdict.PASSED), audit).verify("contact", "a", "203.0.113.9"))
                .isEqualTo(HumanVerification.Outcome.PASSED);
        assertThat(new HumanVerification(answering(HumanCheck.Verdict.FAILED), audit).verify("contact", "a", "203.0.113.9"))
                .isEqualTo(HumanVerification.Outcome.FAILED);
        verify(audit, never()).record(any(), any(), any(), any(), any(), any(), any());
    }

    @Test
    void anUnreachableProviderLetsThePersonThroughAndIsAudited() {
        var audit = mock(AuditWriter.class);
        var verification = new HumanVerification(answering(HumanCheck.Verdict.UNAVAILABLE), audit);
        assertThat(verification.verify("contact", "a", "203.0.113.9")).isEqualTo(HumanVerification.Outcome.UNCHECKED);
        verify(audit).record(isNull(), eq(AuditWriter.ActorKind.SYSTEM), isNull(), eq("human_check.unavailable"), eq("platform"), isNull(),
                any());
        assertThat(HumanVerification.stored(HumanVerification.Outcome.UNCHECKED)).isEqualTo("unavailable");
        assertThat(HumanVerification.stored(HumanVerification.Outcome.PASSED)).isEqualTo("passed");
        assertThat(HumanVerification.stored(HumanVerification.Outcome.OFF)).isEqualTo("off");
    }
}
