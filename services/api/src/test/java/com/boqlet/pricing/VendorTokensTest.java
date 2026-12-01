package com.boqlet.pricing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.http.ApiException;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * A vendor invitation's token (D-62): derived from the link and its nonce with the server's secret, never stored; the
 * shape the core's set-password accepts (43 URL-safe characters), so the invitation can create the vendor's account.
 */
class VendorTokensTest {
    private final VendorTokens tokens = new VendorTokens("a".repeat(48));

    @Test
    void aTokenIsDerivedAgainFromItsLinkAndNonceAndIsTheCoresLinkShape() {
        UUID link = UUID.randomUUID();
        UUID nonce = UUID.randomUUID();
        String token = tokens.token(link, nonce);
        assertThat(token).matches("[A-Za-z0-9_-]{43}");
        assertThat(VendorTokens.wellFormed(token)).isTrue();
        assertThat(tokens.token(link, nonce)).isEqualTo(token);
        // A resend's new nonce, or another link, gives another token: the old email stops working.
        assertThat(tokens.token(link, UUID.randomUUID())).isNotEqualTo(token);
        assertThat(tokens.token(UUID.randomUUID(), nonce)).isNotEqualTo(token);
        // Another server secret gives another token.
        assertThat(new VendorTokens("b".repeat(48)).token(link, nonce)).isNotEqualTo(token);
    }

    @Test
    void onlyTheHashIsKeptAndItIsTheCoresSha256() {
        assertThat(VendorTokens.hash("abc")).isEqualTo("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        assertThat(VendorTokens.wellFormed("short")).isFalse();
        assertThat(VendorTokens.wellFormed(null)).isFalse();
        assertThat(VendorTokens.wellFormed("x".repeat(42) + "/")).isFalse();
    }

    @Test
    void withoutASigningSecretNoInvitationIsMade() {
        assertThatThrownBy(() -> new VendorTokens("").token(UUID.randomUUID(), UUID.randomUUID()))
                .isInstanceOf(ApiException.class)
                .satisfies(failure -> assertThat(((ApiException) failure).body().code()).isEqualTo("invitation_unavailable"));
    }
}
