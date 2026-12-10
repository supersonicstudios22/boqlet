package com.boqlet.api.identity;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;

/** Review D-47: RFC 6238's SHA-1 test vectors (the last six digits), base32 and the step window. */
class TotpTest {
    private static final String SECRET = Totp.base32("12345678901234567890".getBytes(StandardCharsets.US_ASCII));

    @Test
    void matchesTheRfcVectors() {
        assertThat(SECRET).isEqualTo("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
        assertThat(Totp.code(SECRET, Totp.step(59))).isEqualTo("287082");
        assertThat(Totp.code(SECRET, Totp.step(1111111109))).isEqualTo("081804");
        assertThat(Totp.code(SECRET, Totp.step(1234567890))).isEqualTo("005924");
        assertThat(Totp.code(SECRET, Totp.step(2000000000))).isEqualTo("279037");
    }

    @Test
    void acceptsOneStepEitherSideOnceOnly() {
        long now = Totp.step(1111111109);
        assertThat(Totp.matchingStep(SECRET, Totp.code(SECRET, now - 1), now, 0)).isEqualTo(now - 1);
        assertThat(Totp.matchingStep(SECRET, Totp.code(SECRET, now + 1), now, 0)).isEqualTo(now + 1);
        assertThat(Totp.matchingStep(SECRET, Totp.code(SECRET, now - 2), now, 0)).isEqualTo(-1);
        assertThat(Totp.matchingStep(SECRET, Totp.code(SECRET, now), now, now)).isEqualTo(-1);       // used already
        assertThat(Totp.matchingStep(SECRET, "12345", now, 0)).isEqualTo(-1);
        assertThat(Totp.base32Decode(Totp.base32(new byte[]{1, 2, 3, 4, 5}))).containsExactly(1, 2, 3, 4, 5);
    }
}
