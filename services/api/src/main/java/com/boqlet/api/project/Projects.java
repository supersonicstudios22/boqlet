package com.boqlet.api.project;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.identity.IdentityService;
import com.boqlet.api.model.Models;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.api.realtime.Notifications;
import com.boqlet.contract.model.*;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Projects {
    private final JdbcTemplate database;
    private final OrgAccess orgs;
    private final ProjectAccess access;
    private final ProjectPresets presets;
    private final EntitlementService limits;
    private final StoredJson json;
    private final AuditWriter audit;
    private final Notifications notifications;
    private final Models models;
    private final SampleCatalogue catalogue;

    Projects(JdbcTemplate database, OrgAccess orgs, ProjectAccess access, ProjectPresets presets,
             EntitlementService limits, StoredJson json, AuditWriter audit, Notifications notifications, Models models,
             SampleCatalogue catalogue) {
        this.catalogue = catalogue;
        this.database = database;
        this.orgs = orgs;
        this.access = access;
        this.presets = presets;
        this.limits = limits;
        this.json = json;
        this.audit = audit;
        this.notifications = notifications;
        this.models = models;
    }

    List<ProjectListItem> list(UUID org, UUID actor, String status, String query) {
        return access.list(org, actor, status, query).stream().map(row -> {
            var item = json.read(json.object(row.project()).toString(), ProjectListItem.class);
            return item.lastActivityAt(row.activity()).counts(counts(row.project().getId()));
        }).toList();
    }

    private ProjectListItemAllOfCounts counts(UUID project) {
        return database.queryForObject("""
                SELECT (SELECT count(*) FROM models WHERE project_id = ? AND NOT archived) AS models,
                    count(*) AS boqs, count(*) FILTER (WHERE b.status = 'confirmed') AS confirmed,
                    count(*) FILTER (WHERE r.status = 'in_review') AS reviews,
                    coalesce(sum((
                        SELECT count(*) FROM run_questions q WHERE q.run_id = r.current_run_id
                            AND (q.question->>'blocking')::boolean
                            AND NOT EXISTS(SELECT 1 FROM decisions d WHERE d.project_id = b.project_id
                                AND d.question_id = q.question_id AND d.superseded_at IS NULL)
                    )),0) AS open,
                    coalesce(sum((
                        SELECT count(*) FROM run_questions q WHERE q.run_id = r.current_run_id
                            AND NOT EXISTS(SELECT 1 FROM decisions d WHERE d.project_id = b.project_id
                                AND d.question_id = q.question_id AND d.superseded_at IS NULL)
                    )),0) AS unanswered
                FROM boqs b JOIN boq_revisions r ON r.id = b.current_revision_id WHERE b.project_id = ? AND NOT b.archived
                """, (row, index) -> new ProjectListItemAllOfCounts().models(row.getInt("models")).boqs(row.getInt("boqs"))
                .confirmedBoqs(row.getInt("confirmed")).revisionsInReview(row.getInt("reviews"))
                .blockingQuestions(row.getInt("open")).openQuestions(row.getInt("unanswered")), project, project);
    }

    /**
     * The org setting `projectCreation` (review C-32): `leads_and_admins` lets owners, admins and people who lead
     * a project of the org create projects; everyone else is refused. A sample project (training) stays open,
     * and leading one doesn't count: everyone may make a sample, so it would lift the restriction (QA BUG-006).
     */
    private void requireProjectCreation(UUID org, UUID actor, OrgRole role, OrgSettings settings) {
        if (settings.getProjectCreation() != OrgSettings.ProjectCreationEnum.LEADS_AND_ADMINS) return;
        if (role == OrgRole.OWNER || role == OrgRole.ADMIN) return;
        boolean leads = Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM project_members pm JOIN projects p ON p.id = pm.project_id
                WHERE pm.org_id = ? AND pm.user_id = ? AND pm.role = 'lead' AND p.status = 'active' AND NOT p.sample)
                """, Boolean.class, org, actor));
        if (!leads) {
            throw new com.boqlet.api.http.ApiException(HttpStatus.FORBIDDEN, "forbidden",
                    "In this organisation, owners, admins and project leads create projects.",
                    Map.of("setting", "projectCreation"));
        }
    }

    /**
     * P70: a person has one active project of each sample in an org; asking again points to it (`409 sample_exists`
     * with its id), so a sample can't be imported over and over outside the project limit. Per person, not per org:
     * a sample is seen only by its members, so another person's would be a project they can't open.
     */
    private void requireNewSample(UUID org, UUID actor, String sampleId) {
        if (catalogue.entry(sampleId) == null) {
            throw new com.boqlet.api.http.ApiException(HttpStatus.BAD_REQUEST, "invalid_body", "There is no such sample.", Map.of("field", "sample"));
        }
        database.query("""
                SELECT p.id FROM projects p JOIN sample_projects s ON s.project_id = p.id
                WHERE p.org_id = ? AND p.status = 'active' AND s.catalogue_id = ? AND s.created_by = ? LIMIT 1
                """, (row, index) -> row.getObject(1, UUID.class), org, sampleId, actor).stream().findFirst().ifPresent(existing -> {
            throw new com.boqlet.api.http.ApiException(HttpStatus.CONFLICT, "sample_exists",
                    "You already have a project of this sample.", Map.of("projectId", existing));
        });
    }

    /** P70: a sample project's `sampleSource`, or null for a project of the firm's own. */
    SampleSource sampleSource(UUID project) {
        return database.query("SELECT catalogue_id, fetched, fetch_attempts, fetch_error FROM sample_projects WHERE project_id = ?", (row, index) -> {
            var entry = catalogue.entry(row.getString(1));
            if (entry == null) return null;
            var status = row.getBoolean(2) ? SampleSource.StatusEnum.READY
                    : row.getInt(3) >= SampleFetcher.MAX_ATTEMPTS ? SampleSource.StatusEnum.FAILED : SampleSource.StatusEnum.FETCHING;
            return catalogue.source(entry, status, status == SampleSource.StatusEnum.READY ? null : row.getString(4));
        }, project).stream().filter(java.util.Objects::nonNull).findFirst().orElse(null);
    }

    /** Review E-36: the defaults {@link #create} takes when the request names none, for the creation form's pickers. */
    ProjectDefaults newDefaults(UUID org, UUID actor, String locale) {
        OrgSettings settings = orgs.require(org, actor).org().getSettings();
        return presets.defaults(org, first(locale, settings.getDefaultLocale(), "en"));
    }

    @Transactional
    public Project create(UUID org, UUID actor, ProjectCreate request) {
        var scope = orgs.lock(org, actor);
        OrgSettings settings = scope.org().getSettings();
        String sampleId = request.getSample() == null ? null : request.getSample().getValue();
        boolean sample = sampleId != null;
        boolean duplex = "duplex".equals(sampleId);
        if (sample) requireNewSample(org, actor, sampleId);
        if (!sample) requireProjectCreation(org, actor, scope.role(), settings);
        if (!sample) limits.checkCapacity(org, actor, "activeProjects", limits.activeProjects(org));
        UUID project = Ids.newId();
        UUID dictionary = Ids.newId();
        String name = name(request.getName());
        String locale = first(request.getLocale(), settings.getDefaultLocale(), "en");
        ProjectDefaults defaults = duplex ? presets.sampleDefaults() : sample ? presets.catalogueSampleDefaults()
                : request.getDefaults() == null ? presets.defaults(org, locale) : request.getDefaults();
        presets.validate(org, project, defaults);
        // Review D-29: defaults the request chose are checked against the org's preset policy; the org's own are not.
        if (!sample && request.getDefaults() != null) presets.checkPolicy(org, defaults, presets.defaults(org, locale));
        database.update("""
                INSERT INTO projects (id, org_id, name, code, client, location, currency, unit_system, locale,
                                      defaults, project_dictionary_id, sample)
                VALUES (?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, CAST(? AS jsonb), ?, ?)
                """, project, org, name, request.getCode(), request.getClient(), encode(request.getLocation()),
                first(request.getCurrency(), settings.getDefaultCurrency(), "EUR"),
                first(request.getUnitSystem() == null ? null : request.getUnitSystem().getValue(),
                        settings.getDefaultUnitSystem() == null ? null : settings.getDefaultUnitSystem().getValue(), "metric"),
                locale, encode(defaults), dictionary, sample);
        presets.createDictionary(org, project, actor, dictionary, name);
        long seats = limits.seats(org);
        database.update("INSERT INTO project_members (org_id, project_id, user_id, role) VALUES (?, ?, ?, 'lead')", org, project, actor);
        limits.checkSeatsAdded(org, actor, seats);
        record(org, project, actor, "project.created", "project", project, Map.of("name", name, "sample", sample));
        var created = access.require(project, actor);
        if (duplex) {
            var model = models.seedDuplex(created, actor);
            database.update("""
                    INSERT INTO sample_projects (project_id, model_version_id, created_by, catalogue_id, fetched)
                    VALUES (?, ?, ?, 'duplex', true)
                    """, project, model, actor);
        } else if (sample) {
            // P70: the files are fetched from their source in the background (SampleFetcher); the project shows
            // `sampleSource.status` = fetching until they are in.
            database.update("INSERT INTO sample_projects (project_id, created_by, catalogue_id, fetched) VALUES (?, ?, ?, false)",
                    project, actor, sampleId);
            return access.require(project, actor);
        }
        return created;
    }

    @Transactional
    public Project update(UUID project, UUID actor, ProjectUpdate request) {
        Project current = access.lock(project, actor, "edit");
        String name = request.getName() == null ? current.getName() : name(request.getName());
        if (request.getDefaults() != null) {
            presets.validate(current.getOrgId(), project, request.getDefaults());
            if (!Boolean.TRUE.equals(current.getSample())) presets.checkPolicy(current.getOrgId(), request.getDefaults(), current.getDefaults());
        }
        database.update("""
                UPDATE projects SET name = ?, code = coalesce(?, code), client = coalesce(?, client),
                    location = coalesce(CAST(? AS jsonb), location), currency = coalesce(?, currency),
                    unit_system = coalesce(?, unit_system), locale = coalesce(?, locale),
                    defaults = coalesce(CAST(? AS jsonb), defaults), updated_at = now() WHERE id = ?
                """, name, request.getCode(), request.getClient(), encode(request.getLocation()), request.getCurrency(),
                request.getUnitSystem() == null ? null : request.getUnitSystem().getValue(), request.getLocale(),
                encode(request.getDefaults()), project);
        record(current.getOrgId(), project, actor, "project.updated", "project", project, Map.of());
        return access.require(project, actor);
    }

    @Transactional
    public Project status(UUID project, UUID actor, Project.StatusEnum status) {
        Project current = access.lock(project, actor, "archive");
        UUID org = current.getOrgId();
        boolean planLocked = Boolean.TRUE.equals(current.getLockedByPlan());
        if (current.getStatus() == status) {
            // Review D-17: archiving a project the plan made read-only makes it a person's archive: an upgrade leaves it.
            if (!planLocked) return current;
            database.update("UPDATE projects SET plan_locked_at = NULL, updated_at = now() WHERE id = ?", project);
            record(org, project, actor, "project.archived", "project", project, Map.of("lockedByPlan", true));
            return access.require(project, actor);
        }
        if (status == Project.StatusEnum.ACTIVE && !Boolean.TRUE.equals(current.getSample())) {
            limits.checkCapacity(org, actor, "activeProjects", limits.activeProjects(org));
        }
        database.update("UPDATE projects SET status = ?, plan_locked_at = NULL, updated_at = now() WHERE id = ?", status.getValue(), project);
        record(org, project, actor, status == Project.StatusEnum.ACTIVE ? "project.restored" : "project.archived",
                "project", project, planLocked ? Map.of("lockedByPlan", true) : Map.of());
        return access.require(project, actor);
    }

    List<ProjectMember> members(UUID project, UUID actor) {
        access.require(project, actor);
        return queryMembers(project, null);
    }

    @Transactional
    public ProjectMember addMember(UUID project, UUID actor, UUID user, ProjectRole role) {
        Project visible = access.lock(project, actor, "manageMembers");
        UUID org = visible.getOrgId();
        long seats = limits.seats(org);
        int joined = database.update("""
                INSERT INTO project_members (org_id, project_id, user_id, role, added_by)
                SELECT m.org_id, ?, m.user_id, ?, ? FROM memberships m JOIN users u ON u.id = m.user_id
                WHERE m.org_id = ? AND m.user_id = ? AND u.deleted_at IS NULL
                ON CONFLICT DO NOTHING
                """, project, role.getValue(), actor, org, user);
        if (joined == 0) {
            if (queryMembers(project, user).isEmpty()) {
                throw ProjectAccess.error(HttpStatus.CONFLICT, "not_org_member", "Only organisation members can join a project.");
            }
            throw ProjectAccess.error(HttpStatus.CONFLICT, "already_member", "Already a project member.");
        }
        // Review D-20: on a plan with free viewer or approver seats, a member's first other project role needs a seat.
        limits.checkSeatsAdded(org, actor, seats);
        record(org, project, actor, "project.member_added", "user", user, Map.of("role", role.getValue()));
        if (!actor.equals(user)) {
            String by = database.queryForObject("SELECT name FROM users WHERE id = ?", String.class, actor);
            notifications.send(user, org, project, "project_member.added", "membership",
                    Map.of("project", visible.getName(), "role", role.getValue(), "by", by == null ? "" : by),
                    notifications.projectUrl(org, project), "project", project);
        }
        return member(project, user);
    }

    /**
     * Review D-31 (LEAD-014): staff a project in one step: people (with the role chosen), teams (each person with the
     * team's default role) and another project's members (with their role there); a role in the request applies to
     * everyone. The first source that names a person decides their role. Someone already on the project keeps their
     * role (a team's role is a default, the project role wins); someone not in the org is skipped. The seat check of
     * D-20 runs once for the whole batch; each added person is told and audited, as with one.
     */
    @Transactional
    public ProjectMembersAdded addMembers(UUID project, UUID actor, AddProjectMembersRequest request) {
        Project visible = access.lock(project, actor, "manageMembers");
        UUID org = visible.getOrgId();
        ProjectRole forced = request.getRole();
        var wanted = new LinkedHashMap<UUID, ProjectRole>();
        var via = new HashMap<UUID, String>();
        // Review E-38: the team that brought each person in (the first source that names a person decides, as for the role).
        var viaTeam = new HashMap<UUID, UUID>();
        var teamNames = new HashMap<UUID, String>();
        List<UUID> people = request.getUserIds() == null ? List.of() : request.getUserIds();
        if (!people.isEmpty() && forced == null) {
            throw ProjectAccess.error(HttpStatus.BAD_REQUEST, "invalid_body", "Choose the role for the people you add.");
        }
        for (UUID user : people) {
            if (wanted.putIfAbsent(user, forced) == null) via.put(user, "people");
        }
        List<UUID> teams = request.getTeamIds() == null ? List.of() : List.copyOf(new LinkedHashSet<>(request.getTeamIds()));
        if (!teams.isEmpty()) {
            database.query("SELECT id, name FROM teams WHERE org_id = ? AND id = ANY (CAST(? AS uuid[]))",
                    row -> { teamNames.put(row.getObject(1, UUID.class), row.getString(2)); }, org, uuids(teams));
            if (teamNames.size() != teams.size()) throw ProjectAccess.error(HttpStatus.NOT_FOUND, "not_found", "The team was not found.");
            for (UUID team : teams) {
                database.query("""
                        SELECT tm.user_id, t.default_role FROM team_members tm JOIN teams t ON t.id = tm.team_id
                        JOIN users u ON u.id = tm.user_id AND u.deleted_at IS NULL
                        WHERE tm.team_id = ? ORDER BY lower(u.name), u.id
                        """, row -> {
                    UUID user = row.getObject(1, UUID.class);
                    if (wanted.putIfAbsent(user, forced != null ? forced : ProjectRole.fromValue(row.getString(2))) == null) {
                        via.put(user, "team");
                        viaTeam.put(user, team);
                    }
                }, team);
            }
        }
        UUID source = request.getFromProjectId();
        if (source != null) {
            if (source.equals(project)) throw ProjectAccess.error(HttpStatus.BAD_REQUEST, "invalid_body", "Choose another project to copy from.");
            if (!org.equals(access.require(source, actor).getOrgId())) {
                throw ProjectAccess.error(HttpStatus.NOT_FOUND, "not_found", "The project was not found.");
            }
            database.query("""
                    SELECT m.user_id, m.role FROM project_members m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
                    WHERE m.project_id = ? ORDER BY lower(u.name), u.id
                    """, row -> {
                UUID user = row.getObject(1, UUID.class);
                if (wanted.putIfAbsent(user, forced != null ? forced : ProjectRole.fromValue(row.getString(2))) == null) via.put(user, "project");
            }, source);
        }
        if (wanted.isEmpty()) throw ProjectAccess.error(HttpStatus.BAD_REQUEST, "invalid_body", "There is no one to add.");
        if (wanted.size() > MAX_BULK) {
            throw ProjectAccess.error(HttpStatus.BAD_REQUEST, "invalid_body", "Add at most " + MAX_BULK + " people at once.");
        }
        var already = new HashSet<>(database.queryForList("SELECT user_id FROM project_members WHERE project_id = ?", UUID.class, project));
        var inOrg = new HashSet<>(database.queryForList("""
                SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id
                WHERE m.org_id = ? AND u.deleted_at IS NULL AND m.user_id = ANY (CAST(? AS uuid[]))
                """, UUID.class, org, uuids(wanted.keySet())));
        long seats = limits.seats(org);
        var added = new ArrayList<UUID>();
        var skipped = new ArrayList<SkippedMember>();
        for (var entry : wanted.entrySet()) {
            UUID user = entry.getKey();
            if (already.contains(user)) skipped.add(new SkippedMember(user, SkippedMember.ReasonEnum.ALREADY_MEMBER));
            else if (!inOrg.contains(user)) skipped.add(new SkippedMember(user, SkippedMember.ReasonEnum.NOT_ORG_MEMBER));
            else {
                UUID team = viaTeam.get(user);
                database.update("""
                        INSERT INTO project_members (org_id, project_id, user_id, role, added_by, via_team_id, via_team_name)
                        VALUES (?, ?, ?, ?, ?, ?, ?)
                        """, org, project, user, entry.getValue().getValue(), actor, team, team == null ? null : teamNames.get(team));
                added.add(user);
            }
        }
        // Review D-20: one check for the batch, as for one person: refused as a whole when it goes over the plan's seats.
        limits.checkSeatsAdded(org, actor, seats);
        String by = database.queryForObject("SELECT name FROM users WHERE id = ?", String.class, actor);
        for (UUID user : added) {
            String role = wanted.get(user).getValue();
            record(org, project, actor, "project.member_added", "user", user, Map.of("role", role, "via", via.get(user)));
            if (!actor.equals(user)) {
                notifications.send(user, org, project, "project_member.added", "membership",
                        Map.of("project", visible.getName(), "role", role, "by", by == null ? "" : by),
                        notifications.projectUrl(org, project), "project", project);
            }
        }
        var members = queryMembers(project, null).stream().filter(m -> added.contains(m.getUser().getId())).toList();
        return new ProjectMembersAdded(new ArrayList<>(members), skipped);
    }

    /**
     * Review D-31: several people off a project at once (offboarding). The project keeps a lead (`409 last_lead`, nothing
     * removed); people who weren't on it are ignored.
     */
    @Transactional
    public ProjectMembersRemoved removeMembers(UUID project, UUID actor, List<UUID> users) {
        UUID org = access.lock(project, actor, "manageMembers").getOrgId();
        if (users == null || users.isEmpty()) throw ProjectAccess.error(HttpStatus.BAD_REQUEST, "invalid_body", "Choose who to remove.");
        if (users.size() > MAX_BULK) {
            throw ProjectAccess.error(HttpStatus.BAD_REQUEST, "invalid_body", "Remove at most " + MAX_BULK + " people at once.");
        }
        var removed = database.queryForList("""
                DELETE FROM project_members WHERE project_id = ? AND user_id = ANY (CAST(? AS uuid[])) RETURNING user_id
                """, UUID.class, project, uuids(new LinkedHashSet<>(users)));
        if (database.queryForObject("SELECT count(*) FROM project_members WHERE project_id = ? AND role = 'lead'", Long.class, project) == 0) {
            throw ProjectAccess.error(HttpStatus.CONFLICT, "last_lead", "A project needs at least one lead.");
        }
        for (UUID user : removed) record(org, project, actor, "project.member_removed", "user", user, Map.of("bulk", true));
        return new ProjectMembersRemoved(new ArrayList<>(removed));
    }

    /** At most this many people in one bulk add or remove (the contract's `maxItems`). */
    private static final int MAX_BULK = 500;

    /** A uuid[] literal for `CAST(? AS uuid[])`, as the rest of the backend binds id lists. */
    private static String uuids(Collection<UUID> ids) {
        return "{" + String.join(",", ids.stream().map(UUID::toString).toList()) + "}";
    }

    @Transactional
    public ProjectMember updateMember(UUID project, UUID actor, UUID user, ProjectRole role) {
        UUID org = access.lock(project, actor, "manageMembers").getOrgId();
        ProjectRole previous = member(project, user).getRole();
        if (role != ProjectRole.LEAD) keepLead(project, previous);
        long seats = limits.seats(org);
        database.update("UPDATE project_members SET role = ? WHERE project_id = ? AND user_id = ?",
                role.getValue(), project, user);
        limits.checkSeatsAdded(org, actor, seats);
        record(org, project, actor, "project.member_role_changed", "user", user,
                Map.of("from", previous.getValue(), "to", role.getValue()));
        return member(project, user);
    }

    @Transactional
    public void removeMember(UUID project, UUID actor, UUID user) {
        UUID org = access.lock(project, actor, "manageMembers").getOrgId();
        keepLead(project, member(project, user).getRole());
        database.update("DELETE FROM project_members WHERE project_id = ? AND user_id = ?", project, user);
        record(org, project, actor, "project.member_removed", "user", user, Map.of());
    }

    private List<ProjectMember> queryMembers(UUID project, UUID user) {
        String select = """
                SELECT u.*, m.role, m.added_by, by_user.name AS adder_name, CASE WHEN by_user.deleted_at IS NULL THEN by_user.email END AS adder_email,
                    m.via_team_id, coalesce(t.name, m.via_team_name) AS via_team
                FROM project_members m JOIN users u ON u.id = m.user_id
                LEFT JOIN users by_user ON by_user.id = m.added_by
                LEFT JOIN teams t ON t.id = m.via_team_id
                WHERE m.project_id = ? AND u.deleted_at IS NULL
                """;
        return database.query(select + (user == null ? " ORDER BY u.name, u.id" : " AND m.user_id = ?"), (row, index) -> {
            var member = new ProjectMember(IdentityService.mapUser(row, index), ProjectRole.fromValue(row.getString("role")));
            if (row.getString("adder_name") != null) member.setAddedBy(
                    new UserRef(row.getObject("added_by", UUID.class), row.getString("adder_name")).email(row.getString("adder_email")));
            if (row.getString("via_team") != null) member.setViaTeam(
                    new ProjectMemberViaTeam(row.getString("via_team")).id(row.getObject("via_team_id", UUID.class)));
            return member;
        }, user == null ? new Object[]{project} : new Object[]{project, user});
    }

    private ProjectMember member(UUID project, UUID user) {
        return queryMembers(project, user).stream().findFirst().orElseThrow(() ->
                ProjectAccess.error(HttpStatus.NOT_FOUND, "not_found", "The project member was not found."));
    }

    private void keepLead(UUID project, ProjectRole role) {
        if (role == ProjectRole.LEAD && database.queryForObject(
                "SELECT count(*) FROM project_members WHERE project_id = ? AND role = 'lead'", Long.class, project) <= 1) {
            throw ProjectAccess.error(HttpStatus.CONFLICT, "last_lead", "A project needs at least one lead.");
        }
    }

    private void record(UUID org, UUID project, UUID actor, String action, String type, UUID subject, Map<String, ?> data) {
        audit.record(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER,
                project, action, type, subject, json.object(data));
    }

    private String encode(Object value) {
        return value == null ? null : json.object(value).toString();
    }

    private static String name(String value) {
        if (value.isBlank()) throw ProjectAccess.error(HttpStatus.BAD_REQUEST, "invalid_body", "The name can't be empty.");
        return value.strip();
    }

    private static String first(String requested, String configured, String fallback) {
        return requested != null ? requested : configured != null ? configured : fallback;
    }
}
