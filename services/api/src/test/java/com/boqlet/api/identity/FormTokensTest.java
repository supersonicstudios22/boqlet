package com.boqlet.api.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.http.ApiException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import org.junit.jupiter.api.Test;

/** Review D-12: the sign-up form's fill time is measured from a token the server signed. */
class FormTokensTest {
    private static final String SECRET = "form-tokens-test-signing-secret-2026";
    private static final Instant ISSUED = Instant.parse("2026-11-30T10:00:00Z");

    private static FormTokens at(Instant now) {
        return new FormTokens(SECRET, Clock.fixed(now, ZoneOffset.UTC));
    }

    @Test
    void theAgeOfTheTokenDecides() {
        String token = at(ISSUED).issue();
        assertThat(at(ISSUED.plusMillis(2999)).check(token)).isEqualTo(FormTokens.Verdict.TOO_FAST);
        assertThat(at(ISSUED.plusSeconds(3)).check(token)).isEqualTo(FormTokens.Verdict.PERSON);
        assertThat(at(ISSUED.plusSeconds(3600)).check(token)).isEqualTo(FormTokens.Verdict.PERSON);
        assertThatThrownBy(() -> at(ISSUED.plusSeconds(3601)).check(token))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.body().code()).isEqualTo("form_expired"));
    }

    @Test
    void anAlteredOrForeignTokenIsRefused() {
        String token = at(ISSUED).issue();
        String earlier = (ISSUED.toEpochMilli() - 60_000) + token.substring(token.indexOf('.'));
        String foreign = new FormTokens("another-secret-for-form-tokens-2026", Clock.fixed(ISSUED, ZoneOffset.UTC)).issue();
        for (String bad : new String[] {earlier, foreign, null, "", "1.2", token + "x"}) {
            assertThatThrownBy(() -> at(ISSUED.plusSeconds(10)).check(bad))
                    .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.body().code()).isEqualTo("invalid_form"));
        }
    }

    @Test
    void aTokenIsForOneFormOnly() {
        String contact = at(ISSUED).issue(FormTokens.CONTACT);
        assertThat(at(ISSUED.plusSeconds(10)).check(FormTokens.CONTACT, contact)).isEqualTo(FormTokens.Verdict.PERSON);
        assertThat(at(ISSUED.plusSeconds(1)).check(FormTokens.CONTACT, contact)).isEqualTo(FormTokens.Verdict.TOO_FAST);
        assertThatThrownBy(() -> at(ISSUED.plusSeconds(10)).check(contact))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.body().code()).isEqualTo("invalid_form"));
        String signUp = at(ISSUED).issue();
        assertThat(at(ISSUED.plusSeconds(10)).check(FormTokens.SIGN_UP, signUp)).isEqualTo(FormTokens.Verdict.PERSON);
        assertThatThrownBy(() -> at(ISSUED.plusSeconds(10)).check(FormTokens.CONTACT, signUp))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.body().code()).isEqualTo("invalid_form"));
        assertThat(at(ISSUED).available()).isTrue();
        assertThat(new FormTokens("", Clock.systemUTC()).available()).isFalse();
    }

    @Test
    void withoutASigningSecretThereIsNoToken() {
        var none = new FormTokens("", Clock.systemUTC());
        assertThat(none.issue()).isNull();
        assertThatThrownBy(() -> none.check("1.2.3"))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.body().code()).isEqualTo("link_unavailable"));
    }
}
