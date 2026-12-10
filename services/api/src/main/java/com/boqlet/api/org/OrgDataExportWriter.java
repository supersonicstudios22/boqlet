package com.boqlet.api.org;

import com.boqlet.api.db.Lenient;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Supplier;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.ObjectNode;

/**
 * Review D-48: writes an organisation's data as one zip. The rows are written as the database stores them
 * (`row_to_json`, one JSON object per line), read in one snapshot so they agree with each other; the stored files
 * (models' original files, saved versions' workbooks) follow, read after the snapshot so a long download doesn't hold
 * it open. `manifest.json`, written last, says what is where, how many rows each table has and which stored
 * files could not be read. The writer reads through a {@link Source}, so it is tested without a database.
 */
final class OrgDataExportWriter {
    static final String FORMAT = "boqlet.org-export";
    static final int FORMAT_VERSION = 1;

    /** Where the writer reads from: rows as JSON text (each `?` is the org id), stored objects, one snapshot. */
    interface Source {
        void rows(String sql, Object[] args, Consumer<String> row);

        /** The stored object, or null when it doesn't exist. */
        InputStream open(String key);

        <T> T snapshot(Supplier<T> reads);
    }

    record Table(String file, String sql) {}

    /** A stored file to copy into the zip. */
    record StoredFile(String path, String key, String kind, String id) {}

    record Result(int files, Map<String, Integer> rows, List<StoredFile> missing) {}

    private static final String PROJECTS = "SELECT id FROM projects WHERE org_id = ?";
    private static final String BOQS = "SELECT b.id FROM boqs b JOIN projects p ON p.id = b.project_id WHERE p.org_id = ?";

