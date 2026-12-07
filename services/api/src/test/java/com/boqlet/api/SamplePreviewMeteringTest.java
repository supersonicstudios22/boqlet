package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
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
 * QA BUG-026: a Library or setup-wizard preview on the sample project is not metered (BR-62, P54 Q62: a sample
 * project's jobs write a usage event with zero minutes), as its parse and its first run already are. It was queued
 * as a metered job, so it was billed its real duration and refused with `402` once the month's processing minutes
 * were used. A preview on any other project stays metered.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + SamplePreviewMeteringTest.ORIGIN,
        "boqlet.auth.invitation-secret=sample-preview-metering-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class SamplePreviewMeteringTest {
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
    /** No engine here: the jobs stay queued. */
    @MockitoBean WorkerClient worker;

    private NativeSignIn signIn;
    private Cookie session;
    private String org;
    private UUID user;

    @Test
    void aPreviewOnTheSampleProjectIsNotMetered() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("sample-" + tag + "@example.test", "Sample Lead");
        user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "sample-" + tag + "@example.test");
        org = Lenient.text(send("/api/v1/orgs", "{\"name\":\"Sample Firm\",\"slug\":\"sample-" + tag + "\"}", 201).path("id"));
        var sample = project("Sample");
        db.update("UPDATE projects SET sample = true WHERE id = ?::uuid", Lenient.text(sample.path("id")));
        var other = project("Other");
        UUID preset = db.queryForObject("SELECT preset_id FROM preset_versions WHERE id = ?::uuid", UUID.class,
                Lenient.text(sample.path("defaults").path("ruleSetVersionId")));

        // The month's processing minutes are used up.
        db.update("UPDATE subscriptions SET overrides = overrides || '{\"processingMinutesPerMonth\": 1}' WHERE org_id = ?::uuid", org);
        db.update("""
                INSERT INTO usage_events (id, org_id, project_id, job_id, kind, started_at, duration_ms, outcome)
                VALUES (?, ?::uuid, ?::uuid, ?, 'run', now(), 120000, 'succeeded')
                """, UUID.randomUUID(), org, Lenient.text(other.path("id")), UUID.randomUUID());

        String path = "/api/v1/presets/" + preset + "/preview";
        // The model the sample was made with (D320); `attempts` keeps the provisioning of its BoQ out of this test.
        UUID sampleVersion = version(sample);
        db.update("INSERT INTO sample_projects (project_id, model_version_id, created_by, attempts) VALUES (?::uuid, ?, ?, 5)",
                Lenient.text(sample.path("id")), sampleVersion, user);
        var job = send(path, "{\"modelVersionIds\":[\"" + sampleVersion + "\"]}", 202);
        assertThat(db.queryForObject("SELECT metered FROM jobs WHERE id = ?::uuid", Boolean.class, Lenient.text(job.path("id"))))
                .as("the sample's preview is not metered").isFalse();

        var refused = send(path, "{\"modelVersionIds\":[\"" + version(other) + "\"]}", 402);
        assertThat(Lenient.text(refused.path("code"))).isEqualTo("limit_reached");
        assertThat(Lenient.text(refused.path("details").path("limit"))).isEqualTo("processingMinutesPerMonth");
    }

    private JsonNode project(String name) throws Exception {
        return send("/api/v1/orgs/" + org + "/projects", "{\"name\":\"" + name + "\"}", 201);
    }

    /** A parsed model version of the project. */
    private UUID version(JsonNode project) {
        UUID model = UUID.randomUUID(), version = UUID.randomUUID();
        db.update("INSERT INTO models (id, project_id, name, discipline) VALUES (?, ?::uuid, 'Model', 'architecture')", model, Lenient.text(project.path("id")));
        db.update("""
                INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key, upload_key, status, artifacts, uploaded_by)
                VALUES (?, ?, ?::uuid, 1, 'model.ifc', 10, 'source', 'upload', 'ready', '{"parsedKey":"parsed.json.gz","meshesKey":"meshes.bin"}', ?)
                """, version, model, org, user);
        db.update("UPDATE models SET latest_version_id = ? WHERE id = ?", version, model);
        return version;
    }

    private JsonNode send(String path, String body, int expected) throws Exception {
        var response = http.perform(signIn.as(post(path).content(body), session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
