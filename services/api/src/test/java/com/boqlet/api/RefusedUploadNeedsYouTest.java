package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.doThrow;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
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
import org.springframework.http.HttpStatus;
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
 * QA BUG-063: an upload refused by the header check at `complete` (a text file named .ifc) failed its version
 * without a parse job, and "Needs you" lists failures by job, so it never showed there (review C-39: every failure
 * shows in Needs you and is dismissed there). The refusal is recorded as a failed parse job that never ran: listed
 * with the model, version and file, dismissed like any other, not metered.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + RefusedUploadNeedsYouTest.ORIGIN,
        "boqlet.auth.invitation-secret=refused-upload-needs-you-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class RefusedUploadNeedsYouTest {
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
    @Autowired com.boqlet.api.maintenance.Maintenance maintenance;
    @MockitoBean WorkerClient worker;
    /** The stored file is not an IFC: sealing the upload refuses it, as the header check does. */
    @MockitoBean ObjectStorage storage;

    private NativeSignIn signIn;
    private Cookie session;

    @Test
    void aVersionRefusedAtCompleteShowsInNeedsYouAndIsDismissedThere() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        doThrow(new ApiException(HttpStatus.BAD_REQUEST, "not_ifc", "The file is missing its IFC or IFCZIP header.", java.util.Map.of()))
                .when(storage).seal(any(), any(), any(), any(), anyLong(), anyBoolean());
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("refused-" + tag + "@example.test", "Refused Lead");
        UUID user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "refused-" + tag + "@example.test");
        String org = Lenient.text(send(post("/api/v1/orgs").content("{\"name\":\"Refused Firm\",\"slug\":\"refused-" + tag + "\"}"), 201).path("id"));
        String project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Uploads\"}"), 201).path("id"));
        UUID model = UUID.randomUUID(), version = UUID.randomUUID();
        db.update("INSERT INTO models (id, project_id, name, discipline) VALUES (?, ?::uuid, 'Notes', 'architecture')", model, project);
        db.update("""
                INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key, upload_key, status, uploaded_by)
                VALUES (?, ?, ?::uuid, 1, 'notes.ifc', 10, 'source.ifc', 'upload', 'awaiting_upload', ?)
                """, version, model, org, user);

        var failed = send(post("/api/v1/model-versions/" + version + "/complete").content("{}"), 200);
        assertThat(Lenient.text(failed.path("status"))).isEqualTo("failed");
        assertThat(Lenient.text(failed.path("error").path("code"))).isEqualTo("not_ifc");

        JsonNode item = null;
        for (JsonNode listed : send(get("/api/v1/orgs/" + org + "/attention"), 200)) {
            if (Lenient.text(listed.path("kind")).equals("job_failed") && Lenient.text(listed.path("projectId")).equals(project)) item = listed;
        }
        assertThat(item).as("the refused upload in Needs you").isNotNull();
        assertThat(Lenient.text(item.path("params").path("code"))).isEqualTo("not_ifc");
        assertThat(Lenient.text(item.path("params").path("model"))).isEqualTo("Notes");
        assertThat(Lenient.text(item.path("params").path("file"))).isEqualTo("notes.ifc");
        assertThat(Lenient.text(item.path("url"))).endsWith("/models/" + model + "/versions/" + version);
        String job = Lenient.text(item.path("jobId"));
        assertThat(db.queryForMap("SELECT status, attempts, metered FROM jobs WHERE id = ?::uuid", job))
                .as("it never ran").containsEntry("status", "failed").containsEntry("attempts", 0).containsEntry("metered", false);
        assertThat(db.queryForObject("SELECT count(*) FROM usage_events WHERE job_id = ?::uuid", Integer.class, job)).isZero();

        var dismissed = http.perform(signIn.as(post("/api/v1/jobs/" + job + "/dismiss"), session)).andReturn().getResponse();
        assertThat(dismissed.getStatus()).as(dismissed.getContentAsString()).isEqualTo(204);
        assertThat(send(get("/api/v1/orgs/" + org + "/attention"), 200).findValuesAsString("jobId")).doesNotContain(job);
    }

    /**
     * The same cause: an upload not completed within 24 h failed its version without a job too, by the hourly sweep
     * and by a late `complete`. Both are the uploader's failed parse job that never ran.
     */
    @Test
    void anUploadThatExpiredShowsInNeedsYouWhetherTheSweepOrALateCompleteFoundIt() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("expired-" + tag + "@example.test", "Expired Lead");
        UUID user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "expired-" + tag + "@example.test");
        String org = Lenient.text(send(post("/api/v1/orgs").content("{\"name\":\"Expired Firm\",\"slug\":\"expired-" + tag + "\"}"), 201).path("id"));
        String project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Uploads\"}"), 201).path("id"));
        UUID model = UUID.randomUUID(), swept = UUID.randomUUID(), late = UUID.randomUUID();
        db.update("INSERT INTO models (id, project_id, name, discipline) VALUES (?, ?::uuid, 'Tower', 'architecture')", model, project);
        for (var version : java.util.List.of(java.util.Map.entry(swept, 1), java.util.Map.entry(late, 2))) {
            db.update("""
                    INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key, upload_key, status, uploaded_by, created_at)
                    VALUES (?, ?, ?::uuid, ?, ?, 10, ?, ?, 'awaiting_upload', ?, now() - interval '25 hours')
                    """, version.getKey(), model, org, version.getValue(), "tower-" + version.getValue() + ".ifc",
                    "source-" + version.getValue() + ".ifc", "upload-" + version.getValue(), user);
        }

        var failed = send(post("/api/v1/model-versions/" + late + "/complete").content("{}"), 200);
        assertThat(Lenient.text(failed.path("status"))).isEqualTo("failed");
        assertThat(Lenient.text(failed.path("error").path("code"))).isEqualTo("upload_expired");
        maintenance.retain();
        assertThat(db.queryForObject("SELECT error->>'code' FROM model_versions WHERE id = ?", String.class, swept)).isEqualTo("upload_expired");

        var files = new java.util.ArrayList<String>();
        for (JsonNode listed : send(get("/api/v1/orgs/" + org + "/attention"), 200)) {
            if (!Lenient.text(listed.path("kind")).equals("job_failed")) continue;
            assertThat(Lenient.text(listed.path("params").path("code"))).isEqualTo("upload_expired");
            assertThat(Lenient.text(listed.path("params").path("model"))).isEqualTo("Tower");
            files.add(Lenient.text(listed.path("params").path("file")));
            String job = Lenient.text(listed.path("jobId"));
            assertThat(db.queryForMap("SELECT status, attempts, metered, created_by FROM jobs WHERE id = ?::uuid", job))
                    .as("it never ran, and it is the uploader's").containsEntry("status", "failed").containsEntry("attempts", 0)
                    .containsEntry("metered", false).containsEntry("created_by", user);
            assertThat(db.queryForObject("SELECT count(*) FROM usage_events WHERE job_id = ?::uuid", Integer.class, job)).isZero();
            assertThat(http.perform(signIn.as(post("/api/v1/jobs/" + job + "/dismiss"), session)).andReturn().getResponse().getStatus()).isEqualTo(204);
        }
        assertThat(files).containsExactlyInAnyOrder("tower-1.ifc", "tower-2.ifc");
        assertThat(send(get("/api/v1/orgs/" + org + "/attention"), 200).findValuesAsString("kind")).doesNotContain("job_failed");
        // Once: a second sweep finds nothing to expire, and the audit has one failure per version.
        maintenance.retain();
        assertThat(db.queryForObject("SELECT count(*) FROM jobs WHERE type = 'parse' AND subject_id IN (?, ?)", Integer.class, swept, late)).isEqualTo(2);
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE action = 'model_version.failed' AND entity_id IN (?, ?)",
                Integer.class, swept, late)).isEqualTo(2);
    }

    private JsonNode send(MockHttpServletRequestBuilder request, int expected) throws Exception {
        var response = http.perform(signIn.as(request, session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
