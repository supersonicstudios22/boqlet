package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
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
 * QA BUG-024: a failed run's error reaches the app with the engine's {@code details} (which rule set item or which
 * model's scope rule holds the formula that can't be read, C121). The run was read with its code and message only,
 * so the header could say nothing but the message.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + RunErrorDetailsTest.ORIGIN,
        "boqlet.auth.invitation-secret=run-error-details-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class RunErrorDetailsTest {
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
    @MockitoBean WorkerClient worker;
    @MockitoBean ObjectStorage storage;

    private NativeSignIn signIn;
    private Cookie session;

    @Test
    void aFailedRunsErrorCarriesTheEnginesDetails() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("failed-" + tag + "@example.test", "Failed Lead");
        UUID user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "failed-" + tag + "@example.test");
        String org = Lenient.text(send(post("/api/v1/orgs").content("{\"name\":\"Failed Firm\",\"slug\":\"failed-" + tag + "\"}"), 201).path("id"));
        String project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Failed\"}"), 201).path("id"));
        var boq = send(post("/api/v1/projects/" + project + "/boqs").content("{\"name\":\"Bill\"}"), 201);
        UUID revision = UUID.fromString(Lenient.text(boq.path("currentRevision").path("id")));

        UUID run = UUID.randomUUID(), job = UUID.randomUUID();
        // 'postgres' transport: no dispatcher of this test picks the job up.
        db.update("""
                INSERT INTO jobs (id, org_id, project_id, type, status, input, output_prefix, subject_type, subject_id, created_by, transport)
                VALUES (?, ?::uuid, ?::uuid, 'run', 'failed', '{}', 'out/', 'run', ?, ?, 'postgres')
                """, job, org, project, run, user);
        String error = """
                {"code":"invalid_formula","message":"The scope of model Wall has a rule that can't be read (exclude, rule 2): length >. Correct the model's scope, then generate again.",
                 "retryable":false,"details":{"where":"scope","model":"Wall","side":"exclude","rule":2,"expr":"length >"}}
                """;
        db.update("""
                INSERT INTO runs (id, revision_id, org_id, job_id, status, snapshot_versions, input_snapshot, classifications, error, created_by, finished_at)
                VALUES (?, ?, ?::uuid, ?, 'failed', '{}', '{}', '[]', CAST(? AS jsonb), ?, now())
                """, run, revision, org, job, error, user);

        var read = send(get("/api/v1/revisions/" + revision + "/runs"), 200).get(0).path("error");
        assertThat(Lenient.text(read.path("code"))).isEqualTo("invalid_formula");
        assertThat(Lenient.text(read.path("message"))).contains("scope of model Wall");
        assertThat(Lenient.text(read.path("details").path("where"))).isEqualTo("scope");
        assertThat(Lenient.asInt(read.path("details").path("rule"))).isEqualTo(2);
        assertThat(Lenient.text(read.path("details").path("expr"))).isEqualTo("length >");
        assertThat(Lenient.text(send(get("/api/v1/runs/" + run), 200).path("error").path("details").path("model"))).isEqualTo("Wall");
    }

    private JsonNode send(MockHttpServletRequestBuilder request, int expected) throws Exception {
        var response = http.perform(signIn.as(request, session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
