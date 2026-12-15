package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.readiness.ReadinessChecks;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.Jobs;
import com.boqlet.api.worker.WorkerClient;
import com.boqlet.contract.model.UploadInstructions;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * The public IFC quantity readiness check end to end on PostgreSQL (no engine, no storage): no session, three starts
 * an hour per address, at most two engine jobs at a time at the lowest priority and without an organisation, the
 * report through the token only, and everything deleted an hour after the check ends (and abandoned uploads).
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ReadinessCheckFlowTest.ORIGIN,
        "BOQLET_READINESS_CHECK=true", "BOQLET_READINESS_PER_HOUR=3", "BOQLET_READINESS_MAX_CONCURRENT=2",
        // The schedules stay out of the way: the test dispatches and purges itself; no HTTP job is sent.
        "BOQLET_READINESS_POLL_MS=3600000", "BOQLET_READINESS_PURGE_POLL_MS=3600000", "BOQLET_ENGINE_HTTP_CONCURRENCY=0",
        "boqlet.auth.invitation-secret=readiness-check-flow-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ReadinessCheckFlowTest {
    static final String ORIGIN = "https://booqlet.test";
    private static final String REPORT = """
            {"schemaVersion":"1","scoreRule":"readiness-score/1","engineVersion":"0.1.0",
             "header":{"ifcSchema":"IFC4","sizeBytes":1000},"elements":{"total":2,"byClass":[{"ifcClass":"IfcWall","count":2,
             "withBaseQuantities":1,"baseQuantityShare":0.5}]},"baseQuantities":{"elements":1,"share":0.5},
             "proxies":{"count":0,"share":0.0},"materials":{"checked":2,"missing":0,"share":0.0},"typeNames":{"missing":0,"share":0.0},
             "names":{"distinct":1,"unrecognised":0,"top":[]},"storeys":{"count":1,"list":[{"name":"L1","elevation":0.0,"elements":2}],
             "elementsWithoutStorey":0},"questions":{"total":0,"blocking":0,"byKind":[],"ruleSet":"as-modelled@1","dictionaries":["global-seed"]},
             "openings":{"total":0,"withoutHost":0,"withoutFilling":0,"doorsAndWindows":0,"doorsAndWindowsWithoutOpening":0},
             "trades":[{"trade":"walls","elements":2,"score":88,"band":"good","parts":{"baseQuantities":0.5,"geometry":1.0}}],
             "fixes":[{"code":"base_quantities","severity":"medium","count":1,"share":0.5,"links":["ifc-base-quantities-explained"]}]}
            """;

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
    @Autowired ReadinessChecks checks;
    @Autowired Jobs jobs;
    @MockitoBean WorkerClient worker;
    @MockitoBean ObjectStorage storage;

    @BeforeEach
    void storage() {
        db.update("DELETE FROM native_auth_limits");
        when(storage.available()).thenReturn(true);
        when(storage.upload(anyString(), anyLong())).thenReturn(new ObjectStorage.Upload(null,
                new UploadInstructions(UploadInstructions.MethodEnum.PUT, "https://storage.test/put")));
    }

    private MockHttpServletRequestBuilder from(MockHttpServletRequestBuilder request, String address) {
        return request.header("Origin", ORIGIN).with(r -> {
            r.setRemoteAddr(address);
            return r;
        });
    }

    private JsonNode call(MockHttpServletRequestBuilder request, String address, int expected) throws Exception {
        var response = http.perform(from(request, address)).andReturn().getResponse();
        assertThat(response.getStatus()).as(response.getContentAsString()).isEqualTo(expected);
        return response.getContentAsString().isEmpty() ? null : json.readTree(response.getContentAsString());
    }

    private String start(String address, int expected) throws Exception {
        var body = call(post("/api/v1/public/readiness-checks").contentType(MediaType.APPLICATION_JSON)
                .content("{\"fileName\":\"House.ifc\",\"sizeBytes\":1000}"), address, expected);
        return expected == 201 ? Lenient.text(body.path("id")) : null;
    }

    @Test
    void threeChecksAnHourPerAddressTwoEngineJobsAtATimeAndNothingKept() throws Exception {
        String first = start("10.0.0.1", 201);
        String second = start("10.0.0.1", 201);
        String third = start("10.0.0.1", 201);
        start("10.0.0.1", 429);                                   // the fourth this hour from the same address
        assertThat(start("10.0.0.2", 201)).isNotNull();            // another address may
        assertThat(db.queryForObject("SELECT count(*) FROM readiness_checks WHERE token_hash IN (?, ?)", Integer.class, first, second))
                .as("the handle itself is never stored").isZero();

        for (String token : new String[]{first, second, third}) {
            var done = call(post("/api/v1/public/readiness-checks/" + token + "/complete"), "10.0.0.1", 202);
            assertThat(Lenient.text(done.path("status"))).isIn("queued", "processing");
        }
        var queued = db.queryForList("SELECT org_id, project_id, created_by, priority, metered, max_attempts, input->>'fileName' AS file "
                + "FROM jobs WHERE type = 'readiness'");
        assertThat(queued).as("at most two at a time").hasSize(2);
        for (var job : queued) {
            assertThat(job.get("org_id")).isNull();
            assertThat(job.get("project_id")).isNull();
            assertThat(job.get("created_by")).isNull();
            assertThat(job.get("priority")).isEqualTo(Jobs.READINESS);
            assertThat(job.get("metered")).isEqualTo(false);
            assertThat(job.get("max_attempts")).isEqualTo(2);
            assertThat(job.get("file")).as("the visitor's file name stays with the check").isEqualTo("model.ifc");
        }
        var waiting = call(get("/api/v1/public/readiness-checks/" + third), "10.0.0.1", 200);
        assertThat(Lenient.text(waiting.path("status"))).isEqualTo("queued");
        assertThat(waiting.path("position").asInt()).as("the two checks the engine has").isEqualTo(2);

        // The engine takes the first and reports; the third check then gets the slot.
        UUID dispatcher = UUID.randomUUID();
        var attempt = jobs.claim(dispatcher);
        assertThat(attempt.type()).isEqualTo("readiness");
        jobs.finish(attempt, dispatcher, json.readTree("{\"status\":\"succeeded\",\"output\":{\"report\":" + REPORT + "}}"));
        checks.dispatch();
        assertThat(db.queryForObject("SELECT count(*) FROM jobs WHERE type = 'readiness' AND status IN ('queued','running')", Integer.class))
                .isEqualTo(2);
        String reported = db.queryForObject("SELECT c.token_hash FROM readiness_checks c WHERE c.status = 'succeeded'", String.class);
        String token = reported.equals(sha256(first)) ? first : reported.equals(sha256(second)) ? second : third;
        var report = call(get("/api/v1/public/readiness-checks/" + token), "10.0.0.9", 200);
        assertThat(Lenient.text(report.path("status"))).isEqualTo("succeeded");
        assertThat(report.path("report").path("trades").get(0).path("score").asInt()).isEqualTo(88);
        assertThat(Lenient.text(report.path("report").path("fixes").get(0).path("links").get(0))).isEqualTo("ifc-base-quantities-explained");
        verify(storage, atLeastOnce()).deletePrefix(org.mockito.ArgumentMatchers.startsWith("readiness/"));

        // An hour after it ended the check, its job and its report are gone; an abandoned upload too.
        db.update("UPDATE readiness_checks SET finished_at = now() - interval '61 minutes' WHERE status = 'succeeded'");
        String abandoned = start("10.0.0.3", 201);
        db.update("UPDATE readiness_checks SET created_at = now() - interval '61 minutes' WHERE status = 'awaiting_upload'");
        assertThat(checks.purgeOnce()).as("the reported check, the other address's upload and the abandoned one").isEqualTo(3);
        call(get("/api/v1/public/readiness-checks/" + token), "10.0.0.9", 404);
        call(get("/api/v1/public/readiness-checks/" + abandoned), "10.0.0.9", 404);
        assertThat(db.queryForObject("SELECT count(*) FROM jobs WHERE id = ?", Integer.class, attempt.id())).isZero();
    }

    @Test
    void aReadinessJobIsNobodysThroughTheJobsRoutesAndSendsNoEvent() throws Exception {
        // The other test may leave checks holding the engine's slots (at most two run at a time): start without them.
        db.update("DELETE FROM readiness_checks");
        db.update("DELETE FROM jobs WHERE type = 'readiness'");
        String token = start("10.0.1.1", 201);
        call(post("/api/v1/public/readiness-checks/" + token + "/complete"), "10.0.1.1", 202);
        UUID job = db.queryForObject("""
                SELECT j.id FROM jobs j JOIN readiness_checks c ON c.job_id = j.id WHERE c.token_hash = ?
                """, UUID.class, sha256(token));
        long events = db.queryForObject("SELECT count(*) FROM realtime_events", Long.class);
        db.update("UPDATE jobs SET progress = '{\"stage\":\"read\",\"pct\":10}' WHERE id = ?", job);
        assertThat(db.queryForObject("SELECT count(*) FROM realtime_events", Long.class)).isEqualTo(events);
        // Without a session the jobs routes answer 401; a job without an organisation is no one's.
        call(get("/api/v1/jobs/" + job), "10.0.1.1", 401);
    }

    private static String sha256(String value) throws Exception {
        return java.util.HexFormat.of().formatHex(java.security.MessageDigest.getInstance("SHA-256")
                .digest(value.getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    }
}
