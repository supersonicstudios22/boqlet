package com.boqlet.api.billing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

import com.boqlet.api.db.Lenient;
import java.time.OffsetDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * V65's plan tiers as a fresh database has them (without the test-only Flyway callback that takes the trial off Free
 * for the other suites, `src/test/resources/db/migration/afterMigrate__*.sql`), the 30-day reverse trial end to end,
 * and the Paddle adapter's events through the core: a pass bought, a late or foreign event changing nothing.
 */
@SpringBootTest(properties = {"boqlet.auth.invitation-secret=plan-tiers-test-secret-2026-12", "spring.flyway.skip-default-callbacks=true"})
@Testcontainers
@DirtiesContext
class PlanTiersTest {
    @Container static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired JdbcTemplate db;
    @Autowired EntitlementService entitlements;
    @Autowired SubscriptionTerms terms;
    @Autowired BillingWebhooks webhooks;

    private UUID org;

    @BeforeEach
    void anOrgAsOrgsCreateMakesIt() {
        org = UUID.randomUUID();
        db.update("INSERT INTO orgs (id, name, slug) VALUES (?, 'Tier Firm', ?)", org, "tier-" + org.toString().substring(0, 8));
        db.update("INSERT INTO subscriptions (org_id, plan_id) VALUES (?, ?)", org, entitlements.defaultPlan());
    }

