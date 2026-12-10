package com.boqlet.api.project;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.billing.SubscriptionTerms;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.realtime.Notifications;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Review D-17 (PRD-004, FM-54, P57): an org's active projects follow its plan's `activeProjects` after every plan
 * change (a trial or pass ending, the admin's plan or override change, a plan edit applied to the org, a billing
 * webhook). Over the limit, the least recently active projects beyond it are archived by the plan
 * (`plan_locked_at`): read-only through the same checks as any archived project, nothing deleted. With room again
 * (a larger plan), the locked ones are restored, most recently active first. In between, the owner chooses: a lead
 * archives a project and restores a locked one (`unarchive`, which needs room). The sample project never counts.
 */
@Service
class ProjectPlanLocks implements SubscriptionTerms.PlanChangeListener {
    /** A project's last activity, as the project list orders it. */
    private static final String ACTIVITY = "coalesce((SELECT max(a.created_at) FROM audit_events a WHERE a.project_id = p.id), p.updated_at)";
    private final JdbcTemplate database;
    private final EntitlementService entitlements;
    private final AuditWriter audit;
    private final StoredJson json;
    private final Notifications notifications;

    ProjectPlanLocks(JdbcTemplate database, EntitlementService entitlements, AuditWriter audit, StoredJson json, Notifications notifications) {
        this.database = database;
        this.entitlements = entitlements;
        this.audit = audit;
        this.json = json;
        this.notifications = notifications;
    }

    @Override
    public void planChanged(UUID org, String from, String to) {
        // Serialised with project creation and restore, which lock the org row first.
        if (database.queryForList("SELECT id FROM orgs WHERE id = ? AND status <> 'deleting' FOR NO KEY UPDATE", UUID.class, org)
                .isEmpty()) return;
        BigDecimal maximum = entitlements.maximum(org, "activeProjects");
        long active = entitlements.activeProjects(org);
        String plan = database.queryForObject("SELECT plan_id FROM subscriptions WHERE org_id = ?", String.class, org);
        if (maximum != null && BigDecimal.valueOf(active).compareTo(maximum) > 0) {
            long excess = active - maximum.longValue();
            List<UUID> locked = database.queryForList("""
                    SELECT p.id FROM projects p WHERE p.org_id = ? AND p.status = 'active' AND NOT p.sample
                    ORDER BY %s ASC, p.created_at ASC, p.id LIMIT ?
                    """.formatted(ACTIVITY), UUID.class, org, excess);
            for (UUID project : locked) {
                database.update("UPDATE projects SET status = 'archived', plan_locked_at = now(), updated_at = now() WHERE id = ?", project);
                record(org, project, "project.locked", plan, maximum);
            }
            tell(org, locked.size(), maximum);
        } else {
            long room = maximum == null ? Long.MAX_VALUE : maximum.longValue() - active;
            if (room <= 0) return;
            for (UUID project : database.queryForList("""
                    SELECT p.id FROM projects p WHERE p.org_id = ? AND p.status = 'archived' AND p.plan_locked_at IS NOT NULL
                    ORDER BY %s DESC, p.created_at DESC, p.id LIMIT ?
                    """.formatted(ACTIVITY), UUID.class, org, room)) {
                database.update("UPDATE projects SET status = 'active', plan_locked_at = NULL, updated_at = now() WHERE id = ?", project);
                record(org, project, "project.unlocked", plan, maximum);
            }
        }
    }

    private void record(UUID org, UUID project, String action, String plan, BigDecimal maximum) {
        var data = new LinkedHashMap<String, Object>();
        data.put("planId", plan);
        data.put("activeProjects", maximum);
        audit.record(new RequestContext(null, null, org, null), AuditWriter.ActorKind.SYSTEM, project, action, "project", project,
                json.object(data));
    }

    /** The owners and admins, who can choose which projects stay writable or change the plan. */
    private void tell(UUID org, int count, BigDecimal maximum) {
        String slug = database.queryForObject("SELECT slug FROM orgs WHERE id = ?", String.class, org);
        var params = new LinkedHashMap<String, Object>();
        params.put("count", count);
        params.put("max", maximum);
        for (UUID user : database.queryForList("""
                SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
                WHERE m.org_id = ? AND m.role IN ('owner','admin') ORDER BY m.user_id
                """, UUID.class, org)) {
            notifications.send(user, org, null, "plan.projects_locked", "limits", params, "/" + slug + "/projects", "org", org);
        }
    }
}
