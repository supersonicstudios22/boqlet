package com.boqlet.api.billing;

import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.ClosedPlanRequest;
import com.boqlet.contract.model.PlanRequest;
import com.boqlet.contract.model.PlanRequestSummary;
import com.boqlet.contract.model.UserRef;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Plans chosen on the billing page that no hosted checkout took (review D-15), recorded for the
 * platform admin and emailed to the operator (review D-19): the platform's support address, or every
 * platform admin while none is set. An org has at most one open request: asking again for the same
 * plan changes nothing, asking for another replaces it; a plan change handles it. A platform admin who
 * won't act on it closes it with a reason the owner sees (review E-25); the owner can then ask again.
 */
@Service
public class PlanRequests {
    private static final String SELECT = """
            SELECT r.id, r.org_id, o.name AS org_name, s.plan_id AS current_plan, r.plan_id, p.name AS plan_name,
                   r.user_id, u.name AS user_name, CASE WHEN u.deleted_at IS NULL THEN u.email END AS user_email, r.message, r.created_at, r.handled_at,
                   r.closed_reason, r.closed_by, c.name AS closer_name
            FROM plan_requests r JOIN orgs o ON o.id = r.org_id JOIN plans p ON p.id = r.plan_id
            JOIN subscriptions s ON s.org_id = r.org_id LEFT JOIN users u ON u.id = r.user_id LEFT JOIN users c ON c.id = r.closed_by
            """;
    /** How long the owner's billing page shows a closed request's reason (review E-25). */
    private static final String CLOSED_SHOWN = "30 days";
    private final JdbcTemplate database;

    PlanRequests(JdbcTemplate database) {
        this.database = database;
    }

    /** Records the request (or finds the open one for the same plan) and answers when it was made. */
    @Transactional
    OffsetDateTime record(UUID org, String plan, UUID user, String provider, String message) {
        database.queryForObject("SELECT plan_id FROM subscriptions WHERE org_id = ? FOR UPDATE", String.class, org);
        var open = database.queryForList("""
                SELECT created_at FROM plan_requests WHERE org_id = ? AND plan_id = ? AND handled_at IS NULL
                """, OffsetDateTime.class, org, plan);
        if (!open.isEmpty()) return open.getFirst();
        handle(org);
        UUID id = Ids.newId();
        String text = message == null || message.isBlank() ? null : message.strip();
        var at = database.queryForObject("""
                INSERT INTO plan_requests (id, org_id, plan_id, user_id, provider, message) VALUES (?, ?, ?, ?, ?, ?) RETURNING created_at
                """, OffsetDateTime.class, id, org, plan, user, provider, text);
        database.update("""
                INSERT INTO email_outbox (id, org_id, kind, entity_id, recipient, payload)
                SELECT gen_random_uuid(), ?, 'plan_request', ?, recipient, '{}'::jsonb FROM (
                    SELECT support_email AS recipient FROM platform_settings WHERE support_email IS NOT NULL
                    UNION
                    SELECT u.email FROM users u WHERE u.platform_role = 'admin' AND u.deleted_at IS NULL
                      AND NOT EXISTS (SELECT 1 FROM platform_settings WHERE support_email IS NOT NULL)
                ) operators
                """, org, id);
        return at;
    }

    /** Marks the org's open request handled: its plan changed (the platform admin, a provider, an expiry). */
    @Transactional
    public void handle(UUID org) {
        database.update("UPDATE plan_requests SET handled_at = now() WHERE org_id = ? AND handled_at IS NULL", org);
    }

    /**
     * Review E-25: closes an open request with a reason for the owner, without changing the plan. The caller audits
     * it. `404` for an unknown request, `409 request_not_open` once it was handled or closed.
     */
    @Transactional
    public PlanRequest close(UUID id, UUID actor, String reason) {
        var state = database.query("SELECT handled_at IS NULL FROM plan_requests WHERE id = ? FOR UPDATE",
                (row, index) -> row.getBoolean(1), id);
        if (state.isEmpty()) {
            throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The plan request was not found.", Map.of());
        }
        if (!state.getFirst()) {
            throw new ApiException(HttpStatus.CONFLICT, "request_not_open", "This plan request was already handled or closed.", Map.of());
        }
        database.update("UPDATE plan_requests SET handled_at = now(), closed_reason = ?, closed_by = ? WHERE id = ?", reason, actor, id);
        return database.query(SELECT + " WHERE r.id = ?", PlanRequests::map, id).getFirst();
    }

    /**
     * Review E-25: the org's request a platform admin closed, with the reason, while it is the org's latest request
     * and was closed in the last 30 days: the owner's billing page says so. A new request replaces it.
     */
    ClosedPlanRequest closed(UUID org) {
        return database.query("""
                SELECT plan_id, created_at, handled_at, closed_reason FROM plan_requests r
                WHERE org_id = ? AND closed_reason IS NOT NULL AND handled_at > now() - CAST(? AS interval)
                  AND NOT EXISTS (SELECT 1 FROM plan_requests later WHERE later.org_id = r.org_id AND later.created_at > r.created_at)
                ORDER BY created_at DESC LIMIT 1
                """, (row, index) -> new ClosedPlanRequest(row.getString(1), row.getObject(2, OffsetDateTime.class),
                        row.getObject(3, OffsetDateTime.class), row.getString(4)), org, CLOSED_SHOWN)
                .stream().findFirst().orElse(null);
    }

    PlanRequestSummary open(UUID org) {
        return database.query("""
                SELECT plan_id, created_at FROM plan_requests WHERE org_id = ? AND handled_at IS NULL ORDER BY created_at DESC LIMIT 1
                """, (row, index) -> new PlanRequestSummary(row.getString(1), row.getObject(2, OffsetDateTime.class)), org)
                .stream().findFirst().orElse(null);
    }

    /** For the admin console: open requests, or every request; one org's when `org` is set. Newest first. */
    public List<PlanRequest> list(UUID org, boolean openOnly) {
        return database.query(SELECT + """
                WHERE (CAST(? AS uuid) IS NULL OR r.org_id = ?) AND (NOT ? OR r.handled_at IS NULL)
                ORDER BY r.created_at DESC, r.id LIMIT 200
                """, PlanRequests::map, org, org, openOnly);
    }

    private static PlanRequest map(ResultSet row, int index) throws SQLException {
        var request = new PlanRequest(row.getObject("id", UUID.class), row.getObject("org_id", UUID.class), row.getString("org_name"),
                row.getString("plan_id"), row.getString("plan_name"), row.getObject("created_at", OffsetDateTime.class))
                .currentPlanId(row.getString("current_plan")).message(row.getString("message"))
                .handledAt(row.getObject("handled_at", OffsetDateTime.class)).closedReason(row.getString("closed_reason"));
        UUID closer = row.getObject("closed_by", UUID.class);
        if (closer != null) request.closedBy(new UserRef(closer, row.getString("closer_name")));
        UUID user = row.getObject("user_id", UUID.class);
        if (user != null) request.requestedBy(new UserRef(user, row.getString("user_name")).email(row.getString("user_email")));
        return request;
    }
}
