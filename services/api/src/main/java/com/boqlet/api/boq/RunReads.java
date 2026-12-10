package com.boqlet.api.boq;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.model.Models;
import com.boqlet.contract.model.*;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@Service
class RunReads {
    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(RunReads.class);
    /** At most this many measure-stage log entries of a line's elements in its detail (review C-10). */
    static final int ELEMENT_LOG = 200;
    /** A line detail slower than this logs where its time went at INFO (review G-058). */
    static final long SLOW_DETAIL_MS = 1_000;

    /**
     * A line's own log entries (arguments: the run, the line key), in no order: the caller sorts them by {@code seq}.
     * Review G-058: with {@code ORDER BY seq} PostgreSQL may walk the run's whole log on its primary key, in order,
     * whenever its statistics don't know the run yet (every run read right after its indexing); unordered, only the
     * {@code run_log_by_line} index answers both conditions.
     */
    static final String LINE_LOG = """
            SELECT seq, entry::text AS entry FROM run_log_entries WHERE run_id = ? AND entry->>'lineKey' = ?
            """;

    /**
     * How a line's elements were measured (review C-10): the measure-stage entries of its elements, which carry a
     * GlobalId, not a line key (arguments: the run, the line key, the run, the limit). Review G-058: read element by
     * element, so the read costs the line's own links and entries at any size and with any statistics: the line's
     * links on {@code run_line_elements_by_line}, then each element's entries on {@code run_log_measure_by_guid}
     * ({@code OFFSET 0} keeps the per-element read a lookup). As one {@code IN} join the planner, on statistics
     * that did not know a fresh run, walked the run's measure entries in {@code seq} order and, for each, scanned all
     * the run's links on {@code run_line_elements_by_guid} by the run alone (the nightly's 50,000-line run: 261 entries
     * times 385,164 links, 43 s).
     * An element linked to the line twice gives its entries once ({@code DISTINCT ON}).
     */
    static final String ELEMENT_LOG_SQL = """
            SELECT DISTINCT ON (e.seq) e.seq, e.entry::text AS entry
            FROM (SELECT guid FROM run_line_elements WHERE run_id = ? AND line_key = ?) g
            CROSS JOIN LATERAL (SELECT seq, entry FROM run_log_entries
                WHERE run_id = ? AND entry->>'stage' = 'measure' AND entry->>'guid' = g.guid OFFSET 0) e
            ORDER BY e.seq LIMIT ?
            """;

    private final Runs runs;
    private final BoqAccess access;
    private final StoredJson json;
    private final BoqExports positions;
    private final JdbcTemplate database;
    private final NamedParameterJdbcTemplate named;
    private final Models models;
    private final Decisions decisions;
    private final RunIndex index;
    private final RunLineViews views;

    RunReads(Runs runs, BoqAccess access, StoredJson json, BoqExports positions, JdbcTemplate database,
             NamedParameterJdbcTemplate named, Models models, Decisions decisions, RunIndex index, RunLineViews views) {
        this.views = views;
        this.runs = runs;
        this.access = access;
        this.json = json;
        this.positions = positions;
        this.database = database;
        this.named = named;
        this.models = models;
        this.decisions = decisions;
        this.index = index;
    }

    LinesPage lines(UUID id, UUID actor, String cursor, int limit, String system, Integer level, String path,
                    String source, String storey, String family, String model, String query) {
        return lines(id, actor, cursor, limit, system, level, path, new LineFilter(source, storey, family, model, query), false, true);
    }

    /**
     * The same page for the HTTP response: lines indexed with a stored view are sent as written then (TF-179).
     * Without {@code fullTrace} each line's trace is the summary {@link #SUMMARY} builds (review B-18).
     */
    LinesPage written(UUID id, UUID actor, String cursor, int limit, String system, Integer level, String path,
                      LineFilter filter, boolean fullTrace) {
        return lines(id, actor, cursor, limit, system, level, path, filter, fullTrace, fullTrace);
    }

    /**
     * The filters of {@code /lines} and {@code /lines/keys} (F06 §4; the filters the sheet shares with the 3D view,
     * review D-54, E-30b): each null or blank one is off. {@code code} needs {@code codeSystem} (an empty code: the
     * lines without one there); {@code changedIn} is a change report of the run read.
     */
    record LineFilter(String source, String storey, String family, String model, String query, String codeSystem,
                      String code, String material, UUID changedIn) {
        LineFilter(String source, String storey, String family, String model, String query) {
            this(source, storey, family, model, query, null, null, null, null);
        }
    }

    /**
     * A line-key name that holds a material term, as the sheet reads it ({@code shared-filter.ts} {@code isMaterialKey}):
     * a token whose last part is {@code material} or {@code layer_material} ({@code src.material}, an expression over one).
     */
    static final String MATERIAL_KEY = "(^|[^A-Za-z0-9_])((layer_)?material|[A-Za-z_][A-Za-z0-9_.]*\\.(layer_)?material)($|[^A-Za-z0-9_.])";

