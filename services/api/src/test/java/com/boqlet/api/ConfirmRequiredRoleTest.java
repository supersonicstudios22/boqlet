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
 * QA BUG-055 (permissions.md "Errors": `required` is the least project role that may): with approval off only the
 * lead confirms a BoQ, so a refused Confirm names the lead, not the approver, who is refused too.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ConfirmRequiredRoleTest.ORIGIN,
        "boqlet.auth.invitation-secret=confirm-required-role-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ConfirmRequiredRoleTest {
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
    void withApprovalOffARefusedConfirmNamesTheLead() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        var signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Cookie lead = signIn.browser("confirm-lead-" + tag + "@example.test", "Confirm Lead");
        String org = Lenient.text(json.readTree(http.perform(signIn.as(post("/api/v1/orgs"), lead)
                .content("{\"name\":\"Confirm Firm\",\"slug\":\"confirm-" + tag + "\"}")).andReturn().getResponse().getContentAsString()).path("id"));
        String project = Lenient.text(json.readTree(http.perform(signIn.as(post("/api/v1/orgs/" + org + "/projects"), lead)
                .content("{\"name\":\"Confirm\"}")).andReturn().getResponse().getContentAsString()).path("id"));
        String boq = Lenient.text(json.readTree(http.perform(signIn.as(post("/api/v1/projects/" + project + "/boqs"), lead)
                .content("{\"name\":\"Tender\"}")).andReturn().getResponse().getContentAsString()).path("id"));
        assertThat(boq).isNotEmpty();
        for (String role : new String[]{"estimator", "viewer", "approver"}) {
            String email = "confirm-" + role + "-" + tag + "@example.test";
            Cookie person = signIn.browser(email, "Confirm " + role);
            // Written as the API stores them (the default plan's one seat is the lead's).
            db.update("INSERT INTO memberships (org_id, user_id, role) SELECT ?::uuid, id, 'member' FROM users WHERE email = ?", org, email);
            db.update("INSERT INTO project_members (org_id, project_id, user_id, role) SELECT ?::uuid, ?::uuid, id, ? FROM users WHERE email = ?",
                    org, project, role, email);
            var refused = http.perform(signIn.as(post("/api/v1/boqs/" + boq + "/confirm"), person).content("{\"notModelledConfirmed\":true}"))
                    .andReturn().getResponse();
            assertThat(refused.getStatus()).as("%s: %s", role, refused.getContentAsString()).isEqualTo(403);
            assertThat(Lenient.text(json.readTree(refused.getContentAsString()).path("details").path("required"))).as(role).isEqualTo("lead");
        }
    }
}
