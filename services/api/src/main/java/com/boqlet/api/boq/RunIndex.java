package com.boqlet.api.boq;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.PostgresCopy;
import com.boqlet.api.db.StoredJson;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

@Service
public class RunIndex {
    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(RunIndex.class);
    /** An indexing slower than this logs its split at INFO (overview.md: 50,000 light lines took 5-8 s; Duplex-shaped ones 20 s, D311). */
    static final long SLOW_MS = 10_000;

    private final JdbcTemplate database;
    private final StoredJson json;
    private final ArtifactReader artifacts;
    private final PostgresCopy copy;
    private final RunLineViews views;

    private final io.micrometer.core.instrument.Timer ingestion;

    RunIndex(JdbcTemplate database, StoredJson json, ArtifactReader artifacts, PostgresCopy copy, RunLineViews views,
             io.micrometer.core.instrument.MeterRegistry meters) {
        this.views = views;
        this.ingestion = io.micrometer.core.instrument.Timer.builder("boqlet.runs.ingestion")
                .description("Time to index a run result's lines, questions, warnings and log").register(meters);
        this.database = database;
        this.json = json;
        this.artifacts = artifacts;
        this.copy = copy;
    }

    @Transactional
    public void ensure(UUID run) {
        var entries = database.query("""
                SELECT result_key, indexed_at IS NULL AS missing FROM runs
                WHERE id = ? AND result_key IS NOT NULL AND (indexed_at IS NULL OR indexed_at < now() - interval '1 day')
                FOR NO KEY UPDATE
                """, (row, i) -> new IndexEntry(row.getString("result_key"), row.getBoolean("missing")), run);
        if (entries.isEmpty()) return;
        var entry = entries.getFirst();
        if (entry.missing()) ingestion.record(() -> populate(run, artifacts.read(entry.key())));
        else database.update("UPDATE runs SET indexed_at = now() WHERE id = ?", run);
    }

    void populate(UUID run, JsonNode document) {
        String encoded = database.queryForObject("SELECT input_snapshot::text FROM runs WHERE id = ?", String.class, run);
        JsonNode snapshot = json.read(encoded, JsonNode.class);
        var versions = new LinkedHashMap<String, UUID>();
        for (var model : snapshot.path("inputs").path("models")) {
            String id = Lenient.text(model.path("modelVersionId"));
            versions.put(id, UUID.fromString(id));
        }
        index(run, ordered(document.path("lines"), snapshot), document, versions);
        database.update("UPDATE runs SET indexed_at = now() WHERE id = ?", run);
    }

    private record IndexEntry(String key, boolean missing) {}

    /**
     * Display order (F06 §13): the engine's order, then each manual line placed after its
     * `sortHint` line, then each edited line after its `sortAfter` line (`null`: first in its
     * section). A target that isn't in the run leaves the line where it is.
     */
    private List<JsonNode> ordered(JsonNode source, JsonNode snapshot) {
        var lines = new ArrayList<JsonNode>();
        source.forEach(lines::add);
        var moves = new ArrayList<Map.Entry<String, JsonNode>>();
        for (JsonNode manual : snapshot.path("manualItems")) {
            if (manual.hasNonNull("sortHint")) moves.add(Map.entry(Lenient.text(manual.path("item").path("id")), manual.get("sortHint")));
        }
        for (JsonNode override : snapshot.path("overrides")) {
            if (override.has("sortAfter")) moves.add(Map.entry(Lenient.text(override.path("lineKey")), override.get("sortAfter")));
        }
        String primary = null;
        for (JsonNode line : lines) {
            var systems = line.path("codes").propertyNames().iterator();
            if (systems.hasNext()) {
                primary = systems.next();
                break;
            }
        }
        for (var move : moves) {
            int from = indexOf(lines, move.getKey());
            if (from < 0) continue;
            JsonNode line = lines.remove(from);
            int to;
            if (move.getValue().isNull()) {
                String section = section(line, primary);
                int first = -1;
                for (int index = 0; index < lines.size() && first < 0; index++) {
                    if (section(lines.get(index), primary).equals(section)) first = index;
                }
                to = first < 0 ? from : first;
            } else {
                int target = indexOf(lines, Lenient.text(move.getValue()));
                to = target < 0 ? from : target + 1;
            }
            lines.add(to, line);
        }
        return lines;
    }

