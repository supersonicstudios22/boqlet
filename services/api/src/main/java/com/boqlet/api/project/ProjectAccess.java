package com.boqlet.api.project;

import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.model.Project;
import com.boqlet.contract.model.ProjectDefaults;
import com.boqlet.contract.model.ProjectLocation;
import com.boqlet.contract.model.ProjectRole;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import static com.boqlet.contract.model.ProjectRole.*;

@Service
public class ProjectAccess {
    /**
     * The projects one user may open (one parameter: the user): owners and admins every one of their orgs', others
     * theirs. A library editor also opens the org's sample projects, as a viewer when they have no role there
     * (D319, QA BUG-025): the setup wizard and the Library preview on the sample, and they may run both.
     */
    private static final String VISIBLE = """
            FROM projects p JOIN orgs o ON o.id = p.org_id
            JOIN memberships m ON m.org_id = p.org_id AND m.user_id = ?
            LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = m.user_id
            WHERE o.status <> 'deleting' AND (m.role IN ('owner', 'admin') OR pm.role IS NOT NULL
                OR (p.sample AND m.role = 'library_editor'))
            """;
    private static final String READ = """
            SELECT p.*, CASE WHEN m.role IN ('owner', 'admin') THEN 'lead' ELSE coalesce(pm.role, 'viewer') END AS effective_role,
                   coalesce((SELECT max(a.created_at) FROM audit_events a WHERE a.project_id = p.id), p.updated_at) AS activity
            """ + VISIBLE;
    /**
     * The same projects as `require` and `list` see, as a subquery of ids and names for other readers (the org search,
     * review C-09): parameters the user, then the org. One condition, so a search can't show more than a list.
     */
    public static final String VISIBLE_IN_ORG = "SELECT p.id, p.name, p.status " + VISIBLE + " AND p.org_id = ?";

    /**
     * What an archived project still allows (permissions.md, P54): reading, unarchiving it (`archive`, Q53) and
     * revoking its share links (`revokeShares`, Q42). Promoting a name answer is an org action and stays allowed too.
     * A project the plan made read-only after a downgrade is archived too (`lockedByPlan`, review D-17), so the same
     * checks, here, in `BoqAccess`, `Decisions` and `PresetMoves`, keep it read-only.
     */
    private static final Set<String> ARCHIVED_ACTIONS = Set.of("view", "seeAudit", "archive", "revokeShares");
    private static final Set<ProjectRole> EDITING = Set.of(LEAD, ESTIMATOR);
    private static final Set<ProjectRole> APPROVAL = Set.of(LEAD, APPROVER);
    private static final Map<String, Set<ProjectRole>> ACTIONS = Map.ofEntries(
            Map.entry("view", Set.of(values())), Map.entry("edit", Set.of(LEAD)), Map.entry("archive", Set.of(LEAD)),
            Map.entry("manageMembers", Set.of(LEAD)), Map.entry("editModels", EDITING), Map.entry("editBoqs", EDITING),
            Map.entry("answerQuestions", EDITING), Map.entry("editLines", EDITING), Map.entry("editPresets", EDITING),
            Map.entry("saveVersion", EDITING), Map.entry("approve", APPROVAL), Map.entry("confirm", APPROVAL),
            Map.entry("reopen", Set.of(LEAD)), Map.entry("share", Set.of(LEAD, ESTIMATOR, APPROVER)),
            Map.entry("revokeShares", APPROVAL), Map.entry("seeAudit", APPROVAL));

    private final JdbcTemplate database;
    private final StoredJson json;
    private final OrgAccess orgs;
    private final com.boqlet.api.billing.EntitlementService entitlements;

    ProjectAccess(JdbcTemplate database, StoredJson json, OrgAccess orgs, com.boqlet.api.billing.EntitlementService entitlements) {
        this.database = database;
        this.json = json;
        this.orgs = orgs;
        this.entitlements = entitlements;
    }

