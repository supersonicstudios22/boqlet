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
 * QA BUG-043: a pass or a trial whose end is already past is refused ({@code 400 invalid_body}) and the subscription
 * stays as it was; it used to be saved as the plan with no end. A future end and `null` (no end) are taken as before.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + PastPlanEndTest.ORIGIN,
        "boqlet.auth.invitation-secret=past-plan-end-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class PastPlanEndTest {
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
    void anEndInThePastIsRefusedAndTheSubscriptionStaysAsItWas() throws Exception {
        String org = newOrg("pass");
        db.update("UPDATE users SET platform_role = 'admin' WHERE email = ?", "pass-" + tag + "@example.test");
        var before = subscription(org);
        String anHourAgo = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).minusHours(1).toString();
        String inAWeek = java.time.OffsetDateTime.now(java.time.ZoneOffset.UTC).plusDays(7).toString();

        var pass = refused(send(put("/api/v1/admin/orgs/" + org + "/subscription"), "{\"planId\":\"professional\",\"endsAt\":\"" + anHourAgo
                + "\",\"fallbackPlanId\":\"free\",\"reason\":\"a pass that is over\"}"), 400, "invalid_body");
        assertThat(Lenient.text(pass.path("details").path("field"))).isEqualTo("endsAt");
        var trial = refused(send(put("/api/v1/admin/orgs/" + org + "/subscription"), "{\"planId\":\"professional\",\"trialEndsAt\":\"" + anHourAgo
                + "\",\"reason\":\"a trial that is over\"}"), 400, "invalid_body");
        assertThat(Lenient.text(trial.path("details").path("field"))).isEqualTo("trialEndsAt");
        assertThat(subscription(org)).as("the plan was not changed either").isEqualTo(before);
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE org_id = ?::uuid AND action LIKE 'org.p%_changed'", Integer.class, org)).isZero();

        ok(send(put("/api/v1/admin/orgs/" + org + "/subscription"), "{\"planId\":\"professional\",\"endsAt\":\"" + inAWeek
                + "\",\"fallbackPlanId\":\"free\",\"reason\":\"a pass\"}"), 200);
        assertThat(subscription(org)).containsEntry("plan_id", "professional").containsEntry("fallback_plan_id", "free");
        assertThat(subscription(org).get("ends_at")).isNotNull();
        ok(send(put("/api/v1/admin/orgs/" + org + "/subscription"), "{\"endsAt\":null,\"reason\":\"no end\"}"), 200);
        assertThat(subscription(org)).containsEntry("plan_id", "professional").containsEntry("ends_at", null).containsEntry("fallback_plan_id", null);
    }

    private java.util.Map<String, Object> subscription(String org) {
        return db.queryForMap("SELECT plan_id, status, ends_at, fallback_plan_id, trial_ends_at FROM subscriptions WHERE org_id = ?::uuid", org);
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
