package com.boqlet.api.worker;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.db.Lenient;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Review D-50: the signed URLs a worker job or rpc gets, built without storage (a signer that names what it signs).
 * Each job type reads exactly its input keys and writes only its own fixed names under its attempt's prefix.
 */
class StorageGrantsTest {
    private final ObjectMapper mapper = Lenient.mapper();
    private final List<String> signed = new ArrayList<>();
    private final StorageGrants grants = new StorageGrants((method, key, ttl) -> {
        signed.add(method + " " + key + " " + ttl.toMinutes());
        return "https://storage.test/" + method + "/" + key + "?X-Amz-Expires=" + ttl.toSeconds();
    }, Duration.ofMinutes(30));

    private JsonNode json(String text) throws Exception {
        return mapper.readTree(text);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, String> table(Map<String, Object> grant, String verb) {
        return (Map<String, String>) grant.get(verb);
    }

    @Test
    void aParseReadsItsSourceAndWritesItsFourArtifacts() throws Exception {
        var grant = grants.job("parse", json("""
                {"modelVersionId":"v","sourceKey":"orgs/o/uploads/v/source.ifc","fileName":"Duplex.ifc"}"""),
                "orgs/o/models/v/p/attempt-2", grants.httpTtl());
        assertThat(table(grant, "get")).containsOnlyKeys("orgs/o/uploads/v/source.ifc");
        assertThat(table(grant, "put")).containsOnlyKeys("orgs/o/models/v/p/attempt-2/parsed.json.gz",
                "orgs/o/models/v/p/attempt-2/meshes.npz", "orgs/o/models/v/p/attempt-2/geometry.glb",
                "orgs/o/models/v/p/attempt-2/scene.json");
        assertThat(table(grant, "get").get("orgs/o/uploads/v/source.ifc")).startsWith("https://storage.test/GET/");
        assertThat(table(grant, "put").values()).allMatch(url -> url.startsWith("https://storage.test/PUT/"));
        assertThat(OffsetDateTime.parse((String) grant.get("expiresAt"))).isAfter(OffsetDateTime.now(java.time.ZoneOffset.UTC).plusMinutes(44));
    }

    @Test
    void runsAndPreviewsReadTheirModelsAndWriteUnderTheirPrefix() throws Exception {
        var input = json("""
                {"models":[{"id":"a","parsedKey":"orgs/o/m/a/parsed.json.gz","meshesKey":"orgs/o/m/a/meshes.npz"},
                           {"id":"b","parsedKey":"orgs/o/m/b/parsed.json.gz","meshesKey":""}],
                 "ruleSet":{"doc":{}},"export":{"xlsx":true}}""");
        var run = grants.job("run", input, "orgs/o/runs/r/attempt-1/", grants.httpTtl());
        assertThat(table(run, "get")).containsOnlyKeys("orgs/o/m/a/parsed.json.gz", "orgs/o/m/a/meshes.npz",
                "orgs/o/m/b/parsed.json.gz");
        assertThat(table(run, "put")).containsOnlyKeys("orgs/o/runs/r/attempt-1/result.json.gz", "orgs/o/runs/r/attempt-1/boq.xlsx");
        var preview = grants.job("preview", input, "orgs/o/previews/p/attempt-1/", grants.httpTtl());
        assertThat(table(preview, "get")).isEqualTo(table(run, "get"));
        assertThat(table(preview, "put")).containsOnlyKeys("orgs/o/previews/p/attempt-1/result.json.gz",
                "orgs/o/previews/p/attempt-1/preview.json", "orgs/o/previews/p/attempt-1/diff.json.gz",
                "orgs/o/previews/p/attempt-1/compare/result.json.gz");
    }

    @Test
    void diffsExportsAndImportsReadTheirInputs() throws Exception {
        var diff = grants.job("diff", json("""
                {"fromResultKey":"orgs/o/runs/1/result.json.gz","toResultKey":"orgs/o/runs/2/result.json.gz",
                 "fromModels":[{"parsedKey":"orgs/o/m/a/parsed.json.gz"}],"toModels":[{"parsedKey":"orgs/o/m/b/parsed.json.gz"}],
                 "inputsChanged":[]}"""), "orgs/o/diffs/d/x/attempt-1/", grants.httpTtl());
        assertThat(table(diff, "get")).containsOnlyKeys("orgs/o/runs/1/result.json.gz", "orgs/o/runs/2/result.json.gz",
                "orgs/o/m/a/parsed.json.gz", "orgs/o/m/b/parsed.json.gz");
        assertThat(table(diff, "put")).containsOnlyKeys("orgs/o/diffs/d/x/attempt-1/diff.json.gz");

        var workbook = grants.job("export_xlsx", json("""
                {"resultKey":"orgs/o/runs/1/result.json.gz","meta":{}}"""), "orgs/o/exports/e/attempt-1/", grants.httpTtl());
        assertThat(table(workbook, "get")).containsOnlyKeys("orgs/o/runs/1/result.json.gz");
        assertThat(table(workbook, "put")).containsOnlyKeys("orgs/o/exports/e/attempt-1/export.xlsx");
        for (var format : Map.of("csv", "export.csv", "pdf", "export.pdf", "dimsheet", "export.xlsx", "ifc", "export.ifc").entrySet()) {
            var export = grants.job("export_xlsx", json("{\"resultKey\":\"k/r.json.gz\",\"format\":\"" + format.getKey() + "\"}"),
                    "orgs/o/exports/e/attempt-1/", grants.httpTtl());
            assertThat(table(export, "put")).containsOnlyKeys("orgs/o/exports/e/attempt-1/" + format.getValue());
        }
        var changes = grants.job("export_xlsx", json("""
                {"diffKey":"orgs/o/diffs/d/x/attempt-1/diff.json.gz","meta":{}}"""), "orgs/o/exports/f/attempt-1/", grants.httpTtl());
        assertThat(table(changes, "get")).containsOnlyKeys("orgs/o/diffs/d/x/attempt-1/diff.json.gz");
        assertThat(table(grants.job("export_xlsx", json("{\"resultKey\":\"k/r\",\"format\":\"docx\"}"), "p/", grants.httpTtl()), "put"))
                .isEmpty();

        var edits = grants.job("import_boq_edits", json("""
                {"fileKey":"orgs/o/imports/i/edits.xlsx","resultKey":"orgs/o/runs/1/result.json.gz","boqId":"b"}"""),
                "orgs/o/imports/i/attempt-1/", grants.httpTtl());
        assertThat(table(edits, "get")).containsOnlyKeys("orgs/o/imports/i/edits.xlsx", "orgs/o/runs/1/result.json.gz");
        assertThat(table(edits, "put")).containsOnlyKeys("orgs/o/imports/i/attempt-1/edits.json.gz");
    }

    @Test
    void everyEngineJobTypeHasAGrantAndAnUnknownTypeIsRefused() throws Exception {
        // engine/ifc_boq/worker.py JOB_TYPES
        for (String type : List.of("parse", "run", "preview", "diff", "export_xlsx", "import_boq_edits", "readiness")) {
            assertThat(grants.job(type, json("{}"), "p/", grants.httpTtl())).containsKeys("get", "put", "expiresAt");
        }
        assertThatThrownBy(() -> grants.job("compile", json("{}"), "p/", grants.httpTtl()))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void urlsOutlastTheJobsTimeLimit() {
        assertThat(grants.httpTtl()).isEqualTo(Duration.ofMinutes(45));
        assertThat(grants.queueTtl()).isEqualTo(StorageGrants.QUEUE_WINDOW.plusMinutes(45));
        var long_ = new StorageGrants((method, key, ttl) -> "https://s.test/", Duration.ofDays(30));
        assertThat(long_.httpTtl()).isEqualTo(Duration.ofDays(7));        // the most a signed URL may live
        assertThat(long_.queueTtl()).isEqualTo(Duration.ofDays(7));
    }

    @Test
    void onlyTheRpcsThatReadAStoredObjectGetAUrlForIt() {
        var names = grants.rpc("names", Map.of("parsedKey", "orgs/o/m/a/parsed.json.gz", "dictionaries", List.of()));
        assertThat(table(names, "get")).containsOnlyKeys("orgs/o/m/a/parsed.json.gz");
        assertThat(table(names, "put")).isEmpty();
        // The scope dialog's preview reads the version's parse too (review E-32).
        var scope = grants.rpc("scope-preview", Map.of("parsedKey", "orgs/o/m/b/parsed.json.gz", "dictionaries", List.of(), "scope", Map.of()));
        assertThat(table(scope, "get")).containsOnlyKeys("orgs/o/m/b/parsed.json.gz");
        assertThat(table(scope, "put")).isEmpty();
        assertThat(table(grants.rpc("codelist-read", Map.of("fileKey", "internal/code-lists/u/x", "fileName", "a.xlsx")), "get"))
                .containsOnlyKeys("internal/code-lists/u/x");
        assertThat(table(grants.rpc("lines-read", Map.of("fileKey", "orgs/o/lines/x", "fileName", "a.csv")), "get"))
                .containsOnlyKeys("orgs/o/lines/x");
        assertThat(signed).contains("GET orgs/o/m/a/parsed.json.gz 5");
        assertThat(grants.rpc("check", Map.of("kind", "rules", "doc", Map.of()))).isNull();
        assertThat(grants.rpc("template-import", Map.of("file", "UEsDBA=="))).isNull();
    }

    @Test
    void withoutABucketJobsGoOutAsBefore() throws Exception {
        var unsigned = new StorageGrants((StorageGrants.Signer) null, Duration.ofMinutes(30));
        assertThat(unsigned.enabled()).isFalse();
        var client = new WorkerClient(mapper, "http://127.0.0.1:1", "", unsigned);
        Map<String, Object> envelope = Map.of("jobId", "j", "type", "parse", "input", Map.of("sourceKey", "k"), "outputPrefix", "p/");
        assertThat(client.signed("parse", envelope)).isSameAs(envelope);
        Map<String, Object> rpc = Map.of("parsedKey", "k");
        assertThat(client.signedRpc("names", rpc)).isSameAs(rpc);
    }

    @Test
    void theWorkerClientSignsEachJobAndStorageRpcAsItSendsThem() throws Exception {
        var client = new WorkerClient(mapper, "http://127.0.0.1:1", "", grants);
        var envelope = new LinkedHashMap<String, Object>(Map.of("jobId", "j", "type", "export_xlsx", "orgId", "o", "attempt", 1,
                "contract", "1", "outputPrefix", "orgs/o/share-links/s/r/v/",
                "input", Map.of("resultKey", "orgs/o/runs/1/result.json.gz", "meta", Map.of())));
        var sent = mapper.valueToTree(client.signed("export_xlsx", envelope));
        assertThat(Lenient.text(sent.path("jobId"))).isEqualTo("j");
        assertThat(sent.path("storage").path("get").has("orgs/o/runs/1/result.json.gz")).isTrue();
        assertThat(sent.path("storage").path("put").has("orgs/o/share-links/s/r/v/export.xlsx")).isTrue();
        assertThat(envelope).doesNotContainKey("storage");
        var rpc = mapper.valueToTree(client.signedRpc("lines-read", Map.of("fileKey", "orgs/o/lines/x", "fileName", "a.csv")));
        assertThat(Lenient.text(rpc.path("fileKey"))).isEqualTo("orgs/o/lines/x");
        assertThat(rpc.path("storage").path("get").has("orgs/o/lines/x")).isTrue();
    }

    @Test
    void aQueuedJobIsSignedForItsNextAttempt() {
        assertThat(Jobs.Attempt.attemptPrefix("orgs/o/models/v/p/", 2)).isEqualTo("orgs/o/models/v/p/attempt-2/");
        assertThat(Jobs.Attempt.attemptPrefix("orgs/o/models/v/p//", 1)).isEqualTo("orgs/o/models/v/p/attempt-1/");
    }

    @Test
    void aReadinessCheckReadsItsFileAndWritesNothing() throws Exception {
        var grant = grants.job("readiness", json("""
                {"sourceKey":"readiness/c/source.ifc","fileName":"model.ifc","maxBytes":50000000}"""),
                "readiness/c/attempt-1", grants.queueTtl());
        assertThat(table(grant, "get")).containsOnlyKeys("readiness/c/source.ifc");
        assertThat(table(grant, "put")).isEmpty();
    }
}
