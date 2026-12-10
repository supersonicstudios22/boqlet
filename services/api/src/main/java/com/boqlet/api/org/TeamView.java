package com.boqlet.api.org;

import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.*;
import java.sql.Array;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Review D-30 (LEAD-010): the team view, `GET /orgs/{orgId}/team`. "Needs you" is personal; a lead of 20–30 people needs
 * the department's state: open reviews and their age, blocking questions per BoQ, BoQs behind a newer model version, and
 * recent confirmations. Owners and admins see every active project (sample projects left out); a member sees the
 * projects they lead; anyone else is refused. Reads only, so not audited (as the other lists).
 */
@Service
class TeamView {
    private final NamedParameterJdbcTemplate database;
    private final OrgAccess access;

    TeamView(NamedParameterJdbcTemplate database, OrgAccess access) {
        this.database = database;
        this.access = access;
    }

    private record Project(UUID id, String name) {}

    TeamOverview overview(UUID org, UUID user) {
        var member = access.require(org, user);
        boolean all = member.role() == OrgRole.OWNER || member.role() == OrgRole.ADMIN;
        var projects = database.query("""
                SELECT p.id, p.name FROM projects p
                WHERE p.org_id = :org AND p.status = 'active' AND NOT p.sample
                    AND (:all OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = :user AND pm.role = 'lead'))
                ORDER BY lower(p.name), p.id
                """, Map.of("org", org, "user", user, "all", all), (row, index) -> new Project(row.getObject("id", UUID.class), row.getString("name")));
        if (!all && projects.isEmpty()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "The team view is for owners, admins and project leads.", Map.of("required", "lead"));
        }
        String base = "/" + member.org().getSlug() + "/projects/";
        var names = new HashMap<UUID, String>();
        projects.forEach(p -> names.put(p.id(), p.name()));
        var people = new People();
        var params = Map.<String, Object>of("projects", array(projects.stream().map(Project::id).toList()));
        String scope = "b.project_id = ANY(CAST(:projects AS uuid[])) AND NOT b.archived";

        var reviews = database.query("""
                SELECT b.project_id, b.id AS boq, b.name AS boq_name, r.id AS revision, r.label, r.status, r.submitted_by,
                    r.submitted_at, r.reviewers, r.approved_by, r.approved_at
                FROM boqs b JOIN boq_revisions r ON r.id = b.current_revision_id
                WHERE\s""" + scope + " AND b.status = 'working' AND r.status IN ('in_review', 'approved') ORDER BY r.submitted_at, b.id",
                params, (row, index) -> {
                    UUID project = row.getObject("project_id", UUID.class);
                    UUID boq = row.getObject("boq", UUID.class);
                    var review = new TeamReview(project, names.get(project), boq, row.getString("boq_name"), row.getObject("revision", UUID.class),
                            row.getString("label"), TeamReview.StatusEnum.fromValue(row.getString("status")), people.refs(uuids(row.getArray("reviewers"))),
                            base + project + "/boqs/" + boq + "?tab=review")
                            .submittedAt(row.getObject("submitted_at", OffsetDateTime.class)).approvedAt(row.getObject("approved_at", OffsetDateTime.class));
                    people.later(row.getObject("submitted_by", UUID.class), review::setSubmittedBy);
                    people.later(row.getObject("approved_by", UUID.class), review::setApprovedBy);
                    return review;
                });

        var questions = database.query("""
                SELECT * FROM (
                    SELECT b.project_id, b.id AS boq, b.name AS boq_name, n.created_by, n.finished_at,
                        (SELECT count(*) FROM run_questions q WHERE q.run_id = n.id AND (q.question->>'blocking')::boolean
                            AND NOT EXISTS (SELECT 1 FROM decisions d WHERE d.project_id = b.project_id
                                AND d.question_id = q.question_id AND d.superseded_at IS NULL)) AS blocking
                    FROM boqs b JOIN boq_revisions r ON r.id = b.current_revision_id JOIN runs n ON n.id = r.current_run_id
                    WHERE\s""" + scope + """
                 AND b.status = 'working'
                ) open WHERE blocking > 0 ORDER BY finished_at NULLS LAST, boq
                """, params, (row, index) -> {
                    UUID project = row.getObject("project_id", UUID.class);
                    UUID boq = row.getObject("boq", UUID.class);
                    var item = new TeamQuestions(project, names.get(project), boq, row.getString("boq_name"), row.getInt("blocking"),
                            base + project + "/boqs/" + boq + "?tab=questions").since(row.getObject("finished_at", OffsetDateTime.class));
                    people.later(row.getObject("created_by", UUID.class), item::setRunBy);
                    return item;
                });

