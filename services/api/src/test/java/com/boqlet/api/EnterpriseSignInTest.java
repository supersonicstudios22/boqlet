package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.identity.sso.DomainVerifier;
import com.boqlet.api.identity.sso.StubIdentityProvider;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Review D-51's acceptance: "an org signs in through a test IdP; SCIM deprovisioning removes membership". An owner
 * claims and verifies a domain (DNS stubbed), connects the in-process test identity provider; a person of the domain
 * signs in with the authorization code flow (PKCE, state, nonce, the browser binding), is made and added to the org with
 * the default role, and gets the native session (P22 holds: a second sign-in asks to take over). Then SCIM provisions,
 * groups people into teams and deprovisions: the membership goes, the session ends, the account and its audit stay,
 * and SSO doesn't add them back.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=https://booqlet.test", "BOQLET_SSO_ALLOW_LOCAL_HTTP=true",
        "boqlet.auth.invitation-secret=enterprise-sign-in-test-signing-secret-2026"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class EnterpriseSignInTest {
    private static final String ORIGIN = "https://booqlet.test";
    private static final String SECRET = "the client secret the provider issued";
    private static final Map<String, String> DNS = new ConcurrentHashMap<>();
    private static final StubIdentityProvider IDP;

    static {
        try {
            IDP = new StubIdentityProvider("boqlet-enterprise", SECRET);
        } catch (Exception failed) {
            throw new ExceptionInInitializerError(failed);
        }
    }

    @Container static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    @DynamicPropertySource
    static void datasource(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", POSTGRES::getUsername);
        properties.add("spring.datasource.password", POSTGRES::getPassword);
    }

    /** DNS as the test publishes it: `_boqlet-verification.<domain>` → the TXT value. */
    @TestConfiguration
    static class StubDns {
        @Bean
        @Primary
        DomainVerifier stubDns() {
            return (name, value) -> value.equals(DNS.get(name));
        }
    }

    @AfterAll
    static void stopProvider() {
        IDP.close();
    }

    @Autowired JdbcTemplate db;
    @Autowired MockMvc http;
    @Autowired ObjectMapper json;

    @Test
    void anOrgSignsInThroughItsIdentityProviderAndScimDeprovisions() throws Exception {
        Cookie owner = owner("owner@corp.test");
        String org = Lenient.text(read(send(post("/api/v1/orgs"), owner, Map.of("name", "Corp", "slug", "corp")).andExpect(status().isCreated()))
                .path("id"));
        db.update("UPDATE subscriptions SET plan_id = 'team' WHERE org_id = ?::uuid", org);
        String base = "/api/v1/orgs/" + org;

        // ── the domain and the connection ──
        send(get(base + "/sso"), owner, null).andExpect(status().isNoContent());
        var connection = new LinkedHashMap<String, Object>(Map.of("issuer", IDP.issuer(), "clientId", IDP.clientId,
                "clientSecret", SECRET, "defaultRole", "member", "enabled", true));
        send(put(base + "/sso"), owner, connection).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("sso_needs_domain"));
        JsonNode domain = read(send(post(base + "/domains"), owner, Map.of("domain", "Corp.Test")).andExpect(status().isCreated())
                .andExpect(jsonPath("$.domain").value("corp.test")).andExpect(jsonPath("$.verified").value(false))
                .andExpect(jsonPath("$.txtName").value("_boqlet-verification.corp.test")));
        send(post(base + "/domains/corp.test/verify"), owner, null).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("domain_not_verified"));
        DNS.put(Lenient.text(domain.path("txtName")), Lenient.text(domain.path("txtValue")));
        send(post(base + "/domains/corp.test/verify"), owner, null).andExpect(status().isOk()).andExpect(jsonPath("$.verified").value(true));
        send(put(base + "/sso"), owner, Map.of("issuer", "https://127.0.0.1:1/nowhere", "clientId", "x", "clientSecret", "y",
                "defaultRole", "member")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("sso_discovery_failed"));
        send(put(base + "/sso"), owner, connection).andExpect(status().isOk()).andExpect(jsonPath("$.hasClientSecret").value(true))
                .andExpect(jsonPath("$.clientSecret").doesNotExist()).andExpect(jsonPath("$.enabled").value(true))
                .andExpect(jsonPath("$.redirectUri").value("https://booqlet.test/sso/callback"));
        // The secret is stored sealed and never written to the audit.
        assertThat(db.queryForObject("SELECT client_secret FROM org_sso_connections WHERE org_id = ?::uuid", String.class, org))
                .startsWith("v1.").doesNotContain(SECRET);
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE data::text LIKE ?", Long.class, "%" + SECRET + "%")).isZero();
        // Saving again without the secret keeps it.
        connection.remove("clientSecret");
        send(put(base + "/sso"), owner, connection).andExpect(status().isOk()).andExpect(jsonPath("$.hasClientSecret").value(true));

        // ── email-first: another domain signs in with a password ──
        send(post("/api/v1/auth/sso/start"), null, Map.of("email", "someone@elsewhere.test")).andExpect(status().isOk())
                .andExpect(jsonPath("$.sso").value(false));

        // ── SSO sign-in, just-in-time provisioning ──
        var ana = startAndAuthorize("ana@corp.test", "subject-ana", "/corp");
        // Without the browser that started it, the answer is refused (login CSRF) and the state stays usable.
        callback(ana, null, false).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("sso_failed"));
        callback(ana, new Cookie("boqlet_sso", "another-browser"), false).andExpect(status().isBadRequest());
        var signedIn = callback(ana, ana.browser(), false).andExpect(status().isCreated())
                .andExpect(jsonPath("$.returnTo").value("/corp")).andExpect(jsonPath("$.session.status").value("active"))
                .andReturn().getResponse();
        Cookie anaSession = signedIn.getCookie("boqlet_session");
        assertThat(anaSession).isNotNull();
        assertThat(anaSession.isHttpOnly()).isTrue();
        http.perform(get("/api/v1/me").cookie(anaSession)).andExpect(status().isOk()).andExpect(jsonPath("$.user.email").value("ana@corp.test"))
                .andExpect(jsonPath("$.user.name").value("Test Person"));
        String anaId = db.queryForObject("SELECT id::text FROM users WHERE email = 'ana@corp.test'", String.class);
        assertThat(db.queryForObject("SELECT role FROM memberships WHERE org_id = ?::uuid AND user_id = ?::uuid", String.class, org, anaId))
                .isEqualTo("member");
        assertThat(db.queryForObject("SELECT data->>'via' FROM audit_events WHERE action = 'member.joined' AND entity_id = ?::uuid",
                String.class, anaId)).isEqualTo("sso");
        // The state is used up.
        callback(ana, ana.browser(), false).andExpect(status().isBadRequest());

        // P22: a second sign-in asks to take over; the same state takes over without the code.
        var again = startAndAuthorize("ana@corp.test", "subject-ana", "/");
        callback(again, again.browser(), false).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("session_active"))
                .andExpect(jsonPath("$.activeSession.id").isString());
        // QA BUG-117: asked for as an answer (`askTakeover`) the question is a 200; the state is still good for the takeover.
        var asking = new LinkedHashMap<String, Object>(Map.of("state", again.state(), "deviceLabel", "Test browser", "askTakeover", true));
        withBrowser(post("/api/v1/auth/sso/callback").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(asking)), again.browser()).andExpect(status().isOk())
                .andExpect(jsonPath("$.activeSession.id").isString()).andExpect(jsonPath("$.code").doesNotExist())
                .andExpect(jsonPath("$.session").doesNotExist());
        http.perform(get("/api/v1/me").cookie(anaSession)).andExpect(status().isOk());
        Cookie anaSecond = withBrowser(callbackRequest(again.state(), null, true), again.browser()).andExpect(status().isCreated())
                .andReturn().getResponse().getCookie("boqlet_session");
        http.perform(get("/api/v1/me").cookie(anaSession)).andExpect(status().isUnauthorized());
        http.perform(get("/api/v1/me").cookie(anaSecond)).andExpect(status().isOk());
        assertThat(IDP.tokenCalls.get()).isEqualTo(2);

        // A wrong nonce, an address outside the verified domains: refused and audited (reason only).
        var forged = startAndAuthorize("ana@corp.test", "subject-ana", "/", builder -> builder.claim("nonce", "forged"));
        callback(forged, forged.browser(), false).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details.reason").value("id_token_invalid"));
        var outsider = startAndAuthorize("ana@corp.test", "subject-mallory", "/", builder -> builder.claim("email", "mallory@elsewhere.test"));
        callback(outsider, outsider.browser(), false).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.details.reason").value("domain_not_covered"));
        assertThat(db.queryForList("SELECT data->>'reason' FROM audit_events WHERE action = 'auth.sso_sign_in_failed' ORDER BY created_at",
                String.class)).containsExactly("id_token_invalid", "domain_not_covered");

        // Requiring SSO refuses password sign-in for the domain.
        connection.put("enforced", true);
        send(put(base + "/sso"), owner, connection).andExpect(status().isOk()).andExpect(jsonPath("$.enforced").value(true));
        send(post("/api/v1/auth/sign-in"), null, Map.of("email", "ana@corp.test", "password", "whatever it is, it is refused",
                "deviceLabel", "Test")).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("sso_required"));
        connection.put("enforced", false);
        send(put(base + "/sso"), owner, connection).andExpect(status().isOk());

        // ── SCIM ──
        String token = Lenient.text(read(send(post(base + "/scim/token"), owner, null).andExpect(status().isCreated())
                .andExpect(jsonPath("$.baseUrl").value("https://booqlet.test/api/v1/scim/v2"))).path("token"));
        assertThat(token).startsWith("scim_");
        send(get(base + "/scim/token"), owner, null).andExpect(status().isOk()).andExpect(jsonPath("$.token").doesNotExist());
        http.perform(get("/api/v1/scim/v2/Users")).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("unauthenticated")).andExpect(jsonPath("$.status").value("401"))
                .andExpect(jsonPath("$.schemas[0]").value("urn:ietf:params:scim:api:messages:2.0:Error"));
        http.perform(scim(get("/api/v1/scim/v2/Users"), "scim_not-a-real-token", null)).andExpect(status().isUnauthorized());

        scimCall(get("/api/v1/scim/v2/Users").param("filter", "userName eq \"ANA@corp.test\""),
                token, null).andExpect(status().isOk()).andExpect(jsonPath("$.totalResults").value(1))
                .andExpect(jsonPath("$.Resources[0].id").value(anaId)).andExpect(jsonPath("$.Resources[0].active").value(true));
        scimCall(get("/api/v1/scim/v2/Users?filter=title%20co%20%22x%22"), token, null).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.scimType").value("invalidFilter"));

        String benId = Lenient.text(read(scimCall(post("/api/v1/scim/v2/Users"), token, Map.of("schemas", java.util.List.of("urn:ietf:params:scim:schemas:core:2.0:User"),
                "userName", "ben@corp.test", "externalId", "entra-ben", "active", true,
                "name", Map.of("givenName", "Ben", "familyName", "Bauer"))).andExpect(status().isCreated())
                .andExpect(jsonPath("$.displayName").value("Ben Bauer")).andExpect(jsonPath("$.active").value(true))).path("id"));
        assertThat(db.queryForObject("SELECT role FROM memberships WHERE org_id = ?::uuid AND user_id = ?::uuid", String.class, org, benId))
                .isEqualTo("member");
        scimCall(post("/api/v1/scim/v2/Users"), token, Map.of("userName", "ben@corp.test")).andExpect(status().isConflict())
                .andExpect(jsonPath("$.scimType").value("uniqueness"));
        scimCall(post("/api/v1/scim/v2/Users"), token, Map.of("userName", "eve@elsewhere.test")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.scimType").value("invalidValue"));

        // Groups are teams; a group's members change the team only.
        String team = Lenient.text(read(scimCall(post("/api/v1/scim/v2/Groups"), token, Map.of("displayName", "Estimators",
                "members", java.util.List.of(Map.of("value", anaId), Map.of("value", UUID.randomUUID().toString()))))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.members.length()").value(1))).path("id"));
        assertThat(db.queryForObject("SELECT default_role FROM teams WHERE id = ?::uuid", String.class, team)).isEqualTo("viewer");
        scimCall(patch("/api/v1/scim/v2/Groups/" + team), token, Map.of("Operations", java.util.List.of(
                Map.of("op", "Add", "path", "members", "value", java.util.List.of(Map.of("value", benId))))))
                .andExpect(status().isNoContent());
        assertThat(teamMembers(team)).containsExactlyInAnyOrder(anaId, benId);
        scimCall(patch("/api/v1/scim/v2/Groups/" + team), token, Map.of("Operations", java.util.List.of(
                Map.of("op", "remove", "path", "members[value eq \"" + benId + "\"]")))).andExpect(status().isNoContent());
        assertThat(teamMembers(team)).containsExactly(anaId);

        // ── deprovisioning (Entra ID's shape: no path, the value a string) ──
        scimCall(patch("/api/v1/scim/v2/Users/" + anaId), token, Map.of("schemas",
                java.util.List.of("urn:ietf:params:scim:api:messages:2.0:PatchOp"),
                "Operations", java.util.List.of(Map.of("op", "Replace", "value", Map.of("active", "False")))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.active").value(false));
        assertThat(db.queryForObject("SELECT count(*) FROM memberships WHERE org_id = ?::uuid AND user_id = ?::uuid", Long.class, org, anaId))
                .isZero();
        assertThat(teamMembers(team)).isEmpty();
        http.perform(get("/api/v1/me").cookie(anaSecond)).andExpect(status().isUnauthorized());
        assertThat(db.queryForObject("SELECT deleted_at IS NULL FROM users WHERE id = ?::uuid", Boolean.class, anaId)).isTrue();
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE entity_id = ?::uuid AND action = 'auth.sso_sign_in'",
                Long.class, anaId)).isEqualTo(2);
        assertThat(db.queryForObject("SELECT data->>'via' FROM audit_events WHERE action = 'member.removed' AND entity_id = ?::uuid",
                String.class, anaId)).isEqualTo("scim");
        scimCall(get("/api/v1/scim/v2/Users/" + anaId), token, null).andExpect(status().isOk()).andExpect(jsonPath("$.active").value(false));
        // SSO doesn't add a deprovisioned person back.
        var back = startAndAuthorize("ana@corp.test", "subject-ana", "/");
        callback(back, back.browser(), false).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("sso_deprovisioned"));
        // Until SCIM activates them.
        scimCall(patch("/api/v1/scim/v2/Users/" + anaId), token, Map.of("Operations",
                java.util.List.of(Map.of("op", "replace", "path", "active", "value", true)))).andExpect(status().isOk())
                .andExpect(jsonPath("$.active").value(true));
        assertThat(db.queryForObject("SELECT count(*) FROM memberships WHERE org_id = ?::uuid AND user_id = ?::uuid", Long.class, org, anaId))
                .isEqualTo(1);
        // The address can't change through SCIM.
        scimCall(patch("/api/v1/scim/v2/Users/" + anaId), token, Map.of("Operations",
                java.util.List.of(Map.of("op", "replace", "path", "userName", "value", "ana.new@corp.test")))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.scimType").value("mutability"));

        // DELETE: deprovisioned and forgotten by SCIM; the account stays.
        scimCall(delete("/api/v1/scim/v2/Users/" + benId), token, null).andExpect(status().isNoContent());
        scimCall(get("/api/v1/scim/v2/Users/" + benId), token, null).andExpect(status().isNotFound());
        assertThat(db.queryForObject("SELECT count(*) FROM users WHERE id = ?::uuid AND deleted_at IS NULL", Long.class, benId)).isEqualTo(1);
        // The last owner can't be deprovisioned.
        String ownerId = db.queryForObject("SELECT id::text FROM users WHERE email = 'owner@corp.test'", String.class);
        scimCall(patch("/api/v1/scim/v2/Users/" + ownerId), token, Map.of("Operations",
                java.util.List.of(Map.of("op", "replace", "path", "active", "value", false)))).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("last_owner"));

        scimCall(delete("/api/v1/scim/v2/Groups/" + team), token, null).andExpect(status().isNoContent());
        assertThat(db.queryForObject("SELECT count(*) FROM teams WHERE id = ?::uuid", Long.class, team)).isZero();
        send(delete(base + "/scim/token"), owner, null).andExpect(status().isNoContent());
        scimCall(get("/api/v1/scim/v2/Users"), token, null).andExpect(status().isUnauthorized());

        // ── gap G-007 (D-47, D300): the identity provider proves who it is, not the account's second factor ──
        // Ana turns two-step sign-in on and is a platform admin: an SSO sign-in opens no session until her code is given.
        db.update("UPDATE users SET platform_role = 'admin' WHERE id = ?::uuid", anaId);
        db.update("INSERT INTO user_mfa (user_id, secret, confirmed_at) VALUES (?::uuid, ?, now())", anaId, TOTP_SECRET);
        db.update("UPDATE sessions SET status = 'ended', ended_at = now() WHERE user_id = ?::uuid AND status = 'active'", anaId);
        int exchanges = IDP.tokenCalls.get();
        var stepUp = startAndAuthorize("ana@corp.test", "subject-ana", "/admin");
        var asked = callback(stepUp, stepUp.browser(), false).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("mfa_required")).andReturn().getResponse();
        assertThat(asked.getCookie("boqlet_session")).isNull();
        // QA BUG-132: asked for as an answer (`askCode`) the code question is a 200; nothing opens, the state stays good.
        var askingCode = new LinkedHashMap<String, Object>(Map.of("state", stepUp.state(), "deviceLabel", "Test browser", "askCode", true));
        var answered = withBrowser(post("/api/v1/auth/sso/callback").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(askingCode)), stepUp.browser()).andExpect(status().isOk())
                .andExpect(content().json("{\"codeRequired\":true}", true)).andReturn().getResponse();
        assertThat(answered.getCookie("boqlet_session")).isNull();
        assertThat(db.queryForObject("SELECT count(*) FROM sessions WHERE user_id = ?::uuid AND status = 'active'", Long.class, anaId))
                .isZero();
        withBrowser(callbackRequest(stepUp.state(), null, false, "000000"), stepUp.browser()).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("mfa_invalid"));
        long step = com.boqlet.api.identity.Totp.step(java.time.Instant.now().getEpochSecond());
        Cookie stepped = withBrowser(callbackRequest(stepUp.state(), null, false, com.boqlet.api.identity.Totp.code(TOTP_SECRET, step)),
                stepUp.browser()).andExpect(status().isCreated()).andExpect(jsonPath("$.returnTo").value("/admin"))
                .andReturn().getResponse().getCookie("boqlet_session");
        http.perform(get("/api/v1/admin/orgs").cookie(stepped)).andExpect(status().isOk());
        // The provider's code was exchanged once; the state is used up with the session.
        assertThat(IDP.tokenCalls.get()).isEqualTo(exchanges + 1);
        withBrowser(callbackRequest(stepUp.state(), null, false, "000000"), stepUp.browser()).andExpect(status().isBadRequest());
        assertThat(db.queryForObject("""
                SELECT count(*) FROM audit_events WHERE action = 'auth.sign_in_failed' AND entity_id = ?::uuid AND data->>'reason' = 'wrong_code'
                """, Long.class, anaId)).isEqualTo(1);
    }

    private static final String TOTP_SECRET = "JBSWY3DPEHPK3PXP";

    /** A sign-in started on the page and completed at the provider: the state, the code and the browser cookie. */
    private record Started(String state, String code, Cookie browser) {}

    private Started startAndAuthorize(String email, String subject, String returnTo) throws Exception {
        return startAndAuthorize(email, subject, returnTo, builder -> {});
    }

    private Started startAndAuthorize(String email, String subject, String returnTo,
                                      java.util.function.Consumer<com.nimbusds.jwt.JWTClaimsSet.Builder> tweak) throws Exception {
        var response = send(post("/api/v1/auth/sso/start"), null, Map.of("email", email, "returnTo", returnTo))
                .andExpect(status().isOk()).andExpect(jsonPath("$.sso").value(true)).andReturn().getResponse();
        Cookie browser = response.getCookie("boqlet_sso");
        assertThat(browser).isNotNull();
        assertThat(browser.isHttpOnly()).isTrue();
        String url = Lenient.text(json.readTree(response.getContentAsString()).path("authorizationUrl"));
        var answer = IDP.authorize(url, subject, email, tweak);
        assertThat(answer.get("redirectUri")).isEqualTo("https://booqlet.test/sso/callback");
        return new Started(answer.get("state"), answer.get("code"), browser);
    }

    private ResultActions callback(Started started, Cookie browser, boolean takeover) throws Exception {
        return withBrowser(callbackRequest(started.state(), started.code(), takeover), browser);
    }

    private MockHttpServletRequestBuilder callbackRequest(String state, String code, boolean takeover) throws Exception {
        return callbackRequest(state, code, takeover, null);
    }

    private MockHttpServletRequestBuilder callbackRequest(String state, String code, boolean takeover, String mfaCode) throws Exception {
        var body = new LinkedHashMap<String, Object>(Map.of("state", state, "deviceLabel", "Test browser", "takeover", takeover));
        if (code != null) body.put("code", code);
        if (mfaCode != null) body.put("mfaCode", mfaCode);
        return post("/api/v1/auth/sso/callback").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(body));
    }

    private ResultActions withBrowser(MockHttpServletRequestBuilder request, Cookie browser) throws Exception {
        return http.perform(browser == null ? request : request.cookie(browser));
    }

    private java.util.List<String> teamMembers(String team) {
        return db.queryForList("SELECT user_id::text FROM team_members WHERE team_id = ?::uuid", String.class, team);
    }

    /** The owner: a setup link, the password set and signed in (as NativeAuthTest does). */
    private Cookie owner(String email) throws Exception {
        String token = "o".repeat(43);
        db.update("""
                INSERT INTO native_setup_links VALUES (?, ?, now() + interval '1 hour', 'setup')
                """, email, HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8))));
        return http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", "the owner's long test password", "name", "Owner",
                        "signIn", true, "deviceLabel", "Test", "acceptTerms", true))))
                .andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");
    }

    private ResultActions send(MockHttpServletRequestBuilder request, Cookie session, Object body) throws Exception {
        request.header("Origin", ORIGIN);
        if (session != null) request.cookie(session);
        if (body != null) request.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        return http.perform(request);
    }

    private ResultActions scimCall(MockHttpServletRequestBuilder request, String token, Object body) throws Exception {
        return http.perform(scim(request, token, body));
    }

    private MockHttpServletRequestBuilder scim(MockHttpServletRequestBuilder request, String token, Object body) throws Exception {
        request.header("Authorization", "Bearer " + token).accept("application/scim+json");
        if (body != null) request.contentType("application/scim+json").content(json.writeValueAsString(body));
        return request;
    }

    private JsonNode read(ResultActions result) throws Exception {
        return json.readTree(result.andReturn().getResponse().getContentAsString());
    }
}
