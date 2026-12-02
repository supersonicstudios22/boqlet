package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Review E-30b: the {@code /lines} filters the server-grouped sheet shares with the 3D view, and {@code /lines/keys}
 * (a group or a filter result ticked without loading its lines). The SQL runs on PostgreSQL over the tables it reads.
 */
@Testcontainers
class LineFilterTest {
    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    private static final UUID RUN = UUID.randomUUID();
    private static final UUID DIFF = UUID.randomUUID();
    private static NamedParameterJdbcTemplate named;

    private static String line(String source, String extra) {
        return "{\"source\": \"" + source + "\", \"description\": \"Line\"" + (extra.isEmpty() ? "" : ", " + extra) + "}";
    }

    @BeforeAll
    static void lines() {
        var source = new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        named = new NamedParameterJdbcTemplate(source);
        var sql = named.getJdbcTemplate();
        sql.execute("CREATE TABLE run_lines (run_id uuid, sort_index int, line_key text, line jsonb)");
        sql.execute("CREATE TABLE diff_lines (diff_id uuid, seq int, row_data jsonb)");
        String uni = "\"codes\": {\"uni\": {\"code\": \"2.5\", \"title\": \"Walls\", \"text\": \"Cavity wall, brick\", \"path\": [{\"code\": \"2\"}, {\"code\": \"2.5\"}]}}";
        var lines = List.of(
                List.of("a", line("measured", uni + ", \"location\": {\"storey\": \"Level 1\"}, \"keys\": {\"material\": \"Brick\"}")),
                List.of("b", line("measured", "\"toConfirm\": {\"measured\": 1, \"elements\": 2}, \"keys\": {\"src.material\": \"Brick\"}")),
                List.of("c", line("derived", "\"overridden\": {\"fields\": [\"quantity\"]}, \"keys\": {\"materials\": \"Brick\"}")),
                List.of("d", line("flagged", "\"excluded\": true, \"keys\": {\"IF(p.x = 1, layer_material, \\\"\\\")\": \"Brick\"}")),
                List.of("e", line("manual", "\"location\": {\"storeys\": [\"Level 1\", \"Level 2\"]}, \"keys\": {\"my_material\": \"Brick\"}")));
        for (int i = 0; i < lines.size(); i++) {
            sql.update("INSERT INTO run_lines VALUES (?, ?, ?, ?::jsonb)", RUN, i, lines.get(i).get(0), lines.get(i).get(1));
        }
        sql.update("INSERT INTO diff_lines VALUES (?, 1, '{\"lineKey\": \"a\", \"change\": \"changed\"}'), (?, 2, '{\"lineKey\": \"c\", \"change\": \"added\"}'),"
                + " (?, 3, '{\"lineKey\": \"e\", \"change\": \"removed\"}')", DIFF, DIFF, DIFF);
    }

    private static List<String> keys(RunReads.LineFilter filter) {
        return keys(filter, null, null, null, 100).getKeys();
    }

    private static com.boqlet.contract.model.ListLineKeys200Response keys(RunReads.LineFilter filter, String system, Integer level, String path, int count) {
        var args = new MapSqlParameterSource().addValue("run", RUN).addValue("count", count);
        var where = RunReads.where(args, filter);
        RunReads.section(where, args, system, level, path);
        return RunReads.keys(named, where.toString(), args);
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
}
