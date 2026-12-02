package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.math.BigDecimal;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.stream.Stream;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * The grouped {@code /lines} view's subtotal (BR-63) on the vectors the sheet (Vitest) and the Excel writer
 * (pytest) run too: {@code fixtures/subtotals.json}. The SQL runs on PostgreSQL over a table with the two
 * columns it reads.
 */
@Testcontainers
class GroupSubtotalTest {
    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    private static final ObjectMapper JSON = new ObjectMapper();

    static Stream<Arguments> vectors() throws Exception {
        var root = Path.of("").toAbsolutePath();
        while (!Files.exists(root.resolve("fixtures/subtotals.json"))) root = root.getParent();
        var vectors = new ArrayList<Arguments>();
        for (var vector : JSON.readTree(root.resolve("fixtures/subtotals.json").toFile()).get("vectors"))
            vectors.add(Arguments.of(vector.get("name").asText(), vector));
        return vectors.stream();
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("vectors")
    void aGroupSubtotalMatchesTheSharedVectors(String name, JsonNode vector) throws Exception {
        var group = group(vector.get("lines"));
        var expected = vector.get("expected");
        assertThat(group.getLineCount()).isEqualTo(expected.get("count").asInt());
        assertThat(group.getUnit().get()).isEqualTo(expected.get("unit").isNull() ? null : expected.get("unit").asText());
        if (expected.get("quantity").isNull()) assertThat(group.getQuantity().get()).isNull();
        else assertThat(group.getQuantity().get()).isEqualByComparingTo(new BigDecimal(expected.get("quantity").asText()));
        // lines without the engine's display values have no shown subtotal of their own (review D-09)
        assertThat(group.getDisplayUnit()).isNull();
    }

    /**
     * Review D-09: the subtotal as an imperial project shows it, over each line's {@code display} or, without one, its
     * own values; the same vectors run in the sheet (`model.test.ts`, "subtotal over shown values").
     */
    static Stream<Arguments> displayVectors() throws Exception {
        return Stream.of(
                Arguments.of("metric lines shown in imperial sum in the shown unit", """
                        [{"unit": "m2", "quantity": 1, "display": {"unit": "ft2", "quantity": 10.76}},
                         {"unit": "m2", "quantity": 2, "display": {"unit": "ft2", "quantity": 21.53}}]""",
                        "m2", "3", "ft2", "32.29"),
                Arguments.of("a line already in the shown unit joins the sum", """
                        [{"unit": "m2", "quantity": 1, "display": {"unit": "ft2", "quantity": 10.76}}, {"unit": "ft2", "quantity": 5}]""",
                        null, null, "ft2", "15.76"),
                Arguments.of("mixed shown units have no shown sum", """
                        [{"unit": "m3", "quantity": 1, "display": {"unit": "yd3", "quantity": 1.31}}, {"unit": "ft3", "quantity": 2}]""",
                        null, null, null, null),
                Arguments.of("an excluded line's display is out", """
                        [{"unit": "m2", "quantity": 1, "display": {"unit": "ft2", "quantity": 10.76}},
                         {"unit": "m3", "quantity": 1, "display": {"unit": "yd3", "quantity": 1.31}, "excluded": true}]""",
                        "m2", "1", "ft2", "10.76"),
                Arguments.of("a line to confirm adds nothing to the shown sum", """
                        [{"unit": "m2", "quantity": null, "display": {"unit": "ft2", "quantity": null}},
                         {"unit": "m2", "quantity": 2, "display": {"unit": "ft2", "quantity": 21.53}}]""",
                        "m2", "2", "ft2", "21.53"),
                Arguments.of("nothing measured is no shown sum, not zero", """
                        [{"unit": "m2", "quantity": null, "display": {"unit": "ft2", "quantity": null}}]""",
                        "m2", null, "ft2", null));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("displayVectors")
    void aGroupCarriesItsSubtotalAsShown(String name, String lines, String unit, String quantity, String displayUnit,
                                         String displayQuantity) throws Exception {
        var group = group(JSON.readTree(lines));
        assertThat(group.getUnit().get()).isEqualTo(unit);
        if (quantity == null) assertThat(group.getQuantity().get()).isNull();
        else assertThat(group.getQuantity().get()).isEqualByComparingTo(new BigDecimal(quantity));
        assertThat(group.getDisplayUnit()).isEqualTo(displayUnit);
        if (displayUnit == null) assertThat(group.getDisplayQuantity().isPresent()).isFalse();
        else if (displayQuantity == null) assertThat(group.getDisplayQuantity().get()).isNull();
        else assertThat(group.getDisplayQuantity().get()).isEqualByComparingTo(new BigDecimal(displayQuantity));
    }

    /**
     * Review E-30: the built-in groupings of the server-grouped sheet make the sheet's sections ({@code model.ts}
     * {@code groupPath}): one storey, several, a facility part, none; a rule, the manual lines. A group's lines are
     * those whose section is its path.
     */
    @org.junit.jupiter.api.Test
    void builtInGroupingsMakeTheSheetsSections() throws Exception {
        var source = new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        var named = new NamedParameterJdbcTemplate(source);
        named.getJdbcTemplate().execute("CREATE TABLE IF NOT EXISTS run_lines (run_id uuid NOT NULL, line jsonb NOT NULL)");
        named.getJdbcTemplate().execute("ALTER TABLE run_lines ADD COLUMN IF NOT EXISTS sort_index integer");
        UUID run = UUID.randomUUID();
        String[] lines = {
                "{\"ruleId\": \"walls\", \"ruleKind\": \"item\", \"unit\": \"m2\", \"quantity\": 2, \"location\": {\"storey\": \"Level 2\"}}",
                "{\"ruleId\": \"slabs\", \"ruleKind\": \"item\", \"unit\": \"m3\", \"quantity\": 1, \"location\": {\"storeys\": [\"Level 1\", \"Level 2\"]}}",
                "{\"ruleId\": \"walls\", \"ruleKind\": \"item\", \"unit\": \"m2\", \"quantity\": 3, \"location\": {\"storeys\": [\"Level 1\"]}}",
                "{\"ruleId\": \"boq.extra\", \"ruleKind\": \"manual\", \"unit\": \"item\", \"quantity\": 1, \"location\": {}}",
                "{\"ruleId\": \"deck\", \"ruleKind\": \"item\", \"unit\": \"m2\", \"quantity\": 5, \"location\": {\"part\": \"Span 1\", \"storeys\": null}}",
                "{\"ruleId\": \"walls\", \"ruleKind\": \"item\", \"unit\": \"m2\", \"quantity\": 4, \"location\": {\"storey\": \"Level 2\"}, \"excluded\": true}",
        };
        for (int i = 0; i < lines.length; i++) {
            named.update("INSERT INTO run_lines (run_id, line, sort_index) VALUES (:run, CAST(:line AS jsonb), :index)",
                    new MapSqlParameterSource().addValue("run", run).addValue("line", lines[i]).addValue("index", i));
        }
        String filter = " FROM run_lines l WHERE l.run_id = :run";
        var args = new MapSqlParameterSource().addValue("run", run);
        var storeys = RunReads.builtInGroups(named, filter, args, RunReads.BuiltIn.STOREY);
        assertThat(storeys).extracting(com.boqlet.contract.model.LineGroup::getPath)
                .containsExactly("Level 1", "Level 2", "Span 1", "~several", "");
        var level2 = storeys.get(1);
        assertThat(level2.getLineCount()).isEqualTo(1);                   // the excluded line is out of the count
        assertThat(level2.getQuantity().get()).isEqualByComparingTo("2");
        var rules = RunReads.builtInGroups(named, filter, args, RunReads.BuiltIn.RULE);
        // in the order the sheet first lists them, the manual lines last
        assertThat(rules).extracting(com.boqlet.contract.model.LineGroup::getPath).containsExactly("walls", "slabs", "deck", "~manual");
        assertThat(rules.getFirst().getQuantity().get()).isEqualByComparingTo("5");
        // review E-17: storeys bottom to top by their lines' elevation, whatever their names; those without one after
        UUID levels = UUID.randomUUID();
        String[] byLevel = {
                "{\"ruleId\": \"walls\", \"ruleKind\": \"item\", \"unit\": \"m2\", \"quantity\": 1, \"location\": {\"storey\": \"Ground floor\", \"elevation\": 0}}",
                "{\"ruleId\": \"walls\", \"ruleKind\": \"item\", \"unit\": \"m2\", \"quantity\": 1, \"location\": {\"storey\": \"Attic\"}}",
                "{\"ruleId\": \"walls\", \"ruleKind\": \"item\", \"unit\": \"m2\", \"quantity\": 1, \"location\": {\"storey\": \"Basement\", \"elevation\": -3.05}}",
                "{\"ruleId\": \"walls\", \"ruleKind\": \"item\", \"unit\": \"m2\", \"quantity\": 1, \"location\": {\"storey\": \"First floor\", \"elevation\": 3}}",
        };
        for (int i = 0; i < byLevel.length; i++) {
            named.update("INSERT INTO run_lines (run_id, line, sort_index) VALUES (:run, CAST(:line AS jsonb), :index)",
                    new MapSqlParameterSource().addValue("run", levels).addValue("line", byLevel[i]).addValue("index", i));
        }
        assertThat(RunReads.builtInGroups(named, filter, new MapSqlParameterSource().addValue("run", levels), RunReads.BuiltIn.STOREY))
                .extracting(com.boqlet.contract.model.LineGroup::getPath)
                .containsExactly("Basement", "Ground floor", "First floor", "Attic");
        for (var b : RunReads.BuiltIn.values()) {
            // Review G-004: the groups' read counts every line it grouped, the excluded ones too (the page's total).
            int[] total = {0};
            RunReads.builtInGroups(named, filter, args, b, total);
            assertThat(total[0]).as("%s total", b).isEqualTo(lines.length);
            for (var g : RunReads.builtInGroups(named, filter, args, b)) {
                int inGroup = named.queryForObject("SELECT count(*)" + filter + " AND " + b.lineKey() + " = :path",
                        new MapSqlParameterSource().addValue("run", run).addValue("path", g.getPath()), Integer.class);
                int excluded = named.queryForObject("SELECT count(*)" + filter + " AND " + b.lineKey() + " = :path AND coalesce((l.line->>'excluded')::boolean, false)",
                        new MapSqlParameterSource().addValue("run", run).addValue("path", g.getPath()), Integer.class);
                assertThat(inGroup - excluded).as("%s %s", b, g.getPath()).isEqualTo(g.getLineCount());
            }
        }
    }

    /** Review E-21: a code list kept in its own order groups by its steps' places in it, not by the codes. */
    @org.junit.jupiter.api.Test
    void aListKeptInItsOwnOrderGroupsInThatOrder() throws Exception {
        var source = new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        var named = new NamedParameterJdbcTemplate(source);
        named.getJdbcTemplate().execute("CREATE TABLE IF NOT EXISTS run_lines (run_id uuid NOT NULL, line jsonb NOT NULL)");
        UUID listed = UUID.randomUUID();
        UUID coded = UUID.randomUUID();
        // the client's list: "B" first, then "A10", then "A9"
        String[][] codes = {{"A9", "2"}, {"B", "0"}, {"A10", "1"}};
        for (var c : codes) {
            for (var run : new UUID[] {listed, coded}) {
                String order = run.equals(listed) ? ", \"order\": " + c[1] : "";
                String line = "{\"unit\": \"m2\", \"quantity\": 1, \"codes\": {\"x\": {\"code\": \"" + c[0] + "\", \"title\": \"T\","
                        + " \"path\": [{\"code\": \"" + c[0] + "\", \"title\": \"T\"" + order + "}]}}}";
                named.update("INSERT INTO run_lines (run_id, line) VALUES (:run, CAST(:line AS jsonb))",
                        new MapSqlParameterSource().addValue("run", run).addValue("line", line));
            }
        }
        var filter = " FROM run_lines l WHERE l.run_id = :run";
        assertThat(RunReads.groups(named, filter, new MapSqlParameterSource().addValue("run", listed).addValue("system", "x").addValue("depth", 1)))
                .extracting(com.boqlet.contract.model.LineGroup::getPath).containsExactly("B", "A10", "A9");
        // a list without `order` keeps today's order (by path)
        assertThat(RunReads.groups(named, filter, new MapSqlParameterSource().addValue("run", coded).addValue("system", "x").addValue("depth", 1)))
                .extracting(com.boqlet.contract.model.LineGroup::getPath).containsExactly("A10", "A9", "B");
    }

    /** The one group the lines make, from the grouped view's SQL on PostgreSQL. */
    private static com.boqlet.contract.model.LineGroup group(JsonNode lines) throws Exception {
        var source = new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        var named = new NamedParameterJdbcTemplate(source);
        named.getJdbcTemplate().execute("CREATE TABLE IF NOT EXISTS run_lines (run_id uuid NOT NULL, line jsonb NOT NULL)");
        UUID run = UUID.randomUUID();
        for (var line : lines) {
            var stored = ((ObjectNode) line.deepCopy());
            stored.set("codes", JSON.readTree("{\"x\": {\"code\": \"1\", \"title\": \"One\", \"path\": [{\"code\": \"1\", \"title\": \"One\"}]}}"));
            named.update("INSERT INTO run_lines (run_id, line) VALUES (:run, CAST(:line AS jsonb))",
                    new MapSqlParameterSource().addValue("run", run).addValue("line", JSON.writeValueAsString(stored)));
        }
        var args = new MapSqlParameterSource().addValue("run", run).addValue("system", "x").addValue("depth", 1);
        int[] total = {0};
        List<com.boqlet.contract.model.LineGroup> groups = RunReads.groups(named, " FROM run_lines l WHERE l.run_id = :run", args, total);
        assertThat(total[0]).isEqualTo(lines.size());                       // review G-004: the page's total, excluded lines too
        assertThat(groups).hasSize(1);
        assertThat(groups.getFirst().getPath()).isEqualTo("1");
        return groups.getFirst();
    }
}
