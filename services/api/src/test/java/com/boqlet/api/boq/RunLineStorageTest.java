package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.PostgresCopy;
import com.boqlet.api.db.StoredJson;
import com.fasterxml.jackson.annotation.JsonInclude;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.cfg.DateTimeFeature;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.zip.GZIPInputStream;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.openapitools.jackson.nullable.JsonNullableJackson3Module;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Review G-060: each run line's trace is stored once. A run is indexed through {@link RunIndex} from the Duplex's own
 * engine lines (the review baseline's S05 result, each element's model a model version id as on the stack), and the
 * page reads run as {@link RunReads} runs them: each line's JSON holds the whole trace and the summary beside it only
 * what a {@code /lines} page sends (review B-18); a page is sent from the summaries, byte for byte the page summarised
 * from the lines; a run indexed by an earlier image (a view, no summary) reads as before.
 */
@Testcontainers
class RunLineStorageTest {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    /** The API's mapper as `application.yml` and `JsonConfiguration` make it (nulls left out, unknown properties refused). */
    private static final ObjectMapper MAPPER = Lenient.builder().addModule(new JsonNullableJackson3Module())
            .disable(DateTimeFeature.WRITE_DATES_AS_TIMESTAMPS).enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .changeDefaultPropertyInclusion(inclusion -> inclusion.withValueInclusion(JsonInclude.Include.NON_NULL)
                    .withContentInclusion(JsonInclude.Include.NON_NULL))
            .build();
    private static final UUID MODEL = UUID.fromString("0b1c2d3e-4f50-4617-8899-aabbccddeeff");

    private static NamedParameterJdbcTemplate named;
    private static JdbcTemplate sql;
    private static RunLineViews views;
    private static RunIndex index;
    private static PostgresCopy copy;
    /** The Duplex's engine lines, each element's model the run's model version (as the API's snapshot names it). */
    private static List<JsonNode> duplex;

    @BeforeAll
    static void tables() throws IOException {
        var source = new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        named = new NamedParameterJdbcTemplate(source);
        sql = named.getJdbcTemplate();
        sql.execute("""
                CREATE TABLE runs (id uuid PRIMARY KEY, input_snapshot jsonb NOT NULL, indexed_at timestamptz);
                CREATE TABLE run_line_elements (run_id uuid NOT NULL, line_key text NOT NULL, guid text NOT NULL, model_version_id uuid);
                CREATE TABLE run_questions (run_id uuid NOT NULL, question_id text NOT NULL, sort_index integer, question jsonb NOT NULL);
                CREATE TABLE run_warnings (run_id uuid NOT NULL, seq integer NOT NULL, warning jsonb NOT NULL);
                CREATE TABLE run_log_entries (run_id uuid NOT NULL, seq integer NOT NULL, entry jsonb NOT NULL);
                """);
        RunLinesTable.create(sql);
        sql.execute("CREATE UNIQUE INDEX ON run_lines (run_id, sort_index)");
        var json = new StoredJson(MAPPER);
        views = new RunLineViews(MAPPER, json);
        copy = new PostgresCopy(sql);
        index = new RunIndex(sql, json, null, copy, views, new SimpleMeterRegistry());
        Path root = Path.of("").toAbsolutePath();
        while (!Files.exists(root.resolve("tests/regression/baseline/engine/S05-default/result.json.gz"))) root = root.getParent();
        JsonNode result;
        try (var in = new GZIPInputStream(Files.newInputStream(root.resolve("tests/regression/baseline/engine/S05-default/result.json.gz")))) {
            result = MAPPER.readTree(in);
        }
        duplex = new ArrayList<>();
        for (JsonNode line : result.path("lines")) {
            for (JsonNode element : line.path("trace").path("elements")) ((ObjectNode) element).put("model", MODEL.toString());
            duplex.add(line);
        }
        assertThat(duplex).as("the Duplex's lines").hasSizeGreaterThan(40);
    }

    /** A run of the Duplex's lines repeated to {@code count} (each copy's key gets {@code #n}), indexed as an ingestion does. */
    private static UUID indexed(int count) {
        UUID run = UUID.randomUUID();
        sql.update("INSERT INTO runs (id, input_snapshot) VALUES (?, ?::jsonb)", run,
                "{\"inputs\": {\"models\": [{\"modelVersionId\": \"" + MODEL + "\"}]}}");
        index.populate(run, MAPPER.createObjectNode().set("lines", inflated(count)));
        return run;
    }

