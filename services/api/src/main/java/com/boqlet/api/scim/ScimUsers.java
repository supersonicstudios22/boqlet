package com.boqlet.api.scim;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.identity.sso.OrgDomains;
import com.boqlet.api.identity.sso.SsoConnections;
import com.boqlet.api.org.Provisioning;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Review D-51: an org's people as SCIM Users. A User is an account seen from one org: its id is the account's, its
 * `userName` the address, `active` whether it is a member. The org's members are Users whether SCIM made them or not
 * (so an identity provider finds the people already there with a `userName eq` filter); the people SCIM deactivated
 * stay Users until it deletes them. Only addresses in the org's verified domains are provisioned. Deprovisioning removes
 * the membership and ends the person's session (`Provisioning.removeMember`); the account and its audit history stay.
 */
@Service
public class ScimUsers {
    private static final Pattern EMAIL = Pattern.compile("[^@\\s]+@[^@\\s]+\\.[^@\\s]+");
    private static final String VIEW = """
            SELECT u.id, u.email, u.name, u.created_at, u.updated_at, s.external_id, (m.user_id IS NOT NULL) AS active
            FROM users u
            LEFT JOIN memberships m ON m.org_id = ? AND m.user_id = u.id
            LEFT JOIN org_scim_users s ON s.org_id = ? AND s.user_id = u.id
            WHERE u.deleted_at IS NULL AND (m.user_id IS NOT NULL OR (s.user_id IS NOT NULL AND s.deleted_at IS NULL))
            """;

    private final JdbcTemplate database;
    private final OrgDomains domains;
    private final SsoConnections connections;
    private final Provisioning provisioning;
    private final ScimTokens tokens;
    private final AuditWriter audit;
    private final ObjectMapper json;

    ScimUsers(JdbcTemplate database, OrgDomains domains, SsoConnections connections, Provisioning provisioning, ScimTokens tokens,
              AuditWriter audit, ObjectMapper json) {
        this.database = database;
        this.domains = domains;
        this.connections = connections;
        this.provisioning = provisioning;
        this.tokens = tokens;
        this.audit = audit;
        this.json = json;
    }

    private record Row(UUID id, String email, String name, OffsetDateTime created, OffsetDateTime updated, String externalId,
                       boolean active) {}

    public ObjectNode list(UUID org, String filterText, int startIndex, int count) {
        var filter = Scim.filter(filterText, Set.of("username", "externalid", "id"));
        String where = "";
        Object value = null;
        if (filter != null) {
            switch (filter.attribute()) {
                case "username" -> { where = " AND lower(u.email) = lower(?)"; value = filter.value(); }
                case "externalid" -> { where = " AND s.external_id = ?"; value = filter.value(); }
                default -> { where = " AND u.id::text = ?"; value = filter.value().toLowerCase(Locale.ROOT); }
            }
        }
        int start = Math.max(startIndex, 1);
        int size = Math.min(Math.max(count, 0), Scim.MAX_PAGE);
        Object[] args = value == null ? new Object[] {org, org} : new Object[] {org, org, value};
        long total = database.queryForObject("SELECT count(*) FROM (" + VIEW + where + ") v", Long.class, args);
        var page = new ArrayList<Object>(List.of(args));
        page.add(size);
        page.add(start - 1);
        var rows = database.query(VIEW + where + " ORDER BY u.created_at, u.id LIMIT ? OFFSET ?", ScimUsers::map, page.toArray());
        ObjectNode list = json.createObjectNode();
        list.putArray("schemas").add(Scim.LIST);
        list.put("totalResults", total).put("startIndex", start).put("itemsPerPage", rows.size());
        var resources = list.putArray("Resources");
        rows.forEach(row -> resources.add(view(row)));
        return list;
    }

    public ObjectNode get(UUID org, String id) {
        return view(require(org, Scim.id(id)));
    }

    /** POST /Users: provisions the address (see the class comment); `409 uniqueness` when SCIM knows them already. */
    @Transactional
    public ObjectNode create(ScimTokens.Caller caller, JsonNode body) {
        UUID org = caller.org();
        lockOrg(org);
        String email = userName(body);
        if (!domains.covers(org, email)) {
            throw Scim.invalid("invalidValue", "The address isn't in a verified domain of the organisation.");
        }
        boolean active = !body.has("active") || body.get("active").isNull() || Scim.bool(body.get("active"));
        String externalId = Scim.text(body.get("externalId"), "externalId", 500, false);
        record Existing(UUID id, boolean deleted) {}
        var existing = database.query("SELECT id, deleted_at IS NOT NULL FROM users WHERE lower(email) = ?",
                (row, index) -> new Existing(row.getObject(1, UUID.class), row.getBoolean(2)), email).stream().findFirst();
        UUID user;
        if (existing.isPresent()) {
            if (existing.get().deleted()) throw Scim.invalid("invalidValue", "The account with this address was deleted.");
            user = existing.get().id();
            if (find(org, user) != null) throw Scim.uniqueness("This person is provisioned already.");
        } else {
            user = Ids.newId();
            database.update("INSERT INTO users (id, auth_subject, email, name) VALUES (?, ?, ?, ?)", user, "scim:" + user, email,
                    name(body, email));
            audit.record(new RequestContext(null, null, null, null), AuditWriter.ActorKind.SYSTEM, null, "user.created", "user",
                    user, json.valueToTree(Map.of("via", "scim", "orgId", org.toString())));
        }
        upsert(org, user, externalId, active, false);
        if (active) provisioning.addMember(org, user, connections.defaultRole(org), null, AuditWriter.ActorKind.SYSTEM, "scim");
        var data = new LinkedHashMap<String, Object>();
        data.put("userName", email);
        data.put("active", active);
        if (externalId != null) data.put("externalId", externalId);
        record(caller, "scim.user_created", user, data);
        return view(require(org, user));
    }

