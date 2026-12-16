package com.boqlet.api.billing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/**
 * The Paddle adapter without Paddle or a database: webhook signatures, the mapping of Paddle's events to the core's,
 * `BOQLET_PADDLE_PRICES`, the start-up checks, and the requests checkout, portal and cancel send (a recording HTTP seam).
 */
class PaddlePaymentProviderTest {
    private static final String SECRET = "pdl_ntfset_paddle-provider-test-secret";
    private static final Instant NOW = Instant.parse("2026-12-15T10:00:00Z");
    private static final UUID ORG = UUID.fromString("0193a5d0-0000-7000-8000-0000000000a1");
    private static final UUID USER = UUID.fromString("0193a5d0-0000-7000-8000-0000000000b1");
    private static final String PRICES = "solo:month=pri_01solom,solo:year=pri_01soloy,studio:month=pri_01studiom,studio:year=pri_01studioy,"
            + "project-pass=pri_01pass";

    private final List<String[]> sent = new ArrayList<>();
    private final Map<String, Reply> replies = new HashMap<>();
    private final FakeAccounts accounts = new FakeAccounts();

    private static final String DISCOUNTS = "western-balkans=dsc_01wb";

    private PaddlePaymentProvider paddle() {
        var settings = PaddlePaymentProvider.Settings.of("pdl_sdbx_apikey_secret", SECRET, "sandbox", PRICES, DISCOUNTS, "https://app.example.com/");
        return new PaddlePaymentProvider(settings, (method, path, body) -> {
            sent.add(new String[] {method, path, body});
            var reply = replies.getOrDefault(method + " " + path, new Reply(200, "{\"data\":{}}"));
            return new PaddlePaymentProvider.Reply(reply.status(), reply.body());
        }, accounts, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private record Reply(int status, String body) {}

    // ───────────────────────────── signatures ─────────────────────────────

    private static byte[] body(String json) { return json.getBytes(StandardCharsets.UTF_8); }

    private static Map<String, String> signed(String secret, byte[] body, long at) {
        String ts = Long.toString(at);
        return Map.of(PaddlePaymentProvider.HEADER, "ts=" + ts + ";h1=" + PaddlePaymentProvider.sign(secret, ts, body));
    }

    private String refusal(Map<String, String> headers, byte[] body) {
        try {
            paddle().parseWebhook(headers, body);
        } catch (PaymentProvider.InvalidWebhook invalid) {
            return invalid.code();
        }
        throw new AssertionError("accepted");
    }

    private static final String UNRELATED = "{\"event_id\":\"evt_01\",\"event_type\":\"customer.updated\",\"occurred_at\":\"2026-12-15T09:59:00Z\",\"data\":{}}";

    @Test
    void aSignatureOverTimestampColonBodyIsAccepted() throws Exception {
        byte[] body = body(UNRELATED);
        var event = paddle().parseWebhook(signed(SECRET, body, NOW.getEpochSecond()), body);
        assertThat(event.isIgnored()).isTrue();
        // The signed string is "ts:body" (Paddle's scheme), hex HMAC-SHA256 with the secret.
        var mac = javax.crypto.Mac.getInstance("HmacSHA256");
        mac.init(new javax.crypto.spec.SecretKeySpec("k".getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        String expected = java.util.HexFormat.of().formatHex(mac.doFinal("1671552777:{\"a\":1}".getBytes(StandardCharsets.UTF_8)));
        assertThat(PaddlePaymentProvider.sign("k", "1671552777", body("{\"a\":1}"))).isEqualTo(expected);
    }

    @Test
    void anotherSecretAStaleTimestampOrAMalformedHeaderIsRefused() {
        byte[] body = body(UNRELATED);
        assertThat(refusal(signed("another-secret", body, NOW.getEpochSecond()), body)).isEqualTo("invalid_signature");
        assertThat(refusal(signed(SECRET, body, NOW.getEpochSecond() - 301), body)).isEqualTo("invalid_signature");
        assertThat(refusal(signed(SECRET, body, NOW.getEpochSecond() + 301), body)).isEqualTo("invalid_signature");
        String ts = Long.toString(NOW.getEpochSecond());
        String h1 = PaddlePaymentProvider.sign(SECRET, ts, body);
        for (String header : List.of("", "ts=" + ts, "h1=" + h1, "ts=abc;h1=" + h1, "t=" + ts + ",v1=" + h1, "garbage")) {
            assertThat(refusal(Map.of(PaddlePaymentProvider.HEADER, header), body)).as(header).isEqualTo("invalid_signature");
        }
        assertThat(refusal(Map.of(), body)).isEqualTo("invalid_signature");
        // A body changed after signing.
        assertThat(refusal(signed(SECRET, body, NOW.getEpochSecond()), body(UNRELATED + " "))).isEqualTo("invalid_signature");
    }

    @Test
    void anyOfTwoSignaturesMayMatchWhilePaddleRotatesTheSecret() throws Exception {
        byte[] body = body(UNRELATED);
        String ts = Long.toString(NOW.getEpochSecond());
        var headers = Map.of(PaddlePaymentProvider.HEADER, "ts=" + ts + ";h1=" + PaddlePaymentProvider.sign("old", ts, body)
                + ";h1=" + PaddlePaymentProvider.sign(SECRET, ts, body).toUpperCase(java.util.Locale.ROOT));
        assertThat(paddle().parseWebhook(headers, body).isIgnored()).isTrue();
    }

    @Test
    void withoutASecretEveryWebhookIsRefused() {
        var provider = new PaddlePaymentProvider(PaddlePaymentProvider.Settings.OFF, (m, p, b) -> null, accounts, Clock.systemUTC());
        byte[] body = body(UNRELATED);
        assertThatThrownBy(() -> provider.parseWebhook(signed("x", body, Instant.now().getEpochSecond()), body))
                .isInstanceOf(PaymentProvider.InvalidWebhook.class);
    }

    // ───────────────────────────── event mapping ─────────────────────────────

    private PaymentProvider.BillingEvent event(String json) throws PaymentProvider.InvalidWebhook {
        byte[] body = body(json);
        return paddle().parseWebhook(signed(SECRET, body, NOW.getEpochSecond()), body);
    }

    private String eventRefusal(String json) {
        try {
            event(json);
        } catch (PaymentProvider.InvalidWebhook invalid) {
            return invalid.code();
        }
        throw new AssertionError("accepted");
    }

    private static String subscription(String type, String status, String price, String custom) {
        return """
                {"event_id":"evt_sub_%s","event_type":"%s","occurred_at":"2026-12-15T09:58:00.123456Z","notification_id":"ntf_1",
                 "data":{"id":"sub_01abc","status":"%s","customer_id":"ctm_01abc",
                   "items":[{"price":{"id":"%s","billing_cycle":{"interval":"year","frequency":1}},"quantity":1}],
                   "billing_cycle":{"interval":"year","frequency":1},
                   "current_billing_period":{"starts_at":"2026-12-15T09:58:00Z","ends_at":"2027-12-15T09:58:00Z"},
                   "custom_data":%s}}
                """.formatted(type.replace('.', '_') + status, type, status, price, custom);
    }

    private static final String CUSTOM = "{\"orgId\":\"" + ORG + "\",\"planId\":\"studio\",\"interval\":\"year\",\"userId\":\"" + USER + "\"}";

    @Test
    void aNewSubscriptionActivatesItsPlanWithThePeriodEndAndTheReferences() throws Exception {
        var event = event(subscription("subscription.created", "active", "pri_01studioy", CUSTOM));
        assertThat(event.type()).isEqualTo("subscription.activated");
        assertThat(event.org()).isEqualTo(ORG);
        assertThat(event.planId()).isEqualTo("studio");
        assertThat(event.currentPeriodEnd()).isEqualTo(OffsetDateTime.parse("2027-12-15T09:58:00Z"));
        assertThat(event.account()).isEqualTo(new PaymentProvider.Account("ctm_01abc", "sub_01abc", "active", "year",
                OffsetDateTime.parse("2026-12-15T09:58:00.123456Z")));
        assertThat(event(subscription("subscription.activated", "active", "pri_01studioy", CUSTOM)).type()).isEqualTo("subscription.activated");
        assertThat(event(subscription("subscription.resumed", "active", "pri_01studioy", CUSTOM)).type()).isEqualTo("subscription.activated");
    }

    @Test
    void anUpdateIsAChangeAndThePriceNamesThePlanAndPeriod() throws Exception {
        var event = event(subscription("subscription.updated", "active", "pri_01solom", CUSTOM));
        assertThat(event.type()).isEqualTo("subscription.changed");
        assertThat(event.planId()).isEqualTo("solo");
        assertThat(event.account().interval()).isEqualTo("month");
    }

    @Test
    void pastDuePausedAndCanceledAreTheCoresLapses() throws Exception {
        assertThat(event(subscription("subscription.past_due", "past_due", "pri_01studioy", CUSTOM)).type()).isEqualTo("subscription.past_due");
        assertThat(event(subscription("subscription.paused", "paused", "pri_01studioy", CUSTOM)).type()).isEqualTo("subscription.cancelled");
        var cancelled = event(subscription("subscription.canceled", "canceled", "pri_01studioy", CUSTOM));
        assertThat(cancelled.type()).isEqualTo("subscription.cancelled");
        assertThat(cancelled.planId()).isNull();
        // The status decides, not the event's name: an update that cancels is a cancellation.
        assertThat(event(subscription("subscription.updated", "canceled", "pri_01studioy", CUSTOM)).type()).isEqualTo("subscription.cancelled");
    }

    @Test
    void aPriceNotInTheMapOrNoOrganisationIsRefused() {
        assertThat(eventRefusal(subscription("subscription.created", "active", "pri_01unknown", CUSTOM))).isEqualTo("invalid_event");
        // A pass's price can't be a subscription's.
        assertThat(eventRefusal(subscription("subscription.created", "active", "pri_01pass", CUSTOM))).isEqualTo("invalid_event");
        assertThat(eventRefusal(subscription("subscription.created", "active", "pri_01studioy", "null"))).isEqualTo("invalid_event");
        assertThat(eventRefusal(subscription("subscription.created", "active", "pri_01studioy", "{\"orgId\":\"not-a-uuid\"}"))).isEqualTo("invalid_event");
        assertThat(eventRefusal(subscription("subscription.created", "weird", "pri_01studioy", CUSTOM))).isEqualTo("invalid_event");
        assertThat(eventRefusal("not json")).isEqualTo("invalid_event");
        assertThat(eventRefusal("{\"event_type\":\"subscription.created\",\"data\":{}}")).isEqualTo("invalid_event");
    }

    @Test
    void aSubscriptionWithoutCustomDataIsFoundByItsId() throws Exception {
        accounts.subscriptions.put("sub_01abc", ORG);
        assertThat(event(subscription("subscription.updated", "active", "pri_01studioy", "null")).org()).isEqualTo(ORG);
    }

    private static String transaction(String subscriptionId, String price, String custom) {
        return """
                {"event_id":"evt_txn_1","event_type":"transaction.completed","occurred_at":"2026-12-15T09:58:00Z",
                 "data":{"id":"txn_01pass","status":"completed","customer_id":"ctm_01abc","subscription_id":%s,
                   "items":[{"price_id":"%s","price":{"id":"%s"},"quantity":1}],"custom_data":%s}}
                """.formatted(subscriptionId == null ? "null" : "\"" + subscriptionId + "\"", price, price, custom);
    }

    @Test
    void aCompletedTransactionForThePassPriceGrantsThePassOncePerTransaction() throws Exception {
        var event = event(transaction(null, "pri_01pass", CUSTOM));
        assertThat(event.type()).isEqualTo(PaymentProvider.BillingEvent.PASS_PURCHASED);
        assertThat(event.id()).isEqualTo("pass:txn_01pass");
        assertThat(event.org()).isEqualTo(ORG);
        assertThat(event.planId()).isEqualTo("project-pass");
        assertThat(event.account().customerId()).isEqualTo("ctm_01abc");
        assertThat(eventRefusal(transaction(null, "pri_01pass", "{}"))).isEqualTo("invalid_event");
    }

    @Test
    void aSubscriptionsPaymentAndUnrelatedEventsAreIgnoredNotRefused() throws Exception {
        assertThat(event(transaction("sub_01abc", "pri_01studioy", CUSTOM)).isIgnored()).isTrue();
        assertThat(event(transaction(null, "pri_01unknown", CUSTOM)).isIgnored()).isTrue();
        var other = event(UNRELATED);
        assertThat(other.isIgnored()).isTrue();
        assertThat(other.planId()).isEqualTo("customer.updated");
        assertThat(event(UNRELATED.replace("customer.updated", "transaction.created")).isIgnored()).isTrue();
    }

    // ───────────────────────────── settings ─────────────────────────────

    @Test
    void thePriceMapReadsPlansPeriodsAndPasses() {
        var prices = PaddlePaymentProvider.Prices.parse(" solo:month=pri_1 , solo:year=pri_2,project-pass=pri_3,");
        assertThat(prices.id("solo", "month")).contains("pri_1");
        assertThat(prices.id("solo", "year")).contains("pri_2");
        assertThat(prices.id("project-pass", null)).contains("pri_3");
        assertThat(prices.id("studio", "year")).isEmpty();
        assertThat(prices.plan("pri_2")).contains(new PaddlePaymentProvider.Price("solo", "year"));
        assertThat(prices.plan("pri_3")).contains(new PaddlePaymentProvider.Price("project-pass", null));
        for (String bad : List.of("solo", "solo:week=pri_1", "Solo:month=pri_1", "solo:month=price_1", "solo:month=pri_1,solo:month=pri_2",
                "solo:month=pri_1,team:month=pri_1")) {
            assertThatThrownBy(() -> PaddlePaymentProvider.Prices.parse(bad)).as(bad).isInstanceOf(IllegalArgumentException.class);
        }
    }

    @Test
    void choosingPaddleWithoutItsSettingsFailsTheStartNamingThemNotTheirValues() {
        assertThatThrownBy(() -> PaddlePaymentProvider.Settings.of("", "", "", "", ""))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("BOQLET_PADDLE_API_KEY").hasMessageContaining("BOQLET_PADDLE_WEBHOOK_SECRET")
                .hasMessageContaining("BOQLET_PADDLE_ENVIRONMENT").hasMessageContaining("BOQLET_PADDLE_PRICES").hasMessageContaining("BOQLET_APP_URL");
        assertThatThrownBy(() -> PaddlePaymentProvider.Settings.of("key-value-123", SECRET, "live", PRICES, "https://a.example"))
                .hasMessageContaining("sandbox or production").hasMessageNotContaining("key-value-123");
        assertThatThrownBy(() -> PaddlePaymentProvider.Settings.of("key-value-123", SECRET, "sandbox", "solo=x", "https://a.example"))
                .isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> PaddlePaymentProvider.Settings.of("key-value-123", SECRET, "sandbox", PRICES, "https://a.example/app"))
                .hasMessageContaining("origin");
        assertThat(PaddlePaymentProvider.Settings.of("k", SECRET, "sandbox", PRICES, "https://a.example").apiUrl())
                .isEqualTo("https://sandbox-api.paddle.com");
        var production = PaddlePaymentProvider.Settings.of("key-value-123", SECRET, "production", PRICES, "https://a.example");
        assertThat(production.apiUrl()).isEqualTo("https://api.paddle.com");
        assertThat(production.toString()).doesNotContain("key-value-123").doesNotContain(SECRET);
    }

    @Test
    void anotherProviderInUseLeavesPaddleOff() {
        // The Spring constructor checks the settings only when Paddle is chosen.
        assertThat(new PaddlePaymentProvider(null, "stub", "", "", "", "", "", "").id()).isEqualTo("paddle");
    }

    // ───────────────────────────── checkout, portal, cancel ─────────────────────────────

    private static PaymentProvider.CheckoutIntent intent(String plan, String interval) {
        return new PaymentProvider.CheckoutIntent(ORG, plan, USER, "https://app.example.com/acme/settings/billing", interval);
    }

    private static JsonNode json(String text) { return Lenient.mapper().readTree(text); }

    @Test
    void aFirstCheckoutFindsOrMakesTheCustomerAndOpensATransactionOnTheCheckoutPage() {
        replies.put("GET /customers?email=owner%2Btest%40example.com", new Reply(200, "{\"data\":[]}"));
        replies.put("POST /customers", new Reply(201, "{\"data\":{\"id\":\"ctm_new1\"}}"));
        replies.put("POST /transactions", new Reply(201, "{\"data\":{\"id\":\"txn_01abc\",\"checkout\":{\"url\":\"https://x/?_ptxn=txn_01abc\"}}}"));

        var url = paddle().checkoutUrl(intent("studio", "year"));

        assertThat(url).contains("https://app.example.com/checkout?_ptxn=txn_01abc&return=%2Facme%2Fsettings%2Fbilling");
        assertThat(sent).extracting(call -> call[0] + " " + call[1])
                .containsExactly("GET /customers?email=owner%2Btest%40example.com", "POST /customers", "POST /transactions");
        assertThat(json(sent.get(1)[2])).isEqualTo(json("{\"email\":\"owner+test@example.com\",\"name\":\"Olivia Owner\"}"));
        assertThat(json(sent.get(2)[2])).isEqualTo(json("""
                {"items":[{"price_id":"pri_01studioy","quantity":1}],"customer_id":"ctm_new1","collection_mode":"automatic",
                 "custom_data":{"orgId":"%s","planId":"studio","userId":"%s","interval":"year"}}
                """.formatted(ORG, USER)));
        assertThat(accounts.customers).containsEntry(ORG, "ctm_new1");
    }

    @Test
    void aKnownCustomerIsReusedAndTheMonthlyPriceIsChosenByTheInterval() {
        accounts.account = new PaymentProvider.Account("ctm_known", null, null, null, null);
        replies.put("POST /transactions", new Reply(201, "{\"data\":{\"id\":\"txn_02\"}}"));
        assertThat(paddle().checkoutUrl(intent("solo", "month"))).isPresent();
        assertThat(sent).hasSize(1);
        assertThat(json(sent.getFirst()[2]).path("items").get(0).path("price_id").asString()).isEqualTo("pri_01solom");
        assertThat(json(sent.getFirst()[2]).path("customer_id").asString()).isEqualTo("ctm_known");
        // Touched, so the reconciliation looks for this checkout's subscription.
        assertThat(accounts.customers).containsEntry(ORG, "ctm_known");
    }

    @Test
    void anExistingCustomerIsFoundByEmail() {
        replies.put("GET /customers?email=owner%2Btest%40example.com", new Reply(200, "{\"data\":[{\"id\":\"ctm_found\"}]}"));
        replies.put("POST /transactions", new Reply(201, "{\"data\":{\"id\":\"txn_03\"}}"));
        paddle().checkoutUrl(intent("studio", null));
        assertThat(sent).extracting(call -> call[0] + " " + call[1]).doesNotContain("POST /customers");
        assertThat(json(sent.get(1)[2]).path("items").get(0).path("price_id").asString()).as("year by default").isEqualTo("pri_01studioy");
    }

    @Test
    void aRunningSubscriptionIsChangedInPlaceWithProration() {
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_running", "active", "year", null);
        var url = paddle().checkoutUrl(intent("solo", "year"));
        assertThat(url).contains("https://app.example.com/acme/settings/billing?checkout=changed");
        assertThat(sent).extracting(call -> call[0] + " " + call[1]).containsExactly("PATCH /subscriptions/sub_running");
        assertThat(json(sent.getFirst()[2])).isEqualTo(json("""
                {"items":[{"price_id":"pri_01soloy","quantity":1}],"proration_billing_mode":"prorated_immediately",
                 "custom_data":{"orgId":"%s","planId":"solo","userId":"%s","interval":"year"}}
                """.formatted(ORG, USER)));
    }

    @Test
    void aPassIsBoughtOnceWithoutAPeriodAndNotOnTopOfARunningSubscription() {
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_old", "canceled", "year", null);
        replies.put("POST /transactions", new Reply(201, "{\"data\":{\"id\":\"txn_pass\"}}"));
        assertThat(paddle().checkoutUrl(intent("project-pass", "year"))).isPresent();
        var body = json(sent.getFirst()[2]);
        assertThat(body.path("items").get(0).path("price_id").asString()).isEqualTo("pri_01pass");
        assertThat(body.path("custom_data").has("interval")).isFalse();

        accounts.account = new PaymentProvider.Account("ctm_known", "sub_running", "active", "year", null);
        assertThatThrownBy(() -> paddle().checkoutUrl(intent("project-pass", "year")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getMessage()).contains("change the plan"));
    }

    // ───────────────────────────── discounts (DEC-437) ─────────────────────────────

    @Test
    void theDiscountsAreTheNamesInPaddleDiscountsAndAMalformedListStopsTheStart() {
        assertThat(paddle().discounts()).containsExactly("western-balkans");
        assertThat(PaddlePaymentProvider.Settings.of("k", SECRET, "sandbox", PRICES, "https://a.example").discounts()).isEmpty();
        for (String bad : List.of("western-balkans", "Western=dsc_01", "wb=pri_01", "wb=dsc_01,wb=dsc_02")) {
            assertThatThrownBy(() -> PaddlePaymentProvider.Settings.of("k", SECRET, "sandbox", PRICES, bad, "https://a.example"))
                    .as(bad).isInstanceOf(IllegalStateException.class).hasMessageContaining("BOQLET_PADDLE_DISCOUNTS");
        }
    }

    @Test
    void anOrgWithADiscountHasItOnTheTransactionAndOthersPayTheListPrice() {
        accounts.account = new PaymentProvider.Account("ctm_known", null, null, null, null);
        replies.put("POST /transactions", new Reply(201, "{\"data\":{\"id\":\"txn_wb\"}}"));
        paddle().checkoutUrl(intent("studio", "year"));
        assertThat(json(sent.getFirst()[2]).has("discount_id")).isFalse();

        accounts.discount = "western-balkans";
        paddle().checkoutUrl(intent("studio", "year"));
        assertThat(json(sent.get(1)[2]).path("discount_id").asString()).isEqualTo("dsc_01wb");

        // A name Paddle no longer knows (removed from BOQLET_PADDLE_DISCOUNTS) charges the list price.
        accounts.discount = "cee";
        paddle().checkoutUrl(intent("studio", "year"));
        assertThat(json(sent.get(2)[2]).has("discount_id")).isFalse();
    }

    @Test
    void aDiscountChangeReachesARunningSubscriptionFromItsNextPeriodAndNothingElse() {
        paddle().discountChanged(ORG, "western-balkans");
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_old", "canceled", "year", null);
        paddle().discountChanged(ORG, "western-balkans");
        assertThat(sent).as("no running subscription: the next checkout carries it").isEmpty();

        accounts.account = new PaymentProvider.Account("ctm_known", "sub_running", "active", "year", null);
        paddle().discountChanged(ORG, "western-balkans");
        paddle().discountChanged(ORG, null);
        assertThat(sent).extracting(call -> call[0] + " " + call[1])
                .containsExactly("PATCH /subscriptions/sub_running", "PATCH /subscriptions/sub_running");
        assertThat(json(sent.get(0)[2])).isEqualTo(json("{\"discount\":{\"id\":\"dsc_01wb\",\"effective_from\":\"next_billing_period\"}}"));
        assertThat(json(sent.get(1)[2])).isEqualTo(json("{\"discount\":null}"));

        replies.put("PATCH /subscriptions/sub_running", new Reply(422, "{\"error\":{\"code\":\"invalid_field\"}}"));
        assertThatThrownBy(() -> paddle().discountChanged(ORG, "western-balkans"))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getMessage()).contains("payment provider"));
    }

    @Test
    void aPlanWithoutAPaddlePriceHasNoCheckoutSoTheCoreRecordsARequest() {
        assertThat(paddle().checkoutUrl(intent("enterprise", "year"))).isEmpty();
        assertThat(paddle().checkoutUrl(intent("team", "year"))).isEmpty();
        assertThat(sent).isEmpty();
    }

    @Test
    void paddleRefusingIsABadGatewayWithoutTheKey() {
        accounts.account = new PaymentProvider.Account("ctm_known", null, null, null, null);
        replies.put("POST /transactions", new Reply(400, "{\"error\":{\"type\":\"request_error\",\"code\":\"transaction_default_checkout_url_not_set\"}}"));
        assertThatThrownBy(() -> paddle().checkoutUrl(intent("studio", "year")))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getMessage()).doesNotContain("apikey"));
    }

    @Test
    void thePortalIsASessionForTheOrgsCustomerAndItsSubscription() {
        assertThat(paddle().hasPortal(ORG)).isFalse();
        assertThat(paddle().portalUrl(ORG, "https://app.example.com/back")).isEmpty();
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_running", "active", "year", null);
        replies.put("POST /customers/ctm_known/portal-sessions",
                new Reply(201, "{\"data\":{\"urls\":{\"general\":{\"overview\":\"https://customer-portal.paddle.com/cpl_1?token=t\"}}}}"));
        assertThat(paddle().hasPortal(ORG)).isTrue();
        assertThat(paddle().portalUrl(ORG, "https://app.example.com/back")).contains("https://customer-portal.paddle.com/cpl_1?token=t");
        assertThat(json(sent.getFirst()[2])).isEqualTo(json("{\"subscription_ids\":[\"sub_running\"]}"));
    }

    @Test
    void cancelEndsTheSubscriptionAtOnceAndMarksIt() {
        paddle().cancel(ORG);
        assertThat(sent).isEmpty();
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_running", "active", "year", null);
        paddle().cancel(ORG);
        assertThat(sent).extracting(call -> call[0] + " " + call[1]).containsExactly("POST /subscriptions/sub_running/cancel");
        assertThat(json(sent.getFirst()[2])).isEqualTo(json("{\"effective_from\":\"immediately\"}"));
        assertThat(accounts.cancelled).containsExactly(ORG);
    }

    // ───────────────────────────── reconciliation ─────────────────────────────

    private static final String LIST = "GET /subscriptions?customer_id=ctm_known&status=active,past_due,trialing&per_page=50";

    private static String readBack(String id, String status, String price, String updatedAt, String custom) {
        return """
                {"id":"%s","status":"%s","customer_id":"ctm_known","updated_at":"%s",
                 "items":[{"price":{"id":"%s","billing_cycle":{"interval":"year","frequency":1}},"quantity":1}],
                 "billing_cycle":{"interval":"year","frequency":1},
                 "current_billing_period":{"starts_at":"2026-12-01T00:00:00Z","ends_at":"2027-12-01T00:00:00Z"},
                 "scheduled_change":{"action":"cancel","effective_at":"2027-12-01T00:00:00Z","resume_at":null},
                 "custom_data":%s}
                """.formatted(id, status, updatedAt, price, custom);
    }

    @Test
    void theSubscriptionReadBackIsTheEventItsWebhookWouldHaveBrought() {
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_01abc", "active", "month", null);
        replies.put("GET /subscriptions/sub_01abc",
                new Reply(200, "{\"data\":" + readBack("sub_01abc", "active", "pri_01studioy", "2026-12-15T09:00:00.5Z", CUSTOM) + "}"));

        var event = paddle().syncSubscription(ORG).orElseThrow();

        assertThat(event.id()).isEqualTo("sync:sub_01abc@2026-12-15T09:00:00.500Z");
        assertThat(event.type()).isEqualTo("subscription.changed");
        assertThat(event.org()).isEqualTo(ORG);
        assertThat(event.planId()).isEqualTo("studio");
        assertThat(event.currentPeriodEnd()).isEqualTo(OffsetDateTime.parse("2027-12-01T00:00:00Z"));
        assertThat(event.account()).isEqualTo(new PaymentProvider.Account("ctm_known", "sub_01abc", "active", "year",
                OffsetDateTime.parse("2026-12-15T09:00:00.5Z")));
        // A cancellation scheduled for the period's end changes nothing yet; nothing else is asked.
        assertThat(sent).extracting(call -> call[0] + " " + call[1]).containsExactly("GET /subscriptions/sub_01abc");
        assertThat(sent.getFirst()[2]).isNull();
        // The same state is the same event.
        assertThat(paddle().syncSubscription(ORG).orElseThrow().id()).isEqualTo(event.id());
    }

    @Test
    void aReadBackStatusMapsAsAWebhooksDoes() {
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_01abc", "active", "year", null);
        replies.put(LIST, new Reply(200, "{\"data\":[]}"));
        for (var status : Map.of("trialing", "subscription.changed", "past_due", "subscription.past_due", "paused", "subscription.cancelled",
                "canceled", "subscription.cancelled").entrySet()) {
            replies.put("GET /subscriptions/sub_01abc",
                    new Reply(200, "{\"data\":" + readBack("sub_01abc", status.getKey(), "pri_01solom", "2026-12-15T09:00:00Z", CUSTOM) + "}"));
            assertThat(paddle().syncSubscription(ORG).orElseThrow().type()).as(status.getKey()).isEqualTo(status.getValue());
        }
    }

    @Test
    void aCanceledSubscriptionGivesWayToTheOrgsNewestRunningOne() {
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_old", "canceled", "year", null);
        replies.put("GET /subscriptions/sub_old",
                new Reply(200, "{\"data\":" + readBack("sub_old", "canceled", "pri_01studioy", "2026-12-01T00:00:00Z", CUSTOM) + "}"));
        String another = "{\"orgId\":\"" + UUID.randomUUID() + "\"}";
        replies.put(LIST, new Reply(200, "{\"data\":[" + readBack("sub_another", "active", "pri_01studioy", "2026-12-15T09:30:00Z", another)
                + "," + readBack("sub_new1", "active", "pri_01solom", "2026-12-14T09:00:00Z", CUSTOM)
                + "," + readBack("sub_new2", "trialing", "pri_01soloy", "2026-12-15T09:00:00Z", CUSTOM) + "]}"));

        var event = paddle().syncSubscription(ORG).orElseThrow();

        assertThat(event.account().subscriptionId()).isEqualTo("sub_new2");
        assertThat(event.planId()).isEqualTo("solo");
        assertThat(sent).extracting(call -> call[0] + " " + call[1]).containsExactly("GET /subscriptions/sub_old", LIST);
    }

    @Test
    void withoutASubscriptionTheCustomerIsLookedAt() {
        accounts.account = new PaymentProvider.Account("ctm_known", null, null, null, null);
        replies.put(LIST, new Reply(200, "{\"data\":[]}"));
        assertThat(paddle().syncSubscription(ORG)).isEmpty();
        replies.put(LIST, new Reply(200, "{\"data\":[" + readBack("sub_01new", "active", "pri_01studioy", "2026-12-15T09:00:00Z", CUSTOM) + "]}"));
        assertThat(paddle().syncSubscription(ORG).orElseThrow().type()).isEqualTo("subscription.changed");
    }

    @Test
    void anAnswerNotUnderstoodOrARefusalIsAFailureWithoutTheKey() {
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_01abc", "active", "year", null);
        replies.put("GET /subscriptions/sub_01abc",
                new Reply(200, "{\"data\":" + readBack("sub_01abc", "active", "pri_01unknown", "2026-12-15T09:00:00Z", CUSTOM) + "}"));
        assertThatThrownBy(() -> paddle().syncSubscription(ORG)).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("sub_01abc").hasMessageContaining("BOQLET_PADDLE_PRICES").hasMessageNotContaining("apikey");
        replies.put("GET /subscriptions/sub_01abc",
                new Reply(200, "{\"data\":" + readBack("sub_01abc", "active", "pri_01studioy", "2026-12-15T09:00:00Z",
                        "{\"orgId\":\"" + UUID.randomUUID() + "\"}") + "}"));
        assertThatThrownBy(() -> paddle().syncSubscription(ORG)).hasMessageContaining("another organisation");
        replies.put("GET /subscriptions/sub_01abc", new Reply(200, "{\"data\":" + readBack("sub_01abc", "active", "pri_01studioy", "", CUSTOM) + "}"));
        assertThatThrownBy(() -> paddle().syncSubscription(ORG)).hasMessageContaining("updated_at");
        replies.put("GET /subscriptions/sub_01abc", new Reply(429, "{\"error\":{\"code\":\"too_many_requests\"}}"));
        assertThatThrownBy(() -> paddle().syncSubscription(ORG)).isInstanceOf(ApiException.class);
    }

    @Test
    void noAccountOrPaddleOffAsksNothing() {
        assertThat(paddle().syncs()).isTrue();
        assertThat(paddle().syncSubscription(ORG)).isEmpty();
        var off = new PaddlePaymentProvider(PaddlePaymentProvider.Settings.OFF, null, accounts, Clock.systemUTC());
        accounts.account = new PaymentProvider.Account("ctm_known", "sub_01abc", "active", "year", null);
        assertThat(off.syncs()).isFalse();
        assertThat(off.syncSubscription(ORG)).isEmpty();
        assertThat(sent).isEmpty();
    }

    private static final class FakeAccounts implements PaddlePaymentProvider.Accounts {
        PaymentProvider.Account account;
        String discount;

        @Override public Optional<String> discount(UUID org) { return Optional.ofNullable(discount); }

        final Map<UUID, String> customers = new HashMap<>();
        final Map<String, UUID> subscriptions = new HashMap<>();
        final List<UUID> cancelled = new ArrayList<>();

        @Override public Optional<PaymentProvider.Account> find(UUID org) { return Optional.ofNullable(account); }

        @Override public void customer(UUID org, String customerId) { customers.put(org, customerId); }

        @Override public void cancelled(UUID org) { cancelled.add(org); }

        @Override public Optional<UUID> orgOfSubscription(String subscriptionId) { return Optional.ofNullable(subscriptions.get(subscriptionId)); }

        @Override public Optional<String> planKind(String planId) {
            return Optional.ofNullable(Map.of("free", "subscription", "solo", "subscription", "studio", "subscription", "team", "subscription",
                    "project-pass", "pass", "enterprise", "contact").get(planId));
        }

        @Override public Optional<PaddlePaymentProvider.Person> person(UUID user) {
            return Optional.of(new PaddlePaymentProvider.Person("owner+test@example.com", "Olivia Owner"));
        }
    }
}
