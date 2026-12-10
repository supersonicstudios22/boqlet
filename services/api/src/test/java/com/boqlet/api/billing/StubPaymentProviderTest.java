package com.boqlet.api.billing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** Review D-15: the stub payment provider has no checkout or portal and accepts only signed, fresh webhooks. */
class StubPaymentProviderTest {
    private static final String SECRET = "stub-provider-test-secret";
    private static final Instant NOW = Instant.parse("2026-11-30T10:00:00Z");
    private static final UUID ORG = UUID.fromString("0193a5d0-0000-7000-8000-000000000001");

    private static StubPaymentProvider stub(String secret) {
        return new StubPaymentProvider(secret, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private static byte[] body(String json) { return json.getBytes(StandardCharsets.UTF_8); }

    private static Map<String, String> signed(byte[] body, long at) {
        String t = Long.toString(at);
        return Map.of(StubPaymentProvider.HEADER, "t=" + t + ",v1=" + StubPaymentProvider.sign(SECRET, t, body));
    }

    private static String code(ThrowingCall call) {
        try {
            call.run();
        } catch (PaymentProvider.InvalidWebhook invalid) {
            return invalid.code();
        }
        throw new AssertionError("accepted");
    }

    private interface ThrowingCall { void run() throws PaymentProvider.InvalidWebhook; }

    @Test
    void hasNoCheckoutAndNoPortal() {
        var stub = stub(SECRET);
        assertThat(stub.checkoutUrl(new PaymentProvider.CheckoutIntent(ORG, "team", ORG, "https://app.example/back"))).isEmpty();
        assertThat(stub.portalUrl(ORG, "https://app.example/back")).isEmpty();
        assertThat(stub.hasPortal()).isFalse();
    }

    @Test
    void readsASignedEvent() throws PaymentProvider.InvalidWebhook {
        byte[] body = body("{\"id\":\"evt_1\",\"type\":\"subscription.changed\",\"orgId\":\"" + ORG
                + "\",\"planId\":\"team\",\"currentPeriodEnd\":\"2026-12-30T00:00:00Z\"}");
        var event = stub(SECRET).parseWebhook(signed(body, NOW.getEpochSecond() - 60), body);
        assertThat(event).isEqualTo(new PaymentProvider.BillingEvent("evt_1", "subscription.changed", ORG, "team",
                OffsetDateTime.parse("2026-12-30T00:00:00Z")));
    }

    @Test
    void refusesWhatIsNotSignedFreshOrUnderstood() {
        byte[] body = body("{\"id\":\"evt_2\",\"type\":\"subscription.cancelled\",\"orgId\":\"" + ORG + "\"}");
        var stub = stub(SECRET);
        assertThat(code(() -> stub.parseWebhook(Map.of(), body))).isEqualTo("invalid_signature");
        assertThat(code(() -> stub.parseWebhook(signed(body("{}"), NOW.getEpochSecond()), body))).isEqualTo("invalid_signature");
        assertThat(code(() -> stub.parseWebhook(signed(body, NOW.getEpochSecond() - 301), body))).isEqualTo("invalid_signature");
        assertThat(code(() -> stub(" ").parseWebhook(signed(body, NOW.getEpochSecond()), body))).isEqualTo("invalid_signature");
        byte[] unknown = body("{\"id\":\"evt_3\",\"type\":\"invoice.paid\",\"orgId\":\"" + ORG + "\"}");
        assertThat(code(() -> stub.parseWebhook(signed(unknown, NOW.getEpochSecond()), unknown))).isEqualTo("invalid_event");
        byte[] noPlan = body("{\"id\":\"evt_4\",\"type\":\"subscription.activated\",\"orgId\":\"" + ORG + "\"}");
        assertThat(code(() -> stub.parseWebhook(signed(noPlan, NOW.getEpochSecond()), noPlan))).isEqualTo("invalid_event");
        byte[] badOrg = body("{\"id\":\"evt_5\",\"type\":\"subscription.cancelled\",\"orgId\":\"nope\"}");
        assertThat(code(() -> stub.parseWebhook(signed(badOrg, NOW.getEpochSecond()), badOrg))).isEqualTo("invalid_event");
        assertThatCode(() -> stub.parseWebhook(signed(body, NOW.getEpochSecond()), body)).doesNotThrowAnyException();
    }
}
