package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Ids;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * `POST /boqs/{id}/overrides/batch` (F06 §6, F12): what a batch of line edits stores and what it costs.
 * QA BUG-003: an Excel import's proposals carry only the fields changed in the workbook, so they are laid over the
 * line's stored edit; a batch of the sheet's still replaces it (that is how a field is restored).
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + LineEditsBatchTest.ORIGIN,
        "boqlet.auth.invitation-secret=line-edits-batch-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
@Import(QueryCounter.class)
class LineEditsBatchTest {
    static final String ORIGIN = "https://booqlet.test";

    @Container static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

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
    private String boq;
    private UUID importJob;

    /** A BoQ of a new org, and an `import_boq_edits` job of its working version (as an uploaded workbook leaves one). */
    @BeforeEach
    void aBoqWithAnImportJob() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("edits-" + tag + "@example.test", "Edits Lead");
        String org = send(post("/api/v1/orgs"), "{\"name\":\"Edits Firm\",\"slug\":\"edits-" + tag + "\"}", 201).path("id").asText();
        String project = send(post("/api/v1/orgs/" + org + "/projects"), "{\"name\":\"Edits\"}", 201).path("id").asText();
        boq = send(post("/api/v1/projects/" + project + "/boqs"), "{\"name\":\"Tender\"}", 201).path("id").asText();
        importJob = Ids.newId();
        db.update("""
                INSERT INTO jobs (id, type, org_id, project_id, created_by, subject_type, subject_id, output_prefix, input, status)
                SELECT ?, 'import_boq_edits', ?::uuid, ?::uuid, b.created_by, 'revision', b.current_revision_id, 'x/', '{}', 'succeeded'
                FROM boqs b WHERE b.id = ?::uuid
                """, importJob, org, project, boq);
    }

    @Test
    void anImportedDescriptionKeepsTheLinesQuantityEditAndItsReason() throws Exception {
        batch("{\"overrides\":[{\"lineKey\":\"wall-1\",\"quantity\":12.75,\"reason\":\"Excel review 1\"}]}");

        var applied = batch("{\"overrides\":[{\"lineKey\":\"wall-1\",\"description\":\"From the workbook\"}],\"importJobId\":\"" + importJob + "\"}");

        var stored = stored("wall-1");
        assertThat(stored.path("quantity").decimalValue()).isEqualByComparingTo("12.75");
        assertThat(stored.path("reason").asText()).isEqualTo("Excel review 1");
        assertThat(stored.path("description").asText()).isEqualTo("From the workbook");
        assertThat(applied.path("overrides").get(0).path("quantity").decimalValue()).isEqualByComparingTo("12.75");
        // The audit says what the line's edit became: the whole edit, not only the imported field.
        var change = json.readTree(db.queryForObject("""
                SELECT data::text FROM audit_events WHERE action = 'edits.imported' AND entity_id = ?::uuid
                """, String.class, boq)).path("changes").get(0);
        assertThat(change.path("before").path("quantity").decimalValue()).isEqualByComparingTo("12.75");
        assertThat(change.path("after").path("quantity").decimalValue()).isEqualByComparingTo("12.75");
        assertThat(change.path("after").path("description").asText()).isEqualTo("From the workbook");
    }

    @Test
    void anImportedQuantityKeepsTheLineExcludedAndItsOtherEdits() throws Exception {
        batch("""
                {"overrides":[{"lineKey":"slab-1","excluded":true,"reason":"Not in this tender","description":"Ground slab","sortAfter":"wall-1"}]}
                """);

        batch("{\"overrides\":[{\"lineKey\":\"slab-1\",\"quantity\":40,\"reason\":\"Measured on site\"}],\"importJobId\":\"" + importJob + "\"}");

        var stored = stored("slab-1");
        assertThat(stored.path("excluded").asBoolean()).as("still excluded: %s", stored).isTrue();
        assertThat(stored.path("quantity").decimalValue()).isEqualByComparingTo("40");
        assertThat(stored.path("reason").asText()).isEqualTo("Measured on site");
        assertThat(stored.path("description").asText()).isEqualTo("Ground slab");
        assertThat(stored.path("sortAfter").asText()).isEqualTo("wall-1");
    }

    @Test
    void anImportedEditOfAnUneditedLineIsStoredAsSent() throws Exception {
        batch("{\"overrides\":[{\"lineKey\":\"door-1\",\"description\":\"Door, as in the workbook\"}],\"importJobId\":\"" + importJob + "\"}");

        assertThat(stored("door-1")).isEqualTo(json.readTree("{\"lineKey\":\"door-1\",\"description\":\"Door, as in the workbook\"}"));
    }

    /** The sheet sends a line's whole edit: leaving a field out restores it ("Restore", undo). That stays. */
    @Test
    void aBatchWithoutAnImportReplacesTheLinesEdit() throws Exception {
        batch("{\"overrides\":[{\"lineKey\":\"wall-2\",\"quantity\":3,\"reason\":\"Checked\",\"description\":\"Wall, edited\"}]}");

        batch("{\"overrides\":[{\"lineKey\":\"wall-2\",\"description\":\"Wall, edited\"}]}");

        assertThat(stored("wall-2")).isEqualTo(json.readTree("{\"lineKey\":\"wall-2\",\"description\":\"Wall, edited\"}"));
    }

    private JsonNode batch(String body) throws Exception {
        return send(post("/api/v1/boqs/" + boq + "/overrides/batch"), body, 200);
    }

    /** The line's edit as the database holds it. */
    private JsonNode stored(String line) throws Exception {
        return json.readTree(db.queryForObject("SELECT edit::text FROM line_overrides WHERE boq_id = ?::uuid AND line_key = ?",
                String.class, boq, line));
    }

    private JsonNode send(org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder request, String body, int expected) throws Exception {
        var response = http.perform(signIn.as(body == null ? request : request.content(body), session)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return json.readTree(response.getContentAsString());
    }

    @SuppressWarnings("unused")
    private JsonNode read(String path) throws Exception {
        return send(get(path), null, 200);
    }
}
