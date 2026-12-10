package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.Jobs;
import com.boqlet.api.worker.WorkerClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-047: the Excel written when a version is saved starts by itself, and a large one holds the engine slot. It
 * queued as an export a person asked for (priority 3), ahead of an upload's parse (5). It is claimed after the runs
 * and the parses queued after it; only the platform's own work (the sample project, {@link Jobs#BACKGROUND}) comes
 * later. No export starts before a run queued after it; an export a person asked for keeps its place before a
 * parse, because they watch it and the app gives up on it after two minutes.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ExportQueuePriorityTest.ORIGIN,
        "BOQLET_ENGINE_TRANSPORT=postgres",
        "boqlet.auth.invitation-secret=export-queue-priority-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ExportQueuePriorityTest {
    static final String ORIGIN = "https://booqlet.test";

    @Container static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
    }

    @Autowired JdbcTemplate db;
    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    /** No engine and no object storage here: the test claims the queued jobs itself, as a queue worker does. */
    @MockitoBean WorkerClient worker;
    @MockitoBean ObjectStorage storage;

    private NativeSignIn signIn;
    private Cookie session;
    private String org;
    private String project;
    private UUID user;

    @Test
    void aSavedVersionsExcelDoesNotStartBeforeARunOrAParseQueuedAfterIt() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("export-queue-" + tag + "@example.test", "Export Lead");
        user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "export-queue-" + tag + "@example.test");
        org = Lenient.text(send(post("/api/v1/orgs").content("{\"name\":\"Export Firm\",\"slug\":\"export-queue-" + tag + "\"}"), 201).path("id"));
        // The new org's sample project queues work of its own: out of this test's way.
        db.update("UPDATE jobs SET status = 'cancelled', finished_at = now() WHERE status = 'queued'");
        project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Exports\"}"), 201).path("id"));
        var boq = send(post("/api/v1/projects/" + project + "/boqs").content("{\"name\":\"Bill\",\"inputs\":{\"models\":[" + model() + "]}}"), 201);
        UUID revision = UUID.fromString(Lenient.text(boq.path("currentRevision").path("id")));

        // A finished run to save and export: generated through the API (its snapshot is the version's inputs), then
        // finished here, as the engine would have.
        var first = send(post("/api/v1/revisions/" + revision + "/runs").content("{}"), 202);
        UUID run = UUID.fromString(Lenient.text(first.path("run").path("id")));
        db.update("UPDATE jobs SET status = 'succeeded', finished_at = now() WHERE id = ?::uuid", Lenient.text(first.path("job").path("id")));
        db.update("""
                UPDATE runs SET status = 'complete', finished_at = now(), indexed_at = now(), result_key = 'runs/result.json.gz',
                    stats = '{}', models = '[]' WHERE id = ?
                """, run);
        db.update("UPDATE boq_revisions SET current_run_id = ? WHERE id = ?", run, revision);

        // First the save, which queues the version's Excel; then, while that waits, a workbook a person asks for, a
        // Generate on the next working version and an upload's parse.
        send(post("/api/v1/revisions/" + revision + "/issue").content("{\"label\":\"A\",\"notModelledConfirmed\":true}"), 200);
        String saved = db.queryForObject("""
                SELECT e.job_id::text FROM exports e WHERE e.revision_id = ? AND e.kind = 'issued_boq_xlsx'
                """, String.class, revision);
        String asked = Lenient.text(send(post("/api/v1/runs/" + run + "/exports").content("{\"profile\":\"working\",\"revisionId\":\"" + revision + "\"}"), 202)
                .path("id"));
        String working = db.queryForObject("SELECT current_revision_id::text FROM boqs WHERE id = ?::uuid", String.class, Lenient.text(boq.path("id")));
        assertThat(working).as("saving opened the next working version").isNotEqualTo(revision.toString());
        String generate = Lenient.text(send(post("/api/v1/revisions/" + working + "/runs").content("{}"), 202).path("job").path("id"));
        UUID parse = UUID.randomUUID();
        db.update("""
                INSERT INTO jobs (id, type, org_id, project_id, created_by, subject_type, subject_id, output_prefix, input, priority, transport, pool)
                SELECT ?, 'parse', org_id, project_id, created_by, 'modelVersion', ?, output_prefix, '{}', ?, transport, pool FROM jobs WHERE id = ?::uuid
                """, parse, UUID.randomUUID(), Jobs.UPLOAD, generate);

        // The order a queue worker that takes every type claims them in (`queue_claim`, the engine's slot); the HTTP
        // transport's dispatcher claims by the same order (Jobs.claim: priority, created_at, id).
        List<String> claimed = new ArrayList<>();
        for (int i = 0; i < 4; i++) {
            claimed.add(Lenient.text(json.readTree(db.queryForObject(
                    "SELECT queue_claim(?, 'default', ARRAY['parse', 'run', 'export_xlsx'])::text", String.class, UUID.randomUUID()))
                    .path("jobId")));
        }
        assertThat(claimed).as("the run, the workbook a person asked for, the parse, then the saved version's Excel queued before them all")
                .containsExactly(generate, asked, parse.toString(), saved);
        assertThat(db.queryForObject("SELECT priority FROM jobs WHERE id = ?::uuid", Integer.class, saved))
                .as("after an upload's parse, before the platform's own work")
                .isGreaterThan(Jobs.UPLOAD).isLessThan(Jobs.BACKGROUND);
        assertThat(db.queryForObject("SELECT priority FROM jobs WHERE id = ?::uuid", Integer.class, asked))
                .as("after a run, before an upload's parse").isPositive().isLessThan(Jobs.UPLOAD);
    }

    /** A parsed model, as the `models` entry of a revision's inputs. */
    private String model() {
        UUID model = UUID.randomUUID(), version = UUID.randomUUID();
        db.update("INSERT INTO models (id, project_id, name, discipline) VALUES (?, ?::uuid, 'Model', 'architecture')", model, project);
        db.update("""
                INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key, upload_key, status, artifacts, uploaded_by)
                VALUES (?, ?, ?::uuid, 1, 'model.ifc', 10, 'source', 'upload', 'ready', '{"parsedKey":"parsed.json.gz","meshesKey":"meshes.bin"}', ?)
                """, version, model, org, user);
        db.update("UPDATE models SET latest_version_id = ? WHERE id = ?", version, model);
        return "{\"modelId\":\"" + model + "\",\"modelVersionId\":\"" + version + "\",\"discipline\":\"architecture\"}";
    }

    private JsonNode send(MockHttpServletRequestBuilder request, int expected) throws Exception {
        var response = http.perform(signIn.as(request, session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
