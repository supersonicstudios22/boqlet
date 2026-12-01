package com.boqlet.api.support;

import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.SendSupportMessageRequest;
import com.boqlet.contract.model.SupportMessage;
import com.boqlet.contract.model.SupportMessageReceipt;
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
 * The support inbox (review D-57): messages people send from the in-app support form, with their account
 * and, when they chose one, one of their orgs. The operator (the support address, or each platform admin
 * while none is set) is emailed a copy to answer by email; the platform admin marks a message handled.
 */
@Service
public class SupportMessages {
    /** Messages an account may send in an hour (`429 rate_limited` past it). */
    public static final int PER_HOUR = 5;
    private static final String SELECT = """
            SELECT m.id, m.subject, m.body, m.page, m.created_at, m.handled_at, m.user_id, u.name AS user_name, u.email AS user_email,
                   m.org_id, o.name AS org_name, s.plan_id, m.handled_by, h.name AS handler_name
            FROM support_messages m JOIN users u ON u.id = m.user_id
            LEFT JOIN orgs o ON o.id = m.org_id LEFT JOIN subscriptions s ON s.org_id = m.org_id
            LEFT JOIN users h ON h.id = m.handled_by
            """;
    private final JdbcTemplate database;

    SupportMessages(JdbcTemplate database) {
        this.database = database;
    }

    /** Records a message from `user` and queues its copy to the operator. */
    @Transactional
    public SupportMessageReceipt send(UUID user, SendSupportMessageRequest request) {
        String subject = text(request.getSubject(), 200, "a subject");
        String body = text(request.getBody(), 5000, "a message");
        UUID org = request.getOrgId() == null ? null : request.getOrgId().orElse(null);
        if (org != null && database.queryForObject("""
                SELECT count(*) FROM memberships m JOIN orgs o ON o.id = m.org_id
                WHERE m.org_id = ? AND m.user_id = ? AND o.status <> 'deleting'
                """, Integer.class, org, user) == 0) {
            throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The organisation was not found.", Map.of());
        }
        String page = page(request.getPage() == null ? null : request.getPage().orElse(null));
        UUID id = Ids.newId();
        var at = database.queryForObject("""
                INSERT INTO support_messages (id, user_id, org_id, subject, body, page) VALUES (?, ?, ?, ?, ?, ?) RETURNING created_at
                """, OffsetDateTime.class, id, user, org, subject, body, page);
        database.update("""
                INSERT INTO email_outbox (id, org_id, kind, entity_id, recipient, payload)
                SELECT gen_random_uuid(), ?, 'support_message', ?, recipient, '{}'::jsonb FROM (
                    SELECT support_email AS recipient FROM platform_settings WHERE support_email IS NOT NULL
                    UNION
                    SELECT u.email FROM users u WHERE u.platform_role = 'admin' AND u.deleted_at IS NULL
                      AND NOT EXISTS (SELECT 1 FROM platform_settings WHERE support_email IS NOT NULL)
                ) operators
                """, org, id);
        return new SupportMessageReceipt(id, at);
    }

    /** The inbox, newest first: `open`, `handled` or `all`. */
    public List<SupportMessage> list(String status) {
        String filter = switch (status == null ? "open" : status) {
            case "open" -> "WHERE m.handled_at IS NULL";
            case "handled" -> "WHERE m.handled_at IS NOT NULL";
            case "all" -> "";
            default -> throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_parameter", "Use open, handled or all.", Map.of());
        };
        return database.query(SELECT + filter + " ORDER BY m.created_at DESC, m.id DESC LIMIT 200", SupportMessages::map);
    }

    /** Marks the message handled by `actor` (kept from the first time), or open again. */
    @Transactional
    public SupportMessage handle(UUID actor, UUID id, boolean handled) {
        int changed = database.update("""
                UPDATE support_messages SET handled_at = CASE WHEN ? THEN coalesce(handled_at, now()) END,
                    handled_by = CASE WHEN ? THEN coalesce(handled_by, ?) END
                WHERE id = ?
                """, handled, handled, actor, id);
        if (changed == 0) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The message was not found.", Map.of());
        return database.queryForObject(SELECT + "WHERE m.id = ?", SupportMessages::map, id);
    }

    static String text(String value, int max, String what) {
        String text = value == null ? "" : value.strip();
        if (text.isEmpty() || text.length() > max) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", "Enter " + what + " of up to " + max + " characters.", Map.of());
        }
        return text;
    }

    /** The app path it was written from, when it is one ("/studio/projects"); anything else is not kept. */
    static String page(String value) {
        if (value == null) return null;
        String page = value.strip();
        if (!page.startsWith("/") || page.startsWith("//") || page.contains("\\") || page.length() > 500) return null;
        return page;
    }

    private static SupportMessage map(ResultSet row, int index) throws SQLException {
        var sender = new UserRef(row.getObject("user_id", UUID.class), row.getString("user_name")).email(row.getString("user_email"));
        var message = new SupportMessage(row.getObject("id", UUID.class), row.getString("subject"), row.getString("body"), sender,
                row.getObject("created_at", OffsetDateTime.class), row.getObject("handled_at", OffsetDateTime.class))
                .page(row.getString("page")).orgId(row.getObject("org_id", UUID.class)).orgName(row.getString("org_name"))
                .orgPlanId(row.getString("plan_id"));
        UUID handler = row.getObject("handled_by", UUID.class);
        if (handler != null) message.handledBy(new UserRef(handler, row.getString("handler_name")));
        return message;
    }
}
