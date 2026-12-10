package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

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
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-072: renaming an item to an id the rule set's own document already uses answers {@code 409 id_taken}, as the
 * contract says and as an id taken in the rule set it is based on does; it used to reach the engine and come back as
 * {@code 400 engine_input}. The engine is not asked.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + RenameToOwnIdTest.ORIGIN,
        "boqlet.auth.invitation-secret=rename-to-own-id-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class RenameToOwnIdTest {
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

    @Test
    void renamingAnItemToAnIdOfTheSameRuleSetIsIdTaken() throws Exception {
        String org = newOrg("rename");
        UUID preset = UUID.randomUUID(), draft = UUID.randomUUID();
        db.update("INSERT INTO presets (id, org_id, layer, kind, slug, name) VALUES (?, ?::uuid, 'org', 'rule_set', 'own-ids', 'Own ids')", preset, org);
        db.update("""
                INSERT INTO preset_versions (id, preset_id, status, doc) VALUES (?, ?, 'draft', CAST(? AS jsonb))
                """, draft, preset, """
                {"schemaVersion":"1.0","id":"own-ids","name":"Own ids","version":"0.1.0","meta":{},"params":{},
                 "items":[{"id":"qa_walls"}],"derived":[{"id":"slabs"}],"manual":[{"id":"crane"}]}
                """);
        db.update("UPDATE presets SET draft_version_id = ? WHERE id = ?", draft, preset);

        for (String taken : new String[]{"slabs", "crane"}) {
            for (boolean apply : new boolean[]{false, true}) {
                refused(send(post("/api/v1/presets/" + preset + "/rename-id"),
                        "{\"what\":\"rule\",\"from\":\"qa_walls\",\"to\":\"" + taken + "\",\"apply\":" + apply + "}"), 409, "id_taken");
            }
        }
        verifyNoInteractions(worker);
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
