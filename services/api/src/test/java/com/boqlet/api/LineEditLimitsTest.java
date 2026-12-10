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
import org.junit.jupiter.api.BeforeEach;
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
 * What a line edit and a manual line may hold. QA BUG-031: a unit outside the unit registry (`packages/types`
 * `UNITS`, read from the generated schema) is refused, {@code 400 invalid_unit}. QA BUG-073: a quantity (or a manual
 * line's amount) of 10^12 or more is refused, {@code 400 invalid_quantity}.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + LineEditLimitsTest.ORIGIN,
        "boqlet.auth.invitation-secret=line-edit-limits-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class LineEditLimitsTest {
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

    private String boq;

    @BeforeEach
    void aBoq() throws Exception {
        String org = newOrg("limits");
        String project = Lenient.text(ok(send(post("/api/v1/orgs/" + org + "/projects"), "{\"name\":\"Limits\"}"), 201).path("id"));
        boq = Lenient.text(ok(send(post("/api/v1/projects/" + project + "/boqs"), "{\"name\":\"Tender\"}"), 201).path("id"));
    }

    @Test
    void aUnitOutsideTheRegistryIsRefused() throws Exception {
        for (String unit : new String[]{"pcs", "furlong", "M2", "m²"}) {
            var error = refused(batch("{\"overrides\":[{\"lineKey\":\"wall-1\",\"quantity\":3,\"unit\":\"" + unit + "\",\"reason\":\"Checked\"}]}"),
                    400, "invalid_unit");
            assertThat(error.path("details").path("allowed").toString()).as("the allowed units are named").contains("\"m2\"", "\"nr\"", "\"tn\"");
            refused(send(post("/api/v1/boqs/" + boq + "/overrides"),
                    "{\"lineKey\":\"wall-1\",\"quantity\":3,\"unit\":\"" + unit + "\",\"reason\":\"Checked\"}"), 400, "invalid_unit");
            refused(batch("{\"manualItems\":[{\"item\":{\"id\":\"extra-1\",\"kind\":\"other\",\"description\":\"Extra\",\"unit\":\"" + unit + "\",\"quantity\":1}}]}"),
                    400, "invalid_unit");
        }
        assertThat(db.queryForObject("SELECT (SELECT count(*) FROM line_overrides WHERE boq_id = ?::uuid) + (SELECT count(*) FROM manual_items WHERE boq_id = ?::uuid)",
                Integer.class, boq, boq)).as("nothing stored").isZero();

        // Every unit of the registry is taken, for an edit and for a manual line.
        var registry = json.readTree(getClass().getResourceAsStream("/contract-types/manual-item.schema.json")).path("definitions").path("RegisteredUnit").path("enum");
        assertThat(registry.size()).isGreaterThan(20);
        var edits = new StringBuilder();
        var manual = new StringBuilder();
        for (JsonNode unit : registry) {
            edits.append(edits.isEmpty() ? "" : ",").append("{\"lineKey\":\"line-").append(Lenient.text(unit)).append("\",\"quantity\":3,\"unit\":\"")
                    .append(Lenient.text(unit)).append("\",\"reason\":\"Checked\"}");
            manual.append(manual.isEmpty() ? "" : ",").append("{\"item\":{\"id\":\"manual-").append(Lenient.text(unit))
                    .append("\",\"kind\":\"other\",\"description\":\"Extra\",\"unit\":\"").append(Lenient.text(unit)).append("\",\"quantity\":1}}");
        }
        ok(batch("{\"overrides\":[" + edits + "],\"manualItems\":[" + manual + "]}"), 200);
    }

    /** QA BUG-073: 20 digits were stored, rounded to what a double holds. */
    @Test
    void aQuantityOfATrillionOrMoreIsRefused() throws Exception {
        for (String huge : new String[]{"12345678901234567890", "1e20", "1000000000000", "1000000000000.5"}) {
            var error = refused(batch("{\"overrides\":[{\"lineKey\":\"wall-1\",\"quantity\":" + huge + ",\"reason\":\"Checked\"}]}"), 400, "invalid_quantity");
            assertThat(Lenient.decimalValue(error.path("details").path("below"))).isEqualByComparingTo("1000000000000");
            refused(send(post("/api/v1/boqs/" + boq + "/overrides"), "{\"lineKey\":\"wall-1\",\"quantity\":" + huge + ",\"reason\":\"Checked\"}"),
                    400, "invalid_quantity");
            for (String field : new String[]{"quantity", "amount"}) {
                refused(batch("{\"manualItems\":[{\"item\":{\"id\":\"extra-1\",\"kind\":\"other\",\"description\":\"Extra\",\"unit\":\"m\",\"" + field + "\":" + huge + "}}]}"),
                        400, "invalid_quantity");
            }
        }
        assertThat(db.queryForObject("SELECT (SELECT count(*) FROM line_overrides WHERE boq_id = ?::uuid) + (SELECT count(*) FROM manual_items WHERE boq_id = ?::uuid)",
                Integer.class, boq, boq)).as("nothing stored").isZero();

        // The largest quantity taken is stored as sent.
        ok(batch("""
                {"overrides":[{"lineKey":"wall-1","quantity":999999999999.999,"reason":"Checked"}],
                 "manualItems":[{"item":{"id":"extra-1","kind":"other","description":"Extra","unit":"m","quantity":999999999999.999,"amount":0.5}}]}
                """), 200);
        assertThat(db.queryForObject("SELECT edit->>'quantity' FROM line_overrides WHERE boq_id = ?::uuid", String.class, boq)).isEqualTo("999999999999.999");
    }

    private MockHttpServletResponse batch(String body) throws Exception {
        return send(post("/api/v1/boqs/" + boq + "/overrides/batch"), body);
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
