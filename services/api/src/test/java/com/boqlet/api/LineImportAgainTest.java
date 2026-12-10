package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.worker.WorkerClient;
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
 * QA BUG-032: "Import lines" gives each row an id from its content, so importing a file again with two rows
 * changed built 18 ids the BoQ already had, and the batch was refused whole ({@code 409 duplicate_id}). The build
 * step leaves out the rows the BoQ already has and counts them, so the changed rows are added.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + LineImportAgainTest.ORIGIN,
        "boqlet.auth.invitation-secret=line-import-again-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class LineImportAgainTest {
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
    @org.springframework.test.context.bean.override.mockito.MockitoBean WorkerClient worker;

    private NativeSignIn signIn;
    private Cookie session;
    private final String tag = UUID.randomUUID().toString().substring(0, 8);

    @Test
    void aChangedFileAddsItsChangedRowsAndCountsTheRowsAlreadyThere() throws Exception {
        String org = newOrg("lines");
        String project = Lenient.text(ok(send(post("/api/v1/orgs/" + org + "/projects"), "{\"name\":\"Lines\"}"), 201).path("id"));
        String boq = Lenient.text(ok(send(post("/api/v1/projects/" + project + "/boqs"), "{\"name\":\"Tender\"}"), 201).path("id"));
        // The engine's answer: one item per row, its id from the row's text (as `lines-build` does); "tbc" has no quantity.
        when(worker.rpc(eq("lines-build"), anyMap(), any())).thenAnswer(call -> {
            var items = json.createArrayNode();
            int row = 1, open = 0;
            for (Object cells : (java.util.List<?>) call.<java.util.Map<String, ?>>getArgument(1).get("rows")) {
                if (row++ == 1) continue;   // the header
                String text = String.valueOf(((java.util.List<?>) cells).get(0));
                var item = json.createObjectNode().put("id", "import-" + text.replace(' ', '-')).put("kind", "other").put("description", text).put("unit", "m2");
                if (text.startsWith("tbc")) open++; else item.put("quantity", 2);
                items.addObject().put("row", row - 1).putObject("input").set("item", item);
            }
            var built = json.createObjectNode();
            built.set("items", items);
            built.putArray("problems");
            built.putObject("stats").put("lines", items.size()).put("toConfirm", open).put("skipped", 0).put("problems", 0);
            return json.treeToValue(built, call.<Class<?>>getArgument(2));
        });

        var first = build(boq, "one", "two", "tbc three");
        assertThat(first.path("items")).hasSize(3);
        assertThat(Lenient.asInt(first.path("stats").path("existing"), -1)).isZero();
        ok(send(post("/api/v1/boqs/" + boq + "/overrides/batch"), "{\"manualItems\":" + inputs(first) + "}"), 200);

        var changed = build(boq, "one", "two (changed)", "tbc three");
        assertThat(changed.path("items")).as("only the changed row is left to add").hasSize(1);
        assertThat(Lenient.text(changed.path("items").get(0).path("input").path("item").path("description"))).isEqualTo("two (changed)");
        assertThat(Lenient.asInt(changed.path("items").get(0).path("row"))).isEqualTo(3);
        assertThat(Lenient.asInt(changed.path("stats").path("existing"))).isEqualTo(2);
        assertThat(Lenient.asInt(changed.path("stats").path("lines"))).isEqualTo(1);
        assertThat(Lenient.asInt(changed.path("stats").path("toConfirm"))).as("the row without a quantity is already there").isZero();
        ok(send(post("/api/v1/boqs/" + boq + "/overrides/batch"), "{\"manualItems\":" + inputs(changed) + "}"), 200);
        assertThat(db.queryForObject("SELECT count(*) FROM manual_items WHERE boq_id = ?::uuid", Integer.class, boq)).isEqualTo(4);

        var again = build(boq, "one", "two (changed)", "tbc three");
        assertThat(again.path("items")).isEmpty();
        assertThat(Lenient.asInt(again.path("stats").path("existing"))).isEqualTo(3);
    }

    private JsonNode build(String boq, String... rows) throws Exception {
        var body = json.createObjectNode().put("headerRow", 0).put("description", 0);
        var cells = body.putArray("rows");
        cells.addArray().add("Description");
        for (String row : rows) cells.addArray().add(row);
        return ok(send(post("/api/v1/boqs/" + boq + "/line-import/build"), body.toString()), 200);
    }

    private static String inputs(JsonNode built) {
        var out = new java.util.ArrayList<String>();
        built.path("items").forEach(row -> out.add(row.path("input").toString()));
        return "[" + String.join(",", out) + "]";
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
}
