package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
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
 * QA BUG-039: a BoQ that is over the plan's `maxModelsPerBoq` after a downgrade accepts every input change that adds
 * no model (removing one, swapping one, changing a preset), as an org over its seats can still make changes that add
 * none. Adding a model, a new BoQ over the limit and Generate stay refused with `402 limit_reached`.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + OverLimitBoqInputsTest.ORIGIN,
        "boqlet.auth.invitation-secret=over-limit-boq-inputs-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class OverLimitBoqInputsTest {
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
    /** No engine here. */
    @MockitoBean WorkerClient worker;

    private NativeSignIn signIn;
    private Cookie session;
    private String org;
    private String project;
    private UUID user;

    @Test
    void aBoqOverTheModelLimitAcceptsChangesThatAddNoModel() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("models-" + tag + "@example.test", "Models Lead");
        user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "models-" + tag + "@example.test");
        org = Lenient.text(send(post("/api/v1/orgs").content("{\"name\":\"Models Firm\",\"slug\":\"models-" + tag + "\"}"), 201).path("id"));
        project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects").content("{\"name\":\"Models\"}"), 201).path("id"));
        var models = new ArrayList<String>();
        for (int i = 1; i <= 4; i++) models.add(model("Model " + i));

        limit(3);
        var boq = send(post("/api/v1/projects/" + project + "/boqs").content(
                "{\"name\":\"Three\",\"inputs\":{\"models\":" + models.subList(0, 3) + "}}"), 201);
        String revision = Lenient.text(boq.path("currentRevision").path("id"));

        // The plan is lowered: the BoQ has three models where one is allowed.
        limit(1);
        var fewer = send(patch("/api/v1/revisions/" + revision).content("{\"inputs\":{\"models\":" + models.subList(0, 2) + "}}"), 200);
        assertThat(fewer.path("inputs").path("models")).as("one model removed, still over the limit").hasSize(2);
        send(patch("/api/v1/revisions/" + revision).content("{\"inputs\":{\"federationVersionId\":null}}"), 200);
        var swapped = send(patch("/api/v1/revisions/" + revision).content(
                "{\"inputs\":{\"models\":" + List.of(models.get(0), models.get(3)) + "}}"), 200);
        assertThat(swapped.path("inputs").path("models")).as("one model swapped for another").hasSize(2);

        var more = refused(patch("/api/v1/revisions/" + revision).content("{\"inputs\":{\"models\":" + models.subList(0, 3) + "}}"));
        assertThat(Lenient.asInt(more.path("current"))).isEqualTo(3);
        assertThat(Lenient.asInt(more.path("max"))).isEqualTo(1);
        refused(post("/api/v1/revisions/" + revision + "/runs"));
        refused(post("/api/v1/projects/" + project + "/boqs").content("{\"name\":\"Two\",\"inputs\":{\"models\":" + models.subList(0, 2) + "}}"));
    }

    private void limit(int models) {
        db.update("UPDATE subscriptions SET overrides = overrides || CAST(? AS jsonb) WHERE org_id = ?::uuid",
                "{\"maxModelsPerBoq\": " + models + "}", org);
    }

    /** A parsed model, as the `models` entry of a revision's inputs. */
    private String model(String name) {
        UUID model = UUID.randomUUID(), version = UUID.randomUUID();
        db.update("INSERT INTO models (id, project_id, name, discipline) VALUES (?, ?::uuid, ?, 'architecture')", model, project, name);
        db.update("""
                INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key, upload_key, status, artifacts, uploaded_by)
                VALUES (?, ?, ?::uuid, 1, 'model.ifc', 10, 'source', 'upload', 'ready', '{"parsedKey":"parsed.json.gz","meshesKey":"meshes.bin"}', ?)
                """, version, model, org, user);
        db.update("UPDATE models SET latest_version_id = ? WHERE id = ?", version, model);
        return "{\"modelId\":\"" + model + "\",\"modelVersionId\":\"" + version + "\",\"discipline\":\"architecture\"}";
    }

    private JsonNode refused(MockHttpServletRequestBuilder request) throws Exception {
        var error = send(request, 402);
        assertThat(Lenient.text(error.path("code"))).isEqualTo("limit_reached");
        assertThat(Lenient.text(error.path("details").path("limit"))).isEqualTo("maxModelsPerBoq");
        return error.path("details");
    }

    private JsonNode send(MockHttpServletRequestBuilder request, int expected) throws Exception {
        var response = http.perform(signIn.as(request, session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
