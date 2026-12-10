package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import tools.jackson.databind.ObjectMapper;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.Connection;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import javax.sql.DataSource;
import org.junit.jupiter.api.BeforeEach;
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
 * QA BUG-004: a request never needs a second pooled connection while it holds one. A query run from inside another
 * query's row mapper (outside a transaction) does: with as many such requests in flight as the pool has connections,
 * each waits for a connection only the others can give back, and the whole API stalls until the pool's timeout.
 * Here every connection but one is taken, so a read that asks for a second one fails after the (short) timeout
 * instead of answering.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ConnectionPoolTest.ORIGIN,
        "boqlet.auth.invitation-secret=connection-pool-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false",
        "spring.datasource.hikari.connection-timeout=3000"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ConnectionPoolTest {
    static final String ORIGIN = "https://booqlet.test";
    private static final String TOKEN = "poolTestShareToken_0123456789abcdefghijklmn";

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
    @Autowired DataSource pool;

    private NativeSignIn signIn;
    private Cookie session;
    private String org;
    private String boq;

    /** An org with a BoQ that has a finished run, shared by a link (written as the API stores them). */
    @BeforeEach
    void aSharedBoq() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        session = signIn.browser("pool-" + tag + "@example.test", "Pool Owner");
        org = id(signIn.as(post("/api/v1/orgs"), session).content("{\"name\":\"Pool Firm\",\"slug\":\"pool-" + tag + "\"}"), 201);
        String project = id(signIn.as(post("/api/v1/orgs/" + org + "/projects"), session).content("{\"name\":\"Pool\"}"), 201);
        var bill = json.readTree(http.perform(signIn.as(post("/api/v1/projects/" + project + "/boqs"), session)
                .content("{\"name\":\"Tender\"}")).andReturn().getResponse().getContentAsString());
        assertThat(Lenient.text(bill.path("id"))).as("the BoQ: %s", bill).isNotEmpty();
        boq = Lenient.text(bill.path("id"));
        UUID user = db.queryForObject("SELECT created_by FROM boqs WHERE id = ?::uuid", UUID.class, boq);
        UUID revision = db.queryForObject("SELECT current_revision_id FROM boqs WHERE id = ?::uuid", UUID.class, boq);
        UUID job = Ids.newId();
        UUID run = Ids.newId();
        db.update("""
                INSERT INTO jobs (id, type, org_id, project_id, created_by, subject_type, subject_id, output_prefix, input, status)
                VALUES (?, 'run', ?::uuid, ?::uuid, ?, 'run', ?, 'x/', '{}', 'succeeded')
                """, job, org, project, user, run);
        db.update("""
                INSERT INTO runs (id, revision_id, org_id, job_id, status, snapshot_versions, input_snapshot, classifications,
                                  result_key, created_by, finished_at, indexed_at)
                VALUES (?, ?, ?::uuid, ?, 'complete', '{"models": []}', '{}', '[]', 'x/result.json', ?, now(), now())
                """, run, revision, org, job, user);
        db.update("UPDATE boq_revisions SET current_run_id = ? WHERE id = ?", run, revision);
        db.update("DELETE FROM share_links WHERE token_hash = ?", hash(TOKEN));
        db.update("""
                INSERT INTO share_links (id, boq_id, mode, run_id, token_hash, options, created_by)
                VALUES (?, ?::uuid, 'pinned', ?, ?, '{"lineDetail": false, "viewer": false, "log": false, "excel": false, "editMarks": true}', ?)
                """, Ids.newId(), boq, run, hash(TOKEN), user);
    }

    @Test
    void shareLinkReadsAnswerWithOneFreeConnection() throws Exception {
        try (var taken = allButFree(1)) {
            assertThat(status(get("/api/v1/public/shares/" + TOKEN))).as("the public share").isEqualTo(200);
            assertThat(status(get("/api/v1/public/shares/" + TOKEN + "/lines"))).as("the public share's lines").isEqualTo(200);
            assertThat(status(signIn.as(get("/api/v1/boqs/" + boq + "/share-links"), session))).as("the BoQ's links").isEqualTo(200);
            assertThat(status(signIn.as(get("/api/v1/orgs/" + org + "/share-links"), session))).as("the org's links").isEqualTo(200);
        }
    }

    /** The org's subscription was read with three more queries inside its row mapper (the same shape). */
    @Test
    void theSubscriptionAnswersWithOneFreeConnection() throws Exception {
        try (var taken = allButFree(1)) {
            assertThat(status(signIn.as(get("/api/v1/orgs/" + org + "/billing"), session))).isEqualTo(200);
        }
    }

    /** The report's case: more parallel readers of one link than free connections; nobody waits for the pool's timeout. */
    @Test
    void parallelReadsOfOneShareLinkAllAnswerWithTwoFreeConnections() throws Exception {
        try (var taken = allButFree(2); var readers = Executors.newFixedThreadPool(8)) {
            for (int round = 0; round < 5; round++) {
                Callable<Integer> read = () -> status(get("/api/v1/public/shares/" + TOKEN));
                List<Future<Integer>> answers = new ArrayList<>();
                long started = System.nanoTime();
                for (int i = 0; i < 8; i++) answers.add(readers.submit(read));
                for (var answer : answers) assertThat(answer.get(20, TimeUnit.SECONDS)).isEqualTo(200);
                assertThat(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started)).as("round %d", round).isLessThan(2500);
            }
        }
    }

    /**
     * QA BUG-112: a refused call is audited ({@code access.denied}) without a second connection, also when the refusal
     * was thrown inside the request's transaction: every one answers, and leaves its row, with one free connection.
     */
    @Test
    void refusedCallsAreAuditedWithOneFreeConnection() throws Exception {
        String missing = UUID.randomUUID().toString();
        try (var taken = allButFree(1)) {
            assertThat(status(signIn.as(get("/api/v1/boqs/" + missing), session))).as("a read").isEqualTo(404);
            assertThat(status(signIn.as(post("/api/v1/projects/" + missing + "/boqs"), session).content("{\"name\":\"x\"}")))
                    .as("a write refused inside its transaction").isEqualTo(404);
            assertThat(status(signIn.as(post("/api/v1/orgs/" + missing + "/projects"), session).content("{\"name\":\"x\"}")))
                    .as("another write").isIn(403, 404);
        }
        UUID user = db.queryForObject("SELECT created_by FROM boqs WHERE id = ?::uuid", UUID.class, boq);
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE action = 'access.denied' AND actor_id = ?",
                Integer.class, user)).as("the refusals' audit rows").isEqualTo(3);
    }

    /** As many refused calls at once as the pool has connections: none waits for a connection another one holds. */
    @Test
    void parallelRefusedCallsAllAnswer() throws Exception {
        int size = pool.unwrap(HikariDataSource.class).getMaximumPoolSize();
        List<Cookie> people = new ArrayList<>();
        for (int i = 0; i < size; i++) {
            people.add(signIn.browser("pool-denied-" + i + "-" + UUID.randomUUID().toString().substring(0, 8) + "@example.test", "Denied " + i));
        }
        try (var callers = Executors.newFixedThreadPool(size)) {
            for (int each = 0; each < 3; each++) {
                int round = each;
                String path = round == 0 ? "/api/v1/projects/" + UUID.randomUUID() + "/boqs"
                        : round == 1 ? "/api/v1/orgs/" + org + "/projects" : "/api/v1/boqs/" + boq;
                List<Future<Integer>> answers = new ArrayList<>();
                long started = System.nanoTime();
                for (Cookie person : people) {
                    var call = round == 2 ? get(path) : post(path).content("{\"name\":\"x\"}");
                    answers.add(callers.submit(() -> status(signIn.as(call, person))));
                }
                for (var answer : answers) assertThat(answer.get(20, TimeUnit.SECONDS)).as(path).isIn(403, 404);
                assertThat(TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started)).as("round %d", round).isLessThan(2500);
            }
        }
    }

    private int status(org.springframework.test.web.servlet.RequestBuilder request) throws Exception {
        return http.perform(request).andReturn().getResponse().getStatus();
    }

    private String id(org.springframework.test.web.servlet.RequestBuilder request, int expected) throws Exception {
        var response = http.perform(request).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return Lenient.text(json.readTree(response.getContentAsString()).path("id"));
    }

    /** Takes connections out of the pool until `free` are left (one is the event listener's for good). */
    private Taken allButFree(int free) throws Exception {
        var hikari = pool.unwrap(HikariDataSource.class);
        var taken = new Taken(new ArrayList<>());
        while (hikari.getMaximumPoolSize() - hikari.getHikariPoolMXBean().getActiveConnections() > free) {
            taken.connections().add(pool.getConnection());
        }
        return taken;
    }

    private record Taken(List<Connection> connections) implements AutoCloseable {
        @Override
        public void close() throws Exception {
            for (var connection : connections) connection.close();
        }
    }

    private static byte[] hash(String token) throws Exception {
        return MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
    }
}
