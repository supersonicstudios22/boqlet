package com.boqlet.api.boq;

import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.Jobs;
import com.boqlet.contract.model.*;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
class Diffs {
    private final JdbcTemplate database;
    private final NamedParameterJdbcTemplate named;
    private final StoredJson json;
    private final Runs runs;
    private final ProjectAccess projects;
    private final BoqAccess boqs;
    private final BoqInputs inputs;
    private final BoqExports exports;
    private final Jobs jobs;
    /**
     * A ready report's aggregates (review G-004): the count a filter leaves and the groups of a grouping, read once.
     * A report's lines never change once it is ready, and each aggregate reads every line of it (three such reads made
     * the first page of a 25,000-line report the slowest request of the Changes tab). At most 64, the least recently
     * used dropped; each is a number or a list of groups.
     */
    private final Map<String, Object> aggregates = Collections.synchronizedMap(new LinkedHashMap<>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Object> eldest) {
            return size() > 64;
        }
    });

    Diffs(JdbcTemplate database, NamedParameterJdbcTemplate named, StoredJson json, Runs runs, ProjectAccess projects,
          BoqAccess boqs, BoqInputs inputs, BoqExports exports, Jobs jobs) {
        this.database = database;
        this.named = named;
        this.json = json;
        this.runs = runs;
        this.projects = projects;
        this.boqs = boqs;
        this.inputs = inputs;
        this.exports = exports;
        this.jobs = jobs;
    }

    record Compare(RunDiff diff, Job job) {}
    private record Entry(UUID id, UUID from, UUID to, UUID job, String key, String summary, String questions) {}

    @Transactional
    public Compare compare(UUID toId, UUID fromId, UUID actor) {
        var to = runs.visible(toId, actor);
        var from = runs.visible(fromId, actor);
        if (!to.project().equals(from.project())) {
            throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_inputs", "Compare runs from the same project.");
        }
        if (to.resultKey() == null || from.resultKey() == null) {
            throw BoqAccess.failure(HttpStatus.CONFLICT, "run_not_ready", "Both runs must finish before comparing.");
        }
        database.query("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", row -> {}, fromId + ":" + toId);
        var saved = database.query("SELECT * FROM run_diffs WHERE from_run_id = ? AND to_run_id = ?", this::row, fromId, toId)
                .stream().findFirst().orElse(null);
        if (saved != null) {
            if (saved.key() != null) return new Compare(view(saved), null);
            var job = jobs.get(saved.job(), actor);
            if (job.getStatus() == JobStatus.RUNNING || job.getStatus() == JobStatus.QUEUED) return new Compare(null, job);
        }
        UUID diff = saved == null ? Ids.newId() : saved.id();
        UUID job = jobs.enqueue("diff", to.org(), to.project(), actor, "diff", diff,
                ObjectStorage.orgPrefix(to.org()) + "diffs/" + diff + "/" + Ids.newId() + "/",
                Map.of("fromResultKey", from.resultKey(), "toResultKey", to.resultKey(), "fromModels", manifest(from),
                        "toModels", manifest(to), "inputsChanged", inputs.changes(from.snapshot(), to.snapshot()),
                        "fromDecisions", from.snapshot().path("decisions"), "toDecisions", to.snapshot().path("decisions")), 2);
        database.update("""
                INSERT INTO run_diffs (id, from_run_id, to_run_id, job_id) VALUES (?, ?, ?, ?)
                ON CONFLICT (from_run_id, to_run_id) DO UPDATE SET job_id = excluded.job_id
                """, diff, fromId, toId, job);
        return new Compare(null, jobs.get(job, actor));
    }

    RunDiff get(UUID id, UUID actor) { return view(ready(id, actor)); }

    ListDiffElements200Response elements(UUID id, UUID actor, String cursor, int limit) {
        ready(id, actor);
        int start = RunReads.offset(cursor);
        var items = rows("diff_elements", id, start, limit, ElementChange.class);
        return new ListDiffElements200Response(slice(items, limit)).nextCursor(next(items, start, limit));
    }

    ListDiffLines200Response lines(UUID id, UUID actor, String cursor, int limit, String change, BigDecimal minimum) {
        return lines(id, actor, cursor, limit, change, minimum, null, null, null);
    }

    /**
     * A page of the report's lines (F08 §4) with the Changes tab's filters on the server (review E-30b): change type,
     * the |Δ%| threshold ({@link #HIDDEN}), a top-level group of {@code groupBy}, given line keys; {@code total} counts
     * what the filters leave, and the first page with {@code groupBy} lists the report's groups.
     */
    ListDiffLines200Response lines(UUID id, UUID actor, String cursor, int limit, String change, BigDecimal minimum,
                                   String groupBy, String group, List<String> lineKeys) {
        ready(id, actor);
        int start = RunReads.offset(cursor);
        if (change != null && !Set.of("added", "removed", "changed").contains(change)) {
            throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_parameter", "Choose added, removed or changed.");
        }
        if (lineKeys != null && lineKeys.size() > 100) {
            throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_parameter", "At most 100 line keys.");
        }
        var args = new MapSqlParameterSource().addValue("id", id).addValue("max", Math.clamp(limit, 1, 1000) + 1).addValue("start", start);
        var where = lineFilter(args, change, minimum, groupBy, group, lineKeys);
        var items = named.query("SELECT row_data::text FROM diff_lines WHERE diff_id = :id" + where + " ORDER BY seq LIMIT :max OFFSET :start",
                args, (row, index) -> json.read(row.getString(1), LineChange.class));
        var page = new ListDiffLines200Response(slice(items, limit)).nextCursor(next(items, start, limit))
                .total(aggregate(totalKey(id, change, minimum, groupBy, group, lineKeys),
                        () -> named.queryForObject("SELECT count(*) FROM diff_lines WHERE diff_id = :id" + where, args, Integer.class)));
        if (groupBy != null && !groupBy.isBlank() && start == 0) page.setGroups(aggregate("groups|" + id + "|" + groupBy, () -> groups(named, id, groupBy)));
        return page;
    }

    /** A ready report's aggregate from {@link #aggregates}, read when it isn't there; a null key is never kept. */
    @SuppressWarnings("unchecked")
    private <T> T aggregate(String key, java.util.function.Supplier<T> read) {
        if (key == null) return read.get();
        var kept = (T) aggregates.get(key);
        if (kept != null) return kept;
        T value = read.get();
        aggregates.put(key, value);
        return value;
    }

    /**
     * The key of the count of a report's lines under the Changes tab's filters: every filter that narrows it, the
     * threshold by its value (1 and 1.0 are one key); null (not kept) for given line keys, a picked element's few lines.
     */
    static String totalKey(UUID id, String change, BigDecimal minimum, String groupBy, String group, List<String> lineKeys) {
        if (lineKeys != null && !lineKeys.isEmpty()) return null;
        boolean grouped = groupBy != null && !groupBy.isBlank() && group != null;
        return String.join("|", "total", id.toString(), change == null ? "" : change,
                minimum == null ? "" : minimum.stripTrailingZeros().toPlainString(),
                grouped ? groupBy : "", grouped ? "=" + group : "");
    }

    /** The top-level code (or title) of a report line in {@code :groupBy}: on its newer side, else its older; empty for none. */
    private static String groupOf(String field) {
        return "coalesce((CASE WHEN jsonb_typeof(row_data->'after') = 'object' THEN row_data->'after' ELSE row_data->'before' END)"
                + "->'codes'->CAST(:groupBy AS text)->'path'->0->>'" + field + "', '')";
    }

    /** A side's engine value: its `engineQuantity` under an edit, else its quantity (no edit: the engine's own). */
    private static final String ENGINE_BEFORE = "coalesce(row_data->'before'->'engineQuantity', row_data->'before'->'quantity')";
    private static final String ENGINE_AFTER = "coalesce(row_data->'after'->'engineQuantity', row_data->'after'->'quantity')";

    /**
     * A changed line the threshold hides, as the Changes tab's {@code passes} has it ({@code features/changes/model.ts}):
     * its |Δ%| is under {@code :minimum}, its Δ is not null, its description and unit are the same on both sides, and
     * its engine value under an edit moved by less than {@code :minimum} % too (a side without an edit: its quantity is
     * the engine's; going or from 0: always more). The same vectors as {@code model.test.ts} run in {@code DiffLineFilterTest}.
     */
    static final String HIDDEN = """
            (row_data->>'change' = 'changed' AND jsonb_typeof(row_data->'deltaPct') = 'number'
             AND abs(CAST(row_data->>'deltaPct' AS numeric)) < :minimum
             AND jsonb_typeof(row_data->'delta') IS DISTINCT FROM 'null'
             AND (row_data->'before'->'description') IS NOT DISTINCT FROM (row_data->'after'->'description')
             AND (row_data->'before'->'unit') IS NOT DISTINCT FROM (row_data->'after'->'unit')
             AND (CASE WHEN row_data->'before'->'engineQuantity' IS NULL AND row_data->'after'->'engineQuantity' IS NULL THEN 0
                       WHEN @EB@ IS NOT DISTINCT FROM @EA@ THEN 0
                       WHEN jsonb_typeof(@EB@) IS DISTINCT FROM 'number' OR jsonb_typeof(@EA@) IS DISTINCT FROM 'number'
                            OR CAST(@EB@ #>> '{}' AS numeric) = 0 THEN CAST('Infinity' AS double precision)
                       ELSE abs((CAST(@EA@ #>> '{}' AS double precision) - CAST(@EB@ #>> '{}' AS double precision))
                                / CAST(@EB@ #>> '{}' AS double precision) * 100) END) < :minimum)"""
            .replace("@EB@", ENGINE_BEFORE).replace("@EA@", ENGINE_AFTER);

    /** The {@code AND ...} filter of a report's lines; {@code args} take its parameters. */
    static String lineFilter(MapSqlParameterSource args, String change, BigDecimal minimum, String groupBy, String group, List<String> lineKeys) {
        var sql = new StringBuilder();
        if (change != null) {
            sql.append(" AND row_data->>'change' = :change");
            args.addValue("change", change);
        }
        if (minimum != null) {
            sql.append(" AND NOT ").append(HIDDEN);
            args.addValue("minimum", minimum);
        }
        if (groupBy != null && !groupBy.isBlank() && group != null) {
            sql.append(" AND ").append(groupOf("code")).append(" = :group");
            args.addValue("groupBy", groupBy).addValue("group", group);
        }
        if (lineKeys != null && !lineKeys.isEmpty()) {
            sql.append(" AND row_data->>'lineKey' IN (:lineKeys)");
            args.addValue("lineKeys", lineKeys);
        }
        return sql.toString();
    }

    /** The report's top-level groups in {@code groupBy}, in order of first appearance, with their counts. */
    static List<ListDiffLines200ResponseGroupsInner> groups(NamedParameterJdbcTemplate named, UUID id, String groupBy) {
        return named.query("SELECT " + groupOf("code") + " AS code, max(" + groupOf("title") + ") AS title, count(*) AS count"
                        + " FROM diff_lines WHERE diff_id = :id GROUP BY 1 ORDER BY min(seq)",
                new MapSqlParameterSource().addValue("id", id).addValue("groupBy", groupBy),
                (row, index) -> new ListDiffLines200ResponseGroupsInner(row.getString("code"), row.getString("title"), row.getInt("count")));
    }

    @Transactional
    public Job export(UUID id, UUID actor) {
        var diff = ready(id, actor);
        var target = runs.visible(diff.to(), actor);
        var project = projects.require(target.project(), actor);
        var revision = boqs.revision(target.run().getRevisionId(), actor);
        var source = runs.visible(diff.from(), actor);
        String fromLabel = boqs.revision(source.run().getRevisionId(), actor).revision().label();
        var metadata = new LinkedHashMap<String, Object>(Map.of("title", project.getName() + " / " + revision.bill().name(),
                "fromLabel", fromLabel, "toLabel", revision.revision().label()));
        if (target.run().getClassifications() != null && !target.run().getClassifications().isEmpty()) {
            metadata.put("groupBy", target.run().getClassifications().getFirst().getId());
        }
        var registered = exports.enqueue(project, actor, revision.revision().id(), "changes_xlsx", "diff", id,
                BoqExports.changesFileName(project.getCode() == null ? project.getName() : project.getCode(), revision.bill().name(),
                        revision.revision().label(), java.time.LocalDate.now(java.time.ZoneOffset.UTC), ranAt(source), ranAt(target)),
                Map.of("diffKey", diff.key(), "meta", metadata));
        return jobs.get(registered.job(), actor);
    }

    /** When a run finished (else when it was created): the change report's name carries both runs' times (E-12). */
    private static java.time.OffsetDateTime ranAt(RunCatalog.Entry run) {
        return java.util.Optional.ofNullable(run.run().getFinishedAt()).orElse(run.run().getCreatedAt());
    }

    private List<Map<String, Object>> manifest(RunCatalog.Entry run) {
        var payload = database.queryForObject("SELECT input::text FROM jobs WHERE id = ?", String.class, run.run().getJobId());
        var models = new ArrayList<Map<String, Object>>();
        for (JsonNode model : json.read(payload, JsonNode.class).path("models")) {
            models.add(Map.of("modelId", Lenient.text(model.path("modelId")), "versionId", Lenient.text(model.path("id")),
                    "traceId", Lenient.text(model.path("id")), "name", Lenient.text(model.path("name")),
                    "parsedKey", Lenient.text(model.path("parsedKey"))));
        }
        return models;
    }

    private Entry ready(UUID id, UUID actor) {
        var entry = database.query("SELECT * FROM run_diffs WHERE id = ?", this::row, id)
                .stream().findFirst().orElseThrow(() -> BoqAccess.missing("change report"));
        runs.visible(entry.to(), actor);
        if (entry.key() == null) {
            // QA BUG-119: the report exists and the caller may see its runs; its job has not written it (yet).
            String status = database.query("SELECT status FROM jobs WHERE id = ?", (job, index) -> job.getString("status"), entry.job())
                    .stream().findFirst().orElse("failed");
            throw new com.boqlet.api.http.ApiException(HttpStatus.CONFLICT, "diff_not_ready",
                    "The change report isn't written yet.", Map.of("status", status));
        }
        return entry;
    }

    private <T> List<T> rows(String table, UUID id, int start, int size, Class<T> type) {
        var args = new MapSqlParameterSource().addValue("id", id).addValue("max", Math.clamp(size, 1, 1000) + 1).addValue("start", start);
        return named.query("SELECT row_data::text FROM " + table + " WHERE diff_id = :id ORDER BY seq LIMIT :max OFFSET :start", args,
                (row, index) -> json.read(row.getString(1), type));
    }

    private static <T> List<T> slice(List<T> items, int requested) {
        return items.subList(0, Math.min(items.size(), Math.clamp(requested, 1, 1000)));
    }

    private static String next(List<?> items, int start, int requested) {
        int limit = Math.clamp(requested, 1, 1000);
        return items.size() > limit ? Long.toString((long) start + limit) : null;
    }

    private RunDiff view(Entry row) {
        return new RunDiff(row.id(), row.from(), row.to(), json.read(row.summary(), DiffSummary.class))
                .questions(json.read(row.questions(), RunDiffQuestions.class));
    }

    private Entry row(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Entry(row.getObject("id", UUID.class), row.getObject("from_run_id", UUID.class),
                row.getObject("to_run_id", UUID.class), row.getObject("job_id", UUID.class),
                row.getString("diff_key"), row.getString("summary"), row.getString("questions"));
    }
}
