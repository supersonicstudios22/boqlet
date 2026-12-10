package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Ids;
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
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.postgresql.PostgreSQLContainer;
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
    @Autowired javax.sql.DataSource pool;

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
        String org = Lenient.text(send(post("/api/v1/orgs"), "{\"name\":\"Edits Firm\",\"slug\":\"edits-" + tag + "\"}", 201).path("id"));
        String project = Lenient.text(send(post("/api/v1/orgs/" + org + "/projects"), "{\"name\":\"Edits\"}", 201).path("id"));
        boq = Lenient.text(send(post("/api/v1/projects/" + project + "/boqs"), "{\"name\":\"Tender\"}", 201).path("id"));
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
        assertThat(Lenient.decimalValue(stored.path("quantity"))).isEqualByComparingTo("12.75");
        assertThat(Lenient.text(stored.path("reason"))).isEqualTo("Excel review 1");
        assertThat(Lenient.text(stored.path("description"))).isEqualTo("From the workbook");
        assertThat(Lenient.decimalValue(applied.path("overrides").get(0).path("quantity"))).isEqualByComparingTo("12.75");
        // The audit says what the line's edit became: the whole edit, not only the imported field.
        var change = json.readTree(db.queryForObject("""
                SELECT data::text FROM audit_events WHERE action = 'edits.imported' AND entity_id = ?::uuid
                """, String.class, boq)).path("changes").get(0);
        assertThat(Lenient.decimalValue(change.path("before").path("quantity"))).isEqualByComparingTo("12.75");
        assertThat(Lenient.decimalValue(change.path("after").path("quantity"))).isEqualByComparingTo("12.75");
        assertThat(Lenient.text(change.path("after").path("description"))).isEqualTo("From the workbook");
    }

    @Test
    void anImportedQuantityKeepsTheLineExcludedAndItsOtherEdits() throws Exception {
        batch("""
                {"overrides":[{"lineKey":"slab-1","excluded":true,"reason":"Not in this tender","description":"Ground slab","sortAfter":"wall-1"}]}
                """);

        batch("{\"overrides\":[{\"lineKey\":\"slab-1\",\"quantity\":40,\"reason\":\"Measured on site\"}],\"importJobId\":\"" + importJob + "\"}");

        var stored = stored("slab-1");
        assertThat(Lenient.asBoolean(stored.path("excluded"))).as("still excluded: %s", stored).isTrue();
        assertThat(Lenient.decimalValue(stored.path("quantity"))).isEqualByComparingTo("40");
        assertThat(Lenient.text(stored.path("reason"))).isEqualTo("Measured on site");
        assertThat(Lenient.text(stored.path("description"))).isEqualTo("Ground slab");
        assertThat(Lenient.text(stored.path("sortAfter"))).isEqualTo("wall-1");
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

    /**
     * QA BUG-076: an edit keeps the line's description from the run it was made on, so the question about an edit
     * whose line is gone names the line as the sheet did, not by its key. A later save on a run without the line
     * keeps the description the edit already had.
     */
    @Test
    void anEditKeepsTheLinesDescriptionFromTheRunItWasMadeOn() throws Exception {
        UUID run = Ids.newId(), job = Ids.newId();
        db.update("""
                INSERT INTO jobs (id, type, org_id, project_id, created_by, subject_type, subject_id, output_prefix, input, status)
                SELECT ?, 'run', j.org_id, j.project_id, j.created_by, 'run', ?, 'x/', '{}', 'succeeded' FROM jobs j WHERE j.id = ?
                """, job, run, importJob);
        db.update("""
                INSERT INTO runs (id, revision_id, org_id, job_id, status, snapshot_versions, input_snapshot, result_key, stats, models,
                                  classifications, created_by, finished_at, indexed_at)
                SELECT ?, b.current_revision_id, j.org_id, j.id, 'complete', '{}', '{}', 'runs/result.json.gz', '{}', '[]', '[]', j.created_by, now(), now()
                FROM boqs b, jobs j WHERE b.id = ?::uuid AND j.id = ?
                """, run, boq, job);
        db.update("UPDATE boq_revisions r SET current_run_id = ? FROM boqs b WHERE b.id = ?::uuid AND r.id = b.current_revision_id", run, boq);
        db.update("""
                INSERT INTO run_lines (run_id, sort_index, line_key, line)
                VALUES (?, 0, 'walls | Brick | m2', '{"key":"walls | Brick | m2","description":"Wall, Brick, 240 mm","quantity":10,"unit":"m2"}')
                """, run);

        batch("{\"overrides\":[{\"lineKey\":\"walls | Brick | m2\",\"quantity\":12,\"reason\":\"Site\"},{\"lineKey\":\"not | in | the run\",\"excluded\":true,\"reason\":\"Out\"}]}");
        assertThat(Lenient.text(stored("walls | Brick | m2").path("descriptionAtEdit"))).isEqualTo("Wall, Brick, 240 mm");
        assertThat(stored("not | in | the run").has("descriptionAtEdit")).as("a key no run had has no description to keep").isFalse();
        assertThat(read("/api/v1/boqs/" + boq + "/overrides").findValuesAsString("descriptionAtEdit")).containsExactly("Wall, Brick, 240 mm");

        // The line is gone from the next run: saving the edit again keeps how the line was named.
        db.update("DELETE FROM run_lines WHERE run_id = ?", run);
        batch("{\"overrides\":[{\"lineKey\":\"walls | Brick | m2\",\"quantity\":13,\"reason\":\"Site\"}]}");
        assertThat(Lenient.text(stored("walls | Brick | m2").path("descriptionAtEdit"))).isEqualTo("Wall, Brick, 240 mm");
    }

    /**
     * QA BUG-001 (a): the batch re-read every manual line of the BoQ once per line it added (and every edit once per
     * line it edited), ran a duplicate check and a quantity read per line, and stored the lines one statement each,
     * all inside the transaction. A batch now costs the same statements whatever its size.
     */
    @Test
    void aBatchCostsTheSameStatementsWhateverItsSize() throws Exception {
        int few = statements(manualLines("a", 5));
        int many = statements(manualLines("b", 400));
        assertThat(many).as("statements for 400 manual lines (5 took %d)", few).isEqualTo(few).isLessThan(60);

        int fewEdits = statements(quantityEdits("p", 5));
        int manyEdits = statements(quantityEdits("q", 400));
        assertThat(manyEdits).as("statements for 400 line edits (5 took %d)", fewEdits).isEqualTo(fewEdits).isLessThan(60);
    }

    @Test
    void aBatchAnswersWithWhatItStoredInTheOrderSent() throws Exception {
        var applied = batch("""
                {"overrides":[{"lineKey":"z-9","description":"Last by key, sent first"},{"lineKey":"a-1","quantity":2,"reason":"Checked"}],
                 "manualItems":[{"item":{"id":"m-2","kind":"other","description":"Second by id, sent first","unit":"m","quantity":1}},
                                {"item":{"id":"m-1","kind":"other","description":"Hoarding","unit":"m","quantity":2.5}}]}
                """);

        assertThat(applied.path("overrides").findValuesAsString("lineKey")).containsExactly("z-9", "a-1");
        assertThat(Lenient.text(applied.path("overrides").get(1).path("reason"))).isEqualTo("Checked");
        assertThat(Lenient.text(applied.path("overrides").get(0).path("id"))).isNotEmpty();
        assertThat(Lenient.text(applied.path("manualItems").get(0).path("item").path("id"))).isEqualTo("m-2");
        assertThat(Lenient.decimalValue(applied.path("manualItems").get(1).path("item").path("quantity"))).isEqualByComparingTo("2.5");
        assertThat(Lenient.text(applied.path("manualItems").get(1).path("createdBy").path("name"))).isEqualTo("Edits Lead");
        assertThat(db.queryForObject("SELECT count(*) FROM manual_items WHERE boq_id = ?::uuid", Integer.class, boq)).isEqualTo(2);
    }

    @Test
    void aManualLineWhoseIdIsTakenRefusesTheWholeBatch() throws Exception {
        batch(manualLines("taken", 1));

        var refused = http.perform(signIn.as(post("/api/v1/boqs/" + boq + "/overrides/batch"), session).content("""
                {"manualItems":[{"item":{"id":"new-1","kind":"other","description":"New","unit":"m"}},
                                {"item":{"id":"taken-0","kind":"other","description":"Again","unit":"m"}}]}
                """)).andReturn().getResponse();

        assertThat(refused.getStatus()).as(refused.getContentAsString()).isEqualTo(409);
        assertThat(Lenient.text(json.readTree(refused.getContentAsString()).path("code"))).isEqualTo("duplicate_id");
        assertThat(db.queryForObject("SELECT count(*) FROM manual_items WHERE boq_id = ?::uuid", Integer.class, boq)).isEqualTo(1);
    }

    /**
     * QA BUG-001 (b): `boq_event()` took one platform-wide lock and kept it to the end of the caller's transaction,
     * so one org's long transaction held up every org's audited write, job progress and sign-in. The lock is now
     * taken when the transaction commits (D314): an open transaction that has emitted an event holds nobody up.
     */
    @Test
    void anOpenTransactionThatEmittedAnEventDoesNotHoldUpAnothersEvent() throws Exception {
        UUID slow = UUID.randomUUID();
        UUID quick = UUID.randomUUID();
        try (var long1 = pool.getConnection(); var other = pool.getConnection()) {
            long1.setAutoCommit(false);
            emit(long1, slow, "test.first");
            try (var limit = other.createStatement()) {
                limit.execute("SET lock_timeout = '3s'");
            }
            emit(other, quick, "test.second");      // autocommit: published at once; it waited for the lock before
            assertThat(seqs(quick)).as("the other org's event is published while the first transaction is open").hasSize(1);
            assertThat(seqs(slow)).as("an uncommitted event is not published").isEmpty();
            emit(long1, slow, "test.third");
            long1.commit();
            try (var reset = other.createStatement()) {
                reset.execute("RESET lock_timeout");
            }
        }
        // The stream resumes from the highest sequence it has sent: events are numbered in the order they commit.
        assertThat(seqs(slow)).hasSize(2).isSorted().allMatch(seq -> seq > seqs(quick).getFirst());
        assertThat(db.queryForList("SELECT event_type FROM realtime_events WHERE org_id = ? ORDER BY seq", String.class, slow))
                .containsExactly("test.first", "test.third");
    }

    private static void emit(java.sql.Connection connection, UUID org, String name) throws Exception {
        try (var call = connection.prepareStatement("SELECT boq_event(?, NULL, NULL, NULL, ?, '{}'::jsonb)")) {
            call.setObject(1, org);
            call.setString(2, name);
            call.execute();
        }
    }

    private java.util.List<Long> seqs(UUID org) {
        return db.queryForList("SELECT seq FROM realtime_events WHERE org_id = ? ORDER BY seq", Long.class, org);
    }

    private int statements(String body) {
        return QueryCounter.count(() -> {
            try {
                return batch(body);
            } catch (Exception failure) {
                throw new IllegalStateException(failure);
            }
        }).statements();
    }

    private static String manualLines(String prefix, int count) {
        var items = new StringBuilder();
        for (int i = 0; i < count; i++) {
            items.append(i == 0 ? "" : ",").append("{\"item\":{\"id\":\"").append(prefix).append('-').append(i)
                    .append("\",\"kind\":\"other\",\"description\":\"Line ").append(i).append("\",\"unit\":\"m2\",\"quantity\":").append(i + 0.5).append("}}");
        }
        return "{\"manualItems\":[" + items + "]}";
    }

    private static String quantityEdits(String prefix, int count) {
        var edits = new StringBuilder();
        for (int i = 0; i < count; i++) {
            edits.append(i == 0 ? "" : ",").append("{\"lineKey\":\"").append(prefix).append('-').append(i)
                    .append("\",\"quantity\":").append(i + 1).append(",\"reason\":\"Checked\"}");
        }
        return "{\"overrides\":[" + edits + "]}";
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