    /**
     * The filter part of a line query, {@code FROM run_lines l WHERE l.run_id = :run AND ...}: the run is {@code :run}
     * in {@code args}. Sources as the sheet shows them ({@code model.ts} {@code shownSource}): a measured or derived line
     * to confirm is {@code flagged}. Each line is read from its {@code head} (V59, the line without its trace), never
     * from its whole JSON: these filters run over every line of the run (G-052).
     */
    static StringBuilder where(MapSqlParameterSource args, LineFilter f) {
        var filter = new StringBuilder(" FROM run_lines l WHERE l.run_id = :run");
        String toConfirm = "jsonb_typeof(l.head->'toConfirm') = 'object'";
        if (f.source() != null && !f.source().isBlank()) {
            filter.append(" AND ").append(switch (f.source()) {
                case "flagged" -> "(l.head->>'source' = 'flagged' OR (l.head->>'source' IN ('measured', 'derived') AND " + toConfirm + "))";
                case "measured", "derived" -> "(l.head->>'source' = :source AND NOT coalesce(" + toConfirm + ", false))";
                case "overridden" -> "jsonb_typeof(l.head->'overridden') = 'object'";
                case "excluded" -> "coalesce(l.head->>'excluded', 'false') = 'true'";
                default -> "l.head->>'source' = :source";
            });
            args.addValue("source", f.source());
        }
        filter(filter, args, f.family(), "family", "l.head->>'family' = :family");
        filter(filter, args, f.storey(), "storey", """
                (l.head->'location'->>'storey' = :storey OR
                    EXISTS (SELECT 1 FROM jsonb_array_elements_text(l.head->'location'->'storeys') s(value) WHERE s.value = :storey))
                """);
        filter(filter, args, f.model(), "model", """
                EXISTS (SELECT 1 FROM run_line_elements e JOIN model_versions v ON v.id = e.model_version_id
                    JOIN models m ON m.id = v.model_id
                    WHERE e.run_id = l.run_id AND e.line_key = l.line_key
                        AND (e.model_version_id::text = :model OR m.id::text = :model OR m.name = :model))
                """);
        if (f.query() != null && !f.query().isBlank()) {
            String query = f.query().strip().toLowerCase(Locale.ROOT);
            // The stored `find` text first (V59): a line it doesn't hold can't match, and most lines are ruled out
            // there without reading their head; the exact test (each field on its own) decides the rest (G-052).
            filter(filter, args, query, "query", (findable(query) ? "strpos(l.find, :query) > 0 AND " : "") + """
                    (strpos(lower(l.head->>'description'), :query) > 0 OR EXISTS (
                        SELECT 1 FROM jsonb_each(l.head->'codes') code
                        WHERE strpos(lower(code.value->>'code'), :query) > 0 OR strpos(lower(code.value->>'title'), :query) > 0
                            OR strpos(lower(coalesce(code.value->>'text', '')), :query) > 0))
                    """);
        }
        if (f.codeSystem() != null && !f.codeSystem().isBlank() && f.code() != null) {
            filter.append(" AND coalesce(l.head->'codes'->CAST(:codeSystem AS text)->'path'->0->>'code', '') = :code");
            args.addValue("codeSystem", f.codeSystem()).addValue("code", f.code());
        }
        if (f.material() != null && !f.material().isBlank()) {
            filter.append("""
                     AND EXISTS (SELECT 1 FROM jsonb_each(CASE WHEN jsonb_typeof(l.head->'keys') = 'object' THEN l.head->'keys' ELSE '{}'::jsonb END) k
                        WHERE jsonb_typeof(k.value) = 'string' AND k.value #>> '{}' = :material AND k.key ~ :materialKey)
                    """);
            args.addValue("material", f.material()).addValue("materialKey", MATERIAL_KEY);
        }
        if (f.changedIn() != null) {
            // The report's added and changed lines, read once (a hashed subplan), not once per line of the run.
            filter.append("""
                     AND l.line_key IN (SELECT d.row_data->>'lineKey' FROM diff_lines d
                        WHERE d.diff_id = :changedIn AND d.row_data->>'change' IN ('added', 'changed'))
                    """);
            args.addValue("changedIn", f.changedIn());
        }
        return filter;
    }

    /**
     * Whether {@code run_lines.find} holds every line whose description or code fields contain {@code query}: it holds
     * the codes in their JSON text, which writes {@code "}, {@code \} and control characters as escapes, so a query
     * with none of them is found there wherever a field contains it (G-052). Any other query reads each line's head.
     */
    static boolean findable(String query) {
        return query.chars().noneMatch(c -> c == '"' || c == '\\' || c < 0x20);
    }

    /** Most keys {@code /lines/keys} answers: one edit batch ({@code applyLineEdits} takes 20,000 overrides). */
    static final int MAX_KEYS = 20_000;

    /**
     * The keys of the lines {@code /lines} would list with the same grouping and filters, in the sheet's order
     * (review E-30b): the server-grouped sheet ticks a group or a filter result without loading its lines.
     */
    ListLineKeys200Response keys(UUID id, UUID actor, String system, Integer level, String path, LineFilter f) {
        ready(id, actor);
        checkChangedIn(id, f);
        var args = new MapSqlParameterSource().addValue("run", id).addValue("count", MAX_KEYS);
        var filter = where(args, f);
        section(filter, args, system, level, path);
        return keys(named, filter.toString(), args);
    }

