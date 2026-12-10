package com.boqlet.api.org;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Consumer;
import java.util.function.Supplier;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Review D-48: what an organisation's data export zip holds, written from a fake source (no database, no storage). */
class OrgDataExportWriterTest {
    private final ObjectMapper json = Lenient.mapper();
    private final UUID org = UUID.randomUUID();

    /** Answers each table with one row naming the table, model files and workbooks from the lists given. */
    private final class Fake implements OrgDataExportWriter.Source {
        final List<String> modelFiles = new ArrayList<>();
        final List<String> workbooks = new ArrayList<>();
        final Map<String, byte[]> objects = new LinkedHashMap<>();
        final List<Object[]> arguments = new ArrayList<>();
        int snapshots;
        boolean inSnapshot;
        boolean filesReadInSnapshot;

        @Override
        public void rows(String sql, Object[] args, Consumer<String> row) {
            assertThat(sql).startsWith("SELECT row_to_json(t)::text FROM (");
            arguments.add(args);
            if (sql.contains("v.source_key")) modelFiles.forEach(row);
            else if (sql.contains("e.storage_key")) workbooks.forEach(row);
            else row.accept("{\"from\":\"" + sql.length() + "\"}");
        }

        @Override
        public InputStream open(String key) {
            if (inSnapshot) filesReadInSnapshot = true;
            byte[] data = objects.get(key);
            return data == null ? null : new ByteArrayInputStream(data);
        }

        @Override
        public <T> T snapshot(Supplier<T> reads) {
            snapshots++;
            inSnapshot = true;
            try {
                return reads.get();
            } finally {
                inSnapshot = false;
            }
        }
    }

    private Map<String, byte[]> unzip(byte[] zip) throws Exception {
        var entries = new LinkedHashMap<String, byte[]>();
        try (var in = new ZipInputStream(new ByteArrayInputStream(zip), StandardCharsets.UTF_8)) {
            for (var entry = in.getNextEntry(); entry != null; entry = in.getNextEntry()) entries.put(entry.getName(), in.readAllBytes());
        }
        return entries;
    }