    private static ArrayNode inflated(int count) {
        var lines = MAPPER.createArrayNode();
        for (int i = 0; lines.size() < count; i++) {
            var line = (ObjectNode) duplex.get(i % duplex.size()).deepCopy();
            if (i >= duplex.size()) line.put("key", Lenient.text(line.path("key")) + "#" + i);
            lines.add(line);
        }
        return lines;
    }

    /** A page of the run's lines as {@link RunReads} reads it with {@code columns}, written as the response writes it. */
    private static List<String> page(UUID run, String columns) {
        var args = new MapSqlParameterSource().addValue("run", run).addValue("count", 100_000).addValue("offset", 0);
        return named.query(RunReads.page(" FROM run_lines l WHERE l.run_id = :run", columns), args, (row, i) -> {
            int sortIndex = row.getInt("sort_index");
            try {
                return MAPPER.writeValueAsString(views.line(row.getString("view"), row.getString("line"), sortIndex,
                        sortIndex % 3 == 0 ? null : "1." + sortIndex));
            } catch (tools.jackson.core.JacksonException e) {
                throw new IllegalStateException(e);
            }
        });
    }

    /** The read of {@code include=trace} ({@code RunReads.lines}, written). */
    private static final String WHOLE = "CASE WHEN p.view IS NULL THEN p.line::text END AS line, p.view";
    /** The page read before review G-060: every line summarised from its JSON. */
    private static final String SUMMARISED = RunReads.SUMMARY + " AS line, NULL AS view";

    @Test
    void eachTraceIsStoredOnceAndBesideItOnlyWhatAPageSends() throws IOException {
        UUID run = indexed(200);
        assertThat(sql.queryForObject("SELECT count(*) FROM run_lines WHERE run_id = ? AND view IS NOT NULL", Integer.class, run))
                .as("lines stored with a view (the whole line again)").isZero();
        assertThat(sql.queryForObject("SELECT count(*) FROM run_lines WHERE run_id = ? AND summary IS NULL", Integer.class, run))
                .as("lines stored without a summary").isZero();
        for (String summary : sql.queryForList("SELECT summary FROM run_lines WHERE run_id = ?", String.class, run)) {
            JsonNode trace = MAPPER.readTree(summary).path("trace");
            assertThat(trace.path("steps").isEmpty()).as("steps (the contract writes an empty list)").isTrue();
            assertThat(trace.path("params").isEmpty()).isTrue();
            for (JsonNode element : trace.path("elements")) {
                var names = new ArrayList<String>();
                names.addAll(element.propertyNames());
                assertThat(names).isSubsetOf("guid", "quantity", "model");
            }
        }
        // Each Duplex line is 4.2 KB of JSON (3.5 KB of it its trace): what is stored beside it is under half of it.
        Map<String, Object> bytes = sql.queryForMap("SELECT sum(octet_length(line::text)) AS line, sum(octet_length(summary)) AS summary"
                + " FROM run_lines WHERE run_id = ?", run);
        assertThat(((Number) bytes.get("summary")).longValue()).isLessThan(((Number) bytes.get("line")).longValue() / 2);
    }

    @Test
    void aPageIsSentFromTheSummariesByteForByteThePageSummarisedFromTheLines() throws IOException {
        UUID run = indexed(150);
        List<String> sent = page(run, RunReads.SUMMARY_COLUMNS);
        assertThat(sent).hasSize(150).isEqualTo(page(run, SUMMARISED));
        assertThat(sent.stream().filter(line -> line.contains("\"positionNo\":\"1.")).count()).isEqualTo(100);
        // Read from the summary, not the line: a line whose JSON changed after it was indexed still pages as indexed.
        sql.update("UPDATE run_lines SET line = jsonb_set(line, '{trace,formula}', '\"changed\"') WHERE run_id = ? AND sort_index = 1", run);
        assertThat(Lenient.text(MAPPER.readTree(page(run, RunReads.SUMMARY_COLUMNS).get(1)).path("trace").path("formula")))
                .isEqualTo(Lenient.text(MAPPER.readTree(sent.get(1)).path("trace").path("formula"))).isNotEqualTo("changed");
        // The whole trace (include=trace) is written from the line: what the stored view (TF-179) sent.
        List<String> whole = page(run, WHOLE);
        var lines = inflated(150);
        for (int i = 0; i < 150; i++) {
            if (i == 1) continue;
            String view = views.render(lines.get(i));
            assertThat(view).isNotNull();
            assertThat(whole.get(i)).isEqualTo(MAPPER.writeValueAsString(views.line(view, null, i, i % 3 == 0 ? null : "1." + i)));
        }
    }

