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
 * QA BUG-045: a number entitlement is at most 2,147,483,647 (the contract's `Entitlements` are 32-bit integers). A larger
 * one is refused ({@code 400 invalid_body}) as an org's override and as a plan's limit, so nothing is stored that the
 * org's entitlements can't be read back with.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + EntitlementRangeTest.ORIGIN,
        "boqlet.auth.invitation-secret=entitlement-range-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class EntitlementRangeTest {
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
    void anEntitlementLargerThanAnIntegerIsRefused() throws Exception {
        String org = newOrg("range");
        db.update("UPDATE users SET platform_role = 'admin' WHERE email = ?", "range-" + tag + "@example.test");

        for (String huge : new String[]{"1000000000000", "2147483648"}) {
            refused(send(put("/api/v1/admin/orgs/" + org + "/entitlement-overrides"),
                    "{\"overrides\":{\"seats\":" + huge + "},\"reason\":\"too many\"}"), 400, "invalid_body");
            refused(send(post("/api/v1/admin/plans"), "{\"id\":\"huge-" + tag + "\",\"name\":\"Huge\",\"public\":false,\"defaultPlan\":false,"
                    + "\"position\":50,\"entitlements\":{\"seats\":" + huge + "},\"reason\":\"too many\"}"), 400, "invalid_body");
        }
        assertThat(db.queryForObject("SELECT overrides::text FROM subscriptions WHERE org_id = ?::uuid", String.class, org)).doesNotContain("seats");
        assertThat(db.queryForObject("SELECT count(*) FROM plans WHERE id = ?", Integer.class, "huge-" + tag)).isZero();
        ok(send(get("/api/v1/orgs/" + org + "/entitlements"), null), 200);

        // The largest value the contract holds is stored and read back.
        ok(send(put("/api/v1/admin/orgs/" + org + "/entitlement-overrides"), "{\"overrides\":{\"seats\":2147483647},\"reason\":\"the most\"}"), 200);
        assertThat(Lenient.asLong(ok(send(get("/api/v1/orgs/" + org + "/entitlements"), null), 200).path("limits").path("seats"))).isEqualTo(2147483647L);
        ok(send(get("/api/v1/admin/plans"), null), 200);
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
