package com.boqlet.api.billing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.RequestContext;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * Applies a payment provider's subscription events (review D-15) and audits the ones refused, which
 * the admin health page counts (`billingWebhookFailures`, FM-76). An event id is applied once.
 */
@Service
class BillingWebhooks {
    static final String REJECTED = "billing.webhook_rejected";
    static final String IGNORED = "billing.webhook_ignored";
    private final JdbcTemplate database;
    private final AuditWriter audit;
    private final StoredJson json;
    private final EntitlementService entitlements;
    private final PlanRequests requests;
    private final ObjectProvider<SubscriptionTerms.PlanChangeListener> listeners;
    private final SubscriptionTerms terms;

    BillingWebhooks(JdbcTemplate database, AuditWriter audit, StoredJson json, EntitlementService entitlements, PlanRequests requests,
                    ObjectProvider<SubscriptionTerms.PlanChangeListener> listeners, SubscriptionTerms terms) {
        this.listeners = listeners;
        this.terms = terms;
        this.database = database;
        this.audit = audit;
        this.json = json;
        this.entitlements = entitlements;
        this.requests = requests;
    }

    /** What applying an event did: changed the org's subscription, changed nothing (seen before, stale), or refused it. */
    enum Outcome { APPLIED, UNCHANGED, REFUSED }

    /** Applies the event; false when its org or plan doesn't exist (the caller refuses it). */
    @Transactional
    boolean apply(String provider, PaymentProvider.BillingEvent event) {
        return outcome(provider, event) != Outcome.REFUSED;
    }

    /**
     * Applies the provider's current state of a subscription read back by the reconciliation ({@link BillingSync}) through
     * the webhook's own path, but only when the provider changed it after the last event applied for the org: the same
     * state, or an older one, changes nothing and records nothing.
     */
    @Transactional
    Outcome sync(String provider, PaymentProvider.BillingEvent event) {
        var account = event.account();
        if (event.org() == null || account == null || account.eventAt() == null) return Outcome.REFUSED;
        // Locks in apply's order: the subscription, then the account.
        if (database.queryForList("SELECT org_id FROM subscriptions WHERE org_id = ? FOR UPDATE", UUID.class, event.org()).isEmpty()) {
            return Outcome.REFUSED;
        }
        var stored = database.query("SELECT event_at FROM billing_accounts WHERE org_id = ? AND provider = ? FOR UPDATE",
                (row, index) -> Optional.ofNullable(row.getObject(1, OffsetDateTime.class)), event.org(), provider);
        if (!stored.isEmpty() && stored.getFirst().isPresent() && !account.eventAt().isAfter(stored.getFirst().get())) {
            return Outcome.UNCHANGED;
        }
        return outcome(provider, event);
    }

    private Outcome outcome(String provider, PaymentProvider.BillingEvent event) {
        var current = database.query("SELECT plan_id, status, provider FROM subscriptions WHERE org_id = ? FOR UPDATE",
                (row, index) -> Map.of("plan", row.getString(1), "status", row.getString(2), "provider", row.getString(3)), event.org());
        // Review D-18: a new billing period of the same plan is the renewal that brings newer terms due at renewal.
        boolean renewal = !current.isEmpty() && event.currentPeriodEnd() != null && current.getFirst().get("plan").equals(event.planId())
                && Boolean.TRUE.equals(database.queryForObject("""
                        SELECT next_plan_version IS NOT NULL AND current_period_end IS NOT NULL AND current_period_end < ?
                        FROM subscriptions WHERE org_id = ?
                        """, Boolean.class, event.currentPeriodEnd(), event.org()));
        if (current.isEmpty()) return Outcome.REFUSED;
        if (event.planId() != null && database.queryForObject("SELECT count(*) FROM plans WHERE id = ?", Long.class, event.planId()) == 0) {
            return Outcome.REFUSED;
        }
        boolean pass = event.type().equals(PaymentProvider.BillingEvent.PASS_PURCHASED);
        Integer passDays = pass ? database.query("SELECT pass_days FROM plans WHERE id = ? AND kind = 'pass'",
                (row, index) -> row.getInt(1), event.planId()).stream().findFirst().orElse(null) : null;
        if (pass && passDays == null) return Outcome.REFUSED;
        if (database.update("""
                INSERT INTO billing_webhook_events (provider, event_id, org_id, type) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING
                """, provider, event.id(), event.org(), event.type()) == 0) return Outcome.UNCHANGED;
        if (event.account() != null && !pass && !current(provider, event, current.getFirst().get("provider"))) return Outcome.UNCHANGED;
        switch (event.type()) {
            // QA BUG-011: a paid plan replaces a running trial or pass (review D-16). Its end and fallback go with it,
            // or the hourly job (`SubscriptionTerms`) drops the paying org to the fallback plan at that date.
            case "subscription.activated", "subscription.changed" -> database.update("""
                    UPDATE subscriptions SET plan_id = ?, status = 'active', provider = ?, current_period_end = ?,
                        trial_ends_at = NULL, ends_at = NULL, fallback_plan_id = NULL, updated_at = now()
                    WHERE org_id = ?
                    """, event.planId(), provider, event.currentPeriodEnd(), event.org());
            case "subscription.past_due" -> database.update(
                    "UPDATE subscriptions SET status = 'past_due', provider = ?, updated_at = now() WHERE org_id = ?", provider, event.org());
            case "subscription.cancelled" -> database.update("""
                    UPDATE subscriptions SET plan_id = ?, status = 'active', provider = 'manual', current_period_end = NULL,
                        trial_ends_at = NULL, ends_at = NULL, fallback_plan_id = NULL, updated_at = now()
                    WHERE org_id = ?
                    """, entitlements.defaultPlan(), event.org());
            // Review D-16: a pass bought runs for its days from now (a pass of the same plan still running is extended) and
            // then drops the org back to the plan it was on, or to where its trial or earlier pass would have dropped it.
            case PaymentProvider.BillingEvent.PASS_PURCHASED -> database.update("""
                    UPDATE subscriptions SET plan_id = ?, status = 'active', provider = ?, trial_ends_at = NULL,
                        fallback_plan_id = CASE WHEN ends_at IS NOT NULL THEN fallback_plan_id WHEN plan_id = ? THEN ? ELSE plan_id END,
                        ends_at = CASE WHEN ends_at IS NOT NULL AND plan_id = ? THEN greatest(ends_at, now()) ELSE now() END
                            + ? * interval '24 hours',
                        updated_at = now()
                    WHERE org_id = ?
                    """, event.planId(), provider, event.planId(), entitlements.defaultPlan(), event.planId(), passDays, event.org());
            default -> throw new IllegalStateException(event.type());
        }
        if (event.account() != null) remember(provider, event);
        String after = database.queryForObject("SELECT plan_id FROM subscriptions WHERE org_id = ?", String.class, event.org());
        if (renewal && !event.type().equals("subscription.past_due")) terms.nextVersion(event.org(), "renewal");
        if (!event.type().equals("subscription.past_due")) {
            requests.handle(event.org());
            // Review D-17: the org's projects follow its plan (a downgrade makes the excess read-only, an upgrade restores it).
            listeners.orderedStream().forEach(listener -> listener.planChanged(event.org(), current.getFirst().get("plan"), after));
        }
        var data = new LinkedHashMap<String, Object>();
        data.put("provider", provider);
        data.put("eventId", event.id());
        data.put("type", event.type());
        data.put("from", current.getFirst());
        data.put("planId", after);
        audit.record(new RequestContext(null, null, event.org(), null), AuditWriter.ActorKind.SYSTEM, null,
                "billing.webhook_applied", "org", event.org(), json.object(data));
        return Outcome.APPLIED;
    }