    /**
     * The keys under {@code filter} in the sheet's order, at most {@code :count}, with their total: one read of the
     * lines (the total is counted before the limit), not one for the count and one for the keys (review G-004).
     */
    static ListLineKeys200Response keys(NamedParameterJdbcTemplate named, String filter, MapSqlParameterSource args) {
        var keys = new ArrayList<String>();
        int[] total = {0};
        named.query("SELECT l.line_key, count(*) OVER () AS total" + filter + " ORDER BY l.sort_index LIMIT :count", args, row -> {
            keys.add(row.getString("line_key"));
            total[0] = row.getInt("total");
        });
        return new ListLineKeys200Response(keys, total[0], total[0] > keys.size());
    }

    /**
     * The run's lines with these keys, in the sheet's order, summarised as {@code /lines} sends them, with their
     * position numbers (review E-30b): the edits import and the Changes tab read the lines they name, not every line.
     * Keys the run doesn't have are left out.
     */
    LinesPage byKeys(UUID id, UUID actor, List<String> keys) {
        var run = ready(id, actor);
        if (keys == null || keys.isEmpty()) return new LinesPage(List.of()).total(0).nextCursor(null);
        var numbers = positions.numbers(id, primary(run));
        var args = new MapSqlParameterSource().addValue("run", id).addValue("keys", new ArrayList<>(new LinkedHashSet<>(keys)));
        var items = named.query("SELECT " + SUMMARY_COLUMNS + ", p.sort_index FROM run_lines p"
                        + " WHERE p.run_id = :run AND p.line_key IN (:keys) ORDER BY p.sort_index",
                args, (row, index) -> {
                    int sortIndex = row.getInt("sort_index");
                    return views.line(row.getString("view"), row.getString("line"), sortIndex, sortIndex < numbers.length ? numbers[sortIndex] : null);
                });
        return new LinesPage(items).total(items.size()).nextCursor(null);
    }

    /**
     * Narrows {@code filter} to one section of a grouping (a built-in one or a classification at {@code level}), as
     * {@code /lines?groupPath} does; nothing without a grouping or a path.
     */
    static void section(StringBuilder filter, MapSqlParameterSource args, String system, Integer level, String path) {
        if (system == null || level == null || path == null) return;
        if (level < 1 || level > 50) throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_parameter", "Invalid grouping level.");
        BuiltIn builtIn = BuiltIn.of(system);
        args.addValue("path", path);
        if (builtIn != null) {
            filter.append(" AND ").append(builtIn.lineKey()).append(" = :path");
            return;
        }
        int pathDepth = path.isEmpty() ? level : path.split("/", -1).length;
        args.addValue("system", system).addValue("depth", level).addValue("pathDepth", pathDepth);
        filter.append(" ").append(pathDepth == 1 ? IN_TOP_CODE : IN_PATH);
    }

    /**
     * {@link #IN_PATH} for a top-level group, the server-grouped sheet's own (review G-004): its first code read
     * directly, not by expanding the path for every line (1.35 s against 0.48 s over 50,000 lines). The same lines: a
     * path that is no array, or whose first step has no code, is the empty path.
     */
    private static final String IN_TOP_CODE = """
            AND coalesce(l.head->'codes'->CAST(:system AS text)->'path'->0->>'code', '') = :path
            """;

    /** A line under the code path {@code :path} of {@code :system} (its first {@code :pathDepth} codes). */
    private static final String IN_PATH = """
            AND coalesce((SELECT string_agg(part.value->>'code', '/' ORDER BY part.ordinality)
                 FROM jsonb_array_elements(l.head->'codes'->CAST(:system AS text)->'path') WITH ORDINALITY part
                 WHERE part.ordinality <= :pathDepth), '') = :path
            """;

    /** "Changed since" reads a change report of this run, and only one (another run's would filter nothing it shows). */
    private void checkChangedIn(UUID run, LineFilter f) {
        if (f.changedIn() == null) return;
        var to = database.queryForList("SELECT to_run_id FROM run_diffs WHERE id = ? AND diff_key IS NOT NULL", UUID.class, f.changedIn());
        if (to.isEmpty() || !run.equals(to.getFirst())) throw BoqAccess.missing("change report");
    }

    /**
     * A line with its trace summarised (review B-18): the formula and source line, every element as its guid,
     * quantity and model (what the sheet's filters and the viewer use), no params, names, notes, decisions or
     * steps. The whole trace is one {@code /lines/by-key} call away. Still a valid {@code RunLine}. No {@code ?}
     * operator: JDBC reads it as a parameter ({@code jsonb_exists} instead).
     */
    static final String SUMMARY = """
            jsonb_set(p.line, '{trace}', jsonb_build_object(
                'formula', coalesce(p.line->'trace'->'formula', '""'::jsonb), 'params', '{}'::jsonb,
                'elements', coalesce((SELECT jsonb_agg(jsonb_build_object('guid', e->'guid', 'quantity', e->'quantity')
                        || CASE WHEN jsonb_exists(e, 'model') THEN jsonb_build_object('model', e->'model') ELSE '{}'::jsonb END ORDER BY n)
                    FROM jsonb_array_elements(p.line->'trace'->'elements') WITH ORDINALITY x(e, n)), '[]'::jsonb))
                || CASE WHEN jsonb_exists(p.line->'trace', 'sourceLine') THEN jsonb_build_object('sourceLine', p.line->'trace'->'sourceLine')
                        ELSE '{}'::jsonb END)::text""";

