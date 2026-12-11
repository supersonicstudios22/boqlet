package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.worker.WorkerClient;
import jakarta.servlet.http.Cookie;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * P70: a new org starts empty; a sample from the catalogue becomes a project at once, its files fetched in the
 * background (`sampleSource.status` fetching, then ready or failed); a person has one active project of each sample.
 * No fetch runs here (the poll is an hour): the fetch itself is checked against the sources on the local stack.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + SampleCatalogueImportTest.ORIGIN,
        "BOQLET_SAMPLE_POLL_MS=3600000",
        "boqlet.auth.invitation-secret=sample-catalogue-import-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class SampleCatalogueImportTest {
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

    private NativeSignIn signIn;
    private Cookie session;

    @Test
    void aSampleFromTheCatalogueIsAProjectAtOnceFetchedInTheBackgroundAndOnlyOnce() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("samples-" + tag + "@example.test", "Sample Lead");
        String org = Lenient.text(send(post("/api/v1/orgs").content("{\"name\":\"Sample Firm\",\"slug\":\"samples-" + tag + "\"}"), 201).path("id"));

        assertThat(send(get("/api/v1/orgs/" + org + "/projects"), 200).size()).as("a new org starts empty").isZero();

        var catalogue = send(get("/api/v1/sample-projects"), 200);
        assertThat(catalogue.findValuesAsString("id")).containsExactly("fzk_haus", "kit_office", "smiley_west", "gymzaal", "clinic", "esplanades");
        assertThat(Lenient.text(catalogue.get(0).path("credit"))).contains("Karlsruhe Institute of Technology");

        var created = send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"FZK Haus (sample)\",\"sample\":\"fzk_haus\"}"), 201);
        String project = Lenient.text(created.path("id"));
        assertThat(Lenient.asBoolean(created.path("sample"))).isTrue();
        assertThat(Lenient.text(created.path("sampleSource").path("id"))).isEqualTo("fzk_haus");
        assertThat(Lenient.text(created.path("sampleSource").path("status"))).isEqualTo("fetching");
        assertThat(db.queryForMap("SELECT catalogue_id, fetched, model_version_id FROM sample_projects WHERE project_id = ?::uuid", project))
                .containsEntry("catalogue_id", "fzk_haus").containsEntry("fetched", false).containsEntry("model_version_id", null);

        var again = send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Again\",\"sample\":\"fzk_haus\"}"), 409);
        assertThat(Lenient.text(again.path("code"))).isEqualTo("sample_exists");
        assertThat(Lenient.text(again.path("details").path("projectId"))).isEqualTo(project);

        // Five failed attempts: the project says so, with the reason.
        db.update("UPDATE sample_projects SET fetch_attempts = 5, fetch_error = 'The source answered 404.' WHERE project_id = ?::uuid", project);
        var failed = send(get("/api/v1/projects/" + project), 200).path("sampleSource");
        assertThat(Lenient.text(failed.path("status"))).isEqualTo("failed");
        assertThat(Lenient.text(failed.path("error"))).isEqualTo("The source answered 404.");

        // A project of the firm's own has no sample source.
        var own = send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Own\"}"), 201);
        assertThat(own.has("sampleSource")).isFalse();
    }

    private JsonNode send(MockHttpServletRequestBuilder request, int expected) throws Exception {
        var response = http.perform(signIn.as(request, session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