    /**
     * Whether a subscription event the provider reported with its references still describes the org's subscription:
     * not when the provider says it happened before the last one applied (delivered late), and a lapse (past due,
     * cancelled) only for the subscription the org pays with now and while the provider set the plan (the platform
     * admin may have moved the org to manual billing). An event that doesn't is recorded and changes nothing.
     */
    private boolean current(String provider, PaymentProvider.BillingEvent event, String setBy) {
        var stored = database.query("""
                SELECT subscription_id, event_at FROM billing_accounts WHERE org_id = ? AND provider = ? FOR UPDATE
                """, (row, index) -> new Stored(row.getString(1), row.getObject(2, OffsetDateTime.class)), event.org(), provider)
                .stream().findFirst().orElse(null);
        var account = event.account();
        boolean same = stored == null || stored.subscription() == null || stored.subscription().equals(account.subscriptionId());
        if (same && stored != null && stored.eventAt() != null && account.eventAt() != null
                && account.eventAt().isBefore(stored.eventAt())) return false;
        boolean lapse = event.type().equals("subscription.past_due") || event.type().equals("subscription.cancelled");
        return !lapse || (same && provider.equals(setBy));
    }

    private record Stored(String subscription, OffsetDateTime eventAt) {}

    /** Keeps the provider's references for the org (`billing_accounts`): a value the event doesn't carry stays. */
    private void remember(String provider, PaymentProvider.BillingEvent event) {
        var account = event.account();
        database.update("""
                INSERT INTO billing_accounts (org_id, provider, customer_id, subscription_id, status, interval, event_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (org_id, provider) DO UPDATE SET customer_id = coalesce(EXCLUDED.customer_id, billing_accounts.customer_id),
                    subscription_id = coalesce(EXCLUDED.subscription_id, billing_accounts.subscription_id),
                    status = coalesce(EXCLUDED.status, billing_accounts.status),
                    interval = coalesce(EXCLUDED.interval, billing_accounts.interval),
                    event_at = coalesce(EXCLUDED.event_at, billing_accounts.event_at), updated_at = now()
                """, event.org(), provider, account.customerId(), account.subscriptionId(), account.status(), account.interval(),
                account.eventAt());
    }

    /**
     * Audits an event the provider sent that boqlet doesn't act on (another event type, a renewal payment): answered
     * 200 so the provider doesn't send it again, and visible in the audit log.
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void ignored(String provider, PaymentProvider.BillingEvent event) {
        var data = new LinkedHashMap<String, Object>();
        data.put("provider", provider.length() > 64 ? provider.substring(0, 64) : provider);
        data.put("eventId", event.id());
        data.put("type", String.valueOf(event.planId()));
        audit.record(null, AuditWriter.ActorKind.SYSTEM, null, IGNORED, "webhook", null, json.object(data));
    }

    /** Audits a refused webhook in its own transaction: the request itself fails. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void rejected(String provider, String code, String reason) {
        audit.record(null, AuditWriter.ActorKind.SYSTEM, null, REJECTED, "webhook", null,
                json.object(Map.of("provider", provider.length() > 64 ? provider.substring(0, 64) : provider, "code", code, "reason", reason)));
    }
}
