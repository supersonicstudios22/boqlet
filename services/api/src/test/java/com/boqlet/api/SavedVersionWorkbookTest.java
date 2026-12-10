package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.WorkerClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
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
 * QA BUG-108: right after version A is saved, the working version B has no run of its own and shares A's. An export
 * of that run names the version it is for (`revisionId`): "Working workbook of this version" under A writes A's
 * workbook (name, title, listed with A). Without it the run's export is the working version's, as before; a
 * revision the run is not of is refused.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + SavedVersionWorkbookTest.ORIGIN,
        "boqlet.auth.invitation-secret=saved-version-workbook-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class SavedVersionWorkbookTest {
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
    /** No engine here: export jobs stay queued. */
    @MockitoBean WorkerClient worker;
    /** No object storage either: nothing is written. */
    @MockitoBean ObjectStorage storage;

    private NativeSignIn signIn;
    private Cookie session;
    private String org;
    private String project;
    private UUID user;

    @Test
    void anExportOfASharedRunIsOfTheVersionItNames() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("workbook-" + tag + "@example.test", "Workbook Lead");
        user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "workbook-" + tag + "@example.test");
        org = Lenient.text(send(post("/api/v1/orgs").content("{\"name\":\"Workbook Firm\",\"slug\":\"workbook-" + tag + "\"}"), 201).path("id"));
        project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Workbook\"}"), 201).path("id"));
        var boq = send(post("/api/v1/projects/" + project + "/boqs").content("{\"name\":\"Bill\",\"inputs\":{\"models\":[" + model() + "]}}"), 201);
        UUID bill = UUID.fromString(Lenient.text(boq.path("id")));
        UUID saved = UUID.fromString(Lenient.text(boq.path("currentRevision").path("id")));

        // Version A is saved with its run and its frozen file; the working version B opens on the same run.
        UUID run = UUID.randomUUID(), frozen = UUID.randomUUID(), working = UUID.randomUUID();
        UUID runJob = job("run", "run", run, "succeeded"), frozenJob = job("export_xlsx", "export", frozen, "succeeded");
        db.update("""
                INSERT INTO runs (id, revision_id, org_id, job_id, status, snapshot_versions, input_snapshot, result_key, stats, models,
                                  classifications, created_by, finished_at, indexed_at)
                VALUES (?, ?, ?::uuid, ?, 'complete', '{}', '{}', 'runs/result.json.gz', '{}', '[]', '[]', ?, now(), now())
                """, run, saved, org, runJob, user);
        db.update("""
                INSERT INTO exports (id, org_id, project_id, revision_id, kind, subject_type, subject_id, file_name, storage_key, job_id, created_by)
                VALUES (?, ?::uuid, ?::uuid, ?, 'issued_boq_xlsx', 'run', ?, 'frozen.xlsx', 'exports/frozen.xlsx', ?, ?)
                """, frozen, org, project, saved, run, frozenJob, user);
        db.update("""
                UPDATE boq_revisions SET status = 'issued', label = 'A', current_run_id = ?, issued_by = ?, issued_at = now(),
                    frozen = CAST(? AS jsonb) WHERE id = ?
                """, run, user, "{\"runId\":\"" + run + "\",\"exportIds\":[\"" + frozen + "\"],\"adjustments\":{\"overrides\":[],\"manualItems\":[]}}", saved);
        db.update("""
                INSERT INTO boq_revisions (id, boq_id, number, label, status, inputs, based_on_revision_id, current_run_id)
                SELECT ?, boq_id, 2, 'B', 'draft', inputs, id, current_run_id FROM boq_revisions WHERE id = ?
                """, working, saved);
        db.update("UPDATE boqs SET current_revision_id = ?, latest_issued_revision_id = ? WHERE id = ?", working, saved, bill);

        String path = "/api/v1/runs/" + run + "/exports";
        var ofSaved = export(send(post(path).content("{\"profile\":\"working\",\"revisionId\":\"" + saved + "\"}"), 202));
        assertThat(ofSaved.name()).as("the saved version's working workbook").contains("_RevA_").endsWith("_working.xlsx");
        assertThat(ofSaved.revision()).isEqualTo(saved);
        assertThat(ofSaved.label()).isEqualTo("A");
        assertThat(ofSaved.kind()).isEqualTo("boq_xlsx");

        // The saved version's default is its frozen file, also while the working version shares its run.
        var frozenAgain = send(post(path).content("{\"revisionId\":\"" + saved + "\"}"), 202);
        assertThat(Lenient.text(frozenAgain.path("id"))).isEqualTo(frozenJob.toString());

        var ofWorking = export(send(post(path).content("{\"profile\":\"working\",\"revisionId\":\"" + working + "\"}"), 202));
        assertThat(ofWorking.name()).contains("_RevB_");
        assertThat(ofWorking.revision()).isEqualTo(working);
        var unnamed = export(send(post(path).content("{\"profile\":\"working\"}"), 202));
        assertThat(unnamed.revision()).as("no version named: the working version's, as before").isEqualTo(working);

        // A version the run is not of.
        var other = send(post("/api/v1/projects/" + project + "/boqs").content("{\"name\":\"Other\",\"inputs\":{\"models\":[" + model() + "]}}"), 201);
        var refused = send(post(path).content("{\"profile\":\"working\",\"revisionId\":\"" + Lenient.text(other.path("currentRevision").path("id")) + "\"}"), 400);
        assertThat(Lenient.text(refused.path("code"))).isEqualTo("invalid_body");
        assertThat(Lenient.text(refused.path("details").path("field"))).isEqualTo("revisionId");
    }

    private record Written(String name, UUID revision, String kind, String label) {}

    private Written export(JsonNode job) throws Exception {
        String id = Lenient.text(job.path("id"));
        String label = Lenient.text(json.readTree(db.queryForObject("SELECT input::text FROM jobs WHERE id = ?::uuid", String.class, id)).path("meta").path("revision"));
        return db.queryForObject("SELECT file_name, revision_id, kind FROM exports WHERE job_id = ?::uuid", (row, index) ->
                new Written(row.getString("file_name"), row.getObject("revision_id", UUID.class), row.getString("kind"), label), id);
    }

    private UUID job(String type, String subjectType, UUID subject, String status) {
        UUID id = UUID.randomUUID();
        // 'postgres' transport: no dispatcher of this test picks the job up.
        db.update("""
                INSERT INTO jobs (id, org_id, project_id, type, status, input, output_prefix, subject_type, subject_id, created_by, transport)
                VALUES (?, ?::uuid, ?::uuid, ?, ?, '{}', 'out/', ?, ?, ?, 'postgres')
                """, id, org, project, type, status, subjectType, subject, user);
        return id;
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
