package com.boqlet.api.identity.sso;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.db.Lenient;
import java.net.InetAddress;
import java.net.URI;
import java.time.Instant;
import java.util.Date;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

/**
 * Review D-51: the OIDC client against the in-process test identity provider. The code flow end to end (the
 * authorization URL carries PKCE S256, state and nonce; the token endpoint gets the verifier and the client's
 * credentials), and every check on the ID token: signature (another key, HS256 with the client secret), issuer,
 * audience, `azp`, expiry, `iat`, nonce; key rotation; discovery naming another issuer; and the outbound URL guard.
 * No database: runs without Docker.
 */
class OidcClientTest {
    private static final String REDIRECT = "https://booqlet.test/sso/callback";
    private static StubIdentityProvider idp;
    private static OidcClient oidc;

    @BeforeAll
    static void start() throws Exception {
        idp = new StubIdentityProvider("boqlet-client", "a client secret for the stub provider");
        oidc = new OidcClient(new OutboundHttp(true), Lenient.mapper());
    }

    @AfterAll
    static void stop() {
        idp.close();
    }

    @Test
    void theCodeFlowSignsInWithPkceStateAndNonce() throws Exception {
        var discovery = oidc.discover(idp.issuer());
        assertThat(discovery.issuer()).isEqualTo(idp.issuer());
        String verifier = SsoSignIn.random(48);
        String url = oidc.authorizationUrl(discovery, idp.clientId, REDIRECT, "the-state", "the-nonce", verifier, "ana@corp.test");
        assertThat(url).startsWith(idp.issuer() + "/auth?").contains("code_challenge_method=S256")
                .contains("code_challenge=" + OidcClient.challenge(verifier)).contains("state=the-state").contains("nonce=the-nonce")
                .contains("login_hint=ana%40corp.test").doesNotContain(verifier);
        var answer = idp.authorize(url, "subject-ana", "ana@corp.test");
        assertThat(answer.get("state")).isEqualTo("the-state");

        var identity = oidc.exchange(discovery, idp.clientId, idp.clientSecret, REDIRECT, answer.get("code"), verifier, "the-nonce");
        assertThat(identity.subject()).isEqualTo("subject-ana");
        assertThat(identity.email()).isEqualTo("ana@corp.test");
        assertThat(identity.emailVerified()).isTrue();
        assertThat(identity.name()).isEqualTo("Test Person");

        // The code is used once; a wrong verifier, secret or nonce is refused.
        assertThatThrownBy(() -> oidc.exchange(discovery, idp.clientId, idp.clientSecret, REDIRECT, answer.get("code"), verifier, "the-nonce"))
                .isInstanceOfSatisfying(OidcClient.Refused.class, refused -> assertThat(refused.reason()).isEqualTo("code_refused"));
        var second = idp.authorize(url, "subject-ana", "ana@corp.test");
        assertThatThrownBy(() -> oidc.exchange(discovery, idp.clientId, idp.clientSecret, REDIRECT, second.get("code"), SsoSignIn.random(48), "the-nonce"))
                .isInstanceOfSatisfying(OidcClient.Refused.class, refused -> assertThat(refused.reason()).isEqualTo("code_refused"));
        var third = idp.authorize(url, "subject-ana", "ana@corp.test");
        assertThatThrownBy(() -> oidc.exchange(discovery, idp.clientId, "a wrong secret", REDIRECT, third.get("code"), verifier, "the-nonce"))
                .isInstanceOfSatisfying(OidcClient.Refused.class, refused -> assertThat(refused.reason()).isEqualTo("code_refused"));
        var fourth = idp.authorize(url, "subject-ana", "ana@corp.test");
        assertThatThrownBy(() -> oidc.exchange(discovery, idp.clientId, idp.clientSecret, REDIRECT, fourth.get("code"), verifier, "another-nonce"))
                .isInstanceOfSatisfying(OidcClient.Refused.class, refused -> assertThat(refused.reason()).isEqualTo("id_token_invalid"));
    }

    @Test
    void everyIdTokenCheckRefusesWhatItShould() throws Exception {
        var discovery = oidc.discover(idp.issuer());
        String client = idp.clientId;
        assertThat(oidc.validate(discovery, client, idp.idToken(client, "n", b -> {}), "n").subject()).isEqualTo("subject-1");

        assertRefused(discovery, idp.idToken("another-client", "n", b -> {}), "n");
        assertRefused(discovery, idp.idToken(client, "n", b -> b.issuer("https://elsewhere.test")), "n");
        assertRefused(discovery, idp.idToken(client, "n", b -> {}), "a-different-nonce");
        assertRefused(discovery, idp.idToken(client, "n", b -> b.expirationTime(Date.from(Instant.now().minusSeconds(600)))), "n");
        assertRefused(discovery, idp.idToken(client, "n", b -> b.issueTime(Date.from(Instant.now().plusSeconds(3600)))), "n");
        assertRefused(discovery, idp.idToken(client, "n", b -> b.audience(java.util.List.of(client, "other")).claim("azp", "other")), "n");
        assertRefused(discovery, idp.idToken(client, "n", b -> b.audience(java.util.List.of(client, "other"))), "n");
        assertRefused(discovery, idp.idTokenSignedElsewhere(client, "n"), "n");
        assertRefused(discovery, idp.idTokenSignedWithSecret(client, "n"), "n");
        assertRefused(discovery, "not.a.token", "n");
        // Several audiences with this client as `azp` are fine.
        assertThat(oidc.validate(discovery, client,
                idp.idToken(client, "n", b -> b.audience(java.util.List.of(client, "other")).claim("azp", client)), "n").email())
                .isEqualTo("person@example.test");
        // Entra ID without the optional `email` claim: the address is `preferred_username`.
        assertThat(oidc.validate(discovery, client,
                idp.idToken(client, "n", b -> b.claim("email", null).claim("preferred_username", "upn@corp.test")), "n").email())
                .isEqualTo("upn@corp.test");
    }