    /** PUT /Users/{id}: `active`, `externalId` and the name as given; the address can't change. */
    @Transactional
    public ObjectNode replace(ScimTokens.Caller caller, String id, JsonNode body) {
        UUID org = caller.org();
        lockOrg(org);
        Row row = require(org, Scim.id(id));
        if (body == null || !body.isObject()) throw Scim.invalid("invalidSyntax", "A User is a JSON object.");
        var change = new Change();
        body.properties().forEach(field -> change.set(row, field.getKey().toLowerCase(Locale.ROOT), field.getValue(), "replace"));
        return apply(caller, row, change);
    }

    /** PATCH /Users/{id} (RFC 7644 §3.5.2). */
    @Transactional
    public ObjectNode patch(ScimTokens.Caller caller, String id, JsonNode body) {
        UUID org = caller.org();
        lockOrg(org);
        Row row = require(org, Scim.id(id));
        var change = new Change();
        for (JsonNode operation : Scim.operations(body)) {
            String op = Scim.op(operation);
            JsonNode value = operation.get("value");
            JsonNode path = operation.get("path");
            if (path == null || path.isNull() || Lenient.text(path).isBlank()) {
                if (value == null || !value.isObject()) throw Scim.invalid("noTarget", "An operation without a path has an object value.");
                value.properties().forEach(field -> change.set(row, Scim.path(field.getKey(), Scim.USER), field.getValue(), op));
            } else {
                change.set(row, Scim.path(Lenient.text(path), Scim.USER), value, op);
            }
        }
        return apply(caller, row, change);
    }

    /** DELETE /Users/{id}: deprovisions, and SCIM forgets them (`404` afterwards). */
    @Transactional
    public void delete(ScimTokens.Caller caller, String id) {
        UUID org = caller.org();
        lockOrg(org);
        Row row = require(org, Scim.id(id));
        if (row.active()) provisioning.removeMember(org, row.id(), null, AuditWriter.ActorKind.SYSTEM, "scim");
        upsert(org, row.id(), row.externalId(), false, true);
        record(caller, "scim.user_deleted", row.id(), Map.of("userName", row.email(), "wasActive", row.active()));
    }

    /** What a PUT or PATCH asks for; attributes boqlet doesn't keep (title, phone numbers, extensions) are ignored. */
    private static final class Change {
        Boolean active;
        String externalId;
        boolean externalIdSet;
        String displayName;
        String formatted;
        String given;
        String family;

        void set(Row row, String attribute, JsonNode value, String op) {
            boolean remove = op.equals("remove");
            switch (attribute) {
                case "active" -> { if (!remove) active = Scim.bool(value); }
                case "externalid" -> { externalIdSet = true; externalId = remove ? null : Scim.text(value, "externalId", 500, false); }
                case "displayname" -> { if (!remove) displayName = Scim.text(value, "displayName", 120, true); }
                case "name" -> {
                    if (!remove && value != null && value.isObject()) {
                        value.properties().forEach(part -> set(row, "name." + part.getKey().toLowerCase(Locale.ROOT), part.getValue(), op));
                    }
                }
                case "name.formatted" -> { if (!remove) formatted = Scim.text(value, "name.formatted", 120, true); }
                case "name.givenname" -> { if (!remove) given = Scim.text(value, "name.givenName", 120, true); }
                case "name.familyname" -> { if (!remove) family = Scim.text(value, "name.familyName", 120, true); }
                case "username" -> {
                    String asked = Scim.text(value, "userName", 254, false);
                    if (asked != null && !asked.equalsIgnoreCase(row.email())) {
                        throw Scim.immutable("An account's address can't change through SCIM.");
                    }
                }
                default -> { /* an attribute boqlet doesn't keep */ }
            }
        }

        String name() {
            if (displayName != null && !displayName.isEmpty()) return displayName;
            String joined = String.join(" ", java.util.stream.Stream.of(given, family).filter(p -> p != null && !p.isEmpty()).toList());
            if (!joined.isEmpty()) return joined.length() > 120 ? joined.substring(0, 120).strip() : joined;
            return formatted == null || formatted.isEmpty() ? null : formatted;
        }
    }