    record Listed(Project project, OffsetDateTime activity) {}

    public Project require(UUID project, UUID actor) {
        Project found = database.query(READ + " AND p.id = ?", this::map, actor, project).stream()
                .findFirst().orElseThrow(ProjectAccess::missing).project();
        com.boqlet.api.http.LogContext.org(found.getOrgId());
        return withApproval(found, approvalOn(found.getOrgId()));
    }

    public Project lock(UUID project, UUID actor, String action) {
        Project visible = require(project, actor);
        orgs.lock(visible.getOrgId(), actor);
        database.queryForObject("SELECT id FROM projects WHERE id = ? FOR NO KEY UPDATE", UUID.class, project);
        Project locked = require(project, actor);
        role(locked, action);
        if (locked.getStatus() == Project.StatusEnum.ARCHIVED && !ARCHIVED_ACTIONS.contains(action)) {
            throw error(HttpStatus.CONFLICT, "project_archived", "The project is archived and read-only.");
        }
        return locked;
    }

    List<Listed> list(UUID org, UUID actor, String status, String query) {
        orgs.require(org, actor);
        String sql = READ + " AND p.org_id = ?";
        var params = new ArrayList<>(List.of((Object) actor, org));
        if (status != null) {
            sql += " AND p.status = ?";
            params.add(status);
        }
        if (query != null && !query.isBlank()) {
            sql += " AND (strpos(lower(p.name), ?) > 0 OR strpos(lower(p.code), ?) > 0 OR strpos(lower(p.client), ?) > 0)";
            String lower = query.toLowerCase(Locale.ROOT);
            params.addAll(List.of(lower, lower, lower));
        }
        boolean approval = approvalOn(org);
        var listed = database.query(sql + " ORDER BY activity DESC, p.id", this::map, params.toArray());
        listed.forEach(item -> withApproval(item.project(), approval));
        return listed;
    }

    /**
     * The keys `approve` and `confirm` follow the org's approval setting (permissions.md, TF-015): with approval
     * off nobody approves and only the lead confirms, as the BoQ's revision keys already say.
     */
    private static Project withApproval(Project project, boolean approval) {
        if (!approval) {
            project.getPermissions().put("approve", false);
            if (project.getMyRole() != LEAD) project.getPermissions().put("confirm", false);
        }
        return project;
    }

    /** Approval is on when the org asks for it and its plan has the workflow (as `BoqAccess.approval`). */
    private boolean approvalOn(UUID org) {
        return Boolean.TRUE.equals(database.queryForObject(
                "SELECT coalesce((settings->>'approvalRequired')::boolean, false) FROM orgs WHERE id = ?", Boolean.class, org))
                && entitlements.enabled(org, "approvalWorkflow");
    }

    /**
     * BR-62 (D320, QA BUG-120): is a job that reads these model versions the sample's own work, which is not billed?
     * Only on a sample project, and only when every version is the one the sample was made with: a model the firm
     * uploaded there is the firm's work, metered like any other (or a sample would be a way around the limit).
     */
    public boolean sampleWork(Project project, Collection<UUID> modelVersions) {
        if (!Boolean.TRUE.equals(project.getSample()) || modelVersions.isEmpty()) return false;
        var own = database.queryForList("SELECT model_version_id FROM sample_projects WHERE project_id = ?", UUID.class, project.getId());
        return !own.isEmpty() && own.containsAll(modelVersions);
    }

    /**
     * May the actor edit a preset that reaches this project: an org library editor (owner, admin, library_editor;
     * org presets) or one of the project's editors (`editPresets`, its project-layer presets). Otherwise 403 with
     * `required: estimator` (review A-35: unsaved dictionaries run on the shared engine).
     */
    public void presetEditor(Project project, UUID actor) {
        var role = orgs.require(project.getOrgId(), actor).role();
        if (role == com.boqlet.contract.model.OrgRole.OWNER || role == com.boqlet.contract.model.OrgRole.ADMIN
                || role == com.boqlet.contract.model.OrgRole.LIBRARY_EDITOR) return;
        role(project, "editPresets");
    }

