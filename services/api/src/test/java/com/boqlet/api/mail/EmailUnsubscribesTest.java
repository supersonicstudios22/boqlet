package com.boqlet.api.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.http.ApiException;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** The one-click unsubscribe token (F13, RFC 8058): names one person and one category, and can't be altered. */
class EmailUnsubscribesTest {
    private final EmailUnsubscribes links = new EmailUnsubscribes("unsubscribe-test-signing-secret-of-32-bytes-or-more", null);

    @Test
    void aTokenReadsBackAsItsPersonAndCategory() {
        UUID user = UUID.randomUUID();
        String token = links.token(user, "onboarding");
        assertThat(token).matches("[A-Za-z0-9_-]{22}\\.onboarding\\.[A-Za-z0-9_-]{43}");
        assertThat(links.read(token)).isEqualTo(new EmailUnsubscribes.Subscription(user, "onboarding"));
        // The same person and category always make the same token: an old email's link keeps working.
        assertThat(links.token(user, "onboarding")).isEqualTo(token);
    }

    @Test
    void anAlteredTokenIsNoToken() {
        UUID user = UUID.randomUUID();
        String token = links.token(user, "onboarding");
        String[] parts = token.split("\\.", -1);
        // Another category with the same signature.
        assertThat(links.read(parts[0] + ".jobs." + parts[2])).isNull();
        // Another person with the same signature.
        assertThat(links.read(links.token(UUID.randomUUID(), "onboarding").split("\\.", -1)[0] + ".onboarding." + parts[2])).isNull();
        // A signature from another secret.
        var other = new EmailUnsubscribes("another-signing-secret-that-is-at-least-32-bytes", null);
        assertThat(links.read(other.token(user, "onboarding"))).isNull();
        assertThat(links.read("")).isNull();
        assertThat(links.read("a.b")).isNull();
        assertThat(links.read("!!!.onboarding." + parts[2])).isNull();
        assertThat(links.read(null)).isNull();
    }

    @Test
    void withoutTheSecretThereAreNoLinks() {
        var unset = new EmailUnsubscribes("", null);
        assertThat(unset.available()).isFalse();
        assertThat(unset.read(links.token(UUID.randomUUID(), "onboarding"))).isNull();
        assertThatThrownBy(() -> unset.unsubscribe("x.onboarding.y")).isInstanceOf(ApiException.class);
    }
}
