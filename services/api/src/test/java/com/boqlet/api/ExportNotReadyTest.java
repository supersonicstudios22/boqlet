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
 * QA BUG-036: downloading an export whose job has not written the file yet (a just-saved version's Excel while the
 * queue is busy) answers `409 export_not_ready` with the job's status, not `404 not_found`: the export exists and
 * the caller may see it. An export that does not exist stays `404`.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ExportNotReadyTest.ORIGIN,
        "boqlet.auth.invitation-secret=export-not-ready-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ExportNotReadyTest {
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

    @Test
    void anExportWhoseFileIsNotWrittenYetIsNotReady() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("export-" + tag + "@example.test", "Export Lead");
        UUID user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "export-" + tag + "@example.test");
        String org = Lenient.text(send(post("/api/v1/orgs").content("{\"name\":\"Export Firm\",\"slug\":\"export-" + tag + "\"}"), 201).path("id"));
        String project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Export\"}"), 201).path("id"));
        UUID export = UUID.randomUUID(), job = UUID.randomUUID();
        // 'postgres' transport: no dispatcher of this test picks the job up.
        db.update("""
                INSERT INTO jobs (id, org_id, project_id, type, input, output_prefix, subject_type, subject_id, created_by, transport)
                VALUES (?, ?::uuid, ?::uuid, 'export_xlsx', '{}', 'exports/', 'export', ?, ?, 'postgres')
                """, job, org, project, export, user);
        db.update("""
                INSERT INTO exports (id, org_id, project_id, kind, subject_type, subject_id, file_name, job_id, created_by)
                VALUES (?, ?::uuid, ?::uuid, 'issued_boq_xlsx', 'run', ?, 'boq.xlsx', ?, ?)
                """, export, org, project, UUID.randomUUID(), job, user);

        var queued = send(get("/api/v1/exports/" + export + "/download"), 409);
        assertThat(Lenient.text(queued.path("code"))).isEqualTo("export_not_ready");
        assertThat(Lenient.text(queued.path("details").path("status"))).isEqualTo("queued");
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE action = 'export.downloaded'", Integer.class))
                .as("nothing was downloaded").isZero();

        db.update("UPDATE jobs SET status = 'failed' WHERE id = ?", job);
        assertThat(Lenient.text(send(get("/api/v1/exports/" + export + "/download"), 409).path("details").path("status"))).isEqualTo("failed");

        assertThat(Lenient.text(send(get("/api/v1/exports/" + UUID.randomUUID() + "/download"), 404).path("code"))).isEqualTo("not_found");
    }

    private JsonNode send(MockHttpServletRequestBuilder request, int expected) throws Exception {
        var response = http.perform(signIn.as(request, session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
