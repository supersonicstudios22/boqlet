package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Review G-058: a line's detail reads its own log entries and how its elements were measured
 * ({@link RunReads#LINE_LOG}, {@link RunReads#ELEMENT_LOG_SQL}) at the cost of the line's own rows, also right after
 * the run was indexed, while the statistics don't know the run yet, and with the generic plan a pooled connection
 * switches to. The SQL runs on PostgreSQL over the tables and indexes it reads (V7, V26, V58).
 */
@Testcontainers
class LineDetailReadTest {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    /**
     * A fresh run of 6,000 elements, each measured once; its line {@code L0} has 500, the rest 3 each. Before the fix
     * the element log of one of its lines was planned, on these statistics, as the run's 6,000 measure entries each
     * checked against all 6,000 of the run's links ({@code run_line_elements_by_guid} on the run alone): 36 million
     * rows; the nightly's 50,000-line run has 261 measure entries and 385,164 links (100 million rows, 43 s).
     */
    private static final UUID FRESH = UUID.randomUUID();
    private static final int ELEMENTS = 6_000;
    private static JdbcTemplate sql;

    @BeforeAll
    static void tables() {
        // One session, so a plan_cache_mode set by a test applies to the statements it explains.
        sql = new JdbcTemplate(new SingleConnectionDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword(), true));
        sql.execute("""
                CREATE TABLE run_line_elements (run_id uuid NOT NULL, line_key text NOT NULL, guid text NOT NULL, model_version_id uuid);
                CREATE INDEX run_line_elements_by_guid ON run_line_elements(run_id, guid);
                CREATE INDEX run_line_elements_by_model ON run_line_elements(run_id, model_version_id, line_key);
                CREATE INDEX run_line_elements_by_line ON run_line_elements(run_id, line_key);
                CREATE TABLE run_log_entries (run_id uuid NOT NULL, seq integer NOT NULL, entry jsonb NOT NULL, PRIMARY KEY(run_id, seq));
                CREATE INDEX run_log_by_line ON run_log_entries (run_id, (entry->>'lineKey'));
                """);
        sql.execute(RunLinesTable.migration("V26__run_log_measure_by_guid.sql"));
        // The tables' statistics know earlier runs, not the fresh one: as right after an indexing, before autovacuum.
        sql.execute("ALTER TABLE run_line_elements SET (autovacuum_enabled = false)");
        sql.execute("ALTER TABLE run_log_entries SET (autovacuum_enabled = false)");
        for (int run = 0; run < 5; run++) write(UUID.randomUUID(), 300);
        sql.execute("ANALYZE run_line_elements");
        sql.execute("ANALYZE run_log_entries");
        write(FRESH, ELEMENTS);
        // An element linked to a line twice (two of its parts) is listed once.
        sql.update("INSERT INTO run_line_elements VALUES (?, 'L7', 'g518', NULL)", FRESH);
    }

    /**
     * A run's links and log: elements {@code g0..}; line {@code L0} holds the first tenth (at most 500), the others 3
     * each; one measure entry per element (seq = its number), then one quantity entry per link with its line key.
     */
    private static void write(UUID run, int elements) {
        int first = Math.min(500, elements / 10);
        sql.update("""
                INSERT INTO run_line_elements
                SELECT ?, CASE WHEN i < ? THEN 'L0' ELSE 'L' || (1 + (i - ?) / 3) END, 'g' || i, NULL FROM generate_series(0, ? - 1) i
                """, run, first, first, elements);
        sql.update("""
                INSERT INTO run_log_entries
                SELECT ?, i, jsonb_build_object('seq', i, 'stage', 'measure', 'guid', 'g' || i, 'code', 'log.measure.adopted',
                    'message', 'g' || i || ': measured from its quantity set')
                FROM generate_series(0, ? - 1) i
                """, run, elements);
        sql.update("""
                INSERT INTO run_log_entries
                SELECT ?, ? + n, jsonb_build_object('seq', ? + n, 'stage', 'quantity', 'guid', guid, 'lineKey', line_key,
                    'message', guid || ': its quantity for ' || line_key)
                FROM (SELECT row_number() OVER (ORDER BY guid) - 1 AS n, guid, line_key FROM run_line_elements WHERE run_id = ?) l
                """, run, elements, elements, run);
    }

    @Test
    void aLineOfAFreshLargeRunReadsItsOwnRowsOnly() throws Exception {
        assertBounded(false);
    }

    /** After a few reads a pooled connection's prepared statement may run a generic plan, planned without the values. */
    @Test
    void aLineReadsItsOwnRowsOnlyOnTheGenericPlanToo() throws Exception {
        assertBounded(true);
    }

    private static void assertBounded(boolean generic) throws Exception {
        String plans = generic ? "generic plan" : "custom plan";
        for (String line : List.of("L1800", "L7", "L0")) {
            int links = sql.queryForObject("SELECT count(*) FROM run_line_elements WHERE run_id = ? AND line_key = ?", Integer.class, FRESH, line);
            int own = sql.queryForObject("SELECT count(*) FROM run_log_entries WHERE run_id = ? AND entry->>'lineKey' = ?", Integer.class, FRESH, line);
            var log = explain(generic, RunReads.LINE_LOG, "uuid, text", "'" + FRESH + "', '" + line + "'", FRESH, line);
            assertThat(read(log, "run_log_entries")).as("%s, %s: log entries read for the line's own %d: %s", plans, line, own, log).isLessThanOrEqualTo(own);
            var measured = explain(generic, RunReads.ELEMENT_LOG_SQL, "uuid, text, uuid, int",
                    "'" + FRESH + "', '" + line + "', '" + FRESH + "', " + (RunReads.ELEMENT_LOG + 1), FRESH, line, FRESH, RunReads.ELEMENT_LOG + 1);
            // Each element has one measure entry: at most one entry read per link, and only the line's links.
            assertThat(read(measured, "run_log_entries")).as("%s, %s: measure entries read for %d links: %s", plans, line, links, measured).isLessThanOrEqualTo(links);
            assertThat(read(measured, "run_line_elements")).as("%s, %s: links read for its %d: %s", plans, line, links, measured).isLessThanOrEqualTo(links);
        }
    }

    /** The line's elements' measure entries, by seq, each once, at most the limit: what the plain {@code IN} query gave. */
    @Test
    void theElementLogIsTheLinesElementsMeasureEntriesInOrder() {
        for (String line : List.of("L1800", "L7", "L0", "L-none")) {
            var guids = sql.queryForList("SELECT guid FROM run_line_elements WHERE run_id = ? AND line_key = ?", String.class, FRESH, line);
            var expected = sql.queryForList("""
                    SELECT entry::text FROM run_log_entries WHERE run_id = ? AND entry->>'stage' = 'measure' AND entry->>'guid' = ANY(?)
                    ORDER BY seq LIMIT ?
                    """, String.class, FRESH, guids.toArray(String[]::new), RunReads.ELEMENT_LOG + 1);
            var actual = sql.query(RunReads.ELEMENT_LOG_SQL, (row, index) -> row.getString("entry"), FRESH, line, FRESH, RunReads.ELEMENT_LOG + 1);
            assertThat(actual).as(line).containsExactlyElementsOf(expected);
        }
        assertThat(sql.query(RunReads.ELEMENT_LOG_SQL, (row, index) -> row.getString("entry"), FRESH, "L0", FRESH, RunReads.ELEMENT_LOG + 1))
                .hasSize(RunReads.ELEMENT_LOG + 1);
        // L7's three elements, one of them linked twice.
        assertThat(sql.query(RunReads.ELEMENT_LOG_SQL, (row, index) -> row.getString("entry"), FRESH, "L7", FRESH, RunReads.ELEMENT_LOG + 1))
                .hasSize(3);
    }

    /**
     * The plan the query ran with: as the API sends it (bound values, a custom plan), or prepared and run with
     * {@code plan_cache_mode = force_generic_plan} (types and literals for the prepared statement's parameters).
     */
    private static JsonNode explain(boolean generic, String query, String types, String literals, Object... args) throws Exception {
        String plan;
        if (generic) {
            var numbered = new StringBuilder();
            int parameter = 0;
            for (char c : query.toCharArray()) numbered.append(c == '?' ? "$" + ++parameter : String.valueOf(c));
            sql.execute("SET plan_cache_mode = force_generic_plan");
            sql.execute("PREPARE detail_read(" + types + ") AS " + numbered);
            try {
                plan = sql.queryForObject("EXPLAIN (ANALYZE, FORMAT JSON) EXECUTE detail_read(" + literals + ")", String.class);
            } finally {
                sql.execute("DEALLOCATE detail_read");
                sql.execute("RESET plan_cache_mode");
            }
        } else {
            plan = sql.queryForObject("EXPLAIN (ANALYZE, FORMAT JSON) " + query, String.class, args);
        }
        return Lenient.mapper().readTree(plan).get(0).get("Plan");
    }

    /** Rows of {@code table} the plan's scans visited over all their loops, those its filters dropped included. */
    private static long read(JsonNode node, String table) {
        long rows = 0;
        if (table.equals(Lenient.text(node.path("Relation Name")))) {
            long loops = Lenient.asLong(node.path("Actual Loops"));
            rows = (Lenient.asLong(node.path("Actual Rows")) + Lenient.asLong(node.path("Rows Removed by Filter"))
                    + Lenient.asLong(node.path("Rows Removed by Index Recheck"))) * loops;
        }
        for (var child : node.path("Plans")) rows += read(child, table);
        return rows;
    }
}