    /**
     * A page line's columns ({@code line} and {@code view} for {@link RunLineViews#line}): the summary stored when the run
     * was indexed, sent as it is (review G-060: the page reads neither the line's JSON nor its trace); a line indexed by
     * an earlier image has none and is summarised from its JSON by {@link #SUMMARY}, as before. Byte for byte the same.
     */
    static final String SUMMARY_COLUMNS = "CASE WHEN p.summary IS NULL THEN " + SUMMARY + " END AS line, p.summary AS view";

    private LinesPage lines(UUID id, UUID actor, String cursor, int limit, String system, Integer level, String path,
                            LineFilter lineFilter, boolean written, boolean fullTrace) {
        var run = ready(id, actor);
        checkChangedIn(id, lineFilter);
        int offset = offset(cursor);
        int count = Math.clamp(limit, 1, 20_000);
        var args = new MapSqlParameterSource().addValue("run", id).addValue("count", count + 1).addValue("offset", offset);
        var filter = where(args, lineFilter);
        List<LineGroup> groups = null;
        // With groups, the total is theirs: every line is in one group, so the lines are read once, not once to count
        // them and once to group them (review G-004: a search on a 25,000-line sheet read each line five times).
        int[] total = {0};
        BuiltIn builtIn = BuiltIn.of(system);
        if (builtIn != null && level != null) {
            // Review E-30: by storey or "measured as" (the sheet's `~storey` / `~rule`), one level.
            if (level < 1 || level > 50) throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_parameter", "Invalid grouping level.");
            groups = builtInGroups(named, filter.toString(), args, builtIn, total);
            if (path == null) return new LinesPage(List.of()).groups(groups).total(total[0]).nextCursor(null);
            section(filter, args, system, level, path);
        } else if (system != null && level != null) {
            if (level < 1 || level > 50) throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_parameter", "Invalid grouping level.");
            args.addValue("system", system).addValue("depth", level);
            groups = groups(named, filter.toString(), args, total);
            // No groupPath: the groups only. An empty one: the lines without a code in the system (the
            // "Unclassified" group, whose path is empty), review B-19.
            if (path == null) return new LinesPage(List.of()).groups(groups).total(total[0]).nextCursor(null);
            section(filter, args, system, level, path);
        } else {
            total[0] = named.queryForObject("SELECT count(*)" + filter, args, Integer.class);
        }
        var numbers = positions.numbers(id, system != null && builtIn == null ? system : primary(run));
        // The page is chosen on sort_index alone, so the lines skipped by the offset are never read (TF-179).
        // A stored summary needs no parsing (G-060). With the whole trace: a view an earlier image stored (TF-179), else
        // the line read and written again (since G-060 no view is stored); for callers in Java the line is read as before.
        String columns = !fullTrace ? SUMMARY_COLUMNS
                : written ? "CASE WHEN p.view IS NULL THEN p.line::text END AS line, p.view" : "p.line::text AS line, NULL AS view";
        var items = named.query(page(filter.toString(), columns), args, (row, index) -> {
            int sortIndex = row.getInt("sort_index");
            return views.line(row.getString("view"), row.getString("line"), sortIndex,
                    sortIndex < numbers.length ? numbers[sortIndex] : null);
        });
        var page = new LinesPage(items.size() > count ? items.subList(0, count) : items).total(total[0])
                .nextCursor(items.size() > count ? Long.toString((long) offset + count) : null);
        if (groups != null) page.setGroups(groups);
        return page;
    }

    /**
     * A page of the lines under {@code filter} ({@code :count} from {@code :offset}, in the sheet's order), each with
     * {@code columns} of its row {@code p}. The page's positions are chosen once (MATERIALIZED): written as
     * {@code sort_index IN (subquery ... LIMIT)}, PostgreSQL could run the subquery again for every line of the run, over
     * a minute for a group of a 25,000-line run (review B-19). Each position then reads its own row (LATERAL ... LIMIT 1,
     * which the planner keeps as it is written): as a join, while the statistics don't know a new run yet (every run
     * read just after its indexing) it read every line of the run once per line of the page, 2.7-3.2 s for 500 lines
     * of a 50,000-line run (G-052).
     */
    static String page(String filter, String columns) {
        return "WITH page AS MATERIALIZED (SELECT l.sort_index" + filter + " ORDER BY l.sort_index LIMIT :count OFFSET :offset)"
                + " SELECT p.* FROM page CROSS JOIN LATERAL (SELECT " + columns + ", p.sort_index FROM run_lines p"
                + " WHERE p.run_id = :run AND p.sort_index = page.sort_index LIMIT 1) p ORDER BY p.sort_index";
    }

    /**
     * Group subtotals for {@code /lines?groupBy} (BR-63, the same definition as the sheet and the Excel): the
     * count of the lines in the totals, their unit when they share one, and the sum of their quantities when
     * they share a unit and at least one is measured, else null. Excluded lines are out of all three; a group
     * whose lines are all excluded still lists, with a count of 0. Vectors: {@code fixtures/subtotals.json}.
     * In an imperial project (review D-09) the group also carries the subtotal as the sheet shows it: over each
     * line's {@code display} (the engine's conversion) or, without one, its own quantity and unit, by the same
     * rule; {@code displayUnit} and {@code displayQuantity} are set only when a line in the totals has a
     * {@code display} and the shown units are one. Java sums what the engine wrote; it converts nothing.
     * {@code filter} is the {@code FROM run_lines l WHERE ...} part; {@code args} carry {@code system} and {@code depth}.
     */
    static List<LineGroup> groups(NamedParameterJdbcTemplate named, String filter, MapSqlParameterSource args) {
        return groups(named, filter, args, new int[1]);
    }