    @Test
    void theZipHoldsEveryTableTheStoredFilesAndAManifest() throws Exception {
        var source = new Fake();
        UUID model = UUID.randomUUID();
        UUID boq = UUID.randomUUID();
        source.modelFiles.add(json.writeValueAsString(Map.of("id", "v1", "model_id", model.toString(), "number", 1,
                "file_name", "Duplex A.ifc", "source_key", "orgs/x/models/1.ifc")));
        source.modelFiles.add(json.writeValueAsString(Map.of("id", "v2", "model_id", model.toString(), "number", 2,
                "file_name", "../../etc/passwd", "source_key", "orgs/x/models/2.ifc")));
        source.modelFiles.add(json.writeValueAsString(Map.of("id", "v3", "model_id", model.toString(), "number", 3,
                "file_name", "gone.ifc", "source_key", "orgs/x/models/3.ifc")));
        source.workbooks.add(json.writeValueAsString(Map.of("id", "x1", "boq_id", boq.toString(), "number", 2,
                "file_name", "BoQ v2.xlsx", "storage_key", "orgs/x/exports/x1/BoQ v2.xlsx")));
        source.objects.put("orgs/x/models/1.ifc", "ISO-10303-21;".getBytes(StandardCharsets.UTF_8));
        source.objects.put("orgs/x/models/2.ifc", "ISO-10303-21; second".getBytes(StandardCharsets.UTF_8));
        source.objects.put("orgs/x/exports/x1/BoQ v2.xlsx", new byte[]{'P', 'K', 3, 4});

        var manifest = json.createObjectNode();
        manifest.putObject("org").put("id", org.toString());
        var out = new ByteArrayOutputStream();
        var result = new OrgDataExportWriter(json).write(source, org, manifest, out);
        var entries = unzip(out.toByteArray());

        for (var table : OrgDataExportWriter.TABLES) {
            assertThat(entries).containsKey(table.file());
            assertThat(new String(entries.get(table.file()), StandardCharsets.UTF_8)).endsWith("}\n");
        }
        assertThat(entries).containsKeys("presets.jsonl", "preset_versions.jsonl", "projects.jsonl", "models.jsonl",
                "model_versions.jsonl", "boqs.jsonl", "boq_revisions.jsonl", "line_edits.jsonl", "manual_lines.jsonl",
                "decisions.jsonl", "audit_events.jsonl", "members.jsonl", "people.jsonl");
        assertThat(entries.get("models/" + model + "/v1/Duplex A.ifc")).asString(StandardCharsets.UTF_8).isEqualTo("ISO-10303-21;");
        // A file name never leaves its folder.
        assertThat(entries).containsKey("models/" + model + "/v2/.._.._etc_passwd");
        assertThat(entries.keySet()).noneMatch(name -> name.contains("/../"));
        assertThat(entries).containsKey("boqs/" + boq + "/versions/2/BoQ v2.xlsx");
        assertThat(entries).doesNotContainKey("models/" + model + "/v3/gone.ifc");

        JsonNode written = json.readTree(entries.get("manifest.json"));
        assertThat(Lenient.text(written.path("format"))).isEqualTo("boqlet.org-export");
        assertThat(Lenient.asInt(written.path("formatVersion"))).isEqualTo(1);
        assertThat(Lenient.text(written.path("org").path("id"))).isEqualTo(org.toString());
        assertThat(Lenient.asInt(written.path("tables").path("audit_events.jsonl"))).isEqualTo(1);
        assertThat(written.path("files")).hasSize(3);
        assertThat(written.path("missing")).hasSize(1);
        assertThat(Lenient.text(written.path("missing").get(0).path("id"))).isEqualTo("v3");
        assertThat(result.missing()).hasSize(1);
        assertThat(result.files()).isEqualTo(OrgDataExportWriter.TABLES.size() + 3 + 1);
        assertThat(entries).hasSize(result.files());
    }

    @Test
    void rowsAreReadInOneSnapshotAndStoredFilesAfterIt() throws Exception {
        var source = new Fake();
        source.modelFiles.add(json.writeValueAsString(Map.of("id", "v1", "model_id", "m", "number", 1,
                "file_name", "a.ifc", "source_key", "k")));
        source.objects.put("k", new byte[]{1});
        new OrgDataExportWriter(json).write(source, org, json.createObjectNode(), new ByteArrayOutputStream());
        assertThat(source.snapshots).isEqualTo(1);
        assertThat(source.filesReadInSnapshot).isFalse();
    }

    @Test
    void everyPlaceholderOfASelectIsTheOrganisation() {
        var source = new Fake();
        try {
            new OrgDataExportWriter(json).write(source, org, json.createObjectNode(), new ByteArrayOutputStream());
        } catch (java.io.IOException failure) {
            throw new AssertionError(failure);
        }
        assertThat(source.arguments).isNotEmpty().allSatisfy(args -> assertThat(args).isNotEmpty().containsOnly(org));
        var people = OrgDataExportWriter.TABLES.stream().filter(table -> table.file().equals("people.jsonl")).findFirst().orElseThrow();
        assertThat(OrgDataExportWriter.args(people.sql(), org)).hasSize(7);
    }

    @Test
    void storedFileNamesAreSafeZipEntryNames() {
        assertThat(OrgDataExportWriter.safeName("Kuća A.ifc")).isEqualTo("Kuća A.ifc");
        assertThat(OrgDataExportWriter.safeName("a/b\\c:d.ifc")).isEqualTo("a_b_c_d.ifc");
        assertThat(OrgDataExportWriter.safeName("..")).isEqualTo("file");
        assertThat(OrgDataExportWriter.safeName("  ")).isEqualTo("file");
        assertThat(OrgDataExportWriter.safeName(null)).isEqualTo("file");
        assertThat(OrgDataExportWriter.safeName("x".repeat(300) + ".ifc")).hasSize(200).endsWith(".ifc");
    }
}
