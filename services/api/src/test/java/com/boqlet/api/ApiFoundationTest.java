package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.audit.AuditWriter.ActorKind;
import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.Idempotency;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.org.Invitations;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpHeaders;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@SpringBootTest(properties = {"spring.threads.virtual.enabled=false", "boqlet.auth.platform-admin-mfa=false",
        "BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ApiFoundationTest.ORIGIN})
@DirtiesContext
@AutoConfigureMockMvc
@Testcontainers
class ApiFoundationTest {
    static final String ORIGIN = "https://booqlet.test";

    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
        properties.add("boqlet.auth.invitation-secret", () -> "local-test-signing-secret-2026-only");
    }

    @Autowired MockMvc http;
    @Autowired ObjectMapper json;
    @Autowired Idempotency idempotency;
    @Autowired AuditWriter audit;
    @Autowired JdbcTemplate database;
    @Autowired Invitations invitations;
    @Autowired EntitlementService entitlements;
    @Autowired jakarta.validation.Validator validator;
    @Autowired com.boqlet.api.worker.Jobs jobs;
    @Autowired org.springframework.transaction.support.TransactionTemplate transactions;

    @Test
    void healthUsesPostgresqlAndPreservesTheRequestId() throws Exception {
        http.perform(get("/actuator/health/readiness").header("X-Request-Id", "readiness-test"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("UP"))
                .andExpect(header().string("X-Request-Id", "readiness-test"));
        http.perform(get("/api/v1/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("unauthenticated"));
    }

    @Test
    void concurrentRequestsRunOnceAndWriteOneAuditEvent() throws Exception {
        UUID user = Ids.newId();
        UUID key = Ids.newId();
        var actions = new AtomicInteger();
        var response = new Idempotency.Result(202, json.createObjectNode().put("value", 42));
        Callable<Idempotency.Result> request = () -> idempotency.execute(user, "test", key, () -> {
            actions.incrementAndGet();
            audit.record(new RequestContext(user, null, null, null), ActorKind.USER, null,
                    "test.started", "test", key, response.body());
            return response;
        });
        try (var pool = Executors.newFixedThreadPool(2)) {
            var first = pool.submit(request);
            var second = pool.submit(request);
            assertThat(first.get(10, TimeUnit.SECONDS)).isEqualTo(response);
            assertThat(second.get(10, TimeUnit.SECONDS)).isEqualTo(response);
        }
        assertThat(actions.get()).isEqualTo(1);
        assertThat(database.queryForObject("SELECT count(*) FROM audit_events WHERE entity_id = ?",
                Integer.class, key)).isEqualTo(1);
        assertThat(user.version()).isEqualTo(7);
    }

    @Test
    void anErrorRollsBackTheAuditAndAllowsARetry() {
        UUID user = Ids.newId();
        UUID key = Ids.newId();
        assertThatThrownBy(() -> idempotency.execute(user, "test", key, () -> {
            audit.record(new RequestContext(user, null, null, null), ActorKind.USER, null,
                    "test.started", "test", key, null);
            throw new IllegalStateException("failed");
        })).isInstanceOf(IllegalStateException.class);
        assertThat(database.queryForObject("SELECT count(*) FROM audit_events WHERE entity_id = ?",
                Integer.class, key)).isZero();
        assertThat(idempotency.execute(user, "test", key, () -> new Idempotency.Result(204, null)).status())
                .isEqualTo(204);
    }

    /**
     * D209 (review E-24b): the session cookie is the only credential. A bearer token, a well-formed JWT or not, signs
     * nobody in: alone it is 401 on reads, writes and opening a session; beside a session's cookie it changes nothing.
     */
    @Test
    void aBearerTokenAloneIsNotSignedIn() throws Exception {
        var person = signIn().browser("bearer-only@example.test");
        String jwt = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJiZWFyZXItb25seSIsInNpZCI6InMiLCJlbWFpbCI6ImJlYXJlci1vbmx5QGV4YW1wbGUudGVzdCJ9.c2ln";
        for (String token : java.util.List.of(jwt, "bearer-only")) {
            String bearer = "Bearer " + token;
            http.perform(get("/api/v1/me").header(HttpHeaders.AUTHORIZATION, bearer))
                    .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("unauthenticated"));
            http.perform(post("/api/v1/sessions").header(HttpHeaders.AUTHORIZATION, bearer).header("Origin", ORIGIN)
                            .contentType(org.springframework.http.MediaType.APPLICATION_JSON).content("{\"deviceLabel\":\"Bearer\"}"))
                    .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("unauthenticated"));
            http.perform(post("/api/v1/orgs").header(HttpHeaders.AUTHORIZATION, bearer).header("Origin", ORIGIN)
                            .contentType(org.springframework.http.MediaType.APPLICATION_JSON).content("{\"name\":\"Bearer\",\"slug\":\"bearer\"}"))
                    .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("unauthenticated"));
            http.perform(get("/api/v1/me").header(HttpHeaders.AUTHORIZATION, bearer).cookie(person)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.user.email").value("bearer-only@example.test"));
        }
    }

    /** BR-54 (F01 §10): one active session per account; signing in elsewhere asks first, and a takeover ends the first. */
    @Test
    void oneSessionPerAccountAndTakeover() throws Exception {
        var first = signIn().browser("pilot@example.test");
        assertThat(first).isNotNull();
        String firstId = Lenient.text(json.readTree(http.perform(get("/api/v1/sessions/current").cookie(first)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).path("id"));
        signIn().signIn("pilot@example.test", false).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("session_active"))
                .andExpect(jsonPath("$.activeSession.id").value(firstId));
        var taken = signIn().signIn("pilot@example.test", true).andExpect(status().isCreated())
                .andExpect(header().string(HttpHeaders.SET_COOKIE,
                        org.hamcrest.Matchers.allOf(org.hamcrest.Matchers.containsString("HttpOnly"),
                                org.hamcrest.Matchers.containsString("SameSite=Lax"))))
                .andReturn().getResponse();
        var second = taken.getCookie("boqlet_session");
        String secondId = Lenient.text(json.readTree(taken.getContentAsString()).path("id"));
        http.perform(get("/api/v1/me").cookie(first))
                .andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("session_replaced"));
        http.perform(get("/api/v1/me").cookie(second)).andExpect(status().isOk())
                .andExpect(jsonPath("$.user.email").value("pilot@example.test"))
                .andExpect(jsonPath("$.session.id").value(secondId));
    }

    @Test
    void organisationRolesAndInviteSeatReservation() throws Exception {
        var owner = session("owner");
        var created = http.perform(auth(post("/api/v1/orgs"), owner).content("""
                {"name":"Pilot Studio","slug":"pilot-studio","settings":{"publicLinksAllowed":false}}
                """)).andExpect(status().isCreated()).andExpect(jsonPath("$.planId").value("free"))
                .andReturn().getResponse().getContentAsString();
        String org = "/api/v1/orgs/" + Lenient.text(json.readTree(created).path("id"));
        // Two seats, as a platform admin's override (Free has one, P57): the owner and one invitation.
        database.update("UPDATE subscriptions SET overrides = '{\"seats\":2}' WHERE org_id = ?::uuid", Lenient.text(json.readTree(created).path("id")));
        http.perform(auth(patch(org), owner).content("{\"settings\":{\"defaultCurrency\":\"GBP\"}}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.settings.publicLinksAllowed").value(false))
                .andExpect(jsonPath("$.settings.defaultCurrency").value("GBP"));
        http.perform(auth(get(org + "/setup"), owner)).andExpect(status().isNoContent());

        var invite = http.perform(auth(post(org + "/invitations"), owner).content("""
                {"email":"guest@example.test","role":"library_editor"}
                """)).andExpect(status().isCreated()).andExpect(jsonPath("$.token").doesNotExist())
                .andReturn().getResponse().getContentAsString();
        UUID inviteId = UUID.fromString(Lenient.text(json.readTree(invite).path("id")));
        UUID nonce = database.queryForObject("SELECT delivery_nonce FROM org_invitations WHERE id = ?", UUID.class, inviteId);
        String oldToken = invitations.deliveryToken(inviteId, nonce);
        http.perform(get("/api/v1/invitations/" + oldToken)).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("pending"));
        // QA BUG-132: the same as an answer either way, without a session (the app's invitation page asks this).
        String preview = http.perform(get("/api/v1/invitations/" + oldToken)).andReturn().getResponse().getContentAsString();
        http.perform(get("/api/v1/invitations/" + oldToken + "/state")).andExpect(status().isOk())
                .andExpect(content().json("{\"found\":true,\"invitation\":" + preview + "}", true));
        http.perform(auth(post(org + "/invitations"), owner).content("""
                {"email":"other@example.test","role":"member"}
                """)).andExpect(status().isPaymentRequired()).andExpect(jsonPath("$.details.limit").value("seats"));
        http.perform(auth(post(org + "/invitations/" + inviteId + "/resend"), owner))
                .andExpect(status().isOk());
        http.perform(get("/api/v1/invitations/" + oldToken)).andExpect(status().isNotFound());
        // A token that is no invitation (replaced by the resend, never issued, not even a token's shape): one answer,
        // `found: false` alone, where the other route says 404 and nothing more.
        for (String none : List.of(oldToken, "A".repeat(43), "not-a-token")) {
            http.perform(get("/api/v1/invitations/" + none)).andExpect(status().isNotFound());
            http.perform(get("/api/v1/invitations/" + none + "/state")).andExpect(status().isOk())
                    .andExpect(content().json("{\"found\":false}", true));
        }
        nonce = database.queryForObject("SELECT delivery_nonce FROM org_invitations WHERE id = ?", UUID.class, inviteId);
        String accept = "/api/v1/invitations/" + invitations.deliveryToken(inviteId, nonce) + "/accept";
        var guest = session("guest");
        http.perform(auth(get(org), guest)).andExpect(status().isNotFound());
        http.perform(auth(post(accept), owner)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("email_mismatch"));
        http.perform(auth(post(accept), guest)).andExpect(status().isOk())
                .andExpect(jsonPath("$.role").value("library_editor"));
        http.perform(auth(patch(org), guest).content("{\"name\":\"Forbidden rename\"}"))
                .andExpect(status().isForbidden());
        http.perform(auth(put(org + "/setup"), guest).content("{\"status\":\"done\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.completedAt").exists());
        http.perform(auth(get(org + "/audit?limit=1&action=org.setup_done"), owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].action").value("org.setup_done"));

        UUID ownerId = database.queryForObject("SELECT id FROM users WHERE email = 'owner@example.test'", UUID.class);
        UUID guestId = database.queryForObject("SELECT id FROM users WHERE email = 'guest@example.test'", UUID.class);
        UUID orgId = UUID.fromString(Lenient.text(json.readTree(created).path("id")));
        var projectResponse = http.perform(auth(post(org + "/projects"), owner)
                .content("{\"name\":\"Architecture\",\"locale\":\"nl-NL\"}")).andExpect(status().isCreated())
                .andExpect(jsonPath("$.currency").value("GBP")).andExpect(jsonPath("$.projectDictionaryId").exists())
                .andExpect(jsonPath("$.defaults.ruleSetVersionId").exists())
                // review D-06: the global seed, then the seed of the project's language
                .andExpect(jsonPath("$.defaults.dictionaryVersionIds.length()").value(2))
                .andExpect(jsonPath("$.defaults.dictionaryVersionIds[0]").value(systemVersion("global-seed")))
                .andExpect(jsonPath("$.defaults.dictionaryVersionIds[1]").value(systemVersion("seed-nl")))
                .andExpect(jsonPath("$.permissions.editModels").value(true)).andReturn().getResponse().getContentAsString();
        UUID projectId = UUID.fromString(Lenient.text(json.readTree(projectResponse).path("id")));
        String project = "/api/v1/projects/" + projectId;
        http.perform(auth(get(org + "/projects?q=arch"), owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].id").value(projectId.toString()));
        http.perform(auth(get(project), guest)).andExpect(status().isNotFound());
        http.perform(auth(post(project + "/members"), owner)
                .content("{\"userId\":\"" + guestId + "\",\"role\":\"viewer\"}"))
                .andExpect(status().isCreated());
        http.perform(auth(get(project), guest)).andExpect(status().isOk())
                .andExpect(jsonPath("$.permissions.editModels").value(false));
        http.perform(auth(delete(project + "/members/" + ownerId), owner))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("last_lead"));
        http.perform(auth(post(org + "/projects"), owner).content("{\"name\":\"Over limit\"}"))
                .andExpect(status().isPaymentRequired()).andExpect(jsonPath("$.details.limit").value("activeProjects"));
        assertThat(database.queryForObject("SELECT count(*) FROM limit_events WHERE org_id = ?", Integer.class, orgId))
                .isEqualTo(2);

        UUID job = Ids.newId();
        entitlements.recordUsage(orgId, projectId, job, "parse", OffsetDateTime.now(java.time.ZoneOffset.UTC), 90_000, 512L, 5L, "succeeded");
        entitlements.recordUsage(orgId, projectId, job, "parse", OffsetDateTime.now(java.time.ZoneOffset.UTC), 90_000, 512L, 5L, "succeeded");
        http.perform(auth(get(org + "/entitlements"), guest)).andExpect(status().isOk())
                .andExpect(jsonPath("$.usage.activeProjects").value(1))
                .andExpect(jsonPath("$.usage.processingMinutesThisMonth").value(1.5));
        http.perform(auth(get(org + "/usage"), guest)).andExpect(status().isForbidden());
        http.perform(auth(get(org + "/usage"), owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.byProject[0].projectName").value("Architecture"))
                .andExpect(jsonPath("$.byKind.parse").value(1.5));
        http.perform(auth(post(project + "/archive"), owner)).andExpect(status().isOk());
        http.perform(auth(patch(project), owner).content("{\"name\":\"Archived\"}"))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("project_archived"));
        http.perform(auth(post(project + "/unarchive"), owner)).andExpect(status().isOk());
        http.perform(auth(delete(org + "/members/" + guestId), guest)).andExpect(status().isNoContent());
        http.perform(auth(get(project), guest)).andExpect(status().isNotFound());
        assertThat(database.queryForObject("SELECT count(*) FROM project_members WHERE user_id = ?", Integer.class, guestId))
                .isZero();

        http.perform(auth(delete(org + "/members/" + ownerId), owner)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("last_owner"));
        http.perform(auth(delete(org), owner).content("{\"confirmName\":\"Pilot Studio\"}"))
                .andExpect(status().isAccepted());
        http.perform(auth(get(org), guest)).andExpect(status().isNotFound());
    }

    @Test
    void platformAdminSeesAccountMetadataAndCannotAccessTenantContent() throws Exception {
        var owner = session("owner");
        var orgResponse = http.perform(auth(post("/api/v1/orgs"), owner)
                .content("{\"name\":\"Admin Test Firm\",\"slug\":\"admin-test-firm\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse();
        String org = Lenient.text(json.readTree(orgResponse.getContentAsString()).path("id"));
        String path = "/api/v1/orgs/" + org;
        String project = Lenient.text(json.readTree(http.perform(auth(post(path + "/projects"), owner)
                .content("{\"name\":\"Private project title sentinel\"}")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).path("id"));
        http.perform(auth(post(path + "/projects"), owner).content("{\"name\":\"Over limit\"}"))
                .andExpect(status().isPaymentRequired());
        http.perform(get("/api/v1/admin/overview")).andExpect(status().isUnauthorized());
        http.perform(auth(get("/api/v1/admin/orgs"), owner)).andExpect(status().isNotFound());
        http.perform(auth(patch("/api/v1/admin/orgs/" + org), owner).content("{}"))
                .andExpect(status().isNotFound());
        // TF-011: Spring routes on the decoded path, so the gate must hold for encoded spellings of /admin/ too.
        for (String spelling : java.util.List.of("/api/v1/%61dmin/orgs", "/api/v1/adm%69n/overview", "/api/v1/%61dmin/orgs/" + org)) {
            http.perform(auth(get(java.net.URI.create(spelling)), owner)).andExpect(status().isNotFound());
        }
        http.perform(auth(patch(java.net.URI.create("/api/v1/%61dmin/orgs/" + org)), owner)
                .content("{\"status\":\"suspended\",\"reason\":\"probe\"}")).andExpect(status().isNotFound());
        http.perform(get(java.net.URI.create("/api/v1/%61dmin/overview"))).andExpect(status().isUnauthorized());

        var platform = session("platform");
        database.update("UPDATE users SET platform_role = 'admin' WHERE email = 'platform@example.test'");
        String admin = "/api/v1/admin";
        var details = http.perform(auth(get(admin + "/orgs/" + org), platform)).andExpect(status().isOk())
                .andExpect(jsonPath("$.activeProjects.used").value(1)).andExpect(jsonPath("$.limitEvents[0].limit").value("activeProjects"))
                .andReturn().getResponse().getContentAsString();
        assertThat(details).doesNotContain("Private project title sentinel");
        http.perform(auth(get("/api/v1/projects/" + project), platform)).andExpect(status().isNotFound());
        http.perform(auth(get(admin + "/orgs").param("signal", "hit_limit").param("q", "Admin Test"), platform))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items[0].id").value(org));
        http.perform(auth(get(admin + "/overview"), platform)).andExpect(status().isOk());
        http.perform(auth(get(admin + "/funnel"), platform)).andExpect(status().isOk());
        http.perform(auth(get(admin + "/health"), platform)).andExpect(status().isOk());
        http.perform(auth(get(admin + "/users"), platform)).andExpect(status().isOk());
        http.perform(auth(get(admin + "/orgs.csv"), platform)).andExpect(status().isOk());
        http.perform(auth(put(admin + "/orgs/" + org + "/subscription"), platform)
                .content("{\"planId\":\"team\",\"reason\":\"Pilot upgrade\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.planId").value("team"));
        http.perform(auth(get(path + "/entitlements"), owner)).andExpect(status().isOk())
                .andExpect(jsonPath("$.planId").value("team"));
        http.perform(auth(put(admin + "/orgs/" + org + "/entitlement-overrides"), platform)
                .content("{\"overrides\":{\"activeProjects\":75},\"reason\":\"Pilot capacity\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.activeProjects.max").value(75));
        http.perform(auth(post(admin + "/orgs/" + org + "/notes"), platform).content("{\"text\":\"Pilot note\"}"))
                .andExpect(status().isCreated());
        http.perform(auth(get(admin + "/orgs/" + org + "/notes"), platform)).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].text").value("Pilot note"));
        assertThat(database.queryForObject("""
                SELECT count(*) FROM audit_events WHERE org_id = ? AND actor_kind = 'platform_admin' AND action = 'org.plan_changed'
                """, Long.class, UUID.fromString(org))).isEqualTo(1L);
        // P54 Q59 (TF-156): every platform-admin read is audited, outside the org's own log.
        assertThat(database.queryForList("""
                SELECT DISTINCT action FROM audit_events WHERE actor_kind = 'platform_admin' AND org_id IS NULL
                """, String.class)).contains("admin.org_viewed", "admin.orgs_listed", "admin.overview_viewed", "admin.funnel_viewed",
                "admin.health_viewed", "admin.users_listed", "admin.orgs_exported", "admin.notes_viewed");
    }

    /** TF-174: strings, arrays and bodies are bounded, so one member can't make responses (or the heap) huge. */
    @Test
    void requestStringsArraysAndBodiesAreBounded() throws Exception {
        var limits = session("limits");
        http.perform(auth(patch("/api/v1/me"), limits).content("{\"name\":\"" + "n".repeat(121) + "\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("invalid_body"));
        http.perform(auth(patch("/api/v1/me"), limits).content("{\"name\":\"" + "n".repeat(120) + "\"}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.name").value("n".repeat(120)));
        http.perform(auth(post("/api/v1/orgs"), limits)
                .content("{\"name\":\"" + "o".repeat(201) + "\",\"slug\":\"limits-firm\"}"))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("invalid_body"));
        String org = Lenient.text(json.readTree(http.perform(auth(post("/api/v1/orgs"), limits)
                .content("{\"name\":\"Limits firm\",\"slug\":\"limits-firm\"}")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).path("id"));
        String project = Lenient.text(json.readTree(http.perform(auth(post("/api/v1/orgs/" + org + "/projects"), limits)
                .content("{\"name\":\"Limits\"}")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).path("id"));
        String decisions = "/api/v1/projects/" + project + "/decisions?dryRun=true";
        var many = new StringBuilder("{\"decisions\":[");
        for (int i = 0; i <= 10_000; i++) {
            many.append(i == 0 ? "" : ",").append("{\"questionId\":\"unmatched:IfcWall:q").append(i)
                    .append("\",\"kind\":\"unmatched\",\"answer\":\"skip\"}");
        }
        http.perform(auth(post(decisions), limits).content(many.append("]}").toString()))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("invalid_body"));
        String one = "{\"decisions\":[{\"questionId\":\"unmatched:IfcWall:q\",\"kind\":\"unmatched\",\"answer\":%s%s}]}";
        http.perform(auth(post(decisions), limits).content(one.formatted("\"skip\"", ",\"note\":\"" + "x".repeat(4001) + "\"")))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("invalid_body"));
        http.perform(auth(post(decisions), limits).content(one.formatted("\"" + "x".repeat(4001) + "\"", "")))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("invalid_body"));
        http.perform(auth(post(decisions), limits).content(one.formatted("\"skip\"", ",\"note\":\"fine\"")))
                .andExpect(status().isOk());

        // A JSON body over 1 MiB is refused before it is parsed; the document operations allow 32 MiB.
        http.perform(auth(patch("/api/v1/me"), limits).content("{\"name\":\"" + "n".repeat(1 << 20) + "\"}"))
                .andExpect(status().isPayloadTooLarge()).andExpect(jsonPath("$.code").value("too_large"));
        assertThat(database.queryForObject("SELECT name FROM users WHERE email = 'limits@example.test'", String.class))
                .isEqualTo("n".repeat(120));
        var padded = new StringBuilder("{\"decisions\":[");
        for (int i = 0; i < 400; i++) {
            padded.append(i == 0 ? "" : ",").append("{\"questionId\":\"unmatched:IfcWall:p").append(i)
                    .append("\",\"kind\":\"unmatched\",\"answer\":\"skip\",\"note\":\"").append("x".repeat(3000)).append("\"}");
        }
        assertThat(padded.length()).isGreaterThan(1 << 20);
        http.perform(auth(post(decisions), limits).content(padded.append("]}").toString()))
                .andExpect(status().isOk());

        // Optional (JsonNullable) fields are validated through their value too.
        var edit = new com.boqlet.contract.model.LineOverrideInput("line").sortAfter("previous line");
        assertThat(validator.validate(edit)).isEmpty();
        assertThat(validator.validate(edit.sortAfter("k".repeat(4001)))).hasSize(1);
    }

    /** TF-036 (BR-62): every parse, run and preview that ends has a usage event, a cancelled one too, with its earlier attempts' time. */
    @Test
    void aJobCancelledWhileQueuedIsMeteredWithItsEarlierAttempts() throws Exception {
        var owner = session("metering-owner");
        String org = Lenient.text(json.readTree(http.perform(auth(post("/api/v1/orgs"), owner)
                .content("{\"name\":\"Metering firm\",\"slug\":\"metering-firm\"}")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).path("id"));
        String project = Lenient.text(json.readTree(http.perform(auth(post("/api/v1/orgs/" + org + "/projects"), owner)
                .content("{\"name\":\"Metered\"}")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).path("id"));
        UUID actor = database.queryForObject("SELECT id FROM users WHERE email = 'metering-owner@example.test'", UUID.class);
        UUID job = transactions.execute(status -> {
            UUID id = jobs.enqueue("parse", UUID.fromString(org), UUID.fromString(project), actor, "modelVersion", Ids.newId(),
                    "orgs/" + org + "/test/", java.util.Map.of(), 5);
            // An attempt failed after 5 s and the job waits for its retry (no worker in this test claims it).
            database.update("UPDATE jobs SET available_at = now() + interval '1 hour', attempts = 1, processing_ms = 5000 WHERE id = ?", id);
            return id;
        });
        jobs.cancel(job, actor);
        assertThat(database.queryForMap("SELECT outcome, duration_ms FROM usage_events WHERE job_id = ?", job))
                .containsEntry("outcome", "cancelled").containsEntry("duration_ms", 5000L);
    }

    /** P54 (Q62, TF-036): an unmetered job (the sample project's) writes a usage event with zero minutes: shown, not billed. */
    @Test
    void anUnmeteredJobWritesAZeroMinuteUsageEvent() throws Exception {
        var owner = session("sample-owner");
        String org = Lenient.text(json.readTree(http.perform(auth(post("/api/v1/orgs"), owner)
                .content("{\"name\":\"Sample firm\",\"slug\":\"sample-usage-firm\"}")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).path("id"));
        String project = Lenient.text(json.readTree(http.perform(auth(post("/api/v1/orgs/" + org + "/projects"), owner)
                .content("{\"name\":\"Unmetered\"}")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).path("id"));
        UUID actor = database.queryForObject("SELECT id FROM users WHERE email = 'sample-owner@example.test'", UUID.class);
        UUID job = transactions.execute(status -> {
            UUID id = jobs.enqueue("run", UUID.fromString(org), UUID.fromString(project), actor, "run", Ids.newId(),
                    "orgs/" + org + "/test/", java.util.Map.of(), 0, false);
            database.update("UPDATE jobs SET available_at = now() + interval '1 hour', attempts = 1, processing_ms = 5000 WHERE id = ?", id);
            return id;
        });
        jobs.cancel(job, actor);
        assertThat(database.queryForMap("SELECT kind, outcome, duration_ms FROM usage_events WHERE job_id = ?", job))
                .containsEntry("kind", "run").containsEntry("outcome", "cancelled").containsEntry("duration_ms", 0L);
        var usage = json.readTree(http.perform(auth(get("/api/v1/orgs/" + org + "/usage"), owner))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(Lenient.asDouble(usage.path("processingMinutes"))).isZero();
        assertThat(Lenient.text(usage.path("byProject").get(0).path("projectId"))).isEqualTo(project);
        assertThat(Lenient.asDouble(usage.path("byProject").get(0).path("minutes"))).isZero();
    }

    /**
     * Gap G-048 (review C-43, D-18): an org on a hidden plan (a custom deal) finds it among its billing page's plans, with
     * the terms of the version it is on; another org doesn't see it, and choosing it is still refused (404, as for any
     * plan customers don't see).
     */
    @Test
    void anOrgOnAHiddenPlanSeesItsOwnPlanAndNobodyElseDoes() throws Exception {
        var owner = session("custom-deal-owner");
        String org = Lenient.text(json.readTree(http.perform(auth(post("/api/v1/orgs"), owner)
                .content("{\"name\":\"Custom deal firm\",\"slug\":\"custom-deal-firm\"}")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).path("id"));
        var other = session("public-plans-owner");
        String otherOrg = Lenient.text(json.readTree(http.perform(auth(post("/api/v1/orgs"), other)
                .content("{\"name\":\"Public plans firm\",\"slug\":\"public-plans-firm\"}")).andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString()).path("id"));
        database.update("""
                INSERT INTO plans (id, name, description, public, default_plan, position, entitlements)
                VALUES ('custom-deal', 'Custom deal', 'Agreed terms', false, false, 500, '{"seats": 7, "viewerSeatsFree": true}')
                """);
        database.update("UPDATE subscriptions SET plan_id = 'custom-deal' WHERE org_id = ?::uuid", org);
        // D-18: newer terms the org was never moved to; its card keeps the version it is on.
        database.update("UPDATE plans SET version = 2, entitlements = '{\"seats\": 9}' WHERE id = 'custom-deal'");

        var billing = json.readTree(http.perform(auth(get("/api/v1/orgs/" + org + "/billing"), owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.planId").value("custom-deal"))
                .andExpect(jsonPath("$.planVersion").value(1)).andReturn().getResponse().getContentAsString());
        var own = java.util.stream.StreamSupport.stream(billing.path("plans").spliterator(), false)
                .filter(plan -> Lenient.text(plan.path("id")).equals("custom-deal")).toList();
        assertThat(own).hasSize(1);
        assertThat(Lenient.text(own.getFirst().path("name"))).isEqualTo("Custom deal");
        assertThat(Lenient.asInt(own.getFirst().path("entitlements").path("seats"))).isEqualTo(7);
        assertThat(Lenient.asBoolean(own.getFirst().path("entitlements").path("viewerSeatsFree"))).isTrue();
        assertThat(billing.path("plans").size()).isGreaterThan(1);

        var others = json.readTree(http.perform(auth(get("/api/v1/orgs/" + otherOrg + "/billing"), other))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(others.path("plans").findValuesAsString("id")).isNotEmpty().doesNotContain("custom-deal");
        http.perform(get("/api/v1/plans")).andExpect(status().isOk())
                .andExpect(jsonPath("$[?(@.id == 'custom-deal')]").isEmpty());
        http.perform(auth(post("/api/v1/orgs/" + otherOrg + "/billing/checkout"), other)
                        .content("{\"planId\":\"custom-deal\",\"returnUrl\":\"" + ORIGIN + "/back\"}"))
                .andExpect(status().isNotFound());
        http.perform(auth(post("/api/v1/orgs/" + org + "/billing/checkout"), owner)
                        .content("{\"planId\":\"custom-deal\",\"returnUrl\":\"" + ORIGIN + "/back\"}"))
                .andExpect(status().isNotFound());
    }

    private String systemVersion(String slug) {
        return database.queryForObject("""
                SELECT latest_published_version_id::text FROM presets WHERE layer = 'system' AND kind = 'dictionary' AND slug = ?
                """, String.class, slug);
    }

    private NativeSignIn signIn() {
        return new NativeSignIn(http, database, ORIGIN);
    }

    /** A browser signed in as `person@example.test` (the account is made on first use). */
    private Cookie session(String person) throws Exception {
        return signIn().browser(person + "@example.test");
    }

    private MockHttpServletRequestBuilder auth(MockHttpServletRequestBuilder request, Cookie cookie) {
        return signIn().as(request, cookie);
    }
}