    @Test
    void aRunIndexedByAnEarlierImageReadsAsBefore() {
        UUID run = indexed(90);
        UUID older = UUID.randomUUID();
        // As an earlier image indexed it: the line and its view (TF-179), no summary.
        var lines = inflated(90);
        copy.copy("run_lines (run_id, sort_index, line_key, line, view)", rows -> {
            for (int i = 0; i < lines.size(); i++) rows.add(older, i, Lenient.text(lines.get(i).path("key")), lines.get(i), views.render(lines.get(i)));
        });
        assertThat(page(older, RunReads.SUMMARY_COLUMNS)).isEqualTo(page(run, RunReads.SUMMARY_COLUMNS));
        assertThat(page(older, WHOLE)).isEqualTo(page(run, WHOLE));
    }

    /**
     * The figures of overview.md (review G-060), opt-in ({@code BOQLET_RUN_LINE_MEASURE=1}): for the Duplex's lines repeated to
     * 4,000 and 50,000, the bytes stored per run the way an earlier image stored them (line and view) and now (line and
     * summary), the time of the lines' COPY, and a 4,000-line page read and written as before (summarised from each
     * line's JSON) and now (sent from the summaries): its time (median of 5) and its bytes.
     */
    @Test
    @EnabledIfEnvironmentVariable(named = "BOQLET_RUN_LINE_MEASURE", matches = "1")
    void measure() {
        for (int count : List.of(4_000, 50_000)) {
            var lines = inflated(count);
            UUID before = UUID.randomUUID();
            UUID after = UUID.randomUUID();
            long[] ms = new long[2];
            for (int attempt = 0; attempt < 3; attempt++) {
                sql.update("DELETE FROM run_lines WHERE run_id IN (?, ?)", before, after);
                long started = System.nanoTime();
                copy.copy("run_lines (run_id, sort_index, line_key, line, view)", rows -> {
                    for (int i = 0; i < lines.size(); i++) rows.add(before, i, Lenient.text(lines.get(i).path("key")), lines.get(i), views.render(lines.get(i)));
                });
                long middle = System.nanoTime();
                copy.copy("run_lines (run_id, sort_index, line_key, line, summary)", rows -> {
                    for (int i = 0; i < lines.size(); i++) rows.add(after, i, Lenient.text(lines.get(i).path("key")), lines.get(i), views.summary(lines.get(i)));
                });
                long ended = System.nanoTime();
                System.out.printf("[G-060] %,d lines, COPY run_lines: line and view %,d ms, line and summary %,d ms%n", count,
                        (middle - started) / 1_000_000, (ended - middle) / 1_000_000);
                ms[0] += (middle - started) / 1_000_000;
                ms[1] += (ended - middle) / 1_000_000;
            }
            for (UUID run : List.of(before, after)) {
                System.out.println("[G-060] " + (run.equals(before) ? "before" : "after ") + String.format(" %,d lines, bytes written ", count)
                        + sql.queryForMap("""
                        SELECT sum(octet_length(line::text)) AS line, sum(coalesce(octet_length(view), 0)) AS view,
                            sum(coalesce(octet_length(summary), 0)) AS summary, sum(octet_length(head::text)) AS head,
                            sum(pg_column_size(line)) + sum(coalesce(pg_column_size(view), 0)) + sum(coalesce(pg_column_size(summary), 0))
                                AS stored_compressed
                        FROM run_lines WHERE run_id = ?""", run));
            }
            if (count != 4_000) continue;
            for (var read : List.of(Map.entry("before", SUMMARISED), Map.entry("after ", RunReads.SUMMARY_COLUMNS))) {
                var times = new ArrayList<Long>();
                long bytes = 0;
                for (int attempt = 0; attempt < 5; attempt++) {
                    long started = System.nanoTime();
                    var page = page(read.getKey().equals("before") ? before : after, read.getValue());
                    bytes = String.join(",", page).getBytes(java.nio.charset.StandardCharsets.UTF_8).length + 2L;
                    times.add((System.nanoTime() - started) / 1_000_000);
                }
                java.util.Collections.sort(times);
                System.out.printf("[G-060] %s 4,000-line page: %,d bytes written, ms %s (median %d)%n", read.getKey(), bytes, times, times.get(2));
            }
        }
    }
}
