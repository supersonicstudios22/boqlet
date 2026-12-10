package com.boqlet.api.org;

import static com.boqlet.contract.model.OrgRole.ADMIN;
import static com.boqlet.contract.model.OrgRole.OWNER;

import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.ProjectRole;
import com.boqlet.contract.model.Team;
import com.boqlet.contract.model.TeamCreate;
import com.boqlet.contract.model.TeamUpdate;
import com.boqlet.contract.model.UserRef;
import java.util.*;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Review D-31 (LEAD-014, FM-101): an org's teams, each a named group of members with a default project role. Owners and
 * admins manage them; every member reads them (a lead adds a team to a project). A team is only a way to staff: adding
 * it to a project adds its members at that moment (`Projects.addMembers`); later changes to the team don't follow.
 */
@Service
public class Teams {
    /** At most this many people per team (the contract's `maxItems`). */
    static final int MAX_MEMBERS = 500;

    private final JdbcTemplate database;
    private final OrgAccess access;
    private final Orgs orgs;

    Teams(JdbcTemplate database, OrgAccess access, Orgs orgs) {
        this.database = database;
        this.access = access;
        this.orgs = orgs;
    }

    List<Team> list(UUID org, UUID actor) {
        access.require(org, actor);
        return read(org, null);
    }

    @Transactional
    Team create(UUID org, UUID actor, TeamCreate request) {
        access.lock(org, actor, OWNER, ADMIN);
        UUID id = Ids.newId();
        try {
            database.update("INSERT INTO teams (id, org_id, name, default_role, created_by) VALUES (?, ?, ?, ?, ?)",
                    id, org, name(request.getName()), request.getDefaultRole().getValue(), actor);
        } catch (DuplicateKeyException taken) {
            throw nameTaken();
        }
        setMembers(org, id, request.getMemberIds());
        orgs.record(org, actor, "team.created", "team", id, Map.of("name", request.getName().strip(),
                "defaultRole", request.getDefaultRole().getValue(), "members", size(request.getMemberIds())));
        return one(org, id);
    }

    @Transactional
    Team update(UUID id, UUID actor, TeamUpdate request) {
        UUID org = orgOf(id);
        access.lock(org, actor, OWNER, ADMIN);
        var before = one(org, id);
        try {
            database.update("""
                    UPDATE teams SET name = coalesce(?, name), default_role = coalesce(?, default_role), updated_at = now()
                    WHERE id = ?
                    """, request.getName() == null ? null : name(request.getName()),
                    request.getDefaultRole() == null ? null : request.getDefaultRole().getValue(), id);
        } catch (DuplicateKeyException taken) {
            throw nameTaken();
        }
        if (request.getMemberIds() != null) setMembers(org, id, request.getMemberIds());
        var after = one(org, id);
        var data = new LinkedHashMap<String, Object>();
        if (!before.getName().equals(after.getName())) data.put("name", Map.of("from", before.getName(), "to", after.getName()));
        if (before.getDefaultRole() != after.getDefaultRole()) {
            data.put("defaultRole", Map.of("from", before.getDefaultRole().getValue(), "to", after.getDefaultRole().getValue()));
        }
        var was = before.getMembers().stream().map(UserRef::getId).toList();
        var now = after.getMembers().stream().map(UserRef::getId).toList();
        var added = now.stream().filter(u -> !was.contains(u)).map(UUID::toString).toList();
        var removed = was.stream().filter(u -> !now.contains(u)).map(UUID::toString).toList();
        if (!added.isEmpty()) data.put("added", added);
        if (!removed.isEmpty()) data.put("removed", removed);
        orgs.record(org, actor, "team.updated", "team", id, data);
        return after;
    }

    @Transactional
    void delete(UUID id, UUID actor) {
        UUID org = orgOf(id);
        access.lock(org, actor, OWNER, ADMIN);
        var team = one(org, id);
        database.update("DELETE FROM teams WHERE id = ?", id);
        orgs.record(org, actor, "team.deleted", "team", id, Map.of("name", team.getName()));
    }

