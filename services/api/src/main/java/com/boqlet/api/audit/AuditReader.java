package com.boqlet.api.audit;

import com.boqlet.api.db.StoredJson;
import com.boqlet.contract.model.AuditEvent;
import com.boqlet.contract.model.AuditEventSubject;
import com.boqlet.contract.model.AuditPage;
import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.UserRef;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class AuditReader {
    private final NamedParameterJdbcTemplate database;
    private final StoredJson json;

    AuditReader(NamedParameterJdbcTemplate database, StoredJson json) {
        this.database = database;
        this.json = json;
    }

    /**
     * What an event was about, by its current name and where it opens under the org (review C-51), within the event's
     * org. One row or none; entity ids are uuids.
     */
    private static final String SUBJECT = """
            SELECT m.name, 'projects/' || m.project_id || '/models/' || m.id AS path FROM models m
                WHERE a.entity_type = 'model' AND m.id = a.entity_id
            UNION ALL SELECT m.name || ' v' || v.number, 'projects/' || m.project_id || '/models/' || m.id || '/versions/' || v.id
                FROM model_versions v JOIN models m ON m.id = v.model_id WHERE a.entity_type = 'modelVersion' AND v.id = a.entity_id
            UNION ALL SELECT b.name, 'projects/' || b.project_id || '/boqs/' || b.id FROM boqs b
                WHERE a.entity_type = 'boq' AND b.id = a.entity_id
            UNION ALL SELECT b.name || ' ' || r.label, 'projects/' || b.project_id || '/boqs/' || b.id FROM boq_revisions r
                JOIN boqs b ON b.id = r.boq_id WHERE a.entity_type = 'revision' AND r.id = a.entity_id
            UNION ALL SELECT b.name, 'projects/' || b.project_id || '/boqs/' || b.id FROM runs n JOIN boq_revisions r ON r.id = n.revision_id
                JOIN boqs b ON b.id = r.boq_id WHERE a.entity_type = 'run' AND n.id = a.entity_id
            UNION ALL SELECT coalesce(e.file_name, b.name), 'projects/' || b.project_id || '/boqs/' || b.id || '?tab=exports' FROM exports e
                JOIN boq_revisions r ON r.id = e.revision_id JOIN boqs b ON b.id = r.boq_id WHERE a.entity_type = 'export' AND e.id = a.entity_id
            UNION ALL SELECT p.name, 'library/' || p.kind || '/' || p.id FROM presets p
                WHERE a.entity_type = 'preset' AND p.id = a.entity_id AND p.org_id = a.org_id
            UNION ALL SELECT p.name, 'projects/' || p.id FROM projects p WHERE a.entity_type = 'project' AND p.id = a.entity_id
            UNION ALL SELECT a.data->>'questionId', 'projects/' || a.project_id || '/decisions' WHERE a.entity_type = 'decision'
                AND a.data->>'questionId' IS NOT NULL AND a.project_id IS NOT NULL
            UNION ALL SELECT dp.question_id, 'library/answers' FROM decision_proposals dp
                WHERE a.entity_type = 'decision_proposal' AND dp.id = a.entity_id AND dp.org_id = a.org_id
            LIMIT 1
            """;

    /**
     * Review D-26 (LEAD-018): what a library editor reads of the org audit, the Library's changes: presets, promotions
     * and the proposals for the firm.
     */
    private static final String LIBRARY = """
             AND (a.entity_type IN ('preset', 'decision_proposal')
                  OR a.action IN ('decision.promoted', 'decision.proposed', 'decision.proposal_accepted', 'decision.proposal_declined'))
            """;

    public AuditPage page(UUID org, UUID project, String cursor, int limit, String actorId, String action,
                          String entityType, OffsetDateTime from, OffsetDateTime to) {
        return page(org, project, cursor, limit, actorId, action, entityType, from, to, false);
    }

    /** `library`: only the Library's events (a library editor's view of the org audit). */
    public AuditPage page(UUID org, UUID project, String cursor, int limit, String actorId, String action,
                          String entityType, OffsetDateTime from, OffsetDateTime to, boolean library) {
        int offset = offset(cursor);
        int count = Math.clamp(limit, 1, 1000);
        var parameters = new MapSqlParameterSource().addValue("org", org)
                .addValue("count", count + 1).addValue("offset", offset);
        var sql = new StringBuilder("""
                SELECT a.*, u.name AS actor_name, CASE WHEN u.deleted_at IS NULL THEN u.email END AS actor_email, s.name AS subject_name, s.path AS subject_path
                FROM audit_events a
                LEFT JOIN users u ON u.id = a.actor_id
                LEFT JOIN LATERAL (""" + SUBJECT + """
                ) s ON true
                WHERE a.org_id = :org
                """ + (library ? LIBRARY : ""));
        filter(sql, parameters, "project", "a.project_id = :project", project);
        filter(sql, parameters, "actor", "a.actor_id::text = :actor", actorId);
        filter(sql, parameters, "action", "a.action = :action", action);
        filter(sql, parameters, "entity", "a.entity_type = :entity", entityType);
        filter(sql, parameters, "start", "a.created_at >= :start", from);
        filter(sql, parameters, "end", "a.created_at <= :end", to);
        sql.append(" ORDER BY a.created_at DESC, a.id DESC LIMIT :count OFFSET :offset");
        var rows = database.query(sql.toString(), parameters, (row, index) -> {
            var event = new AuditEvent(row.getObject("id", UUID.class), row.getString("action"),
                    row.getString("entity_type"), row.getString("entity_id"),
                    row.getObject("created_at", OffsetDateTime.class))
                    .actorKind(AuditEvent.ActorKindEnum.fromValue(row.getString("actor_kind")))
                    .projectId(row.getObject("project_id", UUID.class));
            if (row.getString("actor_name") != null) {
                event.setActor(new UserRef(row.getObject("actor_id", UUID.class), row.getString("actor_name"))
                        .email(row.getString("actor_email")));
            }
            event.setData(json.read(row.getString("data"), Map.class));
            if (row.getString("subject_name") != null) {
                event.setSubject(new AuditEventSubject(row.getString("subject_name")).path(row.getString("subject_path")));
            }
            return event;
        });
        return rows.size() > count ? new AuditPage(rows.subList(0, count)).nextCursor(Long.toString((long) offset + count))
                : new AuditPage(rows).nextCursor(null);
    }

    private static int offset(String cursor) {
        if (cursor == null) return 0;
        try {
            int value = Integer.parseInt(cursor);
            if (value >= 0) return value;
        } catch (NumberFormatException ignored) {
            // The API reports opaque cursors that cannot be reused.
        }
        throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_cursor", "The audit cursor is invalid.", Map.of());
    }

    private static void filter(StringBuilder sql, MapSqlParameterSource parameters, String key, String expression, Object value) {
        if (value != null) {
            sql.append(" AND ").append(expression);
            parameters.addValue(key, value);
        }
    }
}