    /** {@link #groups(NamedParameterJdbcTemplate, String, MapSqlParameterSource)}, adding every line it read to {@code total[0]}. */
    static List<LineGroup> groups(NamedParameterJdbcTemplate named, String filter, MapSqlParameterSource args, int[] total) {
        // Each line is read from its stored JSON once (jsonb_to_record): reading `l.line->...` five times per line
        // decompressed the whole line five times, 3.7 s for 25,000 lines (review B-19). It is the line's head (V59), which
        // stays in the row uncompressed: the whole line was still 2-3 s over 50,000 lines (G-052).
        String from = filter.replaceFirst(" FROM run_lines l WHERE ",
                " FROM run_lines l CROSS JOIN LATERAL jsonb_to_record(l.head) AS r(codes jsonb, unit text, quantity numeric, excluded boolean, display jsonb) WHERE ");
        if (from.equals(filter)) throw new IllegalArgumentException("Unexpected line filter: " + filter);
        String sql = "SELECT grp.path, max(grp.code) AS code, max(grp.title) AS title, " + AGGREGATES + """
                FROM (
                    SELECT coalesce((SELECT string_agg(part.value->>'code','/' ORDER BY part.ordinality)
                               FROM jsonb_array_elements(x.path) WITH ORDINALITY part
                               WHERE part.ordinality <= :depth), '') AS path,
                        (SELECT string_agg(lpad(part.value->>'order', 9, '0'), '/' ORDER BY part.ordinality)
                               FROM jsonb_array_elements(x.path) WITH ORDINALITY part
                               WHERE part.ordinality <= :depth) AS list_order,
                        x.path->(LEAST(:depth, jsonb_array_length(x.path)) - 1)->>'code' AS code,
                        x.path->(LEAST(:depth, jsonb_array_length(x.path)) - 1)->>'title' AS title,
                        x.unit, x.excluded, x.quantity,
                        coalesce(jsonb_typeof(x.display) = 'object', false) AS has_display,
                        CASE WHEN jsonb_typeof(x.display) = 'object' THEN x.display->>'unit' ELSE x.unit END AS shown_unit,
                        CASE WHEN jsonb_typeof(x.display) = 'object' THEN CAST(x.display->>'quantity' AS numeric) ELSE x.quantity END AS shown_quantity
                    FROM (SELECT r.codes->CAST(:system AS text)->'path' AS path, r.unit, coalesce(r.excluded, false) AS excluded, r.quantity, r.display
                """ + from + ") x) grp GROUP BY grp.path"
                // a list kept in its own order (review E-21): its steps' places in the list; else the codes, as before
                + " ORDER BY min(grp.list_order), grp.path";
        return named.query(sql, args, (row, index) -> counted(row, total));
    }

    /** BR-63 over the rows of {@code grp} (unit, excluded, quantity, has_display, shown_unit, shown_quantity). */
    private static final String AGGREGATES = """
                count(*) AS all_lines,
                count(*) FILTER (WHERE NOT grp.excluded) AS count,
                CASE WHEN count(DISTINCT grp.unit) FILTER (WHERE NOT grp.excluded) = 1
                     THEN min(grp.unit) FILTER (WHERE NOT grp.excluded) END AS unit,
                CASE WHEN count(DISTINCT grp.unit) FILTER (WHERE NOT grp.excluded) = 1
                     THEN sum(grp.quantity) FILTER (WHERE NOT grp.excluded) END AS quantity,
                CASE WHEN bool_or(grp.has_display) FILTER (WHERE NOT grp.excluded)
                          AND count(DISTINCT grp.shown_unit) FILTER (WHERE NOT grp.excluded) = 1
                     THEN min(grp.shown_unit) FILTER (WHERE NOT grp.excluded) END AS display_unit,
                CASE WHEN bool_or(grp.has_display) FILTER (WHERE NOT grp.excluded)
                          AND count(DISTINCT grp.shown_unit) FILTER (WHERE NOT grp.excluded) = 1
                     THEN sum(grp.shown_quantity) FILTER (WHERE NOT grp.excluded) END AS display_quantity
            """;

    /** A group's row, its lines (the excluded ones too: {@code all_lines}) added to {@code total[0]}. */
    private static LineGroup counted(java.sql.ResultSet row, int[] total) throws java.sql.SQLException {
        total[0] += row.getInt("all_lines");
        return group(row);
    }

    private static LineGroup group(java.sql.ResultSet row) throws java.sql.SQLException {
        var group = new LineGroup(row.getString("path"), Objects.toString(row.getString("title"), ""), row.getInt("count"))
                .code(Objects.toString(row.getString("code"), "")).unit(row.getString("unit")).quantity(row.getBigDecimal("quantity"));
        String shownUnit = row.getString("display_unit");
        return shownUnit == null ? group : group.displayUnit(shownUnit).displayQuantity(row.getBigDecimal("display_quantity"));
    }

    /**
     * The built-in groupings of {@code /lines?groupBy} (review E-30, C-07): the same sections as the sheet's
     * {@code groupPath} in {@code model.ts}. By storey: the line's one storey, {@code ~several} for a line on several,
     * else its facility part (review D-43), {@code ""} for none. By rule ("measured as"): the rule id, {@code ~manual}
     * for a line added by hand. A view only (rule 6).
     */
    enum BuiltIn {
        STOREY("~storey"), RULE("~rule");

