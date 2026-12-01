package com.boqlet.api.billing;

import com.boqlet.api.db.Ids;
import com.boqlet.contract.model.PlanRequest;
import com.boqlet.contract.model.PlanRequestSummary;
import com.boqlet.contract.model.UserRef;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Plans chosen on the billing page that no hosted checkout took (review D-15), recorded for the
 * platform admin and emailed to the operator (review D-19): the platform's support address, or every
 * platform admin while none is set. An org has at most one open request: asking again for the same
 * plan changes nothing, asking for another replaces it; a plan change handles it.
 */
@Service
public class PlanRequests {
    private static final String SELECT = """
            SELECT r.id, r.org_id, o.name AS org_name, s.plan_id AS current_plan, r.plan_id, p.name AS plan_name,
                   r.user_id, u.name AS user_name, CASE WHEN u.deleted_at IS NULL THEN u.email END AS user_email, r.message, r.created_at, r.handled_at
            FROM plan_requests r JOIN orgs o ON o.id = r.org_id JOIN plans p ON p.id = r.plan_id
            JOIN subscriptions s ON s.org_id = r.org_id LEFT JOIN users u ON u.id = r.user_id
            """;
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
                .handledAt(row.getObject("handled_at", OffsetDateTime.class));
        UUID user = row.getObject("user_id", UUID.class);
        if (user != null) request.requestedBy(new UserRef(user, row.getString("user_name")).email(row.getString("user_email")));
        return request;
    }
}