    /** The tables, in the order they are written. Each select is wrapped in `row_to_json`. */
    static final List<Table> TABLES = List.of(
            new Table("organisation.jsonl", """
                    SELECT o.id, o.name, o.slug, o.status, o.settings, o.setup, o.created_at, s.plan_id
                    FROM orgs o LEFT JOIN subscriptions s ON s.org_id = o.id WHERE o.id = ?"""),
            new Table("members.jsonl", """
                    SELECT m.user_id, u.name, CASE WHEN u.deleted_at IS NULL THEN u.email END AS email, m.role,
                        m.created_at AS joined_at, m.last_active_at
                    FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY lower(u.name), u.id"""),
            // Everyone the other files name by id: name only (emails are the members' file's), deleted accounts flagged.
            new Table("people.jsonl", """
                    SELECT u.id, u.name, u.deleted_at IS NOT NULL AS deleted FROM users u WHERE u.id IN (
                        SELECT actor_id FROM audit_events WHERE org_id = ?
                        UNION SELECT user_id FROM memberships WHERE org_id = ?
                        UNION SELECT decided_by FROM decisions WHERE project_id IN (""" + PROJECTS + """
                        )
                        UNION SELECT uploaded_by FROM model_versions WHERE org_id = ?
                        UNION SELECT created_by FROM boqs WHERE id IN (""" + BOQS + """
                        )
                        UNION SELECT created_by FROM line_overrides WHERE boq_id IN (""" + BOQS + """
                        )
                        UNION SELECT created_by FROM manual_items WHERE boq_id IN (""" + BOQS + """
                        )
                    ) ORDER BY lower(u.name), u.id"""),
            new Table("teams.jsonl", """
                    SELECT t.id, t.name, t.default_role, t.created_by, t.created_at, t.updated_at,
                        (SELECT coalesce(jsonb_agg(m.user_id ORDER BY m.user_id), '[]') FROM team_members m WHERE m.team_id = t.id) AS members
                    FROM teams t WHERE t.org_id = ? ORDER BY lower(t.name), t.id"""),
            new Table("presets.jsonl", "SELECT p.* FROM presets p WHERE p.org_id = ? ORDER BY p.layer, p.kind, p.slug, p.id"),
            new Table("preset_versions.jsonl", """
                    SELECT v.* FROM preset_versions v JOIN presets p ON p.id = v.preset_id
                    WHERE p.org_id = ? ORDER BY v.preset_id, v.number NULLS LAST, v.created_at, v.id"""),
            new Table("projects.jsonl", "SELECT p.* FROM projects p WHERE p.org_id = ? ORDER BY p.created_at, p.id"),
            new Table("project_members.jsonl", "SELECT m.* FROM project_members m WHERE m.org_id = ? ORDER BY m.project_id, m.user_id"),
            new Table("models.jsonl", """
                    SELECT m.* FROM models m JOIN projects p ON p.id = m.project_id WHERE p.org_id = ? ORDER BY m.project_id, m.created_at, m.id"""),
            new Table("model_versions.jsonl", """
                    SELECT v.id, v.model_id, v.number, v.file_name, v.size_bytes, v.sha256, v.identical_to_number, v.status,
                        v.summary, v.error, v.note, v.uploaded_by, v.created_at, v.uploaded_at
                    FROM model_versions v WHERE v.org_id = ? AND v.deleted_at IS NULL ORDER BY v.model_id, v.number"""),
            new Table("boqs.jsonl", """
                    SELECT b.* FROM boqs b JOIN projects p ON p.id = b.project_id WHERE p.org_id = ? ORDER BY b.project_id, b.created_at, b.id"""),
            new Table("boq_revisions.jsonl", """
                    SELECT r.* FROM boq_revisions r WHERE r.boq_id IN (""" + BOQS + """
                    ) ORDER BY r.boq_id, r.number"""),
            new Table("line_edits.jsonl", """
                    SELECT e.* FROM line_overrides e WHERE e.boq_id IN (""" + BOQS + """
                    ) ORDER BY e.boq_id, e.line_key"""),
            new Table("manual_lines.jsonl", """
                    SELECT e.* FROM manual_items e WHERE e.boq_id IN (""" + BOQS + """
                    ) ORDER BY e.boq_id, e.created_at, e.id"""),
            new Table("review_comments.jsonl", """
                    SELECT c.* FROM review_comments c JOIN boq_revisions r ON r.id = c.revision_id WHERE r.boq_id IN (""" + BOQS + """
                    ) ORDER BY r.boq_id, r.number, c.created_at, c.id"""),
            new Table("decisions.jsonl", """
                    SELECT d.* FROM decisions d WHERE d.project_id IN (""" + PROJECTS + """
                    ) ORDER BY d.project_id, d.question_id, d.decided_at, d.id"""),
            new Table("decision_proposals.jsonl", "SELECT p.* FROM decision_proposals p WHERE p.org_id = ? ORDER BY p.proposed_at, p.id"),
            // Without the address the request came from (personal data the firm doesn't need to take with it).
            new Table("audit_events.jsonl", """
                    SELECT a.id, a.project_id, a.actor_id, a.actor_kind, a.action, a.entity_type, a.entity_id, a.data,
                        a.request_id, a.created_at
                    FROM audit_events a WHERE a.org_id = ? ORDER BY a.created_at, a.id"""));

    private static final String MODEL_FILES = """
            SELECT v.id, v.model_id, v.number, v.file_name, v.source_key FROM model_versions v
            WHERE v.org_id = ? AND v.deleted_at IS NULL AND v.status <> 'awaiting_upload' ORDER BY v.model_id, v.number""";
    private static final String WORKBOOKS = """
            SELECT e.id, r.boq_id, r.number, e.file_name, e.storage_key FROM exports e JOIN boq_revisions r ON r.id = e.revision_id
            WHERE e.org_id = ? AND e.kind = 'issued_boq_xlsx' AND e.storage_key IS NOT NULL ORDER BY r.boq_id, r.number, e.created_at, e.id""";

    private final ObjectMapper json;

    OrgDataExportWriter(ObjectMapper json) {
        this.json = json;
    }

