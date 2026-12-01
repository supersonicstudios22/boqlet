package com.boqlet.api.scim;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.http.RequestContext;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Review D-51: an org's teams (D-31) as SCIM Groups. A group change changes the team's members only: a team staffs
 * projects when it is added to one and never follows into them afterwards (DEC-218), so no project changes here. A
 * member the identity provider names who isn't in the org (not provisioned, or deactivated) is left out and named in
 * the audit event (`skipped`), not refused: one person mustn't block a group's provisioning. A team SCIM makes gets the
 * default project role `viewer`; an owner or admin changes it in the app.
 */
@Service
public class ScimGroups {
    static final int MAX_MEMBERS = 500;
    private static final Pattern MEMBER_PATH = Pattern.compile("members\\[\\s*value\\s+eq\\s+\"([^\"]+)\"\\s*\\]", Pattern.CASE_INSENSITIVE);

    private final JdbcTemplate database;
    private final ScimTokens tokens;
    private final AuditWriter audit;
    private final ObjectMapper json;

    ScimGroups(JdbcTemplate database, ScimTokens tokens, AuditWriter audit, ObjectMapper json) {
        this.database = database;
        this.tokens = tokens;
        this.audit = audit;
        this.json = json;
    }

    private record Row(UUID id, String name, String externalId, OffsetDateTime created, OffsetDateTime updated) {}

    /** Who a change added, removed and left out. */
    private record Members(List<String> added, List<String> removed, List<String> skipped) {
        Members() {
            this(new ArrayList<>(), new ArrayList<>(), new ArrayList<>());
        }
    }

    public ObjectNode list(UUID org, String filterText, int startIndex, int count, boolean withMembers) {
        var filter = Scim.filter(filterText, Set.of("displayname", "externalid", "id"));
        String where = "";
        Object value = null;
        if (filter != null) {
            switch (filter.attribute()) {
                case "displayname" -> { where = " AND lower(name) = lower(?)"; value = filter.value(); }
                case "externalid" -> { where = " AND scim_external_id = ?"; value = filter.value(); }
                default -> { where = " AND id::text = ?"; value = filter.value().toLowerCase(Locale.ROOT); }
            }
        }
        int start = Math.max(startIndex, 1);
        int size = Math.min(Math.max(count, 0), Scim.MAX_PAGE);
        Object[] args = value == null ? new Object[] {org} : new Object[] {org, value};
        long total = database.queryForObject("SELECT count(*) FROM teams WHERE org_id = ?" + where, Long.class, args);
        var page = new ArrayList<Object>(List.of(args));
        page.add(size);
        page.add(start - 1);
        var rows = database.query("SELECT * FROM teams WHERE org_id = ?" + where + " ORDER BY created_at, id LIMIT ? OFFSET ?",
                ScimGroups::map, page.toArray());
        ObjectNode list = json.createObjectNode();
        list.putArray("schemas").add(Scim.LIST);
        list.put("totalResults", total).put("startIndex", start).put("itemsPerPage", rows.size());
        var resources = list.putArray("Resources");
        rows.forEach(row -> resources.add(view(org, row, withMembers)));
        return list;
    }

    public ObjectNode get(UUID org, String id, boolean withMembers) {
        return view(org, require(org, Scim.id(id)), withMembers);
    }

    @Transactional
    public ObjectNode create(ScimTokens.Caller caller, JsonNode body) {
        UUID org = caller.org();
        lockOrg(org);
        if (body == null || !body.isObject()) throw Scim.invalid("invalidSyntax", "A Group is a JSON object.");
        String name = displayName(body.get("displayName"));
        UUID team = Ids.newId();
        try {
            database.update("""
                    INSERT INTO teams (id, org_id, name, default_role, scim_external_id) VALUES (?, ?, ?, 'viewer', ?)
                    """, team, org, name, Scim.text(body.get("externalId"), "externalId", 500, false));
        } catch (DuplicateKeyException taken) {
            throw Scim.uniqueness("Another team already has this name.");
        }
        var members = new Members();
        add(org, team, values(body.get("members")), members);
        var data = new LinkedHashMap<String, Object>();
        data.put("name", name);
        data.put("defaultRole", "viewer");
        put(data, members);
        record(caller, "scim.group_created", team, data);
        return view(org, require(org, team), true);
    }

