package com.boqlet.api.billing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.realtime.Notifications;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Trials and passes (review D-16): a subscription with `ends_at` drops to its `fallback_plan_id` when
 * that time has passed, and the org's owners and admins are told 7 days and 1 day before and when it
 * ends. Times are the database's (UTC), so the suites' test clock moves them. The job runs hourly
 * (`BOQLET_BILLING_POLL_MS`) and is idempotent: a notice is sent once per end date, an ended
 * subscription has no end date left.
 */
@Service
public class SubscriptionTerms {
    private static final Logger LOG = LoggerFactory.getLogger(SubscriptionTerms.class);
    private final JdbcTemplate database;
    private final TransactionTemplate transactions;
    private final Notifications notifications;
    private final AuditWriter audit;
    private final StoredJson json;
    private final PlanRequests requests;
    private final ObjectProvider<PlanChangeListener> listeners;

    SubscriptionTerms(JdbcTemplate database, TransactionTemplate transactions, Notifications notifications, AuditWriter audit,
                      StoredJson json, PlanRequests requests, ObjectProvider<PlanChangeListener> listeners) {
        this.database = database;
        this.transactions = transactions;
        this.notifications = notifications;
        this.audit = audit;
        this.json = json;
        this.requests = requests;
        this.listeners = listeners;
    }

    /** Something to do after an org's plan changed (review D-17's downgrade), in the same transaction. */
    public interface PlanChangeListener {
        void planChanged(UUID org, String from, String to);
    }

    /**
     * A new org on `plan` starts on that plan's trial when it has one (`trialPlanId`, `trialDays`): it is on
     * the trial plan, `trialing`, until the end, then drops back to `plan`.
     */
    @Transactional
    public void startTrial(UUID org, String plan) {
        database.update("""
                UPDATE subscriptions s SET plan_id = p.trial_plan_id, status = 'trialing',
                    trial_ends_at = now() + p.trial_days * interval '1 day', ends_at = now() + p.trial_days * interval '1 day',
                    fallback_plan_id = p.id, updated_at = now()
                FROM plans p WHERE s.org_id = ? AND p.id = ? AND p.trial_plan_id IS NOT NULL
                """, org, plan);
    }

    @Scheduled(fixedDelayString = "${BOQLET_BILLING_POLL_MS:3600000}", initialDelay = 60000)
    void poll() {
        try {
            run();
        } catch (RuntimeException failure) {
            LOG.warn("Ending trials and passes failed ({})", failure.getClass().getSimpleName(), failure);
        }
    }

    /** One pass of the job: notices first, then the ends. Public for the suites' `/_test/billing/terms`. */
    public void run() {
        for (String notice : List.of("7d", "1d")) {
            int days = notice.equals("7d") ? 7 : 1;
            for (UUID org : database.queryForList("""
                    SELECT s.org_id FROM subscriptions s JOIN orgs o ON o.id = s.org_id AND o.status = 'active'
                    WHERE s.ends_at > now() AND s.ends_at <= now() + ? * interval '1 day'
                      AND NOT EXISTS (SELECT 1 FROM subscription_notices n WHERE n.org_id = s.org_id AND n.ends_at = s.ends_at AND n.notice = ?)
                    ORDER BY s.org_id
                    """, UUID.class, days, notice)) {
                transactions.executeWithoutResult(status -> notice(org, notice));
            }
        }
        for (UUID org : database.queryForList("SELECT org_id FROM subscriptions WHERE ends_at <= now() ORDER BY org_id", UUID.class)) {
            transactions.executeWithoutResult(status -> end(org));
        }
        for (UUID org : database.queryForList(RENEWED + " ORDER BY s.org_id", UUID.class)) {
            transactions.executeWithoutResult(status -> renew(org));
        }
    }

    /**
     * Review D-18: orgs with newer terms of their plan due at renewal whose billing period ended since the version was
     * published. Without a period end (manual billing) the org keeps its version until it has one.
     */
    private static final String RENEWED = """
            SELECT s.org_id FROM subscriptions s JOIN plan_versions v ON v.plan_id = s.plan_id AND v.version = s.next_plan_version
            WHERE s.current_period_end <= now() AND s.current_period_end >= v.created_at
            """;

    private void renew(UUID org) {
        if (locked(org) == null || database.queryForList(RENEWED + " AND s.org_id = ?", UUID.class, org).isEmpty()) return;
        nextVersion(org, "renewal");
    }