    /** Writes the zip to `out` (left open); `manifest` is the start of the manifest (who, which org, when). */
    Result write(Source source, UUID org, ObjectNode manifest, OutputStream out) throws IOException {
        var zip = new ZipOutputStream(out, StandardCharsets.UTF_8);
        var rows = new LinkedHashMap<String, Integer>();
        List<StoredFile> files;
        try {
            files = source.snapshot(() -> {
                for (Table table : TABLES) rows.put(table.file(), table(source, zip, table, org));
                var stored = new ArrayList<StoredFile>();
                source.rows(wrap(MODEL_FILES), args(MODEL_FILES, org), row -> {
                    JsonNode file = read(row);
                    stored.add(new StoredFile("models/" + Lenient.text(file.path("model_id")) + "/v" + Lenient.asInt(file.path("number")) + "/"
                            + safeName(Lenient.text(file.path("file_name"))), Lenient.text(file.path("source_key")), "model_version",
                            Lenient.text(file.path("id"))));
                });
                source.rows(wrap(WORKBOOKS), args(WORKBOOKS, org), row -> {
                    JsonNode file = read(row);
                    stored.add(new StoredFile("boqs/" + Lenient.text(file.path("boq_id")) + "/versions/" + Lenient.asInt(file.path("number")) + "/"
                            + safeName(Lenient.text(file.path("file_name"))), Lenient.text(file.path("storage_key")), "saved_version_workbook",
                            Lenient.text(file.path("id"))));
                });
                return stored;
            });
        } catch (UncheckedIOException failure) {
            throw failure.getCause();
        }
        var written = new ArrayList<StoredFile>();
        var missing = new ArrayList<StoredFile>();
        var paths = new java.util.HashSet<String>();
        for (StoredFile file : files) {
            if (!paths.add(file.path())) continue;
            try (InputStream data = source.open(file.key())) {
                if (data == null) {
                    missing.add(file);
                    continue;
                }
                zip.putNextEntry(new ZipEntry(file.path()));
                data.transferTo(zip);
                zip.closeEntry();
                written.add(file);
            }
        }
        manifest.put("format", FORMAT).put("formatVersion", FORMAT_VERSION);
        var tables = manifest.putObject("tables");
        rows.forEach(tables::put);
        var listed = manifest.putArray("files");
        for (StoredFile file : written) listed.addObject().put("path", file.path()).put("kind", file.kind()).put("id", file.id());
        var absent = manifest.putArray("missing");
        for (StoredFile file : missing) absent.addObject().put("path", file.path()).put("kind", file.kind()).put("id", file.id());
        manifest.put("notes", "Each .jsonl file holds one JSON object per line: a row as the database stores it, with ids. "
                + "People are named in people.jsonl (deleted accounts as \"Deleted user\"), members' emails in members.jsonl. "
                + "A model version's original file is models/<modelId>/v<number>/<file name>; a saved version's workbook "
                + "boqs/<boqId>/versions/<number>/<file name>. Files listed under \"missing\" could not be read from storage.");
        zip.putNextEntry(new ZipEntry("manifest.json"));
        zip.write(json.writerWithDefaultPrettyPrinter().writeValueAsBytes(manifest));
        zip.closeEntry();
        zip.finish();
        zip.flush();
        return new Result(TABLES.size() + written.size() + 1, rows, missing);
    }

    private int table(Source source, ZipOutputStream zip, Table table, UUID org) {
        int[] count = {0};
        try {
            zip.putNextEntry(new ZipEntry(table.file()));
            source.rows(wrap(table.sql()), args(table.sql(), org), row -> {
                try {
                    zip.write(row.getBytes(StandardCharsets.UTF_8));
                    zip.write('\n');
                    count[0]++;
                } catch (IOException failure) {
                    throw new UncheckedIOException(failure);
                }
            });
            zip.closeEntry();
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        }
        return count[0];
    }

    private JsonNode read(String row) {
        try {
            return json.readTree(row);
        } catch (tools.jackson.core.JacksonException failure) {
            throw new UncheckedIOException(new IOException(failure));
        }
    }

    static String wrap(String sql) {
        return "SELECT row_to_json(t)::text FROM (" + sql + ") t";
    }

    /** The org id for each `?` of the select. */
    static Object[] args(String sql, UUID org) {
        int count = (int) sql.chars().filter(c -> c == '?').count();
        var args = new Object[count];
        java.util.Arrays.fill(args, org);
        return args;
    }

    /** A stored file's name as a zip entry's last part: no folders, control characters or reserved characters. */
    static String safeName(String name) {
        String cleaned = name == null ? "" : name.replaceAll("[\\p{Cntrl}/\\\\:*?\"<>|]", "_").strip();
        if (cleaned.isEmpty() || cleaned.chars().allMatch(c -> c == '.')) cleaned = "file";
        return cleaned.length() > 200 ? cleaned.substring(cleaned.length() - 200) : cleaned;
    }
}
