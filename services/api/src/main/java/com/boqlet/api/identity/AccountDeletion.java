package com.boqlet.api.identity;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Review D-48: a person deletes their own account. The account is anonymised, not erased: the `users` row keeps
 * its id (audit events, decisions, line edits, comments and uploads point at it), is named {@link #DELETED_NAME}
 * and gets an address no mail reaches, so the real address is free to sign up again. Everything that lets the
 * person in or reach them goes: the password, setup links, sessions, memberships (and with them project and
 * team places), notifications, unsent mail and preferences. Views resolve names from the row, so they say
 * "Deleted user" without an email; copies of the name in stored documents that carry the id (saved versions'
 * line edits, the setup wizard's starter) are rewritten here.
 */
@Service
public class AccountDeletion {
    /** The name every view shows for a deleted account. */
    public static final String DELETED_NAME = "Deleted user";

    private final JdbcTemplate database;
    private final AuditWriter audit;
    private final ObjectMapper json;

    AccountDeletion(JdbcTemplate database, AuditWriter audit, ObjectMapper json) {
        this.database = database;
        this.audit = audit;
        this.json = json;
    }

    /** The address a deleted account keeps: unique, and `.invalid` can't receive mail (RFC 2606). */
    public static String placeholderEmail(UUID user) {
        return "deleted-" + user + "@deleted.invalid";
    }

    @Transactional
    public void delete(UUID user, UUID session, String confirmEmail) {
        record Account(String email, String platformRole) {}
        var account = database.query("SELECT email, platform_role FROM users WHERE id = ? AND deleted_at IS NULL FOR UPDATE",
                (row, index) -> new Account(row.getString("email"), row.getString("platform_role")), user)
                .stream().findFirst().orElseThrow(() -> IdentityService.failure(HttpStatus.UNAUTHORIZED, "unauthenticated",
                        "Sign in with your Boqlet account."));
        if (confirmEmail == null || !IdentityService.normalizeEmail(confirmEmail).equals(IdentityService.normalizeEmail(account.email()))) {
            throw IdentityService.failure(HttpStatus.BAD_REQUEST, "confirm_email_mismatch", "Type your account's email to confirm.");
        }
        // The organisations' rows are locked as every membership change locks them (OrgAccess.lock), so another owner
        // can't leave at the same moment and leave an organisation without one.
        var orgs = database.query("""
                SELECT o.id, m.role FROM orgs o JOIN memberships m ON m.org_id = o.id
                WHERE m.user_id = ? ORDER BY o.id FOR NO KEY UPDATE OF o
                """, (row, index) -> Map.entry(row.getObject("id", UUID.class), row.getString("role")), user);
        var sole = database.query("""
                SELECT o.id, o.name, o.slug FROM memberships m JOIN orgs o ON o.id = m.org_id
                WHERE m.user_id = ? AND m.role = 'owner' AND o.status <> 'deleting'
                    AND NOT EXISTS (SELECT 1 FROM memberships x WHERE x.org_id = m.org_id AND x.role = 'owner' AND x.user_id <> m.user_id)
                ORDER BY o.name, o.id
                """, (row, index) -> {
            var org = new LinkedHashMap<String, Object>();
            org.put("id", row.getObject("id", UUID.class).toString());
            org.put("name", row.getString("name"));
            org.put("slug", row.getString("slug"));
            return org;
        }, user);
        if (!sole.isEmpty()) {
            throw new ApiException(HttpStatus.CONFLICT, "last_owner",
                    "You are the only owner of an organisation. Make someone else its owner or delete it first.", Map.of("orgs", sole));
        }
        if ("admin".equals(account.platformRole()) && Boolean.FALSE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM users WHERE platform_role = 'admin' AND deleted_at IS NULL AND id <> ?)
                """, Boolean.class, user))) {
            throw IdentityService.failure(HttpStatus.CONFLICT, "last_platform_admin", "You are the platform's only admin.");
        }

        // Audited first, with the person still named, in each organisation they leave and on the account.
        for (var org : orgs) {
            audit.record(new RequestContext(user, session, org.getKey(), null), AuditWriter.ActorKind.USER, null,
                    "user.deleted", "user", user, json.createObjectNode().put("role", org.getValue()));
        }
        audit.record(new RequestContext(user, session, null, null), AuditWriter.ActorKind.USER, null,
                "user.deleted", "user", user, json.createObjectNode().put("orgs", orgs.size()));

        String email = IdentityService.normalizeEmail(account.email());
        // Ending the active session queues its revocation at the identity provider (V14's trigger); then the history goes.
        database.update("UPDATE sessions SET status = 'ended', ended_at = now() WHERE user_id = ? AND status = 'active'", user);
        database.update("DELETE FROM sessions WHERE user_id = ?", user);
        database.update("DELETE FROM native_credentials WHERE user_id = ?", user);
        database.update("DELETE FROM native_setup_links WHERE lower(email) = ?", email);
        database.update("DELETE FROM memberships WHERE user_id = ?", user);
        database.update("DELETE FROM notifications WHERE user_id = ?", user);
        database.update("DELETE FROM boq_presence WHERE user_id = ?", user);
        database.update("""
                UPDATE email_outbox SET canceled_at = now() WHERE lower(recipient) = ? AND sent_at IS NULL AND canceled_at IS NULL
                """, email);
        database.update("""
                UPDATE users SET name = ?, email = ?, auth_subject = ?, platform_role = NULL, preferences = '{}',
                    notification_preferences = '{}', signup_attribution = NULL, deleted_at = now(), updated_at = now()
                WHERE id = ?
                """, DELETED_NAME, placeholderEmail(user), "deleted:" + user, user);

        // Stored documents that copied the name next to the id.
        String id = user.toString();
        rewrite("SELECT id, frozen::text FROM boq_revisions WHERE frozen IS NOT NULL AND strpos(frozen::text, ?) > 0",
                "UPDATE boq_revisions SET frozen = CAST(? AS jsonb) WHERE id = ?", id);
        rewrite("SELECT id, setup::text FROM orgs WHERE setup IS NOT NULL AND strpos(setup::text, ?) > 0",
                "UPDATE orgs SET setup = CAST(? AS jsonb) WHERE id = ?", id);
    }

    private void rewrite(String select, String update, String id) {
        record Stored(UUID id, String document) {}
        List<Stored> rows = database.query(select, (row, index) -> new Stored(row.getObject(1, UUID.class), row.getString(2)), id);
        for (Stored row : rows) {
            try {
                JsonNode document = json.readTree(row.document());
                if (anonymise(document, id)) database.update(update, json.writeValueAsString(document), row.id());
            } catch (tools.jackson.core.JacksonException failure) {
                throw new IllegalStateException("Invalid stored document.", failure);
            }
        }
    }

    /**
     * Renames every person reference (an object with `id` and `name`) to {@code id} in the document to
     * {@link #DELETED_NAME} and drops its `email`. Answers whether anything changed.
     */
    static boolean anonymise(JsonNode node, String id) {
        boolean changed = false;
        if (node instanceof ObjectNode object) {
            if (id.equals(Lenient.text(object.path("id"), null)) && object.has("name")) {
                if (!DELETED_NAME.equals(Lenient.text(object.path("name"), null))) {
                    object.put("name", DELETED_NAME);
                    changed = true;
                }
                if (object.remove("email") != null) changed = true;
            }
            for (var field : object.properties()) changed |= anonymise(field.getValue(), id);
        } else if (node != null && node.isArray()) {
            for (JsonNode item : node) changed |= anonymise(item, id);
        }
        return changed;
    }
}