        var outdated = database.query("""
                SELECT b.project_id, b.id AS boq, b.name AS boq_name, b.created_by, m.name AS model, old.number AS used,
                    latest.number AS latest, latest.uploaded_at
                FROM boqs b JOIN boq_revisions r ON r.id = b.current_revision_id
                CROSS JOIN LATERAL jsonb_array_elements(r.inputs->'models') chosen
                JOIN models m ON m.id = (chosen->>'modelId')::uuid AND NOT m.archived
                JOIN model_versions old ON old.id = (chosen->>'modelVersionId')::uuid
                JOIN model_versions latest ON latest.id = m.latest_version_id AND latest.number > old.number
                WHERE\s""" + scope + " AND b.status = 'working' AND r.status <> 'issued' ORDER BY latest.uploaded_at DESC NULLS LAST, b.id, m.name",
                params, (row, index) -> {
                    UUID project = row.getObject("project_id", UUID.class);
                    UUID boq = row.getObject("boq", UUID.class);
                    var item = new TeamOutdated(project, names.get(project), boq, row.getString("boq_name"), row.getString("model"),
                            row.getInt("used"), row.getInt("latest"), base + project + "/boqs/" + boq + "?tab=setup")
                            .latestAt(row.getObject("uploaded_at", OffsetDateTime.class));
                    people.later(row.getObject("created_by", UUID.class), item::setOwner);
                    return item;
                });

        var confirmations = database.query("""
                SELECT b.project_id, b.id AS boq, b.name AS boq_name, b.confirmed_by, b.confirmed_at
                FROM boqs b WHERE\s""" + scope + " AND b.status = 'confirmed' AND b.confirmed_at >= now() - interval '30 days' ORDER BY b.confirmed_at DESC, b.id",
                params, (row, index) -> {
                    UUID project = row.getObject("project_id", UUID.class);
                    UUID boq = row.getObject("boq", UUID.class);
                    var item = new TeamConfirmation(project, names.get(project), boq, row.getString("boq_name"),
                            row.getObject("confirmed_at", OffsetDateTime.class), base + project + "/boqs/" + boq);
                    people.later(row.getObject("confirmed_by", UUID.class), item::setConfirmedBy);
                    return item;
                });

        people.resolve();
        return new TeamOverview(all ? TeamOverview.ScopeEnum.ORG : TeamOverview.ScopeEnum.LED_PROJECTS,
                projects.stream().map(p -> new TeamOverviewProjectsInner(p.id(), p.name())).toList(), reviews, questions, outdated, confirmations);
    }

    /** A uuid[] literal for `CAST(:x AS uuid[])`. */
    private static String array(Collection<UUID> ids) {
        return "{" + String.join(",", ids.stream().map(UUID::toString).toList()) + "}";
    }

    private static List<UUID> uuids(Array array) throws SQLException {
        if (array == null) return List.of();
        var ids = Arrays.stream((Object[]) array.getArray()).map(it -> UUID.fromString(it.toString())).toList();
        array.free();
        return ids;
    }

    /** People named in the overview, read once at the end (a fixed number of queries however many rows). */
    private final class People {
        private final Map<UUID, List<java.util.function.Consumer<UserRef>>> pending = new LinkedHashMap<>();
        private final Map<UUID, List<UserRef>> lists = new HashMap<>();
        private final List<Runnable> fill = new ArrayList<>();

        void later(UUID id, java.util.function.Consumer<UserRef> set) {
            if (id != null) pending.computeIfAbsent(id, key -> new ArrayList<>()).add(set);
        }

        /** A list of people filled in when resolved; a deleted account is named "Deleted user" (review D-48). */
        List<UserRef> refs(List<UUID> ids) {
            var out = new ArrayList<UserRef>();
            for (UUID id : ids) pending.computeIfAbsent(id, key -> new ArrayList<>());
            fill.add(() -> ids.forEach(id -> {
                var known = lists.get(id);
                if (known != null) out.addAll(known);
            }));
            return out;
        }

        void resolve() {
            if (pending.isEmpty()) return;
            database.query("SELECT id, name, CASE WHEN deleted_at IS NULL THEN email END AS email FROM users WHERE id = ANY(CAST(:ids AS uuid[]))",
                    Map.of("ids", array(pending.keySet())), (ResultSet row) -> {
                        UUID id = row.getObject("id", UUID.class);
                        var ref = new UserRef(id, row.getString("name")).email(row.getString("email"));
                        lists.put(id, List.of(ref));
                        pending.get(id).forEach(set -> set.accept(ref));
                    });
            fill.forEach(Runnable::run);
        }
    }
}
