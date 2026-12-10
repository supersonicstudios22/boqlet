package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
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
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * The org setting `projectCreation: leads_and_admins` (review C-32): owners, admins and people who lead a project of
 * the org create projects. QA BUG-006: the sample project (training, open to everyone, outside the project limit)
 * makes its creator its lead, and that lead counted, so anyone lifted the restriction by making a sample first.
 * (The whole path, with the sample made through the API, is `tests/scenarios/projects.test.ts`.)
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ProjectCreationTest.ORIGIN,
        "boqlet.auth.invitation-secret=project-creation-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ProjectCreationTest {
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
    private String org;
    private Cookie owner;
    private Cookie member;
    private UUID memberId;

    /** A restricted org on Team (room for projects) with one member who leads nothing. */
    @BeforeEach
    void aRestrictedOrg() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        owner = signIn.browser("owner-" + tag + "@example.test", "Owner");
        org = Lenient.text(json.readTree(send(owner, post("/api/v1/orgs"), "{\"name\":\"Creation Firm\",\"slug\":\"creation-" + tag + "\"}", 201)).path("id"));
        db.update("UPDATE subscriptions SET plan_id = 'team' WHERE org_id = ?::uuid", org);
        member = signIn.browser("member-" + tag + "@example.test", "Member");
        memberId = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, "member-" + tag + "@example.test");
        db.update("INSERT INTO memberships (org_id, user_id, role) VALUES (?::uuid, ?, 'member')", org, memberId);
        send(owner, patch("/api/v1/orgs/" + org), "{\"settings\":{\"projectCreation\":\"leads_and_admins\"}}", 200);
    }

    @Test
    void leadingTheirOwnSampleDoesNotLetAMemberCreateProjects() throws Exception {
        lead(project("Training"), true);

        var refused = create(member, "Stray");

        assertThat(refused.getStatus()).as(refused.getContentAsString()).isEqualTo(403);
        JsonNode error = json.readTree(refused.getContentAsString());
        assertThat(Lenient.text(error.path("code"))).isEqualTo("forbidden");
        assertThat(Lenient.text(error.path("details").path("setting"))).isEqualTo("projectCreation");
    }

    @Test
    void leadingAProjectOfTheOrgDoes() throws Exception {
        assertThat(create(member, "Stray").getStatus()).isEqualTo(403);
        lead(project("Real"), false);

        assertThat(create(member, "By a lead").getStatus()).isEqualTo(201);
    }

    /** The member as the lead of `project`, which is the org's sample or not (a sample's creator is its lead). */
    private void lead(String project, boolean sample) {
        db.update("UPDATE projects SET sample = ? WHERE id = ?::uuid", sample, project);
        db.update("INSERT INTO project_members (org_id, project_id, user_id, role) VALUES (?::uuid, ?::uuid, ?, 'lead')", org, project, memberId);
    }

    private String project(String name) throws Exception {
        return Lenient.text(json.readTree(send(owner, post("/api/v1/orgs/" + org + "/projects"), "{\"name\":\"" + name + "\"}", 201)).path("id"));
    }

    private MockHttpServletResponse create(Cookie who, String name) throws Exception {
        return http.perform(signIn.as(post("/api/v1/orgs/" + org + "/projects"), who).content("{\"name\":\"" + name + "\"}")).andReturn().getResponse();
    }

    private String send(Cookie who, org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request, String body, int expected) throws Exception {
        var response = http.perform(signIn.as(request, who).content(body)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return response.getContentAsString();
    }
}
