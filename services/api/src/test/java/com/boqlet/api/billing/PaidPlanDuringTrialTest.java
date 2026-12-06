package com.boqlet.api.billing;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.OffsetDateTime;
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
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-011: a plan paid through the provider (a billing webhook, review D-15) replaces a running trial or pass
 * (review D-16). The webhook left the subscription's end and fallback plan in place, so the hourly job
 * ({@link SubscriptionTerms#run()}) later dropped the paying org to the fallback plan and told it that its plan ended.
 */
@SpringBootTest(properties = {"boqlet.auth.invitation-secret=paid-plan-during-trial-test-secret-2026"})
@Testcontainers
@DirtiesContext
class PaidPlanDuringTrialTest {
    @Container static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired JdbcTemplate db;
    @Autowired BillingWebhooks webhooks;
    @Autowired SubscriptionTerms terms;

    private UUID org;

    @BeforeEach
    void anOrg() {
        org = UUID.randomUUID();
        db.update("INSERT INTO orgs (id, name, slug) VALUES (?, 'Paying Firm', ?)", org, "paying-" + org.toString().substring(0, 8));
        db.update("INSERT INTO subscriptions (org_id, plan_id) VALUES (?, 'free')", org);
    }

    @Test
    void aPlanPaidDuringAPassIsNotDroppedToTheFallbackWhenThePassWouldHaveEnded() {
        db.update("""
                UPDATE subscriptions SET plan_id = 'team', ends_at = now() + interval '10 days', fallback_plan_id = 'free' WHERE org_id = ?
                """, org);

        assertThat(event("subscription.activated", "professional")).isTrue();

        assertThat(subscription()).containsEntry("plan_id", "professional").containsEntry("status", "active").containsEntry("provider", "stub")
                .containsEntry("ends_at", null).containsEntry("fallback_plan_id", null).containsEntry("trial_ends_at", null);
        afterTheEndItHad();
        assertThat(subscription()).containsEntry("plan_id", "professional").containsEntry("provider", "stub");
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE org_id = ? AND action = 'org.plan_ended'", Long.class, org)).isZero();
    }

    @Test
    void aPlanPaidDuringATrialEndsTheTrial() {
        db.update("""
                UPDATE subscriptions SET plan_id = 'team', status = 'trialing', trial_ends_at = now() + interval '5 days',
                    ends_at = now() + interval '5 days', fallback_plan_id = 'free' WHERE org_id = ?
                """, org);

        assertThat(event("subscription.changed", "team")).isTrue();

        assertThat(subscription()).containsEntry("plan_id", "team").containsEntry("status", "active")
                .containsEntry("ends_at", null).containsEntry("fallback_plan_id", null).containsEntry("trial_ends_at", null);
        afterTheEndItHad();
        assertThat(subscription()).containsEntry("plan_id", "team").containsEntry("provider", "stub");
    }

    /** A cancelled subscription is the default plan at once; a pass's end left behind would end it a second time. */
    @Test
    void aCancelledSubscriptionKeepsNoEndEither() {
        db.update("""
                UPDATE subscriptions SET plan_id = 'team', ends_at = now() + interval '10 days', fallback_plan_id = 'professional' WHERE org_id = ?
                """, org);

        assertThat(event("subscription.cancelled", null)).isTrue();

        assertThat(subscription()).containsEntry("plan_id", "free").containsEntry("provider", "manual")
                .containsEntry("ends_at", null).containsEntry("fallback_plan_id", null).containsEntry("trial_ends_at", null);
        afterTheEndItHad();
        assertThat(subscription()).containsEntry("plan_id", "free");
    }

    /** A payment that is late changes nothing about a pass: the org is not paying yet. */
    @Test
    void aPastDueEventLeavesAPassAsItIs() {
        db.update("""
                UPDATE subscriptions SET plan_id = 'team', ends_at = now() + interval '10 days', fallback_plan_id = 'free' WHERE org_id = ?
                """, org);

        assertThat(event("subscription.past_due", null)).isTrue();

        assertThat(subscription()).containsEntry("plan_id", "team").containsEntry("fallback_plan_id", "free");
        assertThat(subscription().get("ends_at")).isNotNull();
    }

    private boolean event(String type, String plan) {
        return webhooks.apply("stub", new PaymentProvider.BillingEvent("evt_" + UUID.randomUUID(), type, org, plan,
                plan == null ? null : OffsetDateTime.now(java.time.ZoneOffset.UTC).plusDays(30)));
    }

    /** The hourly job once the end the subscription had (if it still has one) is in the past. */
    private void afterTheEndItHad() {
        db.update("UPDATE subscriptions SET ends_at = now() - interval '1 minute' WHERE org_id = ? AND ends_at IS NOT NULL", org);
        terms.run();
    }

    private Map<String, Object> subscription() {
        return db.queryForMap("""
                SELECT plan_id, status, provider, ends_at, fallback_plan_id, trial_ends_at FROM subscriptions WHERE org_id = ?
                """, org);
    }
}
