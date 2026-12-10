package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Review E-30b: the {@code /lines} filters the server-grouped sheet shares with the 3D view, and {@code /lines/keys}
 * (a group or a filter result ticked without loading its lines). The SQL runs on PostgreSQL over the tables it reads.
 */
@Testcontainers
class LineFilterTest {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    private static final UUID RUN = UUID.randomUUID();
    private static final UUID DIFF = UUID.randomUUID();
    /** Lines whose text a search's quick test on {@code run_lines.find} could get wrong (G-052). */
    private static final UUID SEARCHED = UUID.randomUUID();
    private static NamedParameterJdbcTemplate named;
    /** A session that may read every column of {@code run_lines} but the line and its view (G-052). */
    private static NamedParameterJdbcTemplate headsOnly;

    private static String line(String source, String extra) {
        return "{\"source\": \"" + source + "\", \"description\": \"Line\"" + (extra.isEmpty() ? "" : ", " + extra) + "}";
    }

    @BeforeAll
    static void lines() {
        var source = new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        named = new NamedParameterJdbcTemplate(source);
        var sql = named.getJdbcTemplate();
        RunLinesTable.create(sql);
        sql.execute("CREATE TABLE diff_lines (diff_id uuid, seq int, row_data jsonb)");
        String uni = "\"codes\": {\"uni\": {\"code\": \"2.5\", \"title\": \"Walls\", \"text\": \"Cavity wall, brick\", \"path\": [{\"code\": \"2\"}, {\"code\": \"2.5\"}]}}";
        var lines = List.of(
                List.of("a", line("measured", uni + ", \"location\": {\"storey\": \"Level 1\"}, \"keys\": {\"material\": \"Brick\"}")),
                List.of("b", line("measured", "\"toConfirm\": {\"measured\": 1, \"elements\": 2}, \"keys\": {\"src.material\": \"Brick\"}")),
                List.of("c", line("derived", "\"overridden\": {\"fields\": [\"quantity\"]}, \"keys\": {\"materials\": \"Brick\"}")),
                List.of("d", line("flagged", "\"excluded\": true, \"keys\": {\"IF(p.x = 1, layer_material, \\\"\\\")\": \"Brick\"}")),
                List.of("e", line("manual", "\"location\": {\"storeys\": [\"Level 1\", \"Level 2\"]}, \"keys\": {\"my_material\": \"Brick\"}")));
        for (int i = 0; i < lines.size(); i++) {
            sql.update("INSERT INTO run_lines (run_id, sort_index, line_key, line) VALUES (?, ?, ?, ?::jsonb)", RUN, i, lines.get(i).get(0), lines.get(i).get(1));
        }
        sql.update("INSERT INTO diff_lines VALUES (?, 1, '{\"lineKey\": \"a\", \"change\": \"changed\"}'), (?, 2, '{\"lineKey\": \"c\", \"change\": \"added\"}'),"
                + " (?, 3, '{\"lineKey\": \"e\", \"change\": \"removed\"}')", DIFF, DIFF, DIFF);
        var searched = List.of(
                List.of("quoted", "{\"description\": \"Door \\\"D1\\\" in C:\\\\Doors\"}"),
                List.of("upper", "{\"description\": \"ÉTAGE Wall\", \"codes\": {\"uni\": {\"code\": \"Q\\\"1\", \"title\": \"Ä title\", \"text\": \"First line\\nsecond line\"}}}"),
                List.of("numeric", "{\"description\": \"Slab\", \"codes\": {\"uni\": {\"code\": 205, \"title\": null}, \"other\": {\"code\": \"X.9\", \"title\": \"Floors\"}}}"),
                List.of("plain", "{\"description\": \"Brick\", \"codes\": {\"uni\": {\"code\": \"2\", \"title\": \"Walls\"}}}"));
        for (int i = 0; i < searched.size(); i++) {
            sql.update("INSERT INTO run_lines (run_id, sort_index, line_key, line) VALUES (?, ?, ?, ?::jsonb)", SEARCHED, i, searched.get(i).get(0), searched.get(i).get(1));
        }
        sql.execute("CREATE ROLE sheet_reader");
        sql.execute("GRANT SELECT (run_id, sort_index, line_key, head, find) ON run_lines TO sheet_reader");
        sql.execute("GRANT SELECT ON diff_lines TO sheet_reader");
        var session = new org.springframework.jdbc.datasource.SingleConnectionDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword(), true);
        headsOnly = new NamedParameterJdbcTemplate(session);
        headsOnly.getJdbcTemplate().execute("SET ROLE sheet_reader");
    }

    private static List<String> keys(RunReads.LineFilter filter) {
        return keys(filter, null, null, null, 100).getKeys();
    }

    private static com.boqlet.contract.model.ListLineKeys200Response keys(RunReads.LineFilter filter, String system, Integer level, String path, int count) {
        return keys(named, RUN, filter, system, level, path, count);
    }

    private static com.boqlet.contract.model.ListLineKeys200Response keys(NamedParameterJdbcTemplate session, UUID run, RunReads.LineFilter filter,
                                                                         String system, Integer level, String path, int count) {
        var args = new MapSqlParameterSource().addValue("run", run).addValue("count", count);
        var where = RunReads.where(args, filter);
        RunReads.section(where, args, system, level, path);
        return RunReads.keys(session, where.toString(), args);
    }

    private static List<String> found(String query) {
        return keys(named, SEARCHED, new RunReads.LineFilter(null, null, null, null, query), null, null, null, 100).getKeys();
    }

    private static RunReads.LineFilter source(String source) {
        return new RunReads.LineFilter(source, null, null, null, null);
    }

    @Test
    void sourcesAreThoseTheSheetShows() {
        // A measured line to confirm is "to confirm" (flagged), not measured, as the sheet's `shownSource` has it.
        assertThat(keys(source("measured"))).containsExactly("a");
        assertThat(keys(source("flagged"))).containsExactly("b", "d");
        assertThat(keys(source("derived"))).containsExactly("c");
        assertThat(keys(source("manual"))).containsExactly("e");
        assertThat(keys(source("overridden"))).containsExactly("c");
        assertThat(keys(source("excluded"))).containsExactly("d");
    }

    @Test
    void aCodeGroupASearchOfItemTextsAStoreyAndAMaterial() {
        assertThat(keys(new RunReads.LineFilter(null, null, null, null, null, "uni", "2", null, null))).containsExactly("a");
        // An empty code: the lines without one in the system (the "Unclassified" group).
        assertThat(keys(new RunReads.LineFilter(null, null, null, null, null, "uni", "", null, null))).containsExactly("b", "c", "d", "e");
        assertThat(keys(new RunReads.LineFilter(null, null, null, null, "BRICK"))).containsExactly("a");
        assertThat(keys(new RunReads.LineFilter(null, "Level 1", null, null, null))).containsExactly("a", "e");
        // Keyed by a material term (`material`, `src.material`, an expression over `layer_material`), not `materials`.
        assertThat(keys(new RunReads.LineFilter(null, null, null, null, null, null, null, "Brick", null))).containsExactly("a", "b", "d");
    }

    @Test
    void changedSinceReadsTheReportsAddedAndChangedLines() {
        assertThat(keys(new RunReads.LineFilter(null, null, null, null, null, null, null, null, DIFF))).containsExactly("a", "c");
    }

    @Test
    void keysOfASectionInTheSheetsOrderWithTheirTotal() {
        var section = keys(source(null), "uni", 1, "2", 100);
        assertThat(section.getKeys()).containsExactly("a");
        var noStorey = keys(source(null), "~storey", 1, "", 100);
        assertThat(noStorey.getKeys()).containsExactly("b", "c", "d");
        var capped = keys(source(null), null, null, null, 2);
        assertThat(capped.getKeys()).containsExactly("a", "b");
        assertThat(capped.getTotal()).isEqualTo(5);
        assertThat(capped.getTruncated()).isTrue();
    }

    @Test
    void aTopLevelGroupIsReadByItsFirstCodeAndADeeperOneByItsPath() {
        // Review G-004: a top-level group (the server-grouped sheet's) is matched on its first code directly.
        assertThat(keys(source(null), "uni", 1, "2", 100).getTotal()).isEqualTo(1);
        var unclassified = keys(source(null), "uni", 1, "", 100);
        assertThat(unclassified.getKeys()).containsExactly("b", "c", "d", "e");
        assertThat(unclassified.getTotal()).isEqualTo(4);
        assertThat(keys(source(null), "uni", 2, "2/2.5", 100).getKeys()).containsExactly("a");
        assertThat(keys(source(null), "uni", 2, "2/2.4", 100).getKeys()).isEmpty();
        // Nothing in the section: no keys, a total of 0.
        var none = keys(source(null), "uni", 1, "3", 100);
        assertThat(none.getKeys()).isEmpty();
        assertThat(none.getTotal()).isZero();
        assertThat(none.getTruncated()).isFalse();
        // The filters and the section together: one read counts what both leave.
        var measured = keys(source("measured"), "uni", 1, "", 1);
        assertThat(measured.getKeys()).isEmpty();
        assertThat(keys(source("flagged"), "uni", 1, "", 1).getTotal()).isEqualTo(2);
    }

    /**
     * Review G-052: the reads over every line of a run (each filter, a section, the groups, the position numbers) read
     * each line's head and search text (V59), never its whole JSON: here they run in a session that may not read the
     * line or its view, and give what they give with it.
     */
    @Test
    void theWholeRunReadsNeverReadALinesWholeJson() {
        var filters = List.of(source("flagged"), source("measured"), source("overridden"), source("excluded"), source("manual"),
                new RunReads.LineFilter(null, "Level 1", null, null, null), new RunReads.LineFilter(null, null, "volumetric", null, null),
                new RunReads.LineFilter(null, null, null, null, "brick"), new RunReads.LineFilter(null, null, null, null, "say \"hi\""),
                new RunReads.LineFilter(null, null, null, null, null, "uni", "2", null, null),
                new RunReads.LineFilter(null, null, null, null, null, null, null, "Brick", null),
                new RunReads.LineFilter(null, null, null, null, null, null, null, null, DIFF));
        for (var filter : filters) {
            assertThat(keys(headsOnly, RUN, filter, null, null, null, 100)).as("%s", filter).isEqualTo(keys(named, RUN, filter, null, null, null, 100));
        }
        String[][] sections = {{"uni", "1", "2"}, {"uni", "1", ""}, {"uni", "2", "2/2.5"}, {"~storey", "1", "Level 1"}, {"~storey", "1", "~several"}, {"~rule", "1", ""}};
        for (var s : sections) {
            int level = Integer.parseInt(s[1]);
            assertThat(keys(headsOnly, RUN, source(null), s[0], level, s[2], 100)).as("section %s", String.join(" ", s))
                    .isEqualTo(keys(named, RUN, source(null), s[0], level, s[2], 100));
        }
        for (var session : List.of(headsOnly, named)) {
            var args = new MapSqlParameterSource().addValue("run", RUN).addValue("system", "uni").addValue("depth", 2);
            var where = RunReads.where(args, new RunReads.LineFilter(null, null, null, null, "line")).toString();
            assertThat(RunReads.groups(session, where, args)).extracting(com.boqlet.contract.model.LineGroup::getPath).containsExactly("", "2/2.5");
            for (var b : RunReads.BuiltIn.values()) {
                assertThat(RunReads.builtInGroups(session, where, args, b)).as("%s", b).isNotEmpty();
            }
            assertThat(session.getJdbcTemplate().queryForList(BoqExports.NUMBERING, "uni", RUN)).hasSize(4);   // the excluded line has no number
        }
    }

    /**
     * Review G-052: a search first looks in the stored {@code find} text, then tests each field on its own; it finds what
     * a field holds (quotes, a backslash, a letter outside ASCII, a number for a code, a line break in an item text) and
     * nothing that only spans two fields.
     */
    @Test
    void aSearchFindsWhatAFieldHoldsAndNothingAcrossTwo() {
        assertThat(found("\"d1\"")).containsExactly("quoted");
        assertThat(found("c:\\doors")).containsExactly("quoted");
        assertThat(found("étage")).containsExactly("upper");
        assertThat(found("ä TITLE")).containsExactly("upper");
        assertThat(found("q\"1")).containsExactly("upper");
        assertThat(found("line\nsecond")).containsExactly("upper");
        assertThat(found("second line")).containsExactly("upper");
        assertThat(found("205")).containsExactly("numeric");
        assertThat(found("x.9")).containsExactly("numeric");
        assertThat(found("null")).isEmpty();
        assertThat(found("wall")).containsExactly("upper", "plain");
        // across two fields, in the stored text's order: description, codes, titles, item texts
        assertThat(found("brick [")).isEmpty();
        assertThat(found("brick 2")).isEmpty();
        assertThat(found("\"2\"] [\"walls")).isEmpty();
        assertThat(RunReads.findable("door d1")).isTrue();
        assertThat(RunReads.findable("q\"1")).isFalse();
        assertThat(RunReads.findable("c:\\doors")).isFalse();
        assertThat(RunReads.findable("line\nsecond")).isFalse();
    }

    /**
     * Review G-052: a page of a run read just after its indexing, before the statistics know it, reads each of its lines
     * once. As a join PostgreSQL planned it as a scan of the whole run per line of the page (3.2 s for 500 lines of a
     * 50,000-line run); each position now reads its own row.
     */
    @Test
    void aPageOfARunTheStatisticsDontKnowYetReadsEachOfItsLinesOnce() throws Exception {
        var sql = named.getJdbcTemplate();
        sql.execute("ALTER TABLE run_lines SET (autovacuum_enabled = false)");
        sql.execute("ANALYZE run_lines");
        UUID fresh = UUID.randomUUID();
        int lines = 3_000;
        sql.update("""
                INSERT INTO run_lines (run_id, sort_index, line_key, line)
                SELECT ?, i, 'k' || i, jsonb_build_object('description', 'Line ' || i, 'codes',
                    jsonb_build_object('uni', jsonb_build_object('code', CASE WHEN i % 3 = 0 THEN 'A' ELSE 'B' END,
                        'path', jsonb_build_array(jsonb_build_object('code', CASE WHEN i % 3 = 0 THEN 'A' ELSE 'B' END)))))
                FROM generate_series(0, ? - 1) i
                """, fresh, lines);
        int count = 500;
        var args = new MapSqlParameterSource().addValue("run", fresh).addValue("count", count + 1).addValue("offset", 0);
        var where = RunReads.where(args, source(null));
        RunReads.section(where, args, "uni", 1, "A");
        String page = RunReads.page(where.toString(), "p.line::text AS line, NULL AS view");
        assertThat(named.queryForList(page, args)).extracting(row -> row.get("sort_index"))
                .containsExactlyElementsOf(java.util.stream.IntStream.range(0, count + 1).map(i -> i * 3).boxed().toList());
        String plan = named.queryForObject("EXPLAIN (ANALYZE, FORMAT JSON) " + page, args, String.class);
        long read = rowsRead(com.boqlet.api.db.Lenient.mapper().readTree(plan).get(0).get("Plan"), "p");
        assertThat(read).as("rows of run_lines read for the page's lines: %s", plan).isLessThanOrEqualTo(count + 1);
    }

    /** The rows the plan's scans of {@code alias} returned, over all their loops. */
    private static long rowsRead(tools.jackson.databind.JsonNode node, String alias) {
        long rows = alias.equals(Lenient.text(node.path("Alias"))) && node.has("Relation Name")
                ? Lenient.asLong(node.path("Actual Rows")) * Lenient.asLong(node.path("Actual Loops")) : 0;
        for (var child : node.path("Plans")) rows += rowsRead(child, alias);
        return rows;
    }
}
