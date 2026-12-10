package com.boqlet.api.billing;

import com.boqlet.api.db.Lenient;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * The payment provider until a real one (review D-15, DEC-04): no hosted checkout (a chosen plan is
 * recorded as a request for the platform admin, manual billing D7), no customer portal, and signed
 * webhooks for local use and the suites. A webhook carries `Boqlet-Signature: t=<unix seconds>,v1=<hex>`,
 * the HMAC-SHA256 of `t + "." + body` with `BOQLET_BILLING_STUB_SECRET`, at most five minutes old; without
 * a secret every webhook is refused. Its body: `{"id", "type", "orgId", "planId", "currentPeriodEnd"}`.
 */
@Component
public class StubPaymentProvider implements PaymentProvider {
    public static final String ID = "stub";
    static final String HEADER = "boqlet-signature";
    private static final long TOLERANCE_SECONDS = 300;
    private static final Set<String> TYPES = Set.of("subscription.activated", "subscription.changed",
            "subscription.past_due", "subscription.cancelled");
    private static final ObjectMapper JSON = Lenient.mapper();

    private final String secret;
    private final Clock clock;

    @Autowired
    StubPaymentProvider(@Value("${BOQLET_BILLING_STUB_SECRET:}") String secret) {
        this(secret, Clock.systemUTC());
    }

    StubPaymentProvider(String secret, Clock clock) {
        this.secret = secret;
        this.clock = clock;
    }

    @Override public String id() { return ID; }

    @Override public Optional<String> checkoutUrl(CheckoutIntent intent) { return Optional.empty(); }

    @Override public Optional<String> portalUrl(UUID org, String returnUrl) { return Optional.empty(); }

    @Override public boolean hasPortal() { return false; }

    @Override public boolean hasCheckout() { return false; }

    @Override public void cancel(UUID org) {
        // Nothing to end: the stub keeps no subscriptions of its own.
    }

    @Override
    public BillingEvent parseWebhook(Map<String, String> headers, byte[] body) throws InvalidWebhook {
        if (secret.isBlank()) throw new InvalidWebhook("invalid_signature", "Stub webhooks are off: no signing secret is set.");
        String header = headers.getOrDefault(HEADER, "");
        String timestamp = null;
        String signature = null;
        for (String part : header.split(",", -1)) {
            String[] pair = part.strip().split("=", 2);
            if (pair.length != 2) continue;
            if (pair[0].equals("t")) timestamp = pair[1];
            if (pair[0].equals("v1")) signature = pair[1];
        }
        if (timestamp == null || signature == null || !timestamp.matches("[0-9]{1,12}")) {
            throw new InvalidWebhook("invalid_signature", "The signature header is missing or malformed.");
        }
        if (Math.abs(clock.instant().getEpochSecond() - Long.parseLong(timestamp)) > TOLERANCE_SECONDS) {
            throw new InvalidWebhook("invalid_signature", "The signature is too old.");
        }
        if (!MessageDigest.isEqual(sign(secret, timestamp, body).getBytes(StandardCharsets.US_ASCII),
                signature.toLowerCase(java.util.Locale.ROOT).getBytes(StandardCharsets.US_ASCII))) {
            throw new InvalidWebhook("invalid_signature", "The signature does not match.");
        }
        JsonNode event;
        try {
            event = JSON.readTree(body);
        } catch (tools.jackson.core.JacksonException unreadable) {
            throw new InvalidWebhook("invalid_event", "The event is not JSON.");
        }
        String id = Lenient.text(event.path("id"), "");
        String type = Lenient.text(event.path("type"), "");
        if (id.isBlank() || id.length() > 200 || !TYPES.contains(type)) throw new InvalidWebhook("invalid_event", "Unknown event.");
        try {
            UUID org = UUID.fromString(Lenient.text(event.path("orgId"), ""));
            String plan = event.path("planId").isString() ? Lenient.text(event.path("planId")) : null;
            if (plan == null && (type.equals("subscription.activated") || type.equals("subscription.changed"))) {
                throw new InvalidWebhook("invalid_event", "The event names no plan.");
            }
            OffsetDateTime end = event.path("currentPeriodEnd").isString() ? OffsetDateTime.parse(Lenient.text(event.path("currentPeriodEnd"))) : null;
            return new BillingEvent(id, type, org, plan, end);
        } catch (IllegalArgumentException | DateTimeParseException malformed) {
            throw new InvalidWebhook("invalid_event", "The event's org or date is malformed.");
        }
    }

    /** The `v1` signature of a body at `timestamp` (unix seconds), as a sender computes it. */
    public static String sign(String secret, String timestamp, byte[] body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            mac.update((timestamp + ".").getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(mac.doFinal(body));
        } catch (GeneralSecurityException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