    /**
     * Review D-18: moves the org to the plan version it was to get at renewal (the job, or a billing webhook that
     * starts a new period), audited `org.plan_version_changed`; its projects follow the new limits (review D-17).
     */
    public void nextVersion(UUID org, String kind) {
        var versions = database.queryForMap("SELECT plan_id, plan_version, next_plan_version FROM subscriptions WHERE org_id = ?", org);
        if (versions.get("next_plan_version") == null) return;
        database.update("""
                UPDATE subscriptions SET plan_version = next_plan_version, next_plan_version = NULL, updated_at = now() WHERE org_id = ?
                """, org);
        String plan = (String) versions.get("plan_id");
        var data = new LinkedHashMap<String, Object>();
        data.put("planId", plan);
        data.put("from", versions.get("plan_version"));
        data.put("to", versions.get("next_plan_version"));
        data.put("kind", kind);
        audit.record(new RequestContext(null, null, org, null), AuditWriter.ActorKind.SYSTEM, null, "org.plan_version_changed", "org", org,
                json.object(data));
        listeners.orderedStream().forEach(listener -> listener.planChanged(org, plan, plan));
    }

    private void notice(UUID org, String notice) {
        var subscription = locked(org);
        if (subscription == null || subscription.endsAt() == null) return;
        if (database.update("""
                INSERT INTO subscription_notices (org_id, ends_at, notice) VALUES (?, ?, ?) ON CONFLICT DO NOTHING
                """, org, subscription.endsAt(), notice) == 0) return;
        // The 7-day notice is skipped when the 1-day one is due too (a short trial): one notice, the nearer one.
        if (notice.equals("7d") && Boolean.TRUE.equals(database.queryForObject(
                "SELECT ? <= now() + interval '1 day'", Boolean.class, subscription.endsAt()))) return;
        long days = Math.max(1, database.queryForObject(
                "SELECT ceil(extract(epoch FROM (? - now())) / 86400)::bigint", Long.class, subscription.endsAt()));
        tell(org, "plan.ending", subscription, Map.of("days", days, "endsAt", subscription.endsAt().toString()));
    }

    private void end(UUID org) {
        var subscription = locked(org);
        if (subscription == null || subscription.endsAt() == null
                || !Boolean.TRUE.equals(database.queryForObject("SELECT ? <= now()", Boolean.class, subscription.endsAt()))) return;
        database.update("""
                UPDATE subscriptions SET plan_id = fallback_plan_id, status = 'active', trial_ends_at = NULL, ends_at = NULL,
                    fallback_plan_id = NULL, provider = 'manual', updated_at = now()
                WHERE org_id = ?
                """, org);
        var data = new LinkedHashMap<String, Object>();
        data.put("from", subscription.plan());
        data.put("to", subscription.fallback());
        data.put("kind", subscription.trial() ? "trial" : "pass");
        data.put("endsAt", subscription.endsAt().toString());
        audit.record(new RequestContext(null, null, org, null), AuditWriter.ActorKind.SYSTEM, null, "org.plan_ended", "org", org,
                json.object(data));
        requests.handle(org);
        listeners.orderedStream().forEach(listener -> listener.planChanged(org, subscription.plan(), subscription.fallback()));
        tell(org, "plan.ended", subscription, Map.of());
    }

    private void tell(UUID org, String kind, Subscription subscription, Map<String, Object> extra) {
        String slug = database.queryForObject("SELECT slug FROM orgs WHERE id = ?", String.class, org);
        var params = new LinkedHashMap<String, Object>(extra);
        params.put("plan", planName(subscription.plan()));
        params.put("fallback", planName(subscription.fallback()));
        params.put("kind", subscription.trial() ? "trial" : "pass");
        for (UUID user : database.queryForList("""
                SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
                WHERE m.org_id = ? AND m.role IN ('owner','admin') ORDER BY m.user_id
                """, UUID.class, org)) {
            notifications.send(user, org, null, kind, "limits", params, "/" + slug + "/settings/billing", "org", org);
        }
    }

    private String planName(String plan) {
        return database.queryForObject("SELECT name FROM plans WHERE id = ?", String.class, plan);
    }

    private Subscription locked(UUID org) {
        return database.query("""
                SELECT plan_id, fallback_plan_id, ends_at, status = 'trialing' AS trial FROM subscriptions WHERE org_id = ? FOR UPDATE
                """, (row, index) -> new Subscription(row.getString(1), row.getString(2), row.getObject(3, OffsetDateTime.class),
                        row.getBoolean(4)), org).stream().findFirst().orElse(null);
    }

    private record Subscription(String plan, String fallback, OffsetDateTime endsAt, boolean trial) {}
}
