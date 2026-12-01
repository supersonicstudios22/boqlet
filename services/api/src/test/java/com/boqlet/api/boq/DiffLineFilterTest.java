package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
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
 * Review E-30b: the change report's lines filtered on the server as the Changes tab filters them in the browser
 * ({@code features/changes/model.ts} {@code passes}, the cases of {@code model.test.ts}), so a paged report hides the
 * same lines; the groups and a picked element's lines.
 */
@Testcontainers
class DiffLineFilterTest {
    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    private static final UUID DIFF = UUID.randomUUID();
    private static NamedParameterJdbcTemplate named;

    private static String side(Object quantity, String description, String code, String engine) {
        return "{\"quantity\": " + quantity + ", \"unit\": \"m2\", \"description\": \"" + description + "\""
                + (engine == null ? "" : ", \"engineQuantity\": " + engine)
                + ", \"codes\": {\"s\": {\"path\": [{\"code\": \"" + code + "\", \"title\": \"Group " + code + "\"}]}}}";
    }

    private static String changed(String key, double before, double after, String extra) {
        double delta = after - before;
        return "{\"lineKey\": \"" + key + "\", \"change\": \"changed\", \"before\": " + side(before, "d", "02", null) + ", \"after\": "
                + side(after, "d", "02", null) + ", \"delta\": " + delta + ", \"deltaPct\": " + (delta / before * 100) + extra + "}";
    }

    @BeforeAll
    static void report() {
        named = new NamedParameterJdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()));
        named.getJdbcTemplate().execute("CREATE TABLE diff_lines (diff_id uuid, seq int, row_data jsonb)");
        var rows = List.of(
                changed("under", 100, 100.5, ""),
                changed("one", 100, 101, ""),
                changed("down", 100, 99, ""),
                "{\"lineKey\": \"added\", \"change\": \"added\", \"after\": " + side(1, "d", "03", null) + ", \"delta\": 1, \"deltaPct\": null}",
                "{\"lineKey\": \"removed\", \"change\": \"removed\", \"before\": " + side(1, "d", "02", null) + ", \"delta\": -1, \"deltaPct\": null}",
                "{\"lineKey\": \"text\", \"change\": \"changed\", \"before\": " + side(100, "old", "02", null) + ", \"after\": " + side(100.5, "new", "02", null)
                        + ", \"delta\": 0.5, \"deltaPct\": 0.5}",
                // TF-093: edited to 117.04 in both runs; under the edit the engine went 106.4 -> 96.38 (9.4 %).
                "{\"lineKey\": \"edited\", \"change\": \"changed\", \"before\": " + side(117.04, "p", "02", "106.4") + ", \"after\": "
                        + side(117.04, "p", "02", "96.38") + ", \"delta\": 0, \"deltaPct\": 0}",
                "{\"lineKey\": \"appears\", \"change\": \"changed\", \"before\": " + side(10, "p", "02", null) + ", \"after\": "
                        + side(10, "p", "02", "5") + ", \"delta\": 0, \"deltaPct\": 0}",
                "{\"lineKey\": \"no-delta\", \"change\": \"changed\", \"before\": " + side(100, "d", "02", null) + ", \"after\": "
                        + side(100.5, "d", "02", null) + ", \"delta\": null, \"deltaPct\": 0.5}",
                // E-30b at integration: edited only in the newer run (4 -> 8); the engine value is 4 on both sides
                "{\"lineKey\": \"edited-once\", \"change\": \"changed\", \"before\": " + side(4, "p", "02", null) + ", \"after\": "
                        + side(8, "p", "02", "4") + ", \"delta\": 4, \"deltaPct\": 100}");
        for (int i = 0; i < rows.size(); i++) {
            named.getJdbcTemplate().update("INSERT INTO diff_lines VALUES (?, ?, ?::jsonb)", DIFF, i, rows.get(i));
        }
    }

    private static List<String> keys(String change, String minimum, String group, List<String> lineKeys) {
        var args = new MapSqlParameterSource().addValue("id", DIFF);
        String where = Diffs.lineFilter(args, change, minimum == null ? null : new BigDecimal(minimum), group == null ? null : "s", group, lineKeys);
        return named.queryForList("SELECT row_data->>'lineKey' FROM diff_lines WHERE diff_id = :id" + where + " ORDER BY seq", args, String.class);
    }

    @Test
    void theThresholdHidesWhatTheChangesTabHides() {
        assertThat(keys(null, "1", null, null)).containsExactly("one", "down", "added", "removed", "text", "edited", "appears", "no-delta", "edited-once");
        assertThat(keys(null, "0", null, null)).hasSize(10);
        // a side without an edit has its quantity as the engine's: edited once, only its shown quantity moved (100 %)
        assertThat(keys("changed", "150", null, null)).doesNotContain("edited-once");
        assertThat(keys("changed", "100", null, null)).contains("edited-once");
        // The engine's 9.4 % under the edit passes 1 %, not 20 %.
        assertThat(keys(null, "20", null, null)).containsExactly("added", "removed", "text", "appears", "no-delta", "edited-once");
        assertThat(keys("changed", "1", null, null)).containsExactly("one", "down", "text", "edited", "appears", "no-delta", "edited-once");
    }

    @Test
    void aGroupItsGroupsAndAPickedElementsLines() {
        assertThat(keys(null, null, "03", null)).containsExactly("added");
        assertThat(keys(null, null, "", null)).isEmpty();
        assertThat(keys(null, null, null, List.of("edited", "removed"))).containsExactly("removed", "edited");
        var groups = Diffs.groups(named, DIFF, "s");
        assertThat(groups).extracting(g -> g.getCode() + ":" + g.getTitle() + ":" + g.getCount()).containsExactly("02:Group 02:9", "03:Group 03:1");
    }
}