    private static int indexOf(List<JsonNode> lines, String key) {
        for (int index = 0; index < lines.size(); index++) {
            if (Lenient.text(lines.get(index).path("key")).equals(key)) return index;
        }
        return -1;
    }

    /** The line's section in the first classification: its code path, e.g. `A/A.01`. */
    private static String section(JsonNode line, String primary) {
        if (primary == null) return "";
        var path = new ArrayList<String>();
        line.path("codes").path(primary).path("path").forEach(step -> path.add(Lenient.text(step.path("code"))));
        return String.join("/", path);
    }

    /**
     * Writes the run's rows, each table with one COPY. Each table's time is logged (review G-107: an
     * ingestion that took 100 s once in a few nightly runs could not be explained by its total): at INFO when the
     * whole took longer than {@link #SLOW_MS}, at DEBUG otherwise.
     */
    private void index(UUID run, List<JsonNode> lines, JsonNode doc, Map<String, UUID> versions) {
        var split = new StringBuilder();
        long started = System.nanoTime();
        // Since V58 deleting a run's lines no longer deletes its element links (G-107); links an older image left
        // when it pruned the run's lines (a rollback) go here, so a run indexed again has each link once.
        database.update("DELETE FROM run_line_elements WHERE run_id = ?", run);
        // Each trace is stored once, in the line's JSON; the summary beside it is the line as a page sends it, its trace
        // summarised (review G-060; the view, the whole line again, is no longer written).
        timed(split, "run_lines", () -> copy.copy("run_lines (run_id, sort_index, line_key, line, summary)", rows -> {
            for (int index = 0; index < lines.size(); index++) {
                var line = lines.get(index);
                rows.add(run, index, Lenient.text(line.path("key")), line, views.summary(line));
            }
        }));
        timed(split, "run_line_elements", () -> copy.copy("run_line_elements (run_id, line_key, guid, model_version_id)", rows -> {
            for (JsonNode line : lines) for (JsonNode element : line.path("trace").path("elements")) {
                UUID version = element.has("model") ? versions.get(Lenient.text(element.path("model")))
                        : versions.size() == 1 ? versions.values().iterator().next() : null;
                rows.add(run, Lenient.text(line.path("key")), Lenient.text(element.path("guid")), version);
            }
        }));
        timed(split, "run_questions", () -> copy.copy("run_questions (run_id, question_id, sort_index, question)", rows -> {
            int index = 0;
            for (JsonNode question : doc.path("questions")) rows.add(run, Lenient.text(question.path("id")), index++, question);
        }));
        timed(split, "run_warnings", () -> copy.copy("run_warnings (run_id, seq, warning)", rows -> {
            int index = 0;
            for (JsonNode warning : doc.path("warnings")) rows.add(run, index++, warning);
        }));
        timed(split, "run_log_entries", () -> copy.copy("run_log_entries (run_id, seq, entry)", rows -> {
            for (JsonNode log : doc.path("log")) rows.add(run, Lenient.asInt(log.path("seq")), log);
        }));
        long ms = (System.nanoTime() - started) / 1_000_000;
        if (ms > SLOW_MS) LOG.info("Indexed run {} ({} lines) in {} ms: {}", run, lines.size(), ms, split);
        else LOG.debug("Indexed run {} ({} lines) in {} ms: {}", run, lines.size(), ms, split);
    }

    private static void timed(StringBuilder split, String table, Runnable step) {
        long started = System.nanoTime();
        step.run();
        if (!split.isEmpty()) split.append(", ");
        split.append(table).append(' ').append((System.nanoTime() - started) / 1_000_000).append(" ms");
    }

}