    private ObjectNode apply(ScimTokens.Caller caller, Row row, Change change) {
        UUID org = caller.org();
        var data = new LinkedHashMap<String, Object>();
        String name = change.name();
        if (name != null && !name.equals(row.name())) {
            database.update("UPDATE users SET name = ?, updated_at = now() WHERE id = ?", name, row.id());
            data.put("name", Map.of("from", row.name(), "to", name));
        }
        String externalId = change.externalIdSet ? change.externalId : row.externalId();
        if (change.externalIdSet && !java.util.Objects.equals(externalId, row.externalId())) data.put("externalId", externalId == null ? "" : externalId);
        boolean active = change.active == null ? row.active() : change.active;
        upsert(org, row.id(), externalId, active, false);
        String action = "scim.user_updated";
        if (active && !row.active()) {
            provisioning.addMember(org, row.id(), connections.defaultRole(org), null, AuditWriter.ActorKind.SYSTEM, "scim");
            action = "scim.user_activated";
        } else if (!active && row.active()) {
            provisioning.removeMember(org, row.id(), null, AuditWriter.ActorKind.SYSTEM, "scim");
            action = "scim.user_deactivated";
        }
        if (!data.isEmpty() || !action.equals("scim.user_updated")) {
            data.put("userName", row.email());
            record(caller, action, row.id(), data);
        }
        return view(require(org, row.id()));
    }

    /** The address a User is for: `userName`, else its primary (or first) email. */
    private static String userName(JsonNode body) {
        if (body == null || !body.isObject()) throw Scim.invalid("invalidSyntax", "A User is a JSON object.");
        String email = Scim.text(body.get("userName"), "userName", 254, false);
        if (email == null || email.isEmpty()) {
            JsonNode emails = body.path("emails");
            for (JsonNode candidate : emails) {
                if (Lenient.asBoolean(candidate.path("primary"), false)) email = Lenient.text(candidate.path("value"), null);
            }
            if (email == null && emails.size() > 0) email = Lenient.text(emails.get(0).path("value"), null);
        }
        email = email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
        if (email.length() > 254 || !EMAIL.matcher(email).matches()) {
            throw Scim.invalid("invalidValue", "`userName` is the person's email address.");
        }
        return email;
    }

    private static String name(JsonNode body, String email) {
        var change = new Change();
        if (body.has("displayName")) change.displayName = Scim.text(body.get("displayName"), "displayName", 120, true);
        JsonNode name = body.path("name");
        if (name.isObject()) {
            change.formatted = Scim.text(name.get("formatted"), "name.formatted", 120, true);
            change.given = Scim.text(name.get("givenName"), "name.givenName", 120, true);
            change.family = Scim.text(name.get("familyName"), "name.familyName", 120, true);
        }
        String chosen = change.name();
        return chosen == null || chosen.isEmpty() ? email : chosen;
    }

    private void upsert(UUID org, UUID user, String externalId, boolean active, boolean deleted) {
        database.update("""
                INSERT INTO org_scim_users (org_id, user_id, external_id, active, deleted_at)
                VALUES (?, ?, ?, ?, CASE WHEN ? THEN now() END)
                ON CONFLICT (org_id, user_id) DO UPDATE SET external_id = excluded.external_id, active = excluded.active,
                    deleted_at = excluded.deleted_at, updated_at = now()
                """, org, user, externalId, active, deleted);
    }

    private Row require(UUID org, UUID user) {
        Row row = find(org, user);
        if (row == null) throw Scim.notFound();
        return row;
    }

    private Row find(UUID org, UUID user) {
        return database.query(VIEW + " AND u.id = ?", ScimUsers::map, org, org, user).stream().findFirst().orElse(null);
    }

    private void lockOrg(UUID org) {
        if (database.queryForList("SELECT id FROM orgs WHERE id = ? AND status <> 'deleting' FOR NO KEY UPDATE", UUID.class, org)
                .isEmpty()) throw Scim.notFound();
    }

    private ObjectNode view(Row row) {
        ObjectNode user = json.createObjectNode();
        user.putArray("schemas").add(Scim.USER);
        user.put("id", row.id().toString());
        if (row.externalId() != null) user.put("externalId", row.externalId());
        user.put("userName", row.email());
        user.put("displayName", row.name());
        user.putObject("name").put("formatted", row.name());
        user.putArray("emails").addObject().put("value", row.email()).put("type", "work").put("primary", true);
        user.put("active", row.active());
        ObjectNode meta = user.putObject("meta");
        meta.put("resourceType", "User").put("created", row.created().toString()).put("lastModified", row.updated().toString())
                .put("location", tokens.baseUrl() + "/Users/" + row.id());
        return user;
    }

    private void record(ScimTokens.Caller caller, String action, UUID user, Map<String, ?> data) {
        var payload = new LinkedHashMap<String, Object>(data);
        payload.put("via", "scim");
        payload.put("tokenId", caller.token().toString());
        audit.record(new RequestContext(null, null, caller.org(), null), AuditWriter.ActorKind.SYSTEM, null, action, "user", user,
                json.valueToTree(payload));
    }

    private static Row map(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Row(row.getObject("id", UUID.class), row.getString("email"), row.getString("name"),
                row.getObject("created_at", OffsetDateTime.class), row.getObject("updated_at", OffsetDateTime.class),
                row.getString("external_id"), row.getBoolean("active"));
    }
}
