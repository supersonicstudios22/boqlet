package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.worker.WorkerClient;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-030: a manual line whose formula the engine's parser can't read is refused when it is saved,
 * {@code 400 invalid_formula} naming the line, on add, change and batch; it was stored, and every later run
 * failed on it. The engine reads the formulas (rule 4), all of one save in one call; a line without a formula
 * doesn't ask it.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ManualFormulaTest.ORIGIN,
        "boqlet.auth.invitation-secret=manual-formula-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ManualFormulaTest {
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
    @org.springframework.test.context.bean.override.mockito.MockitoBean WorkerClient worker;

    private NativeSignIn signIn;
    private Cookie session;
    private final String tag = UUID.randomUUID().toString().substring(0, 8);

    private String boq;

    @BeforeEach
    void aBoq() throws Exception {
        String org = newOrg("formulas");
        String project = Lenient.text(ok(send(post("/api/v1/orgs/" + org + "/projects"), "{\"name\":\"Formulas\"}"), 201).path("id"));
        boq = Lenient.text(ok(send(post("/api/v1/projects/" + project + "/boqs"), "{\"name\":\"Tender\"}"), 201).path("id"));
        // The engine's answer for the formulas it is sent: `1 +* 2` can't be read, anything else can.
        when(worker.rpc(eq("expr-check"), anyMap(), any())).thenAnswer(call -> {
            var results = json.createArrayNode();
            for (Object formula : (java.util.List<?>) call.<java.util.Map<String, ?>>getArgument(1).get("exprs")) {
                if ("1 +* 2".equals(formula)) results.add("Unexpected '*' at 3 in '1 +* 2'"); else results.addNull();
            }
            return json.createObjectNode().set("results", results);
        });
    }

    @Test
    void aFormulaTheEngineCannotReadIsRefusedOnAddChangeAndBatch() throws Exception {
        var refused = refused(send(post("/api/v1/boqs/" + boq + "/manual-items"), item("bad", "\"formula\":\"1 +* 2\"")), 400, "invalid_formula");
        assertThat(Lenient.text(refused.path("details").path("items").get(0).path("id"))).isEqualTo("bad");
        assertThat(Lenient.text(refused.path("details").path("items").get(0).path("formula"))).isEqualTo("1 +* 2");
        assertThat(Lenient.text(refused.path("details").path("problems").get(0))).contains("Unexpected");
        assertThat(Lenient.text(refused.path("message"))).contains("bad");

        var batch = refused(send(post("/api/v1/boqs/" + boq + "/overrides/batch"),
                "{\"manualItems\":[" + item("fine", "\"formula\":\"2 * 3\"") + "," + item("bad", "\"formula\":\"1 +* 2\"") + "]}"), 400, "invalid_formula");
        assertThat(batch.path("details").path("items")).hasSize(1);
        assertThat(db.queryForObject("SELECT count(*) FROM manual_items WHERE boq_id = ?::uuid", Integer.class, boq)).as("nothing stored").isZero();

        String id = Lenient.text(ok(send(post("/api/v1/boqs/" + boq + "/manual-items"), item("fine", "\"formula\":\"2 * 3\"")), 201).path("id"));
        refused(send(patch("/api/v1/manual-items/" + id), item("fine", "\"formula\":\"1 +* 2\"")), 400, "invalid_formula");
        assertThat(db.queryForObject("SELECT item->'item'->>'formula' FROM manual_items WHERE id = ?::uuid", String.class, id)).isEqualTo("2 * 3");
    }

    @Test
    void aLineWithoutAFormulaDoesNotAskTheEngine() throws Exception {
        org.mockito.Mockito.clearInvocations(worker);
        ok(send(post("/api/v1/boqs/" + boq + "/manual-items"), item("plain", "\"quantity\":4")), 201);
        verifyNoInteractions(worker);
    }

    private static String item(String id, String more) {
        return "{\"item\":{\"id\":\"" + id + "\",\"kind\":\"other\",\"description\":\"Extra\",\"unit\":\"m2\"," + more + "}}";
    }

    private String newOrg(String name) throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        session = signIn.browser(name + "-" + tag + "@example.test", "Test Person");
        return Lenient.text(ok(send(post("/api/v1/orgs"), "{\"name\":\"Test Firm\",\"slug\":\"" + name + "-" + tag + "\"}"), 201).path("id"));
    }

    private MockHttpServletResponse send(MockHttpServletRequestBuilder request, String body) throws Exception {
        return http.perform(signIn.as(body == null ? request : request.content(body), session)).andReturn().getResponse();
    }

    private JsonNode ok(MockHttpServletResponse response, int expected) throws Exception {
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }

    private JsonNode refused(MockHttpServletResponse response, int status, String code) throws Exception {
        var error = ok(response, status);
        assertThat(Lenient.text(error.path("code"))).as(response.getContentAsString()).isEqualTo(code);
        return error;
    }
}