        final String id;

        BuiltIn(String id) {
            this.id = id;
        }

        static BuiltIn of(String groupBy) {
            for (BuiltIn b : values()) if (b.id.equals(groupBy)) return b;
            return null;
        }

        /** The section of a location (a jsonb expression): its storey, else its facility part. */
        static String storeyOf(String loc) {
            String storeys = "(CASE WHEN jsonb_typeof(" + loc + "->'storeys') = 'array' THEN " + loc + "->'storeys' ELSE '[]'::jsonb END)";
            String parts = "(CASE WHEN jsonb_typeof(" + loc + "->'parts') = 'array' THEN " + loc + "->'parts' ELSE '[]'::jsonb END)";
            return "CASE WHEN coalesce(" + loc + "->>'storey', '') <> '' THEN " + loc + "->>'storey'"
                    + " WHEN jsonb_array_length(" + storeys + ") > 1 THEN '~several'"
                    + " WHEN jsonb_array_length(" + storeys + ") = 1 THEN " + storeys + "->>0"
                    + " WHEN coalesce(" + loc + "->>'part', '') <> '' THEN " + loc + "->>'part'"
                    + " WHEN jsonb_array_length(" + parts + ") > 1 THEN '~several'"
                    + " WHEN jsonb_array_length(" + parts + ") = 1 THEN " + parts + "->>0"
                    + " ELSE '' END";
        }

        static String ruleOf(String kind, String rule) {
            return "CASE WHEN " + kind + " = 'manual' THEN '~manual' ELSE coalesce(" + rule + ", '') END";
        }

        /** The section of the line {@code l}, reading its JSON once. */
        String lineKey() {
            return this == STOREY ? "(SELECT " + storeyOf("s.loc") + " FROM (SELECT l.head->'location' AS loc) s)"
                    : "(SELECT " + ruleOf("s.\"ruleKind\"", "s.\"ruleId\"") + " FROM jsonb_to_record(l.head) AS s(\"ruleKind\" text, \"ruleId\" text))";
        }

        /** The section over the columns {@link #builtInGroups} reads ({@code x.location}, {@code x.rule_kind}, {@code x.rule_id}). */
        String groupKey() {
            return this == STOREY ? storeyOf("x.location") : ruleOf("x.rule_kind", "x.rule_id");
        }
    }

    /**
     * Group subtotals of a built-in grouping (review E-30), by the same rule as {@link #groups} (BR-63, review D-09).
     * The path is the section; storeys bottom to top by their lines' {@code location.elevation} (review E-17; those
     * without one after, in name order), rules in the order the sheet first lists them; the sections
     * {@code ~several} / {@code ~manual} and the empty one (no storey) last. Code and title are the section (the app
     * names the rules and the special sections).
     */
    static List<LineGroup> builtInGroups(NamedParameterJdbcTemplate named, String filter, MapSqlParameterSource args, BuiltIn builtIn) {
        return builtInGroups(named, filter, args, builtIn, new int[1]);
    }

    /** {@link #builtInGroups(NamedParameterJdbcTemplate, String, MapSqlParameterSource, BuiltIn)}, adding every line it read to {@code total[0]}. */
    static List<LineGroup> builtInGroups(NamedParameterJdbcTemplate named, String filter, MapSqlParameterSource args, BuiltIn builtIn, int[] total) {
        String from = filter.replaceFirst(" FROM run_lines l WHERE ",
                " FROM run_lines l CROSS JOIN LATERAL jsonb_to_record(l.head) AS r(location jsonb, \"ruleId\" text, \"ruleKind\" text,"
                        + " unit text, quantity numeric, excluded boolean, display jsonb) WHERE ");
        if (from.equals(filter)) throw new IllegalArgumentException("Unexpected line filter: " + filter);
        String sql = "SELECT grp.path, grp.path AS code, grp.path AS title, " + AGGREGATES + """
                FROM (
                    SELECT""" + " " + builtIn.groupKey() + """
                         AS path, x.unit, x.excluded, x.quantity, x.sort_index,
                        CASE WHEN jsonb_typeof(x.location->'elevation') = 'number'
                             THEN CAST(x.location->>'elevation' AS numeric) END AS elevation,
                        coalesce(jsonb_typeof(x.display) = 'object', false) AS has_display,
                        CASE WHEN jsonb_typeof(x.display) = 'object' THEN x.display->>'unit' ELSE x.unit END AS shown_unit,
                        CASE WHEN jsonb_typeof(x.display) = 'object' THEN CAST(x.display->>'quantity' AS numeric) ELSE x.quantity END AS shown_quantity
                    FROM (SELECT r.location, r."ruleId" AS rule_id, r."ruleKind" AS rule_kind, r.unit,
                              coalesce(r.excluded, false) AS excluded, r.quantity, r.display, l.sort_index
                """ + from + """
                    ) x) grp
                GROUP BY grp.path
                ORDER BY grp.path = '', grp.path LIKE '~%',
                """ + (builtIn == BuiltIn.RULE ? "min(grp.sort_index), grp.path"
                        : "min(grp.elevation) IS NULL, min(grp.elevation), grp.path");
        return named.query(sql, args, (row, index) -> counted(row, total));
    }