    /** PUT: the name and the whole member list. */
    @Transactional
    public ObjectNode replace(ScimTokens.Caller caller, String id, JsonNode body) {
        UUID org = caller.org();
        lockOrg(org);
        Row row = require(org, Scim.id(id));
        if (body == null || !body.isObject()) throw Scim.invalid("invalidSyntax", "A Group is a JSON object.");
        var data = new LinkedHashMap<String, Object>();
        if (body.has("displayName")) rename(org, row, displayName(body.get("displayName")), data);
        if (body.has("externalId")) externalId(row, Scim.text(body.get("externalId"), "externalId", 500, false));
        var members = new Members();
        set(org, row.id(), values(body.get("members")), members);
        put(data, members);
        touch(row.id());
        if (!data.isEmpty()) record(caller, "scim.group_updated", row.id(), data);
        return view(org, require(org, row.id()), true);
    }

    /** PATCH (RFC 7644 §3.5.2): members added, removed or replaced; the name or `externalId` replaced. */
    @Transactional
    public void patch(ScimTokens.Caller caller, String id, JsonNode body) {
        UUID org = caller.org();
        lockOrg(org);
        Row row = require(org, Scim.id(id));
        var data = new LinkedHashMap<String, Object>();
        var members = new Members();
        for (JsonNode operation : Scim.operations(body)) {
            String op = Scim.op(operation);
            JsonNode value = operation.get("value");
            JsonNode pathNode = operation.get("path");
            String path = pathNode == null || pathNode.isNull() ? "" : pathNode.asText().strip();
            if (path.isEmpty()) {
                if (value == null || !value.isObject()) throw Scim.invalid("noTarget", "An operation without a path has an object value.");
                for (var field : value.properties()) {
                    apply(org, row, op, Scim.path(field.getKey(), Scim.GROUP), field.getValue(), members, data);
                }
                continue;
            }
            var single = MEMBER_PATH.matcher(path);
            if (single.matches()) {
                if (!op.equals("remove")) throw Scim.invalid("invalidPath", "Add members with the path `members`.");
                remove(org, row.id(), List.of(single.group(1)), members);
                continue;
            }
            apply(org, row, op, Scim.path(path, Scim.GROUP), value, members, data);
        }
        put(data, members);
        touch(row.id());
        if (!data.isEmpty()) record(caller, "scim.group_updated", row.id(), data);
    }

    @Transactional
    public void delete(ScimTokens.Caller caller, String id) {
        UUID org = caller.org();
        lockOrg(org);
        Row row = require(org, Scim.id(id));
        database.update("DELETE FROM teams WHERE id = ?", row.id());
        record(caller, "scim.group_deleted", row.id(), Map.of("name", row.name()));
    }

    private void apply(UUID org, Row row, String op, String attribute, JsonNode value, Members members, Map<String, Object> data) {
        switch (attribute) {
            case "members" -> {
                switch (op) {
                    case "add" -> add(org, row.id(), values(value), members);
                    case "replace" -> set(org, row.id(), values(value), members);
                    default -> {
                        if (value == null || value.isNull()) set(org, row.id(), List.of(), members);
                        else remove(org, row.id(), values(value), members);
                    }
                }
            }
            case "displayname" -> {
                if (op.equals("remove")) throw Scim.immutable("A team needs a name.");
                rename(org, row, displayName(value), data);
            }
            case "externalid" -> externalId(row, op.equals("remove") ? null : Scim.text(value, "externalId", 500, false));
            case "id", "schemas", "meta" -> { /* read only, sent back by some providers: nothing to change */ }
            default -> throw Scim.invalid("invalidPath", "A Group's attributes are displayName, externalId and members.");
        }
    }

    private void rename(UUID org, Row row, String name, Map<String, Object> data) {
        if (name.equals(row.name())) return;
        try {
            database.update("UPDATE teams SET name = ?, updated_at = now() WHERE id = ?", name, row.id());
        } catch (DuplicateKeyException taken) {
            throw Scim.uniqueness("Another team already has this name.");
        }
        data.put("name", Map.of("from", row.name(), "to", name));
    }

    private void externalId(Row row, String externalId) {
        database.update("UPDATE teams SET scim_external_id = ? WHERE id = ?", externalId, row.id());
    }