    /**
     * Who may review a version of this project (review B-14): every org member whose effective project role is
     * lead or approver, as {@code READ} computes it (org owners and admins act as lead, members or not). The
     * submit check and the reviewer picker both use this; {@code role} is the effective role, by name.
     */
    public List<com.boqlet.contract.model.ProjectMember> reviewerCandidates(UUID project) {
        return database.query("""
                SELECT u.*, CASE WHEN m.role IN ('owner', 'admin') THEN 'lead' ELSE pm.role END AS effective_role
                FROM projects p JOIN memberships m ON m.org_id = p.org_id JOIN users u ON u.id = m.user_id
                LEFT JOIN project_members pm ON pm.project_id = p.id AND pm.user_id = m.user_id
                WHERE p.id = ? AND u.deleted_at IS NULL
                  AND (m.role IN ('owner', 'admin') OR pm.role IN ('lead', 'approver'))
                ORDER BY u.name, u.id
                """, (row, index) -> new com.boqlet.contract.model.ProjectMember(
                        com.boqlet.api.identity.IdentityService.mapUser(row, index),
                        ProjectRole.fromValue(row.getString("effective_role"))), project);
    }

    public void role(Project project, String action) {
        var allowed = ACTIONS.get(action);
        // With approval off only the lead confirms (permissions.md, footnote 2), so a refusal names the lead, not the
        // approver, who is refused too (QA BUG-055): the same rule as the `confirm` key of `withApproval`.
        if (action.equals("confirm") && !approvalOn(project.getOrgId())) allowed = Set.of(LEAD);
        if (!allowed.contains(project.getMyRole())) {
            // permissions.md "Errors": `{"required": "<role>"}`, the least project role that may (TF-013).
            String required = java.util.stream.Stream.of(VIEWER, ESTIMATOR, APPROVER, LEAD).filter(allowed::contains)
                    .findFirst().orElse(LEAD).getValue();
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "Your project role does not allow this.", Map.of("required", required));
        }
    }

    private Listed map(ResultSet row, int ignored) throws SQLException {
        var projectRole = ProjectRole.fromValue(row.getString("effective_role"));
        var status = Project.StatusEnum.fromValue(row.getString("status"));
        var permissions = new LinkedHashMap<String, Boolean>();
        ACTIONS.forEach((action, roles) -> permissions.put(action,
                roles.contains(projectRole) && (status == Project.StatusEnum.ACTIVE || ARCHIVED_ACTIONS.contains(action))));
        var project = new Project(row.getObject("id", UUID.class), row.getObject("org_id", UUID.class),
                row.getString("name"), row.getString("currency"), Project.UnitSystemEnum.fromValue(row.getString("unit_system")),
                row.getString("locale"), status, json.read(row.getString("defaults"), ProjectDefaults.class), permissions)
                .lockedByPlan(status == Project.StatusEnum.ARCHIVED && row.getObject("plan_locked_at") != null)      // review D-17
                .myRole(projectRole).code(row.getString("code")).client(row.getString("client"))
                .location(json.read(row.getString("location"), ProjectLocation.class)).sample(row.getBoolean("sample"))
                .projectDictionaryId(row.getObject("project_dictionary_id", UUID.class))
                .createdAt(row.getObject("created_at", OffsetDateTime.class))
                .updatedAt(row.getObject("updated_at", OffsetDateTime.class));
        return new Listed(project, row.getObject("activity", OffsetDateTime.class));
    }

    private static ApiException missing() {
        return error(HttpStatus.NOT_FOUND, "not_found", "The project was not found.");
    }

    static ApiException error(HttpStatus status, String code, String message) {
        return new ApiException(status, code, message, Map.of());
    }
}
