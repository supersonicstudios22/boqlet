package com.boqlet.api.billing;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Paddle Billing (API v2) as the payment provider, `BOQLET_BILLING_PROVIDER=paddle` (plans-and-limits.md "Paddle").
 * Paddle is the merchant of record: it hosts the checkout (Paddle.js on the app's `/checkout` page opens it for a
 * transaction, `_ptxn`), the customer portal, taxes and invoices; boqlet keeps the plan, its limits, trials and passes.
 *
 * <ul>
 *   <li><b>Checkout</b>: a transaction for the plan's Paddle price (`BOQLET_PADDLE_PRICES`, `plan:interval=pri_…`, a pass
 *       `plan=pri_…`) with `custom_data` {orgId, planId, interval, userId} for the org's Paddle customer (found by the
 *       owner's email or made, kept in `billing_accounts`); the person goes to `{BOQLET_APP_URL}/checkout?_ptxn=…`. An org
 *       with an active Paddle subscription has it changed in place instead (prorated at once). A plan without a Paddle
 *       price (a `contact` plan such as Enterprise) has no checkout: the core records a plan request.</li>
 *   <li><b>Webhooks</b>: `Paddle-Signature: ts=…;h1=…`, HMAC-SHA256 of `ts:body` with `BOQLET_PADDLE_WEBHOOK_SECRET`, at
 *       most five minutes old. Subscription events become the core's subscription events by the subscription's status;
 *       `transaction.completed` for a pass's price becomes `pass.purchased`; anything else is `ignored` (200, audited).</li>
 *   <li><b>Discount</b> (DEC-437): an org a platform admin gave a discount (`subscriptions.discount`, a name from
 *       `BOQLET_PADDLE_DISCOUNTS`, `name=dsc_…`) has its Paddle discount on every new transaction (`discount_id`), and on
 *       its running subscription from the next billing period when the admin sets or removes it. A plan change keeps the
 *       subscription's discount (Paddle's, unrestricted by price). Everyone sees the one price list.</li>
 *   <li><b>Portal</b>: a portal session for the org's Paddle customer. <b>Cancel</b>: ends the subscription at once.</li>
 *   <li><b>Reconciliation</b>: the subscription read back from Paddle and mapped as its webhook would be
 *       ({@link #syncSubscription}), for the job that repairs a missed webhook ({@link BillingSync}).</li>
 * </ul>
 *
 * The API key is sent only in the `Authorization` header and never logged.
 */
@Component
public class PaddlePaymentProvider implements PaymentProvider {
    public static final String ID = "paddle";
    static final String HEADER = "paddle-signature";
    static final String SANDBOX_API = "https://sandbox-api.paddle.com";
    static final String PRODUCTION_API = "https://api.paddle.com";
    private static final long TOLERANCE_SECONDS = 300;
    private static final Logger LOG = LoggerFactory.getLogger(PaddlePaymentProvider.class);
    private static final ObjectMapper JSON = Lenient.mapper();
    /** The Paddle subscription statuses in which the org pays with it: a plan change goes through it. */
    private static final Set<String> RUNNING = Set.of("active", "trialing", "past_due");
    private static final Set<String> SUBSCRIPTION_EVENTS = Set.of("subscription.created", "subscription.activated",
            "subscription.updated", "subscription.past_due", "subscription.paused", "subscription.resumed",
            "subscription.canceled", "subscription.trialing");
    private static final Set<String> STARTS = Set.of("subscription.created", "subscription.activated", "subscription.resumed");

    private final Settings settings;
    private final Http http;
    private final Accounts accounts;
    private final Clock clock;

    @Autowired
    PaddlePaymentProvider(JdbcTemplate database, @Value("${BOQLET_BILLING_PROVIDER:stub}") String chosen,
                          @Value("${BOQLET_PADDLE_API_KEY:}") String apiKey,
                          @Value("${BOQLET_PADDLE_WEBHOOK_SECRET:}") String webhookSecret,
                          @Value("${BOQLET_PADDLE_ENVIRONMENT:}") String environment,
                          @Value("${BOQLET_PADDLE_PRICES:}") String prices,
                          @Value("${BOQLET_PADDLE_DISCOUNTS:}") String discounts,
                          @Value("${BOQLET_APP_URL:}") String appUrl) {
        this(ID.equals(chosen) ? Settings.of(apiKey, webhookSecret, environment, prices, discounts, appUrl) : Settings.OFF, null,
                new JdbcAccounts(database), Clock.systemUTC());
    }

    PaddlePaymentProvider(Settings settings, Http http, Accounts accounts, Clock clock) {
        this.settings = settings;
        this.http = http != null ? http : settings.apiUrl().isEmpty() ? null : jdk(settings.apiUrl(), settings.apiKey());
        this.accounts = accounts;
        this.clock = clock;
    }

    @Override public String id() { return ID; }

    @Override public boolean hasPortal() { return true; }

    @Override public boolean hasPortal(UUID org) {
        return accounts.find(org).map(account -> account.customerId() != null).orElse(false);
    }

    @Override public boolean hasCheckout() { return true; }

    @Override public List<String> discounts() { return List.copyOf(settings.discounts().keySet()); }

    @Override
    public void discountChanged(UUID org, String discount) {
        var account = accounts.find(org).filter(a -> a.subscriptionId() != null && RUNNING.contains(a.status()));
        if (account.isEmpty()) return;
        ObjectNode change = JSON.createObjectNode();
        String id = discount == null ? null : settings.discounts().get(discount);
        if (id == null) {
            change.putNull("discount");
        } else {
            change.putObject("discount").put("id", id).put("effective_from", "next_billing_period");
        }
        call("PATCH", "/subscriptions/" + segment(account.get().subscriptionId()), change);
    }

    /** The Paddle discount of the org's discount, when it has one Paddle knows. */
    private Optional<String> discountOf(UUID org) {
        return accounts.discount(org).map(name -> settings.discounts().get(name));
    }

    // ───────────────────────────── checkout ─────────────────────────────

    @Override
    public Optional<String> checkoutUrl(CheckoutIntent intent) {
        String kind = accounts.planKind(intent.planId()).orElse("contact");
        if (kind.equals("contact")) return Optional.empty();
        boolean pass = kind.equals("pass");
        String interval = pass ? null : "month".equals(intent.interval()) ? "month" : "year";
        var price = settings.prices().id(intent.planId(), interval);
        // No Paddle price for the plan (or this period): the core records a plan request for the boqlet team.
        if (price.isEmpty()) return Optional.empty();
        var account = accounts.find(intent.org());
        boolean running = account.map(a -> a.subscriptionId() != null && RUNNING.contains(a.status())).orElse(false);
        if (running && pass) {
            throw new ApiException(HttpStatus.CONFLICT, "subscription_active",
                    "The organisation pays for a plan already: change the plan instead of buying a pass.", Map.of());
        }
        ObjectNode custom = JSON.createObjectNode().put("orgId", intent.org().toString()).put("planId", intent.planId())
                .put("userId", intent.user().toString());
        if (interval != null) custom.put("interval", interval);
        if (running) {
            ObjectNode change = JSON.createObjectNode();
            change.putArray("items").addObject().put("price_id", price.get()).put("quantity", 1);
            change.put("proration_billing_mode", "prorated_immediately");
            change.set("custom_data", custom);
            call("PATCH", "/subscriptions/" + segment(account.get().subscriptionId()), change);
            return Optional.of(withQuery(intent.returnUrl(), "checkout=changed"));
        }
        String customer = account.map(Account::customerId).filter(id -> !id.isBlank()).orElse(null);
        // A known customer is touched too: the reconciliation looks for a recent checkout's subscription (`BillingSync`).
        if (customer != null) accounts.customer(intent.org(), customer);
        else customer = customer(intent);
        ObjectNode transaction = JSON.createObjectNode();
        transaction.putArray("items").addObject().put("price_id", price.get()).put("quantity", 1);
        transaction.put("customer_id", customer);
        transaction.put("collection_mode", "automatic");
        discountOf(intent.org()).ifPresent(discount -> transaction.put("discount_id", discount));
        transaction.set("custom_data", custom);
        String id = Lenient.text(call("POST", "/transactions", transaction).path("id"), "");
        if (!id.matches("txn_[A-Za-z0-9]+")) throw unavailable("POST /transactions answered no transaction id");
        return Optional.of(settings.appUrl() + "/checkout?_ptxn=" + id + returnPath(intent.returnUrl()));
    }

    /** The org's Paddle customer: the one with the owner's email, or a new one; kept for the org. */
    private String customer(CheckoutIntent intent) {
        var person = accounts.person(intent.user())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "not_found", "The person was not found.", Map.of()));
        var found = call("GET", "/customers?email=" + URLEncoder.encode(person.email(), StandardCharsets.UTF_8), null);
        String id = found.isArray() && !found.isEmpty() ? Lenient.text(found.get(0).path("id"), "") : "";
        if (id.isBlank()) {
            ObjectNode create = JSON.createObjectNode().put("email", person.email());
            if (person.name() != null && !person.name().isBlank()) create.put("name", person.name());
            id = Lenient.text(call("POST", "/customers", create).path("id"), "");
        }
        if (!id.matches("ctm_[A-Za-z0-9]+")) throw unavailable("Paddle answered no customer id");
        accounts.customer(intent.org(), id);
        return id;
    }

    /** `&return=<path>` when the return URL is on the app's own origin: the checkout page goes back there. */
    private String returnPath(String returnUrl) {
        try {
            URI target = URI.create(returnUrl);
            URI app = URI.create(settings.appUrl());
            if (!target.getScheme().equalsIgnoreCase(app.getScheme()) || !target.getHost().equalsIgnoreCase(app.getHost())
                    || target.getPort() != app.getPort()) return "";
            String path = (target.getRawPath() == null || target.getRawPath().isEmpty() ? "/" : target.getRawPath())
                    + (target.getRawQuery() == null ? "" : "?" + target.getRawQuery());
            return "&return=" + URLEncoder.encode(path, StandardCharsets.UTF_8);
        } catch (IllegalArgumentException | NullPointerException unusable) {
            return "";
        }
    }

    private static String withQuery(String url, String parameter) {
        int hash = url.indexOf('#');
        String base = hash < 0 ? url : url.substring(0, hash);
        String fragment = hash < 0 ? "" : url.substring(hash);
        return base + (base.contains("?") ? "&" : "?") + parameter + fragment;
    }

    // ───────────────────────────── portal and cancel ─────────────────────────────

    @Override
    public Optional<String> portalUrl(UUID org, String returnUrl) {
        var account = accounts.find(org).filter(a -> a.customerId() != null);
        if (account.isEmpty()) return Optional.empty();
        ObjectNode session = JSON.createObjectNode();
        if (account.get().subscriptionId() != null) session.putArray("subscription_ids").add(account.get().subscriptionId());
        String url = Lenient.text(call("POST", "/customers/" + segment(account.get().customerId()) + "/portal-sessions", session)
                .path("urls").path("general").path("overview"), "");
        if (!url.startsWith("https://")) throw unavailable("Paddle answered no portal URL");
        return Optional.of(url);
    }

    /**
     * The platform admin moved the org to manual billing: its Paddle subscription ends now. The org's account is marked
     * cancelled first-hand, so the `subscription.canceled` webhook that follows doesn't move the org's plan again.
     */
    @Override
    public void cancel(UUID org) {
        var account = accounts.find(org).filter(a -> a.subscriptionId() != null && !"canceled".equals(a.status()));
        if (account.isEmpty()) return;
        call("POST", "/subscriptions/" + segment(account.get().subscriptionId()) + "/cancel",
                JSON.createObjectNode().put("effective_from", "immediately"));
        accounts.cancelled(org);
    }

    // ───────────────────────────── reconciliation ─────────────────────────────

    @Override public boolean syncs() { return http != null; }

    /**
     * The org's subscription as Paddle has it now (`GET /subscriptions/{id}`), mapped as its webhook would be, with
     * `updated_at` as the event's time. When the org has no subscription known, or the known one is canceled, its newest
     * running subscription under the org's customer (`GET /subscriptions?customer_id=…`) instead, a checkout whose
     * webhooks never came; only one whose `custom_data.orgId` is the org (one customer may pay for several orgs). A
     * `scheduled_change` (a cancellation at the period's end) changes nothing until Paddle carries it out.
     */
    @Override
    public Optional<BillingEvent> syncSubscription(UUID org) {
        var account = accounts.find(org).orElse(null);
        if (account == null || http == null) return Optional.empty();
        JsonNode found = null;
        if (account.subscriptionId() != null) found = call("GET", "/subscriptions/" + segment(account.subscriptionId()), null);
        if ((found == null || "canceled".equals(nullable(found.path("status")))) && account.customerId() != null) {
            JsonNode running = running(org, account.customerId());
            if (running != null) found = running;
        }
        if (found == null || nullable(found.path("id")) == null) return Optional.empty();
        String subscription = Lenient.text(found.path("id"), "");
        try {
            OffsetDateTime at = time(found.path("updated_at"));
            if (at == null) throw new InvalidWebhook("invalid_event", "The subscription has no updated_at.");
            // The same state has the same id: applied once, whichever instance or run reads it.
            var event = subscription("sync:" + subscription + "@" + at.toInstant(), "subscription.updated", at, found);
            if (!org.equals(event.org())) throw new InvalidWebhook("invalid_event", "The subscription is another organisation's.");
            return Optional.of(event);
        } catch (InvalidWebhook unmapped) {
            throw new IllegalStateException("Paddle subscription " + subscription + ": " + unmapped.getMessage(), unmapped);
        }
    }

    /** The org's newest running subscription under its customer, or null. */
    private JsonNode running(UUID org, String customer) {
        JsonNode list = call("GET", "/subscriptions?customer_id=" + URLEncoder.encode(customer, StandardCharsets.UTF_8)
                + "&status=" + String.join(",", RUNNING.stream().sorted().toList()) + "&per_page=50", null);
        JsonNode newest = null;
        OffsetDateTime newestAt = null;
        for (JsonNode subscription : list) {
            String status = nullable(subscription.path("status"));
            if (status == null || !RUNNING.contains(status) || !org.equals(org(subscription.path("custom_data")))) continue;
            OffsetDateTime at;
            try {
                at = time(subscription.path("updated_at"));
            } catch (InvalidWebhook malformed) {
                at = null;
            }
            if (newest == null || (at != null && (newestAt == null || at.isAfter(newestAt)))) {
                newest = subscription;
                newestAt = at;
            }
        }
        return newest;
    }

    // ───────────────────────────── webhooks ─────────────────────────────

    @Override
    public BillingEvent parseWebhook(Map<String, String> headers, byte[] body) throws InvalidWebhook {
        if (settings.webhookSecret().isBlank()) throw new InvalidWebhook("invalid_signature", "Paddle webhooks are off: no secret is set.");
        verify(headers.getOrDefault(HEADER, ""), body);
        JsonNode event;
        try {
            event = JSON.readTree(body);
        } catch (tools.jackson.core.JacksonException unreadable) {
            throw new InvalidWebhook("invalid_event", "The event is not JSON.");
        }
        String id = Lenient.text(event.path("event_id"), "");
        String type = Lenient.text(event.path("event_type"), "");
        if (id.isBlank() || id.length() > 200 || type.isBlank() || type.length() > 100) throw new InvalidWebhook("invalid_event", "Unknown event.");
        OffsetDateTime at = time(event.path("occurred_at"));
        JsonNode data = event.path("data");
        if (SUBSCRIPTION_EVENTS.contains(type)) return subscription(id, type, at, data);
        if (type.equals("transaction.completed")) return transaction(id, type, data);
        return BillingEvent.ignored(id, type);
    }

    /** The signature header against the raw body: `ts` within five minutes, any `h1` matching (Paddle may send two while it rotates the secret). */
    private void verify(String header, byte[] body) throws InvalidWebhook {
        String timestamp = null;
        List<String> signatures = new ArrayList<>();
        for (String part : header.split(";", -1)) {
            String[] pair = part.strip().split("=", 2);
            if (pair.length != 2) continue;
            if (pair[0].equals("ts")) timestamp = pair[1];
            if (pair[0].equals("h1")) signatures.add(pair[1].toLowerCase(Locale.ROOT));
        }
        if (timestamp == null || signatures.isEmpty() || !timestamp.matches("[0-9]{1,12}")) {
            throw new InvalidWebhook("invalid_signature", "The signature header is missing or malformed.");
        }
        if (Math.abs(clock.instant().getEpochSecond() - Long.parseLong(timestamp)) > TOLERANCE_SECONDS) {
            throw new InvalidWebhook("invalid_signature", "The signature is too old.");
        }
        byte[] expected = sign(settings.webhookSecret(), timestamp, body).getBytes(StandardCharsets.US_ASCII);
        boolean matched = false;
        for (String signature : signatures) matched |= MessageDigest.isEqual(expected, signature.getBytes(StandardCharsets.US_ASCII));
        if (!matched) throw new InvalidWebhook("invalid_signature", "The signature does not match.");
    }

    /** A subscription event, by the subscription's status: running (its plan from its price), past due, or ended (paused, cancelled). */
    private BillingEvent subscription(String id, String type, OffsetDateTime at, JsonNode data) throws InvalidWebhook {
        String subscription = Lenient.text(data.path("id"), "");
        if (!subscription.startsWith("sub_")) throw new InvalidWebhook("invalid_event", "The event names no subscription.");
        UUID org = org(data.path("custom_data"));
        if (org == null) org = accounts.orgOfSubscription(subscription).orElse(null);
        if (org == null) throw new InvalidWebhook("invalid_event", "The subscription names no organisation (custom_data.orgId).");
        String status = Lenient.text(data.path("status"), "");
        String customer = nullable(data.path("customer_id"));
        Price price = null;
        for (String priceId : priceIds(data.path("items"))) {
            var known = settings.prices().plan(priceId).filter(p -> p.interval() != null);
            if (known.isPresent()) {
                price = known.get();
                break;
            }
        }
        String interval = price != null ? price.interval() : nullable(data.path("billing_cycle").path("interval"));
        if (interval != null && !interval.equals("month") && !interval.equals("year")) interval = null;
        var account = new Account(customer, subscription, status, interval, at);
        return switch (status) {
            case "active", "trialing" -> {
                if (price == null) throw new InvalidWebhook("invalid_event", "The subscription's price is not in BOQLET_PADDLE_PRICES.");
                yield new BillingEvent(id, STARTS.contains(type) ? "subscription.activated" : "subscription.changed", org, price.planId(),
                        time(data.path("current_billing_period").path("ends_at")), account);
            }
            case "past_due" -> new BillingEvent(id, "subscription.past_due", org, null, null, account);
            case "paused", "canceled" -> new BillingEvent(id, "subscription.cancelled", org, null, null, account);
            default -> throw new InvalidWebhook("invalid_event", "Unknown subscription status.");
        };
    }

    /**
     * A completed transaction: a pass when one of its prices is a pass's (one payment, no subscription); a subscription's
     * payment is ignored (its subscription events change the plan). The transaction id is the event's id, so a pass is
     * granted once whatever Paddle sends twice.
     */
    private BillingEvent transaction(String id, String type, JsonNode data) throws InvalidWebhook {
        if (nullable(data.path("subscription_id")) != null) return BillingEvent.ignored(id, type);
        Price pass = null;
        for (String priceId : priceIds(data.path("items"))) {
            var known = settings.prices().plan(priceId).filter(p -> p.interval() == null);
            if (known.isPresent()) {
                pass = known.get();
                break;
            }
        }
        if (pass == null) return BillingEvent.ignored(id, type);
        String transaction = Lenient.text(data.path("id"), "");
        if (!transaction.startsWith("txn_") || transaction.length() > 190) throw new InvalidWebhook("invalid_event", "The event names no transaction.");
        UUID org = org(data.path("custom_data"));
        if (org == null) throw new InvalidWebhook("invalid_event", "The transaction names no organisation (custom_data.orgId).");
        return new BillingEvent("pass:" + transaction, BillingEvent.PASS_PURCHASED, org, pass.planId(), null,
                new Account(nullable(data.path("customer_id")), null, null, null, null));
    }

    private static List<String> priceIds(JsonNode items) {
        var ids = new ArrayList<String>();
        for (JsonNode item : items) {
            String id = nullable(item.path("price").path("id"));
            if (id == null) id = nullable(item.path("price_id"));
            if (id != null) ids.add(id);
        }
        return ids;
    }

    private static UUID org(JsonNode custom) {
        try {
            String value = nullable(custom.path("orgId"));
            return value == null ? null : UUID.fromString(value);
        } catch (IllegalArgumentException malformed) {
            return null;
        }
    }

    private static OffsetDateTime time(JsonNode node) throws InvalidWebhook {
        String value = nullable(node);
        if (value == null) return null;
        try {
            return OffsetDateTime.parse(value);
        } catch (DateTimeParseException malformed) {
            throw new InvalidWebhook("invalid_event", "A date in the event is malformed.");
        }
    }

    private static String nullable(JsonNode node) {
        return node != null && node.isString() && !Lenient.text(node).isBlank() ? Lenient.text(node) : null;
    }

    /** The `h1` signature of a body at `timestamp` (unix seconds), as Paddle computes it: hex HMAC-SHA256 of `ts:body`. */
    public static String sign(String secret, String timestamp, byte[] body) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            mac.update((timestamp + ":").getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(mac.doFinal(body));
        } catch (GeneralSecurityException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    // ───────────────────────────── Paddle's API ─────────────────────────────

    /** One API call; its `data`. A refusal or no answer is `502 billing_provider_error` (logged without the key or the body). */
    private JsonNode call(String method, String path, ObjectNode body) {
        Reply reply;
        try {
            reply = http.send(method, path, body == null ? null : body.toString());
        } catch (IOException unreachable) {
            throw unavailable(method + " " + logged(path) + " failed (" + unreachable.getClass().getSimpleName() + ")");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw unavailable(method + " " + logged(path) + " was interrupted");
        }
        JsonNode answer;
        try {
            answer = JSON.readTree(reply.body() == null || reply.body().isBlank() ? "{}" : reply.body());
        } catch (tools.jackson.core.JacksonException unreadable) {
            answer = JSON.createObjectNode();
        }
        if (reply.status() < 200 || reply.status() >= 300) {
            throw unavailable(method + " " + logged(path) + " answered " + reply.status() + " ("
                    + Lenient.text(answer.path("error").path("code"), "no code") + ")");
        }
        return answer.path("data");
    }

    private static String logged(String path) {
        int query = path.indexOf('?');
        return query < 0 ? path : path.substring(0, query);
    }

    private static ApiException unavailable(String what) {
        LOG.warn("Paddle: {}", what);
        return new ApiException(HttpStatus.BAD_GATEWAY, "billing_provider_error",
                "The payment provider could not complete the request; try again in a moment.", Map.of());
    }

    private static String segment(String id) {
        return URLEncoder.encode(id, StandardCharsets.UTF_8);
    }

    /** The JDK client with timeouts; the key only in the `Authorization` header. */
    private static Http jdk(String apiUrl, String apiKey) {
        HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).followRedirects(HttpClient.Redirect.NEVER).build();
        return (method, path, body) -> {
            var request = HttpRequest.newBuilder(URI.create(apiUrl + path)).timeout(Duration.ofSeconds(20))
                    .header("Authorization", "Bearer " + apiKey).header("Accept", "application/json").header("Paddle-Version", "1")
                    .method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body, StandardCharsets.UTF_8));
            if (body != null) request.header("Content-Type", "application/json");
            var response = client.send(request.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return new Reply(response.statusCode(), response.body());
        };
    }

    /** Paddle's HTTP API: a method, a path under the API's base (with its query) and a JSON body or null. */
    @FunctionalInterface
    interface Http {
        Reply send(String method, String path, String body) throws IOException, InterruptedException;
    }

    record Reply(int status, String body) {}

    // ───────────────────────────── settings ─────────────────────────────

    /** A Paddle price's plan, and its billing period (`month`, `year`), or null for a pass (one payment). */
    record Price(String planId, String interval) {}

    /** `BOQLET_PADDLE_PRICES`: `planId:interval=pri_…` for a subscription plan, `planId=pri_…` for a pass, comma-separated. */
    record Prices(Map<String, String> byKey, Map<String, Price> byId) {
        static final Prices NONE = new Prices(Map.of(), Map.of());

        static Prices parse(String value) {
            var byKey = new LinkedHashMap<String, String>();
            var byId = new LinkedHashMap<String, Price>();
            for (String entry : (value == null ? "" : value).split(",", -1)) {
                if (entry.isBlank()) continue;
                String[] pair = entry.strip().split("=", 2);
                if (pair.length != 2) throw new IllegalArgumentException("BOQLET_PADDLE_PRICES: \"" + entry.strip() + "\" is not plan[:interval]=pri_…");
                String key = pair[0].strip();
                String id = pair[1].strip();
                String[] parts = key.split(":", 2);
                String plan = parts[0];
                String interval = parts.length == 2 ? parts[1] : null;
                if (!plan.matches("[a-z0-9][a-z0-9-]{0,62}")) throw new IllegalArgumentException("BOQLET_PADDLE_PRICES: \"" + plan + "\" is not a plan id");
                if (interval != null && !interval.equals("month") && !interval.equals("year")) {
                    throw new IllegalArgumentException("BOQLET_PADDLE_PRICES: the period of " + plan + " is month or year, not \"" + interval + "\"");
                }
                if (!id.matches("pri_[A-Za-z0-9]+")) throw new IllegalArgumentException("BOQLET_PADDLE_PRICES: \"" + id + "\" is not a Paddle price id (pri_…)");
                if (byKey.put(key, id) != null) throw new IllegalArgumentException("BOQLET_PADDLE_PRICES names " + key + " twice");
                if (byId.put(id, new Price(plan, interval)) != null) throw new IllegalArgumentException("BOQLET_PADDLE_PRICES names " + id + " twice");
            }
            return new Prices(Collections.unmodifiableMap(byKey), Collections.unmodifiableMap(byId));
        }

        /** The price of a plan for a period, or of a pass (`interval` null). */
        Optional<String> id(String plan, String interval) {
            return Optional.ofNullable(byKey.get(interval == null ? plan : plan + ":" + interval));
        }

        Optional<Price> plan(String priceId) {
            return Optional.ofNullable(byId.get(priceId));
        }
    }

    /** What the adapter needs from the environment; `OFF` while another provider is in use. */
    record Settings(String apiKey, String webhookSecret, String apiUrl, Prices prices, Map<String, String> discounts, String appUrl) {
        static final Settings OFF = new Settings("", "", "", Prices.NONE, Map.of(), "");

        @Override public String toString() {
            return "Settings[apiUrl=" + apiUrl + ", prices=" + prices.byKey() + ", discounts=" + discounts + ", appUrl=" + appUrl + "]";
        }

        static Settings of(String apiKey, String webhookSecret, String environment, String prices, String appUrl) {
            return of(apiKey, webhookSecret, environment, prices, "", appUrl);
        }

        /** Fails the start when Paddle is chosen and a setting is missing or malformed (the names, never the values). */
        static Settings of(String apiKey, String webhookSecret, String environment, String prices, String discounts, String appUrl) {
            var missing = new ArrayList<String>();
            if (blank(apiKey)) missing.add("BOQLET_PADDLE_API_KEY");
            if (blank(webhookSecret)) missing.add("BOQLET_PADDLE_WEBHOOK_SECRET");
            if (blank(environment)) missing.add("BOQLET_PADDLE_ENVIRONMENT");
            if (blank(prices)) missing.add("BOQLET_PADDLE_PRICES");
            if (blank(appUrl)) missing.add("BOQLET_APP_URL");
            if (!missing.isEmpty()) throw new IllegalStateException("BOQLET_BILLING_PROVIDER=paddle needs " + String.join(", ", missing));
            String api = switch (environment.strip()) {
                case "sandbox" -> SANDBOX_API;
                case "production" -> PRODUCTION_API;
                default -> throw new IllegalStateException("BOQLET_PADDLE_ENVIRONMENT is sandbox or production");
            };
            String app = appUrl.strip().replaceAll("/+$", "");
            if (!app.matches("https?://[^/\\s]+")) throw new IllegalStateException("BOQLET_APP_URL must be the app's origin, e.g. https://booqlet.com");
            Prices parsed;
            try {
                parsed = Prices.parse(prices);
            } catch (IllegalArgumentException malformed) {
                throw new IllegalStateException(malformed.getMessage(), malformed);
            }
            if (parsed.byKey().isEmpty()) throw new IllegalStateException("BOQLET_PADDLE_PRICES names no price");
            return new Settings(apiKey.strip(), webhookSecret.strip(), api, parsed, parseDiscounts(discounts), app);
        }

        /** `BOQLET_PADDLE_DISCOUNTS` (optional, DEC-437): `name=dsc_…`, comma-separated, e.g. `western-balkans=dsc_01…`. */
        static Map<String, String> parseDiscounts(String value) {
            var byName = new LinkedHashMap<String, String>();
            for (String entry : (value == null ? "" : value).split(",", -1)) {
                if (entry.isBlank()) continue;
                String[] pair = entry.strip().split("=", 2);
                String name = pair[0].strip();
                if (pair.length != 2 || !name.matches("[a-z0-9][a-z0-9-]{0,39}")) {
                    throw new IllegalStateException("BOQLET_PADDLE_DISCOUNTS: \"" + entry.strip() + "\" is not name=dsc_…");
                }
                String id = pair[1].strip();
                if (!id.matches("dsc_[A-Za-z0-9]+")) throw new IllegalStateException("BOQLET_PADDLE_DISCOUNTS: the discount of " + name + " is not a Paddle discount id (dsc_…)");
                if (byName.put(name, id) != null) throw new IllegalStateException("BOQLET_PADDLE_DISCOUNTS names " + name + " twice");
            }
            return Collections.unmodifiableMap(byName);
        }

        private static boolean blank(String value) { return value == null || value.isBlank(); }
    }

    // ───────────────────────────── the org's references ─────────────────────────────

    record Person(String email, String name) {}

    /** The database the adapter reads and writes: `billing_accounts` (V65), the plan's kind, the owner. */
    interface Accounts {
        Optional<Account> find(UUID org);

        void customer(UUID org, String customerId);

        void cancelled(UUID org);

        Optional<UUID> orgOfSubscription(String subscriptionId);

        Optional<String> planKind(String planId);

        Optional<Person> person(UUID user);

        /** The org's discount name (`subscriptions.discount`, DEC-437), if a platform admin gave it one. */
        default Optional<String> discount(UUID org) { return Optional.empty(); }
    }

    static final class JdbcAccounts implements Accounts {
        private final JdbcTemplate database;

        JdbcAccounts(JdbcTemplate database) { this.database = database; }

        @Override public Optional<Account> find(UUID org) {
            return database.query("""
                    SELECT customer_id, subscription_id, status, interval FROM billing_accounts WHERE org_id = ? AND provider = 'paddle'
                    """, (row, index) -> new Account(row.getString(1), row.getString(2), row.getString(3), row.getString(4), null), org)
                    .stream().findFirst();
        }

        @Override public void customer(UUID org, String customerId) {
            database.update("""
                    INSERT INTO billing_accounts (org_id, provider, customer_id) VALUES (?, 'paddle', ?)
                    ON CONFLICT (org_id, provider) DO UPDATE SET customer_id = EXCLUDED.customer_id, updated_at = now()
                    """, org, customerId);
        }

        @Override public void cancelled(UUID org) {
            database.update("UPDATE billing_accounts SET status = 'canceled', updated_at = now() WHERE org_id = ? AND provider = 'paddle'", org);
        }

        @Override public Optional<UUID> orgOfSubscription(String subscriptionId) {
            return database.queryForList("SELECT org_id FROM billing_accounts WHERE provider = 'paddle' AND subscription_id = ?", UUID.class,
                    subscriptionId).stream().findFirst();
        }

        @Override public Optional<String> planKind(String planId) {
            return database.queryForList("SELECT kind FROM plans WHERE id = ?", String.class, planId).stream().findFirst();
        }

        @Override public Optional<Person> person(UUID user) {
            return database.query("SELECT email, name FROM users WHERE id = ? AND deleted_at IS NULL",
                    (row, index) -> new Person(row.getString(1), row.getString(2)), user).stream().findFirst();
        }

        @Override public Optional<String> discount(UUID org) {
            return database.queryForList("SELECT discount FROM subscriptions WHERE org_id = ? AND discount IS NOT NULL", String.class, org)
                    .stream().findFirst();
        }
    }
}
