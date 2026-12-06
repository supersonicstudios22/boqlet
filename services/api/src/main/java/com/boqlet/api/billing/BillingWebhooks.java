package com.boqlet.api.billing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.RequestContext;
import java.util.LinkedHashMap;
import java.util.Map;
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

    /** Applies the event; false when its org or plan doesn't exist (the caller refuses it). */
    @Transactional
    boolean apply(String provider, PaymentProvider.BillingEvent event) {
        var current = database.query("SELECT plan_id, status FROM subscriptions WHERE org_id = ? FOR UPDATE",
                (row, index) -> Map.of("plan", row.getString(1), "status", row.getString(2)), event.org());
        // Review D-18: a new billing period of the same plan is the renewal that brings newer terms due at renewal.
        boolean renewal = !current.isEmpty() && event.currentPeriodEnd() != null && current.getFirst().get("plan").equals(event.planId())
                && Boolean.TRUE.equals(database.queryForObject("""
                        SELECT next_plan_version IS NOT NULL AND current_period_end IS NOT NULL AND current_period_end < ?
                        FROM subscriptions WHERE org_id = ?
                        """, Boolean.class, event.currentPeriodEnd(), event.org()));
        if (current.isEmpty()) return false;
        if (event.planId() != null && database.queryForObject("SELECT count(*) FROM plans WHERE id = ?", Long.class, event.planId()) == 0) {
            return false;
        }
        if (database.update("""
                INSERT INTO billing_webhook_events (provider, event_id, org_id, type) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING
                """, provider, event.id(), event.org(), event.type()) == 0) return true;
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
            default -> throw new IllegalStateException(event.type());
        }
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
        return true;
    }

    /** Audits a refused webhook in its own transaction: the request itself fails. */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    void rejected(String provider, String code, String reason) {
        audit.record(null, AuditWriter.ActorKind.SYSTEM, null, REJECTED, "webhook", null,
                json.object(Map.of("provider", provider.length() > 64 ? provider.substring(0, 64) : provider, "code", code, "reason", reason)));
    }
}
