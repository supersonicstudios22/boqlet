package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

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
 * QA BUG-017: an org's number format with one mark for decimals and thousands ("," and ",") is refused
 * ({@code 400 invalid_body}, field {@code settings.numberFormat}) when the org is made and when it is changed; two
 * different marks are stored as before.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + NumberFormatMarksTest.ORIGIN,
        "boqlet.auth.invitation-secret=number-format-marks-test-signing-secret-2026"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class NumberFormatMarksTest {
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
    void theDecimalMarkAndTheThousandsSeparatorMustDiffer() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        var signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Cookie owner = signIn.browser("marks-owner-" + tag + "@example.test", "Marks Owner");

        var refusedAtCreation = http.perform(signIn.as(post("/api/v1/orgs"), owner).content("{\"name\":\"Same Marks\",\"slug\":\"same-" + tag
                + "\",\"settings\":{\"numberFormat\":{\"decimal\":\".\",\"thousands\":\".\"}}}")).andReturn().getResponse();
        assertThat(refusedAtCreation.getStatus()).as(refusedAtCreation.getContentAsString()).isEqualTo(400);

        var created = http.perform(signIn.as(post("/api/v1/orgs"), owner)
                .content("{\"name\":\"Marks Firm\",\"slug\":\"marks-" + tag + "\"}")).andReturn().getResponse();
        assertThat(created.getStatus()).as(created.getContentAsString()).isEqualTo(201);
        String org = Lenient.text(json.readTree(created.getContentAsString()).path("id"));
        String before = db.queryForObject("SELECT settings->>'numberFormat' FROM orgs WHERE id = ?", String.class, UUID.fromString(org));

        var refused = http.perform(signIn.as(patch("/api/v1/orgs/" + org), owner)
                .content("{\"settings\":{\"numberFormat\":{\"decimal\":\",\",\"thousands\":\",\"}}}")).andReturn().getResponse();
        assertThat(refused.getStatus()).as(refused.getContentAsString()).isEqualTo(400);
        var error = json.readTree(refused.getContentAsString());
        assertThat(Lenient.text(error.path("code"))).isEqualTo("invalid_body");
        assertThat(Lenient.text(error.path("details").path("field"))).isEqualTo("settings.numberFormat");
        assertThat(db.queryForObject("SELECT settings->>'numberFormat' FROM orgs WHERE id = ?", String.class, UUID.fromString(org)))
                .as("nothing stored").isEqualTo(before);

        var different = http.perform(signIn.as(patch("/api/v1/orgs/" + org), owner)
                .content("{\"settings\":{\"numberFormat\":{\"decimal\":\",\",\"thousands\":\".\"}}}")).andReturn().getResponse();
        assertThat(different.getStatus()).as(different.getContentAsString()).isEqualTo(200);
        assertThat(Lenient.text(json.readTree(different.getContentAsString()).path("settings").path("numberFormat").path("thousands"))).isEqualTo(".");
    }
}
