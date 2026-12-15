package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.mail.EmailUnsubscribes;
import com.boqlet.api.mail.Onboarding;
import jakarta.servlet.http.Cookie;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * F13 onboarding emails against the database: an org someone creates is enrolled, the job queues one email per due
 * step through the outbox (once, however often it runs), the one-click unsubscribe works without a session or the
 * app's Origin and stops the series, and an org a platform admin creates is not enrolled.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + OnboardingEmailsTest.ORIGIN,
        "boqlet.auth.invitation-secret=onboarding-emails-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false",
        "BOQLET_ONBOARDING_EMAILS=true", "BOQLET_ONBOARDING_POLL_MS=3600000"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class OnboardingEmailsTest {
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
    @Autowired Onboarding onboarding;
    @Autowired EmailUnsubscribes unsubscribes;

    private final String tag = UUID.randomUUID().toString().substring(0, 8);

    @Test
    void aSelfMadeOrgGetsTheSeriesAndOneClickStopsIt() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        var signIn = new NativeSignIn(http, db, ORIGIN);
        String email = "onboarding-" + tag + "@example.test";
        Cookie session = signIn.browser(email, "Ana Kovač");
        UUID org = UUID.fromString(Lenient.text(ok(http.perform(signIn.as(post("/api/v1/orgs"), session)
                .content("{\"name\":\"Studio Nord\",\"slug\":\"onboarding-" + tag + "\"}")).andReturn().getResponse(), 201).path("id")));
        UUID user = db.queryForObject("SELECT id FROM users WHERE email = ?", UUID.class, email);
        assertThat(db.queryForObject("SELECT user_id FROM onboarding_orgs WHERE org_id = ?", UUID.class, org)).isEqualTo(user);

        onboarding.run();
        onboarding.run();
        assertThat(steps(org)).containsExactly(0);
        assertThat(db.queryForObject("""
                SELECT count(*) FROM email_outbox WHERE org_id = ? AND kind = 'onboarding' AND recipient = ? AND payload->>'step' = '0'
                """, Integer.class, org, email)).isEqualTo(1);

        // A day later: day 1's email, once.
        later(org, 24);
        onboarding.run();
        onboarding.run();
        assertThat(steps(org)).containsExactly(0, 1);

        var preferences = ok(http.perform(signIn.as(get("/api/v1/me/notification-preferences"), session)).andReturn().getResponse(), 200);
        assertThat(preferences.path("email").path("onboarding").asBoolean()).isTrue();

        // The mail client's one-click POST: no session, no Origin, a form body.
        String token = unsubscribes.token(user, "onboarding");
        for (int click = 0; click < 2; click++) {
            var answer = ok(http.perform(post("/api/v1/public/email-unsubscribe/" + token)
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED).content("List-Unsubscribe=One-Click")).andReturn().getResponse(), 200);
            assertThat(Lenient.text(answer.path("category"))).isEqualTo("onboarding");
        }
        preferences = ok(http.perform(signIn.as(get("/api/v1/me/notification-preferences"), session)).andReturn().getResponse(), 200);
        assertThat(preferences.path("email").path("onboarding").asBoolean()).isFalse();
        assertThat(preferences.path("email").path("jobs").asBoolean()).as("other categories stay on").isTrue();

        // Day 3: nothing more, and the series is over.
        later(org, 48);
        onboarding.run();
        assertThat(steps(org)).containsExactly(0, 1);
        assertThat(db.queryForObject("SELECT finished_at IS NOT NULL FROM onboarding_orgs WHERE org_id = ?", Boolean.class, org)).isTrue();

        // A token that isn't one is a 404, not a sign-in prompt.
        assertThat(http.perform(post("/api/v1/public/email-unsubscribe/" + token.substring(0, token.length() - 2) + "xx"))
                .andReturn().getResponse().getStatus()).isEqualTo(404);
    }

    @Test
    void anOrgAPlatformAdminCreatesIsNotEnrolled() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        var signIn = new NativeSignIn(http, db, ORIGIN);
        String email = "operator-" + tag + "@example.test";
        Cookie session = signIn.browser(email, "Operator");
        db.update("UPDATE users SET platform_role = 'admin' WHERE email = ?", email);
        UUID org = UUID.fromString(Lenient.text(ok(http.perform(signIn.as(post("/api/v1/orgs"), session)
                .content("{\"name\":\"For a customer\",\"slug\":\"operator-" + tag + "\"}")).andReturn().getResponse(), 201).path("id")));
        assertThat(db.queryForObject("SELECT count(*) FROM onboarding_orgs WHERE org_id = ?", Integer.class, org)).isZero();
    }

    /** Moves the org's start and its sent emails `hours` into the past, as if that much time had gone by. */
    private void later(UUID org, int hours) {
        db.update("UPDATE onboarding_orgs SET started_at = started_at - ? * interval '1 hour' WHERE org_id = ?", hours, org);
        db.update("UPDATE onboarding_emails SET sent_at = sent_at - ? * interval '1 hour' WHERE org_id = ?", hours, org);
    }

    private java.util.List<Integer> steps(UUID org) {
        return db.queryForList("SELECT step FROM onboarding_emails WHERE org_id = ? ORDER BY step", Integer.class, org);
    }

    private JsonNode ok(MockHttpServletResponse response, int expected) throws Exception {
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }
}
