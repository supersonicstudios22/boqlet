package com.boqlet.api.billing;

import static org.assertj.core.api.Assertions.assertThat;

import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.time.Clock;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * The reconciliation with Paddle ({@link BillingSync}) against the database, with Paddle's HTTP API answered by the test:
 * a missed webhook is repaired through the webhook's own path, the same or an older state changes nothing, one org's
 * failure doesn't stop the others, the stub isn't asked, and only one instance runs it at a time.
 */
@SpringBootTest(properties = {"boqlet.auth.invitation-secret=billing-sync-test-secret-2026"})
@Testcontainers
@DirtiesContext
class BillingSyncTest {
    @Container static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
    }

    private static final String PRICES = "solo:month=pri_01solom,solo:year=pri_01soloy,studio:year=pri_01studioy,project-pass=pri_01pass";
    private static final OffsetDateTime LAST_EVENT = OffsetDateTime.parse("2026-12-10T08:00:00Z");

    @Autowired JdbcTemplate db;
    @Autowired PlatformTransactionManager transactions;
    @Autowired BillingWebhooks webhooks;

    private final Map<String, String> replies = new HashMap<>();
    private final List<String> sent = new ArrayList<>();
    private final SimpleMeterRegistry meters = new SimpleMeterRegistry();
    private UUID org;

    @BeforeEach
    void anOrgPayingForSoloThroughPaddle() {
        db.update("DELETE FROM billing_accounts");
        org = anOrg("solo", "active");
    }

    /** An org on the plan through Paddle, its subscription `sub_<8 of its id>` and customer `ctm_<8 of its id>`. */
    private UUID anOrg(String plan, String status) {
        UUID id = UUID.randomUUID();
        String subscription = sub(id);
        db.update("INSERT INTO orgs (id, name, slug) VALUES (?, 'Paying Firm', ?)", id, "sync-" + id.toString().substring(0, 8));
        db.update("""
                INSERT INTO subscriptions (org_id, plan_id, provider, current_period_end) VALUES (?, ?, 'paddle', '2027-01-10T08:00:00Z')
                """, id, plan);
        db.update("""
                INSERT INTO billing_accounts (org_id, provider, customer_id, subscription_id, status, interval, event_at)
                VALUES (?, 'paddle', ?, ?, ?, 'month', ?)
                """, id, "ctm_" + id.toString().substring(0, 8), subscription, status, LAST_EVENT);
        return id;
    }

    /** Subscription ids are Paddle's, unique: the events built from them must not meet another test's. */
    private static String sub(UUID id) { return "sub_" + id.toString().substring(0, 8); }

    private static String customer(UUID id) { return "ctm_" + id.toString().substring(0, 8); }

    /** The org's customer has no running subscription (asked once a subscription is canceled or unknown). */
    private void noneRunningUnder(UUID id) {
        replies.put("GET /subscriptions?customer_id=" + customer(id) + "&status=active,past_due,trialing&per_page=50", "{\"data\":[]}");
    }

    private BillingSync sync(PaymentProvider provider) {
        return new BillingSync(db, transactions, () -> provider, webhooks, meters, Duration.ZERO);
    }

    private PaddlePaymentProvider paddle() {
        var settings = PaddlePaymentProvider.Settings.of("pdl_sdbx_apikey_secret", "pdl_ntfset_secret", "sandbox", PRICES, "https://app.example.com");
        return new PaddlePaymentProvider(settings, (method, path, body) -> {
            sent.add(method + " " + path);
            String reply = replies.get(method + " " + path);
            return reply == null ? new PaddlePaymentProvider.Reply(404, "{\"error\":{\"code\":\"entity_not_found\"}}")
                    : new PaddlePaymentProvider.Reply(200, reply);
        }, new PaddlePaymentProvider.JdbcAccounts(db), Clock.systemUTC());
    }

    private void paddleHas(UUID owner, String status, String price, String updatedAt) {
        String subscription = sub(owner);
        replies.put("GET /subscriptions/" + subscription, """
                {"data":{"id":"%s","status":"%s","customer_id":"ctm_x","updated_at":"%s",
                  "items":[{"price":{"id":"%s"},"quantity":1}],"billing_cycle":{"interval":"year","frequency":1},
                  "current_billing_period":{"starts_at":"2026-12-12T08:00:00Z","ends_at":"2027-12-12T08:00:00Z"},
                  "scheduled_change":null,"custom_data":{"orgId":"%s","planId":"studio","interval":"year"}}}
                """.formatted(subscription, status, updatedAt, price, owner));
    }

    private Map<String, Object> subscription(UUID id) {
        return db.queryForMap("SELECT plan_id, status, provider, current_period_end FROM subscriptions WHERE org_id = ?", id);
    }

    private OffsetDateTime time(String column, String table, UUID id) {
        return db.queryForObject("SELECT " + column + " FROM " + table + " WHERE org_id = ?",
                (row, index) -> row.getObject(1, OffsetDateTime.class), id);
    }

    private Map<String, Object> account(UUID id) {
        return db.queryForMap("SELECT subscription_id, status, interval FROM billing_accounts WHERE org_id = ?", id);
    }

    @Test
    void aMissedPlanChangeIsAppliedOnceThroughTheWebhooksPath() {
        paddleHas(org, "active", "pri_01studioy", "2026-12-12T08:00:00.25Z");

        assertThat(sync(paddle()).run()).containsExactly(Map.entry("applied", 1));

        assertThat(subscription(org)).containsEntry("plan_id", "studio").containsEntry("status", "active").containsEntry("provider", "paddle");
        assertThat(time("current_period_end", "subscriptions", org).toInstant())
                .isEqualTo(OffsetDateTime.parse("2027-12-12T08:00:00Z").toInstant());
        assertThat(account(org)).containsEntry("interval", "year").containsEntry("status", "active");
        assertThat(time("event_at", "billing_accounts", org).toInstant()).isEqualTo(OffsetDateTime.parse("2026-12-12T08:00:00.25Z").toInstant());
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE org_id = ? AND action = 'billing.webhook_applied'", Long.class, org))
                .isEqualTo(1);
        assertThat(meters.counter(BillingSync.METER, "outcome", "applied").count()).isEqualTo(1);

        // The same state again changes and records nothing.
        assertThat(sync(paddle()).run()).containsExactly(Map.entry("unchanged", 1));
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE org_id = ? AND action = 'billing.webhook_applied'", Long.class, org))
                .isEqualTo(1);
    }

    @Test
    void aStateNoNewerThanTheLastEventChangesNothing() {
        noneRunningUnder(org);
        paddleHas(org, "canceled", "pri_01soloy", "2026-12-10T08:00:00Z");
        assertThat(sync(paddle()).run()).containsExactly(Map.entry("unchanged", 1));
        paddleHas(org, "canceled", "pri_01soloy", "2026-12-09T08:00:00Z");
        assertThat(sync(paddle()).run()).containsExactly(Map.entry("unchanged", 1));

        assertThat(subscription(org)).containsEntry("plan_id", "solo").containsEntry("provider", "paddle");
        assertThat(db.queryForObject("SELECT count(*) FROM billing_webhook_events WHERE org_id = ?", Long.class, org)).isZero();
    }

    @Test
    void aMissedCancellationEndsThePlan() {
        paddleHas(org, "canceled", "pri_01soloy", "2026-12-12T08:00:00Z");
        // A canceled subscription has the customer looked at for a newer one; there is none.
        noneRunningUnder(org);

        assertThat(sync(paddle()).run()).containsExactly(Map.entry("applied", 1));

        assertThat(subscription(org)).containsEntry("plan_id", "free").containsEntry("provider", "manual");
        assertThat(account(org)).containsEntry("status", "canceled");
    }

    @Test
    void oneOrgsFailureIsCountedAndTheOthersGoOn() {
        UUID second = anOrg("solo", "active");
        UUID third = anOrg("solo", "active");
        // The first org's subscription is unknown to Paddle (404), the second's price is not in the map, the third's is fine.
        paddleHas(second, "active", "pri_01unknown", "2026-12-12T08:00:00Z");
        paddleHas(third, "active", "pri_01studioy", "2026-12-12T08:00:00Z");

        var counts = sync(paddle()).run();

        assertThat(counts).containsEntry("failed", 2).containsEntry("applied", 1);
        assertThat(subscription(org)).containsEntry("plan_id", "solo");
        assertThat(subscription(second)).containsEntry("plan_id", "solo");
        assertThat(subscription(third)).containsEntry("plan_id", "studio");
        assertThat(meters.counter(BillingSync.METER, "outcome", "failed").count()).isEqualTo(2);
    }

    @Test
    void aCheckoutWhoseWebhooksNeverCameIsFoundUnderTheCustomer() {
        db.update("UPDATE subscriptions SET plan_id = 'free', provider = 'manual', current_period_end = NULL WHERE org_id = ?", org);
        db.update("UPDATE billing_accounts SET subscription_id = NULL, status = NULL, event_at = NULL WHERE org_id = ?", org);
        String customer = customer(org);
        replies.put("GET /subscriptions?customer_id=" + customer + "&status=active,past_due,trialing&per_page=50", """
                {"data":[
                  {"id":"sub_other","status":"active","updated_at":"2026-12-14T08:00:00Z","items":[{"price":{"id":"pri_01studioy"}}],
                   "custom_data":{"orgId":"%s"}},
                  {"id":"sub_01new","status":"active","customer_id":"%s","updated_at":"2026-12-13T08:00:00Z",
                   "items":[{"price":{"id":"pri_01solom"}}],"billing_cycle":{"interval":"month","frequency":1},
                   "current_billing_period":{"starts_at":"2026-12-13T08:00:00Z","ends_at":"2027-01-13T08:00:00Z"},
                   "custom_data":{"orgId":"%s"}}]}
                """.formatted(UUID.randomUUID(), customer, org));

        assertThat(sync(paddle()).run()).containsExactly(Map.entry("applied", 1));

        assertThat(subscription(org)).containsEntry("plan_id", "solo").containsEntry("provider", "paddle");
        assertThat(account(org)).containsEntry("subscription_id", "sub_01new").containsEntry("interval", "month");
    }

    @Test
    void anEndedAccountIsAskedAboutOnlyWhileItIsRecent() {
        db.update("UPDATE billing_accounts SET status = 'canceled', updated_at = now() - interval '40 days' WHERE org_id = ?", org);
        assertThat(sync(paddle()).run()).isEmpty();
        assertThat(sent).isEmpty();
        db.update("UPDATE billing_accounts SET updated_at = now() - interval '2 days' WHERE org_id = ?", org);
        sync(paddle()).run();
        assertThat(sent).first().isEqualTo("GET /subscriptions/" + sub(org));
    }

    @Test
    void theStubIsNotAskedAndNothingRuns() {
        var stub = new StubPaymentProvider("stub-secret", Clock.systemUTC());
        assertThat(stub.syncs()).isFalse();
        assertThat(sync(stub).run()).isEmpty();
        assertThat(sent).isEmpty();
    }

    @Test
    void anotherInstanceRunningItMeansThisOneDoesNot() throws Exception {
        paddleHas(org, "active", "pri_01studioy", "2026-12-12T08:00:00Z");
        var held = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var other = CompletableFuture.runAsync(() -> new TransactionTemplate(transactions).executeWithoutResult(status -> {
            db.queryForObject("SELECT pg_try_advisory_xact_lock(hashtextextended('billing-sync', 0))", Boolean.class);
            held.countDown();
            try {
                release.await(10, TimeUnit.SECONDS);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        }));
        try {
            assertThat(held.await(10, TimeUnit.SECONDS)).isTrue();
            assertThat(sync(paddle()).run()).isEmpty();
            assertThat(sent).isEmpty();
        } finally {
            release.countDown();
            other.get(10, TimeUnit.SECONDS);
        }
        assertThat(sync(paddle()).run()).containsExactly(Map.entry("applied", 1));
    }
}
