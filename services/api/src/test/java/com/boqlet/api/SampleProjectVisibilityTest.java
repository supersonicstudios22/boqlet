package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-025 (D319): a library editor sees the org's sample projects as a viewer, without a project role, so the
 * setup wizard and the Library preview on the sample Duplex for them as for an owner (F16, review C-34). The org's
 * other projects stay hidden from them (`404`, review D-26), and a plain member sees no sample they are not on.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + SampleProjectVisibilityTest.ORIGIN,
        "boqlet.auth.invitation-secret=sample-visibility-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class SampleProjectVisibilityTest {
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
    private String org;

    @Test
    void aLibraryEditorSeesTheSampleProjectAsAViewer() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Cookie owner = signIn.browser("owner-" + tag + "@example.test", "Owner");
        UUID ownerId = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "owner-" + tag + "@example.test");
        org = Lenient.text(send(owner, post("/api/v1/orgs").content("{\"name\":\"Sample Firm\",\"slug\":\"visible-" + tag + "\"}"), 201).path("id"));
        db.update("UPDATE projects SET status = 'archived' WHERE org_id = ?::uuid", org);   // the org's own sample, if one was made
        var sample = send(owner, post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Sample\"}"), 201);
        String sampleId = Lenient.text(sample.path("id"));
        db.update("UPDATE projects SET sample = true WHERE id = ?::uuid", sampleId);
        String other = Lenient.text(send(owner, post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Other\"}"), 201).path("id"));
        UUID version = version(sampleId, ownerId);
        UUID preset = db.queryForObject("SELECT preset_id FROM preset_versions WHERE id = ?::uuid", UUID.class,
                Lenient.text(sample.path("defaults").path("ruleSetVersionId")));

        Cookie editor = member("libed-" + tag + "@example.test", "library_editor");
        var listed = send(editor, get("/api/v1/orgs/" + org + "/projects?status=active"), 200);
        assertThat(listed.findValuesAsString("id")).as("the library editor's projects").contains(sampleId).doesNotContain(other);
        var seen = send(editor, get("/api/v1/projects/" + sampleId), 200);
        assertThat(Lenient.text(seen.path("myRole"))).isEqualTo("viewer");
        assertThat(Lenient.asBoolean(seen.path("permissions").path("edit"))).as("a viewer does not edit the sample").isFalse();
        send(editor, get("/api/v1/projects/" + other), 404);
        send(editor, patch("/api/v1/projects/" + sampleId).content("{\"name\":\"Mine\"}"), 403);
        send(editor, post("/api/v1/presets/" + preset + "/preview").content("{\"modelVersionIds\":[\"" + version + "\"]}"), 202);

        Cookie plain = member("member-" + tag + "@example.test", "member");
        send(plain, get("/api/v1/projects/" + sampleId), 404);
        assertThat(send(plain, get("/api/v1/orgs/" + org + "/projects"), 200).findValuesAsString("id")).doesNotContain(sampleId);
    }

    private Cookie member(String email, String role) throws Exception {
        Cookie cookie = signIn.browser(email, role);
        db.update("INSERT INTO memberships (org_id, user_id, role) SELECT ?::uuid, id, ? FROM users WHERE email = ?", org, role, email);
        return cookie;
    }

    /** A parsed model version of the project. */
    private UUID version(String project, UUID user) {
        UUID model = UUID.randomUUID(), version = UUID.randomUUID();
        db.update("INSERT INTO models (id, project_id, name, discipline) VALUES (?, ?::uuid, 'Model', 'architecture')", model, project);
        db.update("""
                INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key, upload_key, status, artifacts, uploaded_by)
                VALUES (?, ?, ?::uuid, 1, 'model.ifc', 10, 'source', 'upload', 'ready', '{"parsedKey":"parsed.json.gz","meshesKey":"meshes.bin"}', ?)
                """, version, model, org, user);
        db.update("UPDATE models SET latest_version_id = ? WHERE id = ?", version, model);
        return version;
    }

    private JsonNode send(Cookie session, MockHttpServletRequestBuilder request, int expected) throws Exception {
        var response = http.perform(signIn.as(request, session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
