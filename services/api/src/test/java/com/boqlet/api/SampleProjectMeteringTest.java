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
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-120 (BR-62, D320): on a sample project the work that reads only the sample's own model is not billed,
 * whoever asks for it: a person's Generate of the sample BoQ went to the meter and was refused `402` at the
 * month's limit, though the sample says "generate again to see what it moves". A model the firm uploads to the
 * sample project is its own work: a run or a preview that reads it is metered, or the sample would be a way
 * around the limit.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + SampleProjectMeteringTest.ORIGIN,
        "BOQLET_SAMPLE_POLL_MS=200",
        "boqlet.auth.invitation-secret=sample-project-metering-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class SampleProjectMeteringTest {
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
    /** No engine and no object storage here: the jobs stay queued, the sample's file goes nowhere. */
    @MockitoBean WorkerClient worker;
    @MockitoBean ObjectStorage storage;

    private NativeSignIn signIn;
    private Cookie session;

    @Test
    void workOnTheSamplesOwnModelIsNotMeteredAndAnUploadedModelsIs() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("meter-" + tag + "@example.test", "Meter Lead");
        UUID user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "meter-" + tag + "@example.test");
        String org = Lenient.text(send("/api/v1/orgs", "{\"name\":\"Meter Firm\",\"slug\":\"meter-" + tag + "\"}", 201).path("id"));
        // P70: a new org starts empty; the bundled Duplex is imported as a sample.
        send("/api/v1/orgs/" + org + "/projects", "{\"name\":\"Duplex (sample)\",\"sample\":\"duplex\"}", 201);
        var sample = db.queryForMap("""
                SELECT s.project_id, s.model_version_id FROM sample_projects s JOIN projects p ON p.id = s.project_id WHERE p.org_id = ?::uuid
                """, org);
        String project = sample.get("project_id").toString();
        // The sample is parsed; the platform makes and generates its BoQ.
        db.update("""
                UPDATE model_versions SET status = 'ready', artifacts = '{"parsedKey":"parsed.json.gz","meshesKey":"meshes.bin"}'
                WHERE id = ?
                """, sample.get("model_version_id"));
        db.update("UPDATE jobs SET status = 'succeeded', finished_at = now() WHERE org_id = ?::uuid AND type = 'parse'", org);
        String revision = null;
        for (int i = 0; i < 100 && revision == null; i++) {
            Thread.sleep(200);
            revision = db.query("SELECT b.current_revision_id::text FROM boqs b JOIN runs r ON r.revision_id = b.current_revision_id WHERE b.project_id = ?",
                    (row, n) -> row.getString(1), sample.get("project_id")).stream().findFirst().orElse(null);
        }
        assertThat(revision).as("the sample BoQ's first run").isNotNull();
        db.update("UPDATE jobs SET status = 'succeeded', finished_at = now() WHERE org_id = ?::uuid AND type = 'run'", org);
        db.update("UPDATE runs SET status = 'complete', finished_at = now() WHERE org_id = ?::uuid", org);

        // The month's processing minutes are used up.
        db.update("UPDATE subscriptions SET overrides = overrides || '{\"processingMinutesPerMonth\": 1}' WHERE org_id = ?::uuid", org);
        db.update("""
                INSERT INTO usage_events (id, org_id, project_id, job_id, kind, started_at, duration_ms, outcome)
                VALUES (?, ?::uuid, ?::uuid, ?, 'run', now(), 120000, 'succeeded')
                """, UUID.randomUUID(), org, project, UUID.randomUUID());

        // The person's own Generate of the sample BoQ: the sample's model only, not metered, not refused.
        var again = send("/api/v1/revisions/" + revision + "/runs", "{}", 202);
        assertThat(metered(Lenient.text(again.path("job").path("id")))).as("a Generate on the sample's own model").isFalse();
        UUID preset = db.queryForObject("""
                SELECT v.preset_id FROM projects p JOIN preset_versions v ON v.id = (p.defaults->>'ruleSetVersionId')::uuid WHERE p.id = ?
                """, UUID.class, sample.get("project_id"));
        var preview = send("/api/v1/presets/" + preset + "/preview", "{\"modelVersionIds\":[\"" + sample.get("model_version_id") + "\"]}", 202);
        assertThat(metered(Lenient.text(preview.path("id")))).as("a preview on the sample's own model").isFalse();

        // A model the firm uploaded to the sample project is its own work.
        UUID model = UUID.randomUUID(), own = UUID.randomUUID();
        db.update("INSERT INTO models (id, project_id, name, discipline) VALUES (?, ?::uuid, 'Our model', 'architecture')", model, project);
        db.update("""
                INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key, upload_key, status, artifacts, uploaded_by)
                VALUES (?, ?, ?::uuid, 1, 'ours.ifc', 10, 'source', 'upload', 'ready', '{"parsedKey":"parsed.json.gz","meshesKey":"meshes.bin"}', ?)
                """, own, model, org, user);
        db.update("UPDATE models SET latest_version_id = ? WHERE id = ?", own, model);
        var refusedPreview = send("/api/v1/presets/" + preset + "/preview",
                "{\"modelVersionIds\":[\"" + sample.get("model_version_id") + "\",\"" + own + "\"]}", 402);
        assertThat(Lenient.text(refusedPreview.path("details").path("limit"))).isEqualTo("processingMinutesPerMonth");
        var boq = send("/api/v1/projects/" + project + "/boqs", "{\"name\":\"Ours\",\"inputs\":{\"models\":[{\"modelId\":\"" + model
                + "\",\"modelVersionId\":\"" + own + "\",\"discipline\":\"architecture\"}]}}", 201);
        var refusedRun = send("/api/v1/revisions/" + Lenient.text(boq.path("currentRevision").path("id")) + "/runs", "{}", 402);
        assertThat(Lenient.text(refusedRun.path("code"))).isEqualTo("limit_reached");
        assertThat(Lenient.text(refusedRun.path("details").path("limit"))).isEqualTo("processingMinutesPerMonth");
    }

    private boolean metered(String job) {
        return Boolean.TRUE.equals(db.queryForObject("SELECT metered FROM jobs WHERE id = ?::uuid", Boolean.class, job));
    }

    private JsonNode send(String path, String body, int expected) throws Exception {
        var response = http.perform(signIn.as(post(path).content(body), session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