    /** Adds the org's members among the ids; others are skipped. */
    private void add(UUID org, UUID team, List<String> ids, Members members) {
        for (String value : new LinkedHashSet<>(ids)) {
            UUID user = uuid(value);
            if (user == null || !member(org, user)) {
                members.skipped().add(value);
                continue;
            }
            if (database.update("INSERT INTO team_members (org_id, team_id, user_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                    org, team, user) == 1) members.added().add(user.toString());
        }
        long size = database.queryForObject("SELECT count(*) FROM team_members WHERE team_id = ?", Long.class, team);
        if (size > MAX_MEMBERS) throw Scim.invalid("invalidValue", "A team has at most " + MAX_MEMBERS + " people.");
    }

    private void remove(UUID org, UUID team, List<String> ids, Members members) {
        for (String value : new LinkedHashSet<>(ids)) {
            UUID user = uuid(value);
            if (user != null && database.update("DELETE FROM team_members WHERE team_id = ? AND user_id = ?", team, user) == 1) {
                members.removed().add(user.toString());
            }
        }
    }

    private void set(UUID org, UUID team, List<String> ids, Members members) {
        var keep = new LinkedHashSet<String>();
        for (String value : ids) {
            UUID user = uuid(value);
            if (user != null) keep.add(user.toString());
        }
        var current = database.queryForList("SELECT user_id FROM team_members WHERE team_id = ?", UUID.class, team);
        remove(org, team, current.stream().map(UUID::toString).filter(user -> !keep.contains(user)).toList(), members);
        add(org, team, ids, members);
    }

    /** The `value`s of a member list (`[{value}]`, or one `{value}`). */
    private static List<String> values(JsonNode node) {
        var out = new ArrayList<String>();
        if (node == null || node.isNull()) return out;
        if (node.isObject()) node = json(node);
        if (!node.isArray()) throw Scim.invalid("invalidValue", "`members` is a list of {value}.");
        if (node.size() > 1000) throw Scim.invalid("tooMany", "At most 1,000 members a request.");
        for (JsonNode member : node) {
            String value = member.path("value").asText("");
            if (value.isEmpty()) throw Scim.invalid("invalidValue", "Each member has a `value`.");
            out.add(value);
        }
        return out;
    }

    private static JsonNode json(JsonNode single) {
        return com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.arrayNode().add(single);
    }

    private boolean member(UUID org, UUID user) {
        return Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
                    WHERE m.org_id = ? AND m.user_id = ? AND u.deleted_at IS NULL)
                """, Boolean.class, org, user));
    }

    private static UUID uuid(String value) {
        try {
            return UUID.fromString(value);
        } catch (IllegalArgumentException notOurs) {
            return null;
        }
    }

    private static String displayName(JsonNode value) {
        String name = Scim.text(value, "displayName", 200, true);
        if (name == null || name.isEmpty()) throw Scim.invalid("invalidValue", "A team needs a name.");
        return name;
    }

    private static void put(Map<String, Object> data, Members members) {
        if (!members.added().isEmpty()) data.put("added", members.added());
        if (!members.removed().isEmpty()) data.put("removed", members.removed());
        if (!members.skipped().isEmpty()) data.put("skipped", members.skipped());
    }

    private void touch(UUID team) {
        database.update("UPDATE teams SET updated_at = now() WHERE id = ?", team);
    }

    private Row require(UUID org, UUID team) {
        return database.query("SELECT * FROM teams WHERE org_id = ? AND id = ?", ScimGroups::map, org, team).stream().findFirst()
                .orElseThrow(Scim::notFound);
    }

    private void lockOrg(UUID org) {
        if (database.queryForList("SELECT id FROM orgs WHERE id = ? AND status <> 'deleting' FOR NO KEY UPDATE", UUID.class, org)
                .isEmpty()) throw Scim.notFound();
    }

    private ObjectNode view(UUID org, Row row, boolean withMembers) {
        ObjectNode group = json.createObjectNode();
        group.putArray("schemas").add(Scim.GROUP);
        group.put("id", row.id().toString());
        if (row.externalId() != null) group.put("externalId", row.externalId());
        group.put("displayName", row.name());
        if (withMembers) {
            var members = group.putArray("members");
            database.query("""
                    SELECT u.id, u.name FROM team_members t JOIN users u ON u.id = t.user_id AND u.deleted_at IS NULL
                    WHERE t.team_id = ? ORDER BY lower(u.name), u.id
                    """, result -> {
                members.addObject().put("value", result.getObject("id", UUID.class).toString()).put("display", result.getString("name"));
            }, row.id());
        }
        ObjectNode meta = group.putObject("meta");
        meta.put("resourceType", "Group").put("created", row.created().toString()).put("lastModified", row.updated().toString())
                .put("location", tokens.baseUrl() + "/Groups/" + row.id());
        return group;
    }

    private void record(ScimTokens.Caller caller, String action, UUID team, Map<String, ?> data) {
        var payload = new LinkedHashMap<String, Object>(data);
        payload.put("via", "scim");
        payload.put("tokenId", caller.token().toString());
        audit.record(new RequestContext(null, null, caller.org(), null), AuditWriter.ActorKind.SYSTEM, null, action, "team", team,
                json.valueToTree(payload));
    }

    private static Row map(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Row(row.getObject("id", UUID.class), row.getString("name"), row.getString("scim_external_id"),
                row.getObject("created_at", OffsetDateTime.class), row.getObject("updated_at", OffsetDateTime.class));
    }
}
