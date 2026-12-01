package com.boqlet.api.project;

import com.boqlet.api.http.ApiException;
import com.boqlet.api.library.PresetCatalog;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.model.SearchHit;
import com.boqlet.contract.model.SearchResults;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * The command palette's search (review C-09, DEC-75): names in one org that the caller can open. Projects, BoQs and
 * models come only from {@link ProjectAccess#VISIBLE_IN_ORG}, the condition every project read uses; presets from the
 * Library's own list ({@link PresetCatalog#visibleHeads}). Lines and elements (review E-31) only from the current runs
 * of those same BoQs. An org the caller isn't in answers 404 (A-37).
 */
@Service
public class OrgSearch {
    /** The shortest text the lines are searched for (one character matches nearly every line). */
    static final int LINE_TEXT_MIN = 2;
    /** A GlobalId's start: 8 to 22 characters of IFC's base-64 alphabet (shorter prefixes match too much). */
    static final Pattern GLOBAL_ID = Pattern.compile("[0-9A-Za-z_$]{8,22}");

    /**
     * The BoQs the palette lists, as a join: each visible, unarchived BoQ ({@code b}, its project {@code v}) with its
     * working version ({@code r}), whose current run's lines are in {@code run_lines} once the run has been read.
     */
    private static final String CURRENT_RUNS = " FROM boqs b JOIN (" + ProjectAccess.VISIBLE_IN_ORG + ") v ON v.id = b.project_id"
            + " JOIN boq_revisions r ON r.id = b.current_revision_id ";

    private final JdbcTemplate database;
    private final OrgAccess orgs;
    private final PresetCatalog presets;

    OrgSearch(JdbcTemplate database, OrgAccess orgs, PresetCatalog presets) {
        this.database = database;
        this.orgs = orgs;
        this.presets = presets;
    }

    public SearchResults search(UUID org, UUID actor, String query, Integer requestedLimit) {
        orgs.require(org, actor);
        String text = query == null ? "" : query.strip();
        if (text.isEmpty() || text.length() > 200) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_parameter", "Search for 1 to 200 characters.", Map.of("field", "q"));
        }
        int limit = Math.clamp(requestedLimit == null ? 8 : requestedLimit, 1, 50);
        String needle = text.toLowerCase(Locale.ROOT);
        // Names that start with the text first, then by name; strpos, so % and _ in the text are plain characters.
        String rank = " ORDER BY strpos(lower(x.name), ?) = 1 DESC, lower(x.name), x.id LIMIT ?";
        var items = new ArrayList<SearchHit>();
        database.query("SELECT x.id, x.name, x.status FROM (" + ProjectAccess.VISIBLE_IN_ORG + ") x WHERE strpos(lower(x.name), ?) > 0" + rank,
                (row, index) -> items.add(new SearchHit(SearchHit.KindEnum.PROJECT, row.getObject("id", UUID.class), row.getString("name"))
                        .archived("archived".equals(row.getString("status")))),
                actor, org, needle, needle, limit);
        database.query("SELECT x.id, x.name, v.id AS project_id, v.name AS project_name FROM boqs x JOIN (" + ProjectAccess.VISIBLE_IN_ORG
                        + ") v ON v.id = x.project_id WHERE NOT x.archived AND strpos(lower(x.name), ?) > 0" + rank,
                (row, index) -> items.add(inProject(SearchHit.KindEnum.BOQ, row)), actor, org, needle, needle, limit);
        database.query("SELECT x.id, x.name, v.id AS project_id, v.name AS project_name FROM models x JOIN (" + ProjectAccess.VISIBLE_IN_ORG
                        + ") v ON v.id = x.project_id WHERE NOT x.archived AND strpos(lower(x.name), ?) > 0" + rank,
                (row, index) -> items.add(inProject(SearchHit.KindEnum.MODEL, row)), actor, org, needle, needle, limit);
        presets.visibleHeads(org, null).stream()
                .filter(head -> !head.archived() && head.name().toLowerCase(Locale.ROOT).contains(needle))
                .sorted(Comparator.comparing((PresetCatalog.Head head) -> !head.name().toLowerCase(Locale.ROOT).startsWith(needle))
                        .thenComparing(head -> head.name().toLowerCase(Locale.ROOT)).thenComparing(PresetCatalog.Head::id))
                .limit(limit)
                .forEach(head -> items.add(new SearchHit(SearchHit.KindEnum.PRESET, head.id(), head.name()).presetKind(head.kind())));
        if (needle.length() >= LINE_TEXT_MIN) lines(org, actor, needle, limit, items);
        if (GLOBAL_ID.matcher(text).matches()) elements(org, actor, text, limit, items);
        return new SearchResults(items);
    }

    /**
     * Review E-31: lines whose description, code or code title contains the text, from {@code run_lines.search} (V53):
     * the page is chosen on that short column alone, and only the page's lines' JSON is read. Descriptions that start
     * with the text first, then by BoQ and the sheet's order.
     */
    private void lines(UUID org, UUID actor, String needle, int limit, List<SearchHit> items) {
        String sql = """
                SELECT h.boq_id, h.boq_name, h.project_id, h.project_name, h.line_key, l.line->>'description' AS description,
                    (SELECT c.value->>'code' FROM jsonb_each(l.line->'codes') c
                     WHERE strpos(lower(c.value->>'code'), ?) > 0 OR strpos(lower(coalesce(c.value->>'title', '')), ?) > 0
                     ORDER BY c.key LIMIT 1) AS code
                FROM (SELECT b.id AS boq_id, b.name AS boq_name, v.id AS project_id, v.name AS project_name, l.run_id,
                          l.line_key, strpos(l.search, ?) = 1 AS starts, l.sort_index
                """ + CURRENT_RUNS + """
                      JOIN run_lines l ON l.run_id = r.current_run_id
                      WHERE NOT b.archived AND strpos(l.search, ?) > 0
                      ORDER BY starts DESC, lower(b.name), b.id, l.sort_index LIMIT ?) h
                JOIN run_lines l ON l.run_id = h.run_id AND l.line_key = h.line_key
                ORDER BY h.starts DESC, lower(h.boq_name), h.boq_id, h.sort_index
                """;
        database.query(sql, (row, index) -> items.add(inBoq(SearchHit.KindEnum.LINE, row, Objects.toString(row.getString("description"), ""))
                        .code(row.getString("code"))),
                needle, needle, needle, actor, org, needle, limit);
    }

    /**
     * Review E-31: elements whose GlobalId starts with the text (as IFC writes it, case-sensitive), among those the
     * current runs' lines measure ({@code run_line_elements}, indexed by run and guid), each with the first line in
     * the sheet's order that measures it.
     */
    private void elements(UUID org, UUID actor, String prefix, int limit, List<SearchHit> items) {
        String sql = """
                SELECT h.boq_id, h.boq_name, h.project_id, h.project_name, h.guid, h.line_key
                FROM (SELECT DISTINCT ON (b.id, e.guid) b.id AS boq_id, b.name AS boq_name, v.id AS project_id,
                          v.name AS project_name, e.guid, e.line_key
                """ + CURRENT_RUNS + """
                      JOIN run_line_elements e ON e.run_id = r.current_run_id
                      JOIN run_lines l ON l.run_id = e.run_id AND l.line_key = e.line_key
                      WHERE NOT b.archived AND left(e.guid, ?) = ?
                      ORDER BY b.id, e.guid, l.sort_index) h
                ORDER BY lower(h.boq_name), h.boq_id, h.guid LIMIT ?
                """;
        database.query(sql, (row, index) -> items.add(inBoq(SearchHit.KindEnum.ELEMENT, row, row.getString("guid")).guid(row.getString("guid"))),
                actor, org, prefix.length(), prefix, limit);
    }

    private static SearchHit inProject(SearchHit.KindEnum kind, java.sql.ResultSet row) throws java.sql.SQLException {
        return new SearchHit(kind, row.getObject("id", UUID.class), row.getString("name"))
                .projectId(row.getObject("project_id", UUID.class)).projectName(row.getString("project_name"));
    }

    private static SearchHit inBoq(SearchHit.KindEnum kind, java.sql.ResultSet row, String name) throws java.sql.SQLException {
        return new SearchHit(kind, row.getObject("boq_id", UUID.class), name).boqName(row.getString("boq_name"))
                .lineKey(row.getString("line_key"))
                .projectId(row.getObject("project_id", UUID.class)).projectName(row.getString("project_name"));
    }
}
