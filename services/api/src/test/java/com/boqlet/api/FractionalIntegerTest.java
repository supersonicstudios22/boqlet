package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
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
 * QA BUG-087: a fraction in an integer field of a request body is refused ({@code 400 invalid_body}), not truncated
 * and stored. A whole number is read as before, also written as {@code 900.0}.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + FractionalIntegerTest.ORIGIN,
        "boqlet.auth.invitation-secret=fractional-integer-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class FractionalIntegerTest {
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
    void aFractionInAnIntegerFieldIsRefused() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        var signIn = new NativeSignIn(http, db, ORIGIN);
        String email = "fraction-admin-" + UUID.randomUUID().toString().substring(0, 8) + "@example.test";
        Cookie admin = signIn.browser(email, "Fraction Admin");
        db.update("UPDATE users SET platform_role = 'admin' WHERE email = ?", email);
        int before = db.queryForObject("SELECT session_idle_minutes FROM platform_settings", Integer.class);

        for (String fraction : new String[]{"720.5", "720.9", "7.205e2", "1e40"}) {
            var refused = http.perform(signIn.as(put("/api/v1/admin/settings"), admin)
                    .content("{\"sessionIdleMinutes\":" + fraction + ",\"reason\":\"a fraction\"}")).andReturn().getResponse();
            assertThat(refused.getStatus()).as("%s: %s", fraction, refused.getContentAsString()).isEqualTo(400);
            assertThat(Lenient.text(json.readTree(refused.getContentAsString()).path("code"))).isEqualTo("invalid_body");
        }
        assertThat(db.queryForObject("SELECT session_idle_minutes FROM platform_settings", Integer.class)).as("nothing stored").isEqualTo(before);

        // A whole number however it is written (an integer for the contract's JSON Schema), and the value put back.
        for (String written : new String[]{"900", "900.0", "9e2", String.valueOf(before)}) {
            var whole = http.perform(signIn.as(put("/api/v1/admin/settings"), admin)
                    .content("{\"sessionIdleMinutes\":" + written + ",\"reason\":\"a whole number\"}")).andReturn().getResponse();
            assertThat(whole.getStatus()).as("%s: %s", written, whole.getContentAsString()).isEqualTo(200);
            assertThat(db.queryForObject("SELECT session_idle_minutes FROM platform_settings", Integer.class))
                    .isEqualTo(written.startsWith("9") ? 900 : before);
        }
        // Another body, another integer: the sheet's width preference.
        var preference = http.perform(signIn.as(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch("/api/v1/me"), admin)
                .content("{\"preferences\":{\"sheetSplit\":50.5}}")).andReturn().getResponse();
        assertThat(preference.getStatus()).as(preference.getContentAsString()).isEqualTo(400);
    }
}
