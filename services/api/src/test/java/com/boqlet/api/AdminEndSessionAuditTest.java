package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;

import com.boqlet.api.db.Lenient;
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
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-086 (F19: a platform admin's actions also appear in the org's own audit log): ending a person's session from
 * the console is in the log of each org they belong to, so an owner can see why they were signed out; an account event
 * for a person in no org.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + AdminEndSessionAuditTest.ORIGIN,
        "boqlet.auth.invitation-secret=admin-end-session-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class AdminEndSessionAuditTest {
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

    @Test
    void endingAPersonsSessionFromTheConsoleIsInTheirOrgsLog() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        var signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        String adminEmail = "end-admin-" + tag + "@example.test";
        Cookie admin = signIn.browser(adminEmail, "End Admin");
        db.update("UPDATE users SET platform_role = 'admin' WHERE email = ?", adminEmail);
        String adminId = db.queryForObject("SELECT id::text FROM users WHERE email = ?", String.class, adminEmail);
        String ownerEmail = "end-owner-" + tag + "@example.test";
        Cookie owner = signIn.browser(ownerEmail, "End Owner");
        String ownerId = db.queryForObject("SELECT id::text FROM users WHERE email = ?", String.class, ownerEmail);
        String org = Lenient.text(json.readTree(http.perform(signIn.as(post("/api/v1/orgs"), owner)
                .content("{\"name\":\"End Firm\",\"slug\":\"end-" + tag + "\"}")).andReturn().getResponse().getContentAsString()).path("id"));
        String session = db.queryForObject("SELECT id::text FROM sessions WHERE user_id = ?::uuid AND status = 'active'", String.class, ownerId);
        String rows = """
                SELECT actor_kind || ' ' || actor_id || ' ' || coalesce(org_id::text, 'account') || ' ' || entity_id || ' ' || (data->>'userId')
                FROM audit_events WHERE action = 'admin.session_ended' AND data->>'userId' = ?
                """;

        assertThat(http.perform(signIn.as(delete("/api/v1/admin/users/" + ownerId + "/session"), admin)).andReturn().getResponse().getStatus()).isEqualTo(204);
        assertThat(db.queryForList(rows, String.class, ownerId)).as("once, in the person's org")
                .containsExactly("platform_admin " + adminId + " " + org + " " + session + " " + ownerId);
        owner = signIn.browser(ownerEmail);
        var log = json.readTree(http.perform(signIn.as(get("/api/v1/orgs/" + org + "/audit"), owner).param("action", "admin.session_ended"))
                .andReturn().getResponse().getContentAsString());
        assertThat(log.path("items")).as("the org's audit log: %s", log).hasSize(1);

        // A person in no org: an account event, as before.
        String loneEmail = "end-lone-" + tag + "@example.test";
        signIn.browser(loneEmail, "End Lone");
        String lone = db.queryForObject("SELECT id::text FROM users WHERE email = ?", String.class, loneEmail);
        assertThat(http.perform(signIn.as(delete("/api/v1/admin/users/" + lone + "/session"), admin)).andReturn().getResponse().getStatus()).isEqualTo(204);
        assertThat(db.queryForList(rows, String.class, lone)).hasSize(1).first().asString().contains(" account ");
    }
}
