package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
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
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-119: a change report whose job has not written it yet (or failed) answers `409 diff_not_ready` with the
 * job's status on every read of it and on its export, not `404 not_found`: the report exists and the caller may
 * see its runs (as `export_not_ready`, QA BUG-036). A report that does not exist stays `404`.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + DiffNotReadyTest.ORIGIN,
        "boqlet.auth.invitation-secret=diff-not-ready-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class DiffNotReadyTest {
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

    private NativeSignIn signIn;
    private Cookie session;
    private String org;
    private String project;
    private UUID user;

    @Test
    void aChangeReportThatIsNotWrittenYetIsNotReady() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("diff-" + tag + "@example.test", "Diff Lead");
        user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "diff-" + tag + "@example.test");
        org = Lenient.text(send(post("/api/v1/orgs").content("{\"name\":\"Diff Firm\",\"slug\":\"diff-" + tag + "\"}"), 201).path("id"));
        project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Diff\"}"), 201).path("id"));
        String revision = Lenient.text(send(post("/api/v1/projects/" + project + "/boqs").content("{\"name\":\"Diff\"}"), 201)
                .path("currentRevision").path("id"));
        UUID from = run(revision), to = run(revision), diff = UUID.randomUUID(), job = job("diff", diff);
        db.update("INSERT INTO run_diffs (id, from_run_id, to_run_id, job_id) VALUES (?, ?, ?, ?)", diff, from, to, job);

        for (var request : java.util.List.of(get("/api/v1/diffs/" + diff), get("/api/v1/diffs/" + diff + "/lines"),
                get("/api/v1/diffs/" + diff + "/elements"), post("/api/v1/diffs/" + diff + "/export"))) {
            var queued = send(request, 409);
            assertThat(Lenient.text(queued.path("code"))).isEqualTo("diff_not_ready");
            assertThat(Lenient.text(queued.path("details").path("status"))).isEqualTo("queued");
        }
        db.update("UPDATE jobs SET status = 'failed' WHERE id = ?", job);
        assertThat(Lenient.text(send(get("/api/v1/diffs/" + diff), 409).path("details").path("status"))).isEqualTo("failed");

        assertThat(Lenient.text(send(get("/api/v1/diffs/" + UUID.randomUUID()), 404).path("code"))).isEqualTo("not_found");
    }

    /** A finished run of the revision, as far as a change report's reads need one. */
    private UUID run(String revision) {
        UUID run = UUID.randomUUID();
        db.update("""
                INSERT INTO runs (id, revision_id, org_id, job_id, status, snapshot_versions, input_snapshot, classifications, result_key, created_by, finished_at)
                VALUES (?, ?::uuid, ?::uuid, ?, 'complete', '{}', '{}', '[]', 'result.json.gz', ?, now())
                """, run, revision, org, job("run", run), user);
        return run;
    }

    /** 'postgres' transport: no dispatcher of this test picks the job up. */
    private UUID job(String type, UUID subject) {
        UUID job = UUID.randomUUID();
        db.update("""
                INSERT INTO jobs (id, org_id, project_id, type, input, output_prefix, subject_type, subject_id, created_by, transport)
                VALUES (?, ?::uuid, ?::uuid, ?, '{}', 'out/', ?, ?, ?, 'postgres')
                """, job, org, project, type, type, subject, user);
        return job;
    }

    private JsonNode send(MockHttpServletRequestBuilder request, int expected) throws Exception {
        var response = http.perform(signIn.as(request, session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