    LineDetail detail(UUID id, UUID actor, String key) {
        var split = new long[6];
        long started = System.nanoTime();
        var run = ready(id, actor);
        split[0] = System.nanoTime();
        var numbers = positions.numbers(id, primary(run));
        split[1] = System.nanoTime();
        var line = database.query("SELECT line::text, sort_index FROM run_lines WHERE run_id = ? AND line_key = ?",
                (row, index) -> numbered(row.getString("line"), row.getInt("sort_index"), numbers), id, key)
                .stream().findFirst().orElseThrow(() -> BoqAccess.missing("line"));
        split[2] = System.nanoTime();
        var entries = database.query(LINE_LOG, (row, index) -> Map.entry(row.getInt("seq"), row.getString("entry")), id, key);
        entries.sort(Map.Entry.comparingByKey());
        var log = entries.stream().map(entry -> json.read(entry.getValue(), LineDetailAllOfLog.class)).toList();
        split[3] = System.nanoTime();
        var detail = json.read(line.toString(), LineDetail.class);
        detail.setLog(new ArrayList<>(log));
        var measured = database.query(ELEMENT_LOG_SQL, (row, index) -> json.read(row.getString("entry"), LineDetailAllOfLog.class),
                id, key, id, ELEMENT_LOG + 1);
        split[4] = System.nanoTime();
        detail.setElementLog(measured.size() > ELEMENT_LOG ? measured.subList(0, ELEMENT_LOG) : measured);
        detail.setElementLogMore(measured.size() > ELEMENT_LOG);
        detail.setReadableFormula(Lenient.text(line.path("trace").path("formula")));
        detail.setReviewComments(access.comments(run.run().getRevisionId(), key));
        split[5] = System.nanoTime();
        long ms = (split[5] - started) / 1_000_000;
        // Review G-058: the nightly saw a line detail of a fresh 50,000-line run take 43 s; where a slow one spent
        // its time is logged, as an indexing's tables are (RunIndex).
        if (ms > SLOW_DETAIL_MS) {
            LOG.info("Line detail of run {} took {} ms: access and index {} ms, position numbers {} ms, line {} ms, log {} ms,"
                            + " element log {} ms, comments {} ms", id, ms, (split[0] - started) / 1_000_000, (split[1] - split[0]) / 1_000_000,
                    (split[2] - split[1]) / 1_000_000, (split[3] - split[2]) / 1_000_000, (split[4] - split[3]) / 1_000_000,
                    (split[5] - split[4]) / 1_000_000);
        }
        return detail;
    }

    List<ListWarnings200ResponseInner> warnings(UUID id, UUID actor) {
        ready(id, actor);
        return database.query("SELECT warning::text FROM run_warnings WHERE run_id = ? ORDER BY seq",
                (row, index) -> json.read(row.getString(1), ListWarnings200ResponseInner.class), id);
    }

    LogPage log(UUID id, UUID actor, String cursor, int limit, String stage, String level, String rule, String line, String guid) {
        ready(id, actor);
        int start = offset(cursor);
        int count = Math.clamp(limit, 1, 1000);
        var args = new MapSqlParameterSource().addValue("run", id).addValue("count", count + 1).addValue("offset", start);
        var filter = new StringBuilder("SELECT entry::text FROM run_log_entries WHERE run_id = :run");
        filter(filter, args, stage, "stage", "entry->>'stage' = :stage");
        filter(filter, args, level, "level", "entry->>'level' = :level");
        filter(filter, args, rule, "rule", "entry->>'ruleId' = :rule");
        filter(filter, args, line, "line", "entry->>'lineKey' = :line");
        filter(filter, args, guid, "guid", "entry->>'guid' = :guid");
        var items = named.query(filter + " ORDER BY seq LIMIT :count OFFSET :offset", args,
                (row, index) -> json.read(row.getString("entry"), LogPageItemsInner.class));
        return new LogPage(items.size() > count ? items.subList(0, count) : items)
                .nextCursor(items.size() > count ? Long.toString((long) start + count) : null);
    }

    List<QuestionWithDecision> questions(UUID id, UUID actor) {
        return decisions.questions(ready(id, actor), actor);
    }