    @Test
    void aRotatedKeyIsFetchedAgainAtMostEvery30Seconds() throws Exception {
        try (var rotating = new StubIdentityProvider("rotating-client", "a client secret for the rotating provider")) {
            var clock = new MovingClock();
            var client = new OidcClient(new OutboundHttp(true), Lenient.mapper(), clock);
            var discovery = client.discover(rotating.issuer());
            client.validate(discovery, rotating.clientId, rotating.idToken(rotating.clientId, "n", b -> {}), "n");
            assertThat(rotating.jwksFetches.get()).isEqualTo(1);
            // Within the hour the same key set serves.
            client.validate(discovery, rotating.clientId, rotating.idToken(rotating.clientId, "n", b -> {}), "n");
            assertThat(rotating.jwksFetches.get()).isEqualTo(1);
            rotating.rotateKey();
            String rotated = rotating.idToken(rotating.clientId, "n", b -> {});
            // A key it doesn't know, 5 s after the last fetch: not fetched again yet (an unknown kid can't make it hammer
            // the provider), so refused.
            clock.advance(5);
            assertThatThrownBy(() -> client.validate(discovery, rotating.clientId, rotated, "n")).isInstanceOf(OidcClient.Refused.class);
            assertThat(rotating.jwksFetches.get()).isEqualTo(1);
            // 31 s after it: fetched again, and the new key verifies.
            clock.advance(26);
            assertThat(client.validate(discovery, rotating.clientId, rotated, "n").subject()).isEqualTo("subject-1");
            assertThat(rotating.jwksFetches.get()).isEqualTo(2);
        }
    }

    /** A clock the test moves. */
    private static final class MovingClock extends java.time.Clock {
        private Instant now = Instant.now();

        void advance(long seconds) {
            now = now.plusSeconds(seconds);
        }

        @Override
        public java.time.ZoneId getZone() {
            return java.time.ZoneOffset.UTC;
        }

        @Override
        public java.time.Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @Test
    void discoveryMustNameTheConfiguredIssuer() {
        assertThatThrownBy(() -> oidc.discover(idp.issuer().replace("/realms/test", "/realms/other")))
                .isInstanceOf(OidcClient.Refused.class);
        assertThatThrownBy(() -> new OidcClient(new OutboundHttp(false), Lenient.mapper()).discover(idp.issuer()))
                .isInstanceOfSatisfying(OidcClient.Refused.class, refused -> assertThat(refused.getMessage()).contains("https"));
    }

    @Test
    void outboundCallsAreHttpsOnlyAndNeverInternal() throws Exception {
        var guard = new OutboundHttp(false);
        assertThatThrownBy(() -> guard.check("http://login.example.com/")).hasMessageContaining("https");
        assertThatThrownBy(() -> guard.check("https://127.0.0.1/")).hasMessageContaining("internal");
        assertThatThrownBy(() -> guard.check("https://user:pass@login.example.com/")).isInstanceOf(OutboundHttp.Failure.class);
        assertThatThrownBy(() -> guard.check("not a url")).isInstanceOf(OutboundHttp.Failure.class);
        assertThat(OutboundHttp.internal(InetAddress.getByName("10.1.2.3"))).isTrue();
        assertThat(OutboundHttp.internal(InetAddress.getByName("172.16.0.1"))).isTrue();
        assertThat(OutboundHttp.internal(InetAddress.getByName("192.168.1.1"))).isTrue();
        assertThat(OutboundHttp.internal(InetAddress.getByName("169.254.169.254"))).isTrue();
        assertThat(OutboundHttp.internal(InetAddress.getByName("100.64.0.1"))).isTrue();
        assertThat(OutboundHttp.internal(InetAddress.getByName("fd00::1"))).isTrue();
        assertThat(OutboundHttp.internal(InetAddress.getByAddress(new byte[] {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1}))).isTrue();
        assertThat(OutboundHttp.internal(InetAddress.getByName("8.8.8.8"))).isFalse();
        assertThat(OutboundHttp.internal(InetAddress.getByName("2001:4860:4860::8888"))).isFalse();
        // Loopback is allowed only with BOQLET_SSO_ALLOW_LOCAL_HTTP (tests, the local stack).
        assertThat(new OutboundHttp(true).check(idp.issuer())).isEqualTo(URI.create(idp.issuer()));
    }

    private static void assertRefused(OidcClient.Discovery discovery, String token, String nonce) {
        assertThatThrownBy(() -> oidc.validate(discovery, idp.clientId, token, nonce)).isInstanceOf(OidcClient.Refused.class);
    }
}