    /** A team's members and default role, for adding it to a project (any member of its org may read it). */
    public Team require(UUID org, UUID id) {
        return read(org, id).stream().findFirst().orElseThrow(() -> OrgAccess.missing("team"));
    }

    private Team one(UUID org, UUID id) {
        return require(org, id);
    }

    private UUID orgOf(UUID team) {
        return database.queryForList("SELECT org_id FROM teams WHERE id = ?", UUID.class, team).stream().findFirst()
                .orElseThrow(() -> OrgAccess.missing("team"));
    }

    /** Replaces the team's members; every one must be a member of the org (`400 not_org_member` names those who aren't). */
    private void setMembers(UUID org, UUID team, List<UUID> members) {
        var wanted = new LinkedHashSet<>(members == null ? List.<UUID>of() : members);
        if (wanted.size() > MAX_MEMBERS) throw Orgs.failure(HttpStatus.BAD_REQUEST, "invalid_body", "A team has at most " + MAX_MEMBERS + " people.");
        if (!wanted.isEmpty()) {
            var known = new HashSet<>(database.queryForList("""
                    SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id
                    WHERE m.org_id = ? AND u.deleted_at IS NULL AND m.user_id = ANY (CAST(? AS uuid[]))
                    """, UUID.class, org, uuids(wanted)));
            var strangers = wanted.stream().filter(u -> !known.contains(u)).map(UUID::toString).toList();
            if (!strangers.isEmpty()) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "not_org_member", "Only organisation members can be in a team.",
                        Map.of("userIds", strangers));
            }
        }
        database.update("DELETE FROM team_members WHERE team_id = ? AND NOT (user_id = ANY (CAST(? AS uuid[])))", team, uuids(wanted));
        for (UUID user : wanted) {
            database.update("INSERT INTO team_members (org_id, team_id, user_id) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", org, team, user);
        }
    }

    private List<Team> read(UUID org, UUID id) {
        var teams = new LinkedHashMap<UUID, Team>();
        database.query("SELECT * FROM teams WHERE org_id = ?" + (id == null ? " ORDER BY lower(name), id" : " AND id = ?"), row -> {
            UUID team = row.getObject("id", UUID.class);
            teams.put(team, new Team(team, org, row.getString("name"), ProjectRole.fromValue(row.getString("default_role")), new ArrayList<>()));
        }, id == null ? new Object[]{org} : new Object[]{org, id});
        if (teams.isEmpty()) return List.of();
        database.query("""
                SELECT t.team_id, u.id, u.name, u.email FROM team_members t JOIN users u ON u.id = t.user_id AND u.deleted_at IS NULL
                WHERE t.team_id = ANY (CAST(? AS uuid[])) ORDER BY lower(u.name), u.id
                """, row -> {
            teams.get(row.getObject("team_id", UUID.class)).getMembers()
                    .add(new UserRef(row.getObject("id", UUID.class), row.getString("name")).email(row.getString("email")));
        }, uuids(teams.keySet()));
        return List.copyOf(teams.values());
    }

    /** A uuid[] literal for `CAST(? AS uuid[])`, as the rest of the backend binds id lists. */
    static String uuids(Collection<UUID> ids) {
        return "{" + String.join(",", ids.stream().map(UUID::toString).toList()) + "}";
    }

    private static String name(String value) {
        String name = value == null ? "" : value.strip();
        if (name.isEmpty()) throw Orgs.failure(HttpStatus.BAD_REQUEST, "invalid_body", "A team needs a name.");
        return name;
    }

    private static int size(List<?> list) {
        return list == null ? 0 : list.size();
    }

    private static ApiException nameTaken() {
        return Orgs.failure(HttpStatus.CONFLICT, "team_name_taken", "Another team already has this name.");
    }
}