    private Map<String, Object> plan(String id) {
        return db.queryForMap("""
                SELECT public, default_plan, position, price_amount, price_period, annual_price_amount, recommended, kind, pass_days,
                       trial_plan_id, trial_days, entitlements::text AS entitlements FROM plans WHERE id = ?
                """, id);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> limits(String id) {
        return Lenient.mapper().readValue((String) plan(id).get("entitlements"), Map.class);
    }

    @Test
    void thePlansOfTheTiersWithTheirLimitsPricesAndKinds() {
        assertThat(entitlements.plans()).extracting(p -> p.getId())
                .containsExactly("free", "solo", "studio", "team", "project-pass", "enterprise");
        assertThat(limits("free")).isEqualTo(Map.ofEntries(Map.entry("seats", 1), Map.entry("ownedOrgsPerUser", 1),
                Map.entry("activeProjects", 1), Map.entry("maxModelVersionMb", 50), Map.entry("maxModelsPerBoq", 2),
                Map.entry("processingMinutesPerMonth", 60), Map.entry("libraryOrgPresets", 1), Map.entry("auditLogRetentionDays", 30),
                Map.entry("shareLinks", true), Map.entry("approvalWorkflow", false), Map.entry("exportWatermark", true)));
        assertThat(limits("solo")).containsEntry("seats", 1).containsEntry("activeProjects", 5).containsEntry("maxModelVersionMb", 200)
                .containsEntry("maxModelsPerBoq", 3).containsEntry("processingMinutesPerMonth", 500).containsEntry("libraryOrgPresets", 3)
                .containsEntry("auditLogRetentionDays", 90).containsEntry("approvalWorkflow", false).containsEntry("exportWatermark", false)
                .containsEntry("viewerSeatsFree", true).containsEntry("ownedOrgsPerUser", 1).doesNotContainKey("approverSeatsFree");
        assertThat(limits("studio")).containsEntry("seats", 3).containsEntry("activeProjects", 10).containsEntry("maxModelVersionMb", 300)
                .containsEntry("maxModelsPerBoq", 6).containsEntry("processingMinutesPerMonth", 2000).doesNotContainKey("libraryOrgPresets")
                .containsEntry("auditLogRetentionDays", 365).containsEntry("approvalWorkflow", true).containsEntry("exportWatermark", false)
                .containsEntry("viewerSeatsFree", true).containsEntry("approverSeatsFree", true);
        assertThat(limits("team")).containsEntry("seats", 10).containsEntry("activeProjects", 40).containsEntry("maxModelVersionMb", 500)
                .containsEntry("maxModelsPerBoq", 12).containsEntry("processingMinutesPerMonth", 8000).doesNotContainKey("libraryOrgPresets")
                .containsEntry("auditLogRetentionDays", 730).containsEntry("ownedOrgsPerUser", 2).containsEntry("approverSeatsFree", true);
        assertThat(limits("project-pass")).containsEntry("seats", 2).containsEntry("activeProjects", 1).containsEntry("maxModelVersionMb", 300)
                .containsEntry("maxModelsPerBoq", 6).containsEntry("processingMinutesPerMonth", 1000).containsEntry("libraryOrgPresets", 1)
                .containsEntry("auditLogRetentionDays", 90).containsEntry("approvalWorkflow", true).containsEntry("exportWatermark", false);
        assertThat(limits("enterprise")).doesNotContainKeys("seats", "activeProjects", "processingMinutesPerMonth")
                .containsEntry("approvalWorkflow", true).containsEntry("shareLinks", true);

        assertThat(plan("free")).containsEntry("default_plan", true).containsEntry("trial_plan_id", "studio").containsEntry("trial_days", 30)
                .containsEntry("price_amount", null).containsEntry("kind", "subscription");
        assertThat(plan("solo")).containsEntry("price_period", "month").containsEntry("kind", "subscription").containsEntry("recommended", false);
        assertThat(((java.math.BigDecimal) plan("solo").get("price_amount")).intValue()).isEqualTo(79);
        assertThat(((java.math.BigDecimal) plan("solo").get("annual_price_amount")).intValue()).isEqualTo(790);
        assertThat(((java.math.BigDecimal) plan("studio").get("annual_price_amount")).intValue()).isEqualTo(1990);
        assertThat(((java.math.BigDecimal) plan("team").get("price_amount")).intValue()).isEqualTo(499);
        assertThat(plan("studio")).containsEntry("recommended", true);
        assertThat(plan("project-pass")).containsEntry("kind", "pass").containsEntry("pass_days", 60).containsEntry("price_period", "month")
                .containsEntry("annual_price_amount", null);
        assertThat(plan("enterprise")).containsEntry("kind", "contact").containsEntry("price_amount", null).containsEntry("public", true);
        // Professional is retired: hidden, kept.
        assertThat(plan("professional")).containsEntry("public", false).containsEntry("default_plan", false);

        // The catalogue carries the new fields (GET /plans).
        var studio = entitlements.plans().stream().filter(p -> p.getId().equals("studio")).findFirst().orElseThrow();
        assertThat(studio.getRecommended()).isTrue();
        assertThat(studio.getAnnualPrice().getPeriod().getValue()).isEqualTo("year");
        assertThat(studio.getPrice().getPeriod().getValue()).isEqualTo("month");
        var pass = entitlements.plans().stream().filter(p -> p.getId().equals("project-pass")).findFirst().orElseThrow();
        assertThat(pass.getKind().getValue()).isEqualTo("pass");
        assertThat(pass.getPassDays()).isEqualTo(60);
        assertThat(pass.getPrice().getPeriod().getValue()).isEqualTo("once");
        // Every plan's current terms are mirrored into its version row (V39's trigger, with the annual price).
        assertThat(db.queryForObject("""
                SELECT count(*) FROM plans p JOIN plan_versions v ON v.plan_id = p.id AND v.version = p.version
                WHERE v.entitlements = p.entitlements AND v.annual_price_amount IS NOT DISTINCT FROM p.annual_price_amount
                """, Long.class)).isEqualTo(db.queryForObject("SELECT count(*) FROM plans", Long.class));
    }

    @Test
    void aNewOrgTriesStudioFor30DaysIsRemindedAndDropsToFreeWithFreesLimits() {
        terms.startTrial(org, entitlements.defaultPlan());     // as Orgs.create does
        var started = db.queryForMap("SELECT plan_id, status, ends_at, trial_ends_at, fallback_plan_id FROM subscriptions WHERE org_id = ?", org);
        assertThat(started).containsEntry("plan_id", "studio").containsEntry("status", "trialing").containsEntry("fallback_plan_id", "free");
        var ends = ((java.sql.Timestamp) started.get("ends_at")).toInstant();
        assertThat(ends).isCloseTo(java.time.Instant.now().plus(30, ChronoUnit.DAYS), within(5, ChronoUnit.MINUTES));
        assertThat(entitlements.snapshot(org).getLimits().getSeats()).isEqualTo(3);

        db.update("UPDATE subscriptions SET ends_at = now() + interval '6 days', trial_ends_at = now() + interval '6 days' WHERE org_id = ?", org);
        terms.run();
        db.update("UPDATE subscriptions SET ends_at = now() + interval '12 hours', trial_ends_at = now() + interval '12 hours' WHERE org_id = ?", org);
        terms.run();
        assertThat(db.queryForList("SELECT notice FROM subscription_notices WHERE org_id = ? ORDER BY sent_at, notice", String.class, org))
                .contains("7d", "1d");

        db.update("UPDATE subscriptions SET ends_at = now() - interval '1 minute', trial_ends_at = now() - interval '1 minute' WHERE org_id = ?", org);
        terms.run();
        assertThat(db.queryForMap("SELECT plan_id, status, ends_at, fallback_plan_id, provider FROM subscriptions WHERE org_id = ?", org))
                .containsEntry("plan_id", "free").containsEntry("status", "active").containsEntry("ends_at", null)
                .containsEntry("fallback_plan_id", null).containsEntry("provider", "manual");
        var limits = entitlements.snapshot(org).getLimits();
        assertThat(limits.getSeats()).isEqualTo(1);
        assertThat(limits.getActiveProjects()).isEqualTo(1);
        assertThat(limits.getExportWatermark()).isTrue();
        assertThat(limits.getApprovalWorkflow()).isFalse();
    }

    private static PaymentProvider.Account account(String subscription, String status, String at) {
        return new PaymentProvider.Account("ctm_tier", subscription, status, "year", at == null ? null : OffsetDateTime.parse(at));
    }

    private boolean paddle(String id, String type, String plan, PaymentProvider.Account account) {
        // Event ids are unique per provider (the webhook dedup); this test's orgs share the database, so each gets its own.
        return webhooks.apply("paddle", new PaymentProvider.BillingEvent(org + ":" + id, type, org, plan,
                type.startsWith("subscription.") && plan != null ? OffsetDateTime.now(java.time.ZoneOffset.UTC).plusYears(1) : null, account));
    }

    private Map<String, Object> subscription() {
        return db.queryForMap("SELECT plan_id, status, provider, ends_at, trial_ends_at, fallback_plan_id FROM subscriptions WHERE org_id = ?", org);
    }

    @Test
    void buyingDuringTheTrialEndsItAndKeepsThePaddleReferences() {
        terms.startTrial(org, entitlements.defaultPlan());
        assertThat(paddle("evt_1", "subscription.activated", "solo", account("sub_1", "active", "2026-12-15T10:00:00Z"))).isTrue();
        assertThat(subscription()).containsEntry("plan_id", "solo").containsEntry("status", "active").containsEntry("provider", "paddle")
                .containsEntry("ends_at", null).containsEntry("trial_ends_at", null).containsEntry("fallback_plan_id", null);
        assertThat(db.queryForMap("SELECT customer_id, subscription_id, status, interval FROM billing_accounts WHERE org_id = ?", org))
                .containsEntry("customer_id", "ctm_tier").containsEntry("subscription_id", "sub_1").containsEntry("status", "active")
                .containsEntry("interval", "year");
        assertThat(entitlements.subscription(org).getInterval().getValue()).isEqualTo("year");
    }

    @Test
    void aLateOrForeignLapseChangesNothing() {
        paddle("evt_1", "subscription.activated", "studio", account("sub_1", "active", "2026-12-15T10:00:00Z"));
        // Delivered late: Paddle says it happened before the one applied.
        assertThat(paddle("evt_0", "subscription.changed", "solo", account("sub_1", "active", "2026-12-15T09:00:00Z"))).isTrue();
        assertThat(subscription()).containsEntry("plan_id", "studio");
        // Another (older) subscription of the org ends: not the one it pays with.
        assertThat(paddle("evt_2", "subscription.cancelled", null, account("sub_other", "canceled", "2026-12-15T11:00:00Z"))).isTrue();
        assertThat(subscription()).containsEntry("plan_id", "studio");
        // The platform admin moved the org to manual billing: the cancellation that follows leaves its plan.
        db.update("UPDATE subscriptions SET plan_id = 'team', provider = 'manual' WHERE org_id = ?", org);
        assertThat(paddle("evt_3", "subscription.cancelled", null, account("sub_1", "canceled", "2026-12-15T12:00:00Z"))).isTrue();
        assertThat(subscription()).containsEntry("plan_id", "team");
        // While Paddle set the plan, its own cancellation drops the org to the default plan.
        db.update("UPDATE subscriptions SET plan_id = 'studio', provider = 'paddle' WHERE org_id = ?", org);
        assertThat(paddle("evt_4", "subscription.cancelled", null, account("sub_1", "canceled", "2026-12-15T13:00:00Z"))).isTrue();
        assertThat(subscription()).containsEntry("plan_id", "free");
    }

    @Test
    void aPassBoughtRunsSixtyDaysOnceAndAnotherExtendsIt() {
        assertThat(paddle("pass:txn_1", PaymentProvider.BillingEvent.PASS_PURCHASED, "project-pass", account(null, null, null))).isTrue();
        var first = subscription();
        assertThat(first).containsEntry("plan_id", "project-pass").containsEntry("status", "active").containsEntry("provider", "paddle")
                .containsEntry("fallback_plan_id", "free");
        var end = ((java.sql.Timestamp) first.get("ends_at")).toInstant();
        assertThat(end).isCloseTo(java.time.Instant.now().plus(60, ChronoUnit.DAYS), within(5, ChronoUnit.MINUTES));
        // The same transaction again changes nothing.
        assertThat(paddle("pass:txn_1", PaymentProvider.BillingEvent.PASS_PURCHASED, "project-pass", account(null, null, null))).isTrue();
        assertThat(((java.sql.Timestamp) subscription().get("ends_at")).toInstant()).isEqualTo(end);
        // A second pass adds its 60 days to the running one.
        paddle("pass:txn_2", PaymentProvider.BillingEvent.PASS_PURCHASED, "project-pass", account(null, null, null));
        assertThat(((java.sql.Timestamp) subscription().get("ends_at")).toInstant()).isCloseTo(end.plus(60, ChronoUnit.DAYS), within(1, ChronoUnit.MINUTES));
        assertThat(subscription()).containsEntry("fallback_plan_id", "free");
        // A plan that isn't a pass can't be bought as one.
        assertThat(paddle("pass:txn_3", PaymentProvider.BillingEvent.PASS_PURCHASED, "studio", account(null, null, null))).isFalse();
    }

    @Test
    void aPassBoughtDuringTheTrialEndsTheTrialAndDropsToFreeAfter() {
        terms.startTrial(org, entitlements.defaultPlan());
        paddle("pass:txn_t", PaymentProvider.BillingEvent.PASS_PURCHASED, "project-pass", account(null, null, null));
        assertThat(subscription()).containsEntry("plan_id", "project-pass").containsEntry("status", "active")
                .containsEntry("trial_ends_at", null).containsEntry("fallback_plan_id", "free");
        db.update("UPDATE subscriptions SET ends_at = now() - interval '1 minute' WHERE org_id = ?", org);
        terms.run();
        assertThat(subscription()).containsEntry("plan_id", "free").containsEntry("ends_at", null);
    }
}
