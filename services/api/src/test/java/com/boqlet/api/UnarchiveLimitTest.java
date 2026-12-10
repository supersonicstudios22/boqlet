package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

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
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-044: unarchiving a company preset needs room in the plan's `libraryOrgPresets` (per kind), as creating one
 * does: {@code 402 limit_reached} when the org's active presets of the kind already fill it. A project's preset is not
 * counted, nor a preset of another kind.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + UnarchiveLimitTest.ORIGIN,
        "boqlet.auth.invitation-secret=unarchive-limit-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class UnarchiveLimitTest {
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
    private final String tag = UUID.randomUUID().toString().substring(0, 8);

    @Test
    void unarchivingACompanyPresetNeedsRoomInThePlan() throws Exception {
        String org = newOrg("unarchive");
        db.update("UPDATE subscriptions SET plan_id = 'free' WHERE org_id = ?::uuid", org);
        assertThat(db.queryForObject("SELECT entitlements->>'libraryOrgPresets' FROM plans WHERE id = 'free'", String.class)).isEqualTo("1");
        UUID old = preset(org, "rule_set", "old", true);
        UUID current = preset(org, "rule_set", "current", false);
        preset(org, "dictionary", "names", false);

        var error = refused(send(post("/api/v1/presets/" + old + "/unarchive"), null), 402, "limit_reached");
        assertThat(Lenient.text(error.path("details").path("limit"))).isEqualTo("libraryOrgPresets");
        assertThat(Lenient.asInt(error.path("details").path("current"))).isEqualTo(1);
        assertThat(Lenient.asInt(error.path("details").path("max"))).isEqualTo(1);
        assertThat(db.queryForObject("SELECT archived FROM presets WHERE id = ?", Boolean.class, old)).isTrue();

        // With the place free again it comes back; unarchiving it a second time changes and counts nothing.
        db.update("UPDATE presets SET archived = true WHERE id = ?", current);
        assertThat(Lenient.asBoolean(ok(send(post("/api/v1/presets/" + old + "/unarchive"), null), 200).path("archived"))).isFalse();
        ok(send(post("/api/v1/presets/" + old + "/unarchive"), null), 200);
    }

    private UUID preset(String org, String kind, String slug, boolean archived) {
        UUID id = UUID.randomUUID(), draft = UUID.randomUUID();
        db.update("INSERT INTO presets (id, org_id, layer, kind, slug, name, archived) VALUES (?, ?::uuid, 'org', ?, ?, ?, ?)", id, org, kind, slug, slug, archived);
        db.update("INSERT INTO preset_versions (id, preset_id, status, doc) VALUES (?, ?, 'draft', CAST(? AS jsonb))", draft, id,
                "{\"schemaVersion\":\"1.0\",\"id\":\"" + slug + "\",\"name\":\"" + slug + "\",\"version\":\"0.1.0\"}");
        db.update("UPDATE presets SET draft_version_id = ? WHERE id = ?", draft, id);
        return id;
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