    ElementLines element(UUID id, UUID actor, String guid) {
        var run = ready(id, actor);
        var viewer = scene(run, actor);
        Seen element = viewer.elements().get(guid);
        var seenGuids = new ArrayList<String>();
        for (String current = guid; current != null && seenGuids.size() < 10 && !seenGuids.contains(current);) {
            seenGuids.add(current);
            Seen record = viewer.elements().get(current);
            current = record == null ? null : record.fields().getParent();
        }
        Map<String, ElementLinesLinesInner> linked = new LinkedHashMap<>();
        for (String candidate : seenGuids) {
            database.query("""
                    SELECT l.line_key, l.line->>'description' AS description, l.line->>'unit' AS unit,
                        l.line->'display'->>'unit' AS display_unit,
                        (SELECT sum((part->>'quantity')::numeric) FROM jsonb_array_elements(l.line->'trace'->'elements') part
                         WHERE part->>'guid' = ?) AS quantity,
                        (SELECT sum((part->>'display')::numeric) FROM jsonb_array_elements(l.line->'trace'->'elements') part
                         WHERE part->>'guid' = ?) AS display_quantity
                    FROM run_lines l WHERE l.run_id = ? AND EXISTS (
                        SELECT 1 FROM run_line_elements e WHERE e.run_id = l.run_id AND e.line_key = l.line_key AND e.guid = ?)
                    ORDER BY l.sort_index
                    """, row -> {
                String key = row.getString("line_key");
                var line = new ElementLinesLinesInner(key, row.getString("description"), row.getString("unit"),
                        candidate.equals(guid) ? row.getBigDecimal("quantity") : null);
                String displayUnit = row.getString("display_unit");
                if (displayUnit != null) {                  // the project's display unit (review E-07, D-09)
                    line.display(new ElementLinesLinesInnerDisplay(displayUnit,
                            candidate.equals(guid) ? row.getBigDecimal("display_quantity") : null));
                }
                linked.putIfAbsent(key, line);
            }, candidate, candidate, id, candidate);
        }
        if (linked.isEmpty() && element == null) throw BoqAccess.missing("element");
        var response = new ElementLines(guid, List.copyOf(linked.values()));
        if (element != null) {
            var fields = element.fields();
            response.modelVersionId(element.version()).ifcClass(fields.getIfcClass()).name(fields.getName())
                    .type(fields.getType()).storey(fields.getStorey());
        }
        if (!viewer.ignored().contains(guid)) response.setStatus(status(viewer, guid));
        return response;
    }

    Coverage coverage(UUID id, UUID actor) {
        var viewer = scene(ready(id, actor), actor);
        var result = new Coverage(new ArrayList<>(), new ArrayList<>(), new ArrayList<>(), new ArrayList<>());
        for (String guid : viewer.elements().keySet()) {
            if (viewer.ignored().contains(guid)) continue;
            switch (status(viewer, guid)) {
                case MEASURED -> result.addMeasuredItem(guid);
                case UNMATCHED -> result.addUnmatchedItem(guid);
                case COVERED_BY_PARENT -> result.addCoveredByParentItem(guid);
                case EXCLUDED -> result.addExcludedItem(guid);
            }
        }
        for (String guid : viewer.unmatched()) if (!viewer.elements().containsKey(guid)) result.addUnmatchedItem(guid);
        return result;
    }

    private Viewer scene(RunCatalog.Entry run, UUID actor) {
        var elements = new LinkedHashMap<String, Seen>();
        var ignored = new HashSet<String>();
        for (var version : run.run().getSnapshotVersions().getModels()) {
            UUID id = version.getModelVersionId();
            SceneIndex scene = models.scene(id, actor);
            scene.getElements().forEach((guid, item) -> elements.putIfAbsent(guid, new Seen(id, item)));
            ignored.addAll(scene.getSpaces());
            ignored.addAll(scene.getOpenings());
        }
        var measured = new HashSet<>(database.queryForList("SELECT DISTINCT guid FROM run_line_elements WHERE run_id = ?",
                String.class, run.run().getId()));
        var unmatched = new HashSet<>(database.queryForList("""
                SELECT DISTINCT g FROM run_questions q
                CROSS JOIN LATERAL jsonb_array_elements_text(q.question->'guids') g
                WHERE q.run_id = ? AND q.question->>'kind' = 'unmatched'
                """, String.class, run.run().getId()));
        return new Viewer(elements, ignored, measured, unmatched);
    }

    private static ElementLines.StatusEnum status(Viewer view, String guid) {
        if (view.measured().contains(guid)) return ElementLines.StatusEnum.MEASURED;
        if (view.unmatched().contains(guid)) return ElementLines.StatusEnum.UNMATCHED;
        Seen part = view.elements().get(guid);
        for (int depth = 0; part != null && part.fields().getParent() != null && depth < 10; depth++) {
            String parent = part.fields().getParent();
            if (view.measured().contains(parent)) return ElementLines.StatusEnum.COVERED_BY_PARENT;
            part = view.elements().get(parent);
        }
        return ElementLines.StatusEnum.EXCLUDED;
    }

    private ObjectNode numbered(String encoded, int index, String[] numbers) {
        var line = json.read(encoded, ObjectNode.class).put("sortIndex", index);
        String number = index < numbers.length ? numbers[index] : null;
        if (number != null) line.put("positionNo", number);
        return line;
    }

    private RunCatalog.Entry ready(UUID id, UUID actor) {
        var run = runs.visible(id, actor);
        if (run.resultKey() == null) throw BoqAccess.failure(HttpStatus.CONFLICT, "run_not_ready", "The run has no results yet.");
        index.ensure(id);
        return run;
    }

    private static String primary(RunCatalog.Entry run) {
        var systems = run.run().getClassifications();
        return systems == null || systems.isEmpty() ? null : systems.getFirst().getId();
    }

    static int offset(String value) {
        if (value == null) return 0;
        try {
            int start = Integer.parseInt(value);
            if (start >= 0) return start;
        } catch (NumberFormatException ignored) {
            // Leave bad offsets on the same API error path.
        }
        throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_parameter", "Invalid page cursor.");
    }

    private static void filter(StringBuilder sql, MapSqlParameterSource args, String value, String name, String predicate) {
        if (value != null && !value.isBlank()) {
            sql.append(" AND ").append(predicate);
            args.addValue(name, value);
        }
    }

    private record Viewer(Map<String, Seen> elements, Set<String> ignored, Set<String> measured, Set<String> unmatched) {}
    private record Seen(UUID version, SceneIndexElementsValue fields) {}
}
