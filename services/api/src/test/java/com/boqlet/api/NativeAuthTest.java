package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.boqlet.api.db.Lenient;
import tools.jackson.databind.ObjectMapper;
import jakarta.servlet.http.Cookie;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=https://booqlet.test",
        "boqlet.auth.invitation-secret=native-auth-test-signing-secret-2026"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class NativeAuthTest {
    private static final String ORIGIN = "https://booqlet.test";
    private static final String EMAIL = "native-pilot@example.test";
    private static final String PASSWORD = "a long native test password";
    private static final String SETUP = "s".repeat(43);
    private static final String RESET = "r".repeat(43);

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
    @Autowired com.boqlet.api.identity.LinkTokens links;
    @Autowired com.boqlet.api.identity.NativeCredentials credentials;

    /**
     * P57: public sign-up and self-service reset. Closed, sign-up is refused; open, a person asks for
     * a link, the email carries it (the outbox holds only its nonce), setting the password makes the
     * account, and its first org starts on Free, which allows one owned org. A filled honeypot or a
     * form sent too fast sends nothing; an address with an account is told so; a reset link sets a new
     * password; the answer never says whether an address has an account; requests are throttled.
     */
    @Test
    void publicSignUpBotProtectionOwnedOrgCapAndSelfServiceReset() throws Exception {
        String email = "signup-person@example.test";
        http.perform(get("/api/v1/auth/sign-up")).andExpect(status().isOk()).andExpect(jsonPath("$.open").value(false))
                .andExpect(jsonPath("$.formToken").doesNotExist());
        http.perform(signUp(email, null, 5000)).andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("sign_up_closed"));

        db.update("UPDATE platform_settings SET public_sign_up = true");
        http.perform(get("/api/v1/auth/sign-up")).andExpect(status().isOk()).andExpect(jsonPath("$.open").value(true))
                .andExpect(jsonPath("$.formToken").isString());
        http.perform(signUp(email, null, 5000, "https://other.test")).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("invalid_origin"));
        http.perform(signUp("not an email", null, 5000)).andExpect(status().isBadRequest());
        // Bots: a filled hidden field, or a form sent within 3 seconds. Accepted, and nothing is sent.
        http.perform(signUp(email, "https://spam.test", 5000)).andExpect(status().isAccepted());
        assertThat(outbox(email)).isEmpty();
        db.update("DELETE FROM native_auth_limits");
        http.perform(signUp(email, null, 800)).andExpect(status().isAccepted());
        assertThat(outbox(email)).isEmpty();
        // Review D-12: the time is the server's. A form whose token was issued just now is a bot's,
        // whatever `elapsedMs` the browser claims (a forged one is ignored, nothing is sent).
        String fresh = Lenient.text(json.readTree(http.perform(get("/api/v1/auth/sign-up")).andReturn().getResponse().getContentAsString())
                .path("formToken"));
        http.perform(signUpWith(email, Map.of("formToken", fresh, "elapsedMs", 5000))).andExpect(status().isAccepted());
        assertThat(outbox(email)).isEmpty();
        // No token, an altered one, one signed with another secret: 400 invalid_form; over an hour old: form_expired.
        db.update("DELETE FROM native_auth_limits");
        http.perform(signUpWith(email, Map.of("elapsedMs", 5000))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("invalid_form"));
        String old = formToken(5000);
        String altered = (Long.parseLong(old.substring(0, old.indexOf('.'))) - 60_000) + old.substring(old.indexOf('.'));
        http.perform(signUpWith(email, Map.of("formToken", altered))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("invalid_form"));
        db.update("DELETE FROM native_auth_limits");
        http.perform(signUpWith(email, Map.of("formToken", formToken(5000, "another-signing-secret-of-32-chars!!"))))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("invalid_form"));
        http.perform(signUpWith(email, Map.of("formToken", formToken(2 * 3600_000)))).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("form_expired"));
        assertThat(outbox(email)).isEmpty();
        db.update("DELETE FROM native_auth_limits");

        http.perform(signUp(email.toUpperCase(java.util.Locale.ROOT), null, 5000)).andExpect(status().isAccepted());
        var mails = outbox(email);
        assertThat(mails).singleElement().satisfies(mail -> assertThat(mail.get("kind")).isEqualTo("account_link"));
        assertThat(db.queryForObject("SELECT purpose FROM native_setup_links WHERE email = ?", String.class, email)).isEqualTo("setup");
        String token = links.token((java.util.UUID) mails.getFirst().get("entity_id"));
        http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", PASSWORD, "name", "Signed Up", "acceptTerms", true))))
                .andExpect(status().isNoContent());
        assertThat(db.queryForObject("""
                SELECT a.data->>'via' FROM audit_events a JOIN users u ON u.id = a.entity_id
                WHERE a.action = 'user.password_set' AND u.email = ?
                """, String.class, email)).isEqualTo("sign_up");
        Cookie session = http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("email", email, "password", PASSWORD, "deviceLabel", "Test"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");

        // Free allows one owned org per person (P57): the second is 402 ownedOrgsPerUser.
        http.perform(post("/api/v1/orgs").cookie(session).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Signed Up Firm\",\"slug\":\"signed-up-firm\"}"))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.planId").value("free"));
        http.perform(post("/api/v1/orgs").cookie(session).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Second Firm\",\"slug\":\"second-firm\"}"))
                .andExpect(status().isPaymentRequired()).andExpect(jsonPath("$.details.limit").value("ownedOrgsPerUser"))
                .andExpect(jsonPath("$.details.current").value(1)).andExpect(jsonPath("$.details.max").value(1));
        // A taken address is still 409, whatever the limit.
        http.perform(post("/api/v1/orgs").cookie(session).header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content("{\"name\":\"Copy\",\"slug\":\"signed-up-firm\"}")).andExpect(status().isConflict());

        // Signing up again with the address: told it has an account, no link.
        db.update("DELETE FROM native_auth_limits");
        http.perform(signUp(email, null, 5000)).andExpect(status().isAccepted());
        assertThat(outbox(email)).extracting(mail -> mail.get("kind")).containsExactly("account_link", "account_exists");
        assertThat(db.queryForObject("SELECT count(*) FROM native_setup_links WHERE email = ?", Long.class, email)).isZero();

        // Self-service reset: an unknown address gets nothing, the account a reset link.
        http.perform(reset("nobody-here@example.test")).andExpect(status().isAccepted());
        assertThat(outbox("nobody-here@example.test")).isEmpty();
        http.perform(reset(email)).andExpect(status().isAccepted());
        var resetMail = outbox(email).getLast();
        assertThat(resetMail.get("kind")).isEqualTo("account_link");
        assertThat(db.queryForObject("SELECT purpose FROM native_setup_links WHERE email = ?", String.class, email)).isEqualTo("reset");
        String newPassword = "a new self service password";
        http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", links.token((java.util.UUID) resetMail.get("entity_id")), "password", newPassword))))
                .andExpect(status().isNoContent());
        http.perform(get("/api/v1/me").cookie(session)).andExpect(status().isUnauthorized());
        http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("email", email, "password", newPassword, "deviceLabel", "Test"))))
                .andExpect(status().isCreated());

        // Three requests per address in 15 minutes, then 429 (the answer is the same for every address).
        db.update("DELETE FROM native_auth_limits");
        for (int i = 0; i < 3; i++) http.perform(reset("throttled@example.test")).andExpect(status().isAccepted());
        // Review B-21: a throttled request says when to try again, as every 429 does.
        var throttled = http.perform(reset("throttled@example.test")).andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("auth_throttled"))
                .andExpect(jsonPath("$.details.retryAfterSeconds").isNumber()).andReturn().getResponse();
        long retryAfter = Long.parseLong(throttled.getHeader("Retry-After"));
        assertThat(retryAfter).isBetween(1L, 900L);
        db.update("UPDATE platform_settings SET public_sign_up = false");
    }

    private List<Map<String, Object>> outbox(String email) {
        return db.queryForList("SELECT kind, entity_id, org_id FROM email_outbox WHERE recipient = ? ORDER BY created_at, id", email);
    }

    private MockHttpServletRequestBuilder signUp(String email, String website, long ageMillis) throws Exception {
        return signUp(email, website, ageMillis, ORIGIN);
    }

    /** A sign-up whose form token was issued `ageMillis` ago (review D-12: the server measures the time). */
    private MockHttpServletRequestBuilder signUp(String email, String website, long ageMillis, String origin) throws Exception {
        var body = new java.util.LinkedHashMap<String, Object>();
        body.put("email", email);
        body.put("formToken", formToken(ageMillis));
        if (website != null) body.put("website", website);
        return post("/api/v1/auth/sign-up").header("Origin", origin).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
    }

    private MockHttpServletRequestBuilder signUpWith(String email, Map<String, Object> fields) throws Exception {
        var body = new java.util.LinkedHashMap<String, Object>(fields);
        body.put("email", email);
        return post("/api/v1/auth/sign-up").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
    }

    private static String formToken(long ageMillis) throws Exception {
        return formToken(ageMillis, "native-auth-test-signing-secret-2026");
    }

    /** The shape `FormTokens` issues: `{issuedAt}.{nonce}.{HMAC-SHA256("sign-up-form:" + issuedAt.nonce)}`. */
    private static String formToken(long ageMillis, String secret) throws Exception {
        String body = (System.currentTimeMillis() - ageMillis) + "." + java.util.UUID.randomUUID();
        var mac = javax.crypto.Mac.getInstance("HmacSHA256");
        mac.init(new javax.crypto.spec.SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
        return body + "." + java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString(mac.doFinal(("sign-up-form:" + body).getBytes(StandardCharsets.US_ASCII)));
    }

    private MockHttpServletRequestBuilder reset(String email) throws Exception {
        return post("/api/v1/auth/password-reset").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("email", email)));
    }

    @Test
    void verifiedSetupCookieOriginTakeoverAndOperatorRecovery() throws Exception {
        http.perform(setup(SETUP, PASSWORD)).andExpect(status().isBadRequest());
        issue(SETUP, "setup");
        http.perform(setup(SETUP, PASSWORD)).andExpect(status().isNoContent());
        http.perform(setup(SETUP, PASSWORD)).andExpect(status().isBadRequest());
        assertThat(db.queryForObject("SELECT password_hash FROM native_credentials c JOIN users u ON u.id = c.user_id WHERE u.email = ?",
                String.class, EMAIL)).startsWith("$argon2id$");

        http.perform(signIn(PASSWORD, false).header("Origin", "https://other.test"))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("invalid_origin"));
        http.perform(signIn("incorrect password", false).header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
        var first = http.perform(signIn(PASSWORD, false).header("Origin", ORIGIN)).andExpect(status().isCreated())
                .andReturn().getResponse().getCookie("boqlet_session");
        assertThat(first).isNotNull();
        assertThat(first.getValue()).hasSize(43);
        assertThat(first.isHttpOnly() && first.getSecure()).isTrue();
        http.perform(get("/api/v1/me").cookie(first)).andExpect(status().isOk()).andExpect(jsonPath("$.user.email").value(EMAIL));
        http.perform(post("/api/v1/sessions").cookie(first).header("Origin", ORIGIN)
                .contentType(MediaType.APPLICATION_JSON).content("{\"deviceLabel\":\"Test\"}"))
                .andExpect(status().isCreated()).andExpect(header().doesNotExist("Set-Cookie"));
        http.perform(delete("/api/v1/sessions/current").cookie(first)).andExpect(status().isForbidden());
        http.perform(signIn(PASSWORD, false).header("Origin", ORIGIN))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("session_active"));
        // QA BUG-117: the browser asks for the takeover question as an answer (`askTakeover`), so the expected case
        // is not a failed request in its console. Nothing is opened and the first session is untouched, as with the 409.
        String firstId = Lenient.text(json.readTree(http.perform(get("/api/v1/sessions/current").cookie(first)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString()).path("id"));
        var asked = new java.util.HashMap<String, Object>(Map.of("email", EMAIL, "password", PASSWORD, "deviceLabel", "Test", "askTakeover", true));
        http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(asked)))
                .andExpect(status().isOk()).andExpect(header().doesNotExist("Set-Cookie"))
                .andExpect(jsonPath("$.activeSession.id").value(firstId)).andExpect(jsonPath("$.code").doesNotExist());
        http.perform(get("/api/v1/me").cookie(first)).andExpect(status().isOk());
        // QA BUG-117: "is this browser signed in?" is a 200 either way; the session's own routes still answer 401.
        http.perform(get("/api/v1/auth/session")).andExpect(status().isOk())
                .andExpect(jsonPath("$.signedIn").value(false)).andExpect(jsonPath("$.session").doesNotExist());
        http.perform(get("/api/v1/auth/session").cookie(new Cookie("boqlet_session", "x".repeat(43)))).andExpect(status().isOk())
                .andExpect(jsonPath("$.signedIn").value(false)).andExpect(jsonPath("$.session").doesNotExist());
        http.perform(get("/api/v1/auth/session").cookie(first)).andExpect(status().isOk())
                .andExpect(jsonPath("$.signedIn").value(true)).andExpect(jsonPath("$.session.id").value(firstId));
        http.perform(get("/api/v1/sessions/current")).andExpect(status().isUnauthorized());
        Cookie second = http.perform(signIn(PASSWORD, true).header("Origin", ORIGIN)).andExpect(status().isCreated())
                .andReturn().getResponse().getCookie("boqlet_session");
        http.perform(get("/api/v1/me").cookie(first)).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("session_replaced"));
        http.perform(get("/api/v1/auth/session").cookie(first)).andExpect(status().isOk())
                .andExpect(jsonPath("$.signedIn").value(false)).andExpect(jsonPath("$.session").doesNotExist());
        http.perform(get("/api/v1/sessions/current").cookie(first)).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("session_replaced"));

        String newPassword = "a different long native password";
        issue(RESET, "reset");
        http.perform(setup(RESET, newPassword)).andExpect(status().isNoContent());
        http.perform(get("/api/v1/me").cookie(second)).andExpect(status().isUnauthorized());
        http.perform(signIn(PASSWORD, false).header("Origin", ORIGIN)).andExpect(status().isUnauthorized());
        Cookie third = http.perform(signIn(newPassword, false).header("Origin", ORIGIN)).andExpect(status().isCreated())
                .andReturn().getResponse().getCookie("boqlet_session");

        // TF-011: Spring routes on the decoded path, so the platform-admin gate must hold for every spelling of /admin/.
        for (String admin : List.of("/api/v1/admin/orgs", "/api/v1/%61dmin/orgs", "/api/v1/adm%69n/overview", "/api/v1/%61dmin/users")) {
            http.perform(get(URI.create(admin)).cookie(third)).andExpect(status().isNotFound());
        }
        // P54 Q51 (TF-081): not signed in, or with an ended session, /admin/* asks to sign in like every other route.
        http.perform(get("/api/v1/admin/orgs")).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("unauthenticated"));
        http.perform(get(URI.create("/api/v1/%61dmin/overview")).cookie(second)).andExpect(status().isUnauthorized());
        String self = db.queryForObject("SELECT id::text FROM users WHERE email = ?", String.class, EMAIL);
        http.perform(delete(URI.create("/api/v1/%61dmin/users/" + self + "/session")).header("Origin", ORIGIN).cookie(third))
                .andExpect(status().isNotFound());
        http.perform(get("/api/v1/me").cookie(third)).andExpect(status().isOk());
        db.update("UPDATE users SET platform_role = 'admin' WHERE email = ?", EMAIL);
        // Review D-47: the console needs the admin's second factor (on by default: boqlet.auth.platform-admin-mfa).
        http.perform(get("/api/v1/admin/orgs").cookie(third)).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("mfa_enrollment_required"));
        db.update("INSERT INTO user_mfa (user_id, secret, confirmed_at) VALUES (?::uuid, 'JBSWY3DPEHPK3PXP', now())", self);
        http.perform(get("/api/v1/admin/orgs").cookie(third)).andExpect(status().isOk());
        http.perform(get(URI.create("/api/v1/%61dmin/orgs")).cookie(third)).andExpect(status().isOk());
        db.update("UPDATE users SET platform_role = NULL WHERE email = ?", EMAIL);
        db.update("DELETE FROM user_mfa WHERE user_id = ?::uuid", self);

        http.perform(delete("/api/v1/sessions/current").header("Origin", ORIGIN).cookie(third)).andExpect(status().isNoContent());
        http.perform(get("/api/v1/me").cookie(third)).andExpect(status().isUnauthorized());
    }

    /**
     * Review D-10: a new account accepts the terms (400 terms_required without, the link stays usable),
     * in the version the form showed (409 terms_changed otherwise), audited; while no text is published
     * the version is 0 and nobody is asked again. A platform admin publishes a version; a newer terms
     * version asks every account to accept it (`Me.terms.required`), a reset never asks.
     */
    @Test
    void newAccountsAcceptTheTermsAndANewVersionIsAcceptedAgain() throws Exception {
        String email = "accepts-terms@example.test";
        String token = "t".repeat(43);
        http.perform(get("/api/v1/legal/terms")).andExpect(status().isOk()).andExpect(jsonPath("$.version").value(0))
                .andExpect(jsonPath("$.body").doesNotExist());
        http.perform(get("/api/v1/legal/other")).andExpect(status().isNotFound());
        issue(email, token, "setup");
        http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", PASSWORD, "name", "Accepts"))))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("terms_required"));
        http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", PASSWORD, "name", "Accepts",
                        "acceptTerms", true, "termsVersion", 3))))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("terms_changed"));
        Cookie session = http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", PASSWORD, "name", "Accepts",
                        "acceptTerms", true, "termsVersion", 0, "signIn", true, "deviceLabel", "Test browser"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");
        assertThat(db.queryForObject("SELECT terms_version FROM users WHERE email = ?", Integer.class, email)).isZero();
        assertThat(db.queryForObject("""
                SELECT a.data->>'via' FROM audit_events a JOIN users u ON u.id = a.entity_id
                WHERE a.action = 'user.terms_accepted' AND u.email = ?
                """, String.class, email)).isEqualTo("setup_link");
        http.perform(get("/api/v1/me").cookie(session)).andExpect(status().isOk())
                .andExpect(jsonPath("$.terms.current").value(0)).andExpect(jsonPath("$.terms.required").value(false));

        // The platform admin publishes the owner's texts; anyone reads them.
        db.update("UPDATE users SET platform_role = 'admin' WHERE email = ?", email);
        db.update("INSERT INTO user_mfa (user_id, secret, confirmed_at) SELECT id, 'JBSWY3DPEHPK3PXP', now() FROM users WHERE email = ?", email);
        try {
            http.perform(put("/api/v1/admin/legal/terms").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"body\":\"# Terms\\n\\nThe owner's text.\",\"reason\":\"First version\"}"))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));
            http.perform(get("/api/v1/admin/settings").cookie(session)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.legalPlaceholders").value(true));
            http.perform(put("/api/v1/admin/legal/privacy").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"body\":\"Privacy text\",\"reason\":\"First version\"}")).andExpect(status().isOk());
            http.perform(get("/api/v1/admin/settings").cookie(session)).andExpect(status().isOk())
                    .andExpect(jsonPath("$.legalPlaceholders").value(false));
            // Review D-11: the support address, set by the admin, read by anyone; empty removes it.
            http.perform(get("/api/v1/support")).andExpect(status().isOk()).andExpect(jsonPath("$.email").isEmpty());
            http.perform(put("/api/v1/admin/settings").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"supportEmail\":\"not an address\",\"reason\":\"Support\"}")).andExpect(status().isBadRequest());
            http.perform(put("/api/v1/admin/settings").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"supportEmail\":\"help@example.test\",\"reason\":\"Support\"}")).andExpect(status().isOk())
                    .andExpect(jsonPath("$.supportEmail").value("help@example.test"));
            http.perform(get("/api/v1/support")).andExpect(status().isOk()).andExpect(jsonPath("$.email").value("help@example.test"));
            http.perform(put("/api/v1/admin/settings").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                    .content("{\"supportEmail\":\"\",\"reason\":\"Support\"}")).andExpect(status().isOk());
            http.perform(get("/api/v1/support")).andExpect(jsonPath("$.email").isEmpty());
        } finally {
            db.update("UPDATE users SET platform_role = NULL WHERE email = ?", email);
            db.update("DELETE FROM user_mfa WHERE user_id = (SELECT id FROM users WHERE email = ?)", email);
        }
        http.perform(get("/api/v1/legal/terms")).andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1))
                .andExpect(jsonPath("$.body").value("# Terms\n\nThe owner's text."));
        assertThat(db.queryForObject("SELECT count(*) FROM audit_events WHERE action = 'platform.legal_published'", Long.class))
                .isEqualTo(2);
        http.perform(put("/api/v1/admin/legal/terms").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"body\":\"x\",\"reason\":\"not an admin\"}")).andExpect(status().isNotFound());

        // Version 1 is newer than the accepted 0: the account is asked, and accepts what it read.
        http.perform(get("/api/v1/me").cookie(session)).andExpect(jsonPath("$.terms.required").value(true))
                .andExpect(jsonPath("$.terms.accepted").value(0));
        http.perform(post("/api/v1/me/terms-acceptance").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":0}")).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("terms_changed"));
        http.perform(post("/api/v1/me/terms-acceptance").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"version\":1}")).andExpect(status().isNoContent());
        http.perform(get("/api/v1/me").cookie(session)).andExpect(jsonPath("$.terms.required").value(false))
                .andExpect(jsonPath("$.terms.accepted").value(1));

        // A reset is not a new account: no acceptance asked.
        String reset = "u".repeat(43);
        issue(email, reset, "reset");
        http.perform(setup(reset, "a new password for the terms test")).andExpect(status().isNoContent());
        db.update("DELETE FROM legal_documents");
    }

    /**
     * Review C-28: the set-password form learns which address a link is for (without using it up), and
     * setting the password with `signIn` signs the account in at once: 201, the session cookie, `/me`
     * answers. A reset that signs in ends the other session first (P22: one session, no takeover question).
     * Without `signIn` the answer stays 204 for the scripts that sign in themselves.
     */
    @Test
    void settingAPasswordSignsInAndTheLinkNamesItsAddress() throws Exception {
        String email = "signs-in-at-once@example.test";
        String setupToken = "c".repeat(43);
        String resetToken = "d".repeat(43);
        // QA BUG-012 (C124): a link that can't be used is an answer, not an error (a browser logs a 400 probe as a
        // console error): `stale` and nothing else, the same for an unknown, a malformed, an expired and a used token.
        http.perform(link("e".repeat(43))).andExpect(status().isOk()).andExpect(content().json("{\"stale\":true}", JsonCompareMode.STRICT));
        http.perform(link("not a token")).andExpect(status().isOk()).andExpect(content().json("{\"stale\":true}", JsonCompareMode.STRICT));
        issue(email, setupToken, "setup");
        db.update("UPDATE native_setup_links SET expires_at = now() - interval '1 minute' WHERE email = ?", email);
        http.perform(link(setupToken)).andExpect(status().isOk()).andExpect(content().json("{\"stale\":true}", JsonCompareMode.STRICT));
        db.update("UPDATE native_setup_links SET expires_at = now() + interval '1 hour' WHERE email = ?", email);
        http.perform(link(setupToken)).andExpect(status().isOk()).andExpect(jsonPath("$.stale").value(false))
                .andExpect(jsonPath("$.email").value(email)).andExpect(jsonPath("$.purpose").value("setup"));
        // The password rule has its own code (QA BUG-012): the link is not blamed for it, and is not used up.
        http.perform(setupSigningIn(setupToken, "too short", null)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("invalid_password"));
        http.perform(setupSigningIn("e".repeat(43), PASSWORD, null)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("invalid_setup"));
        // Looking the link up doesn't use it.
        http.perform(link(setupToken)).andExpect(status().isOk());

        Cookie first = http.perform(setupSigningIn(setupToken, PASSWORD, "Signs In")).andExpect(status().isCreated())
                .andExpect(jsonPath("$.deviceLabel").value("Test browser")).andExpect(jsonPath("$.status").value("active"))
                .andReturn().getResponse().getCookie("boqlet_session");
        assertThat(first).isNotNull();
        assertThat(first.isHttpOnly() && first.getSecure()).isTrue();
        http.perform(get("/api/v1/me").cookie(first)).andExpect(status().isOk())
                .andExpect(jsonPath("$.user.email").value(email)).andExpect(jsonPath("$.user.name").value("Signs In"));
        http.perform(link(setupToken)).andExpect(status().isOk()).andExpect(jsonPath("$.stale").value(true))
                .andExpect(jsonPath("$.email").doesNotExist());

        issue(email, resetToken, "reset");
        http.perform(link(resetToken)).andExpect(status().isOk()).andExpect(jsonPath("$.purpose").value("reset"));
        Cookie second = http.perform(setupSigningIn(resetToken, "a new password after the reset", null))
                .andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");
        http.perform(get("/api/v1/me").cookie(first)).andExpect(status().isUnauthorized());
        http.perform(get("/api/v1/me").cookie(second)).andExpect(status().isOk()).andExpect(jsonPath("$.user.name").value("Signs In"));
        assertThat(db.queryForObject("""
                SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ? AND s.status = 'active'
                """, Long.class, email)).isEqualTo(1);
        // A too-short password is refused before anything is set, and no cookie is sent.
        issue(email, setupToken, "reset");
        http.perform(setupSigningIn(setupToken, "too short", null)).andExpect(status().isBadRequest())
                .andExpect(header().doesNotExist("Set-Cookie"));
    }

    /**
     * QA BUG-013: a change to an account's second factor is audited: turning it on, new recovery codes, turning it off.
     * An account event while the person is in no org; in each of their orgs once they are (as a takeover is), so an
     * owner sees who turned it off.
     */
    @Test
    void changesToTheSecondFactorAreAudited() throws Exception {
        String email = "two-step-audit@example.test";
        String token = "q".repeat(43);
        issue(email, token, "setup");
        Cookie session = http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", PASSWORD, "name", "Two Step Audit",
                        "acceptTerms", true, "termsVersion", 0, "signIn", true, "deviceLabel", "Test browser"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");
        String user = db.queryForObject("SELECT id::text FROM users WHERE email = ?", String.class, email);
        String mfaRows = "SELECT action || ' ' || coalesce(org_id::text, 'account') || ' ' || actor_kind || ' ' || entity_type || ' ' || entity_id"
                + " FROM audit_events WHERE actor_id = ?::uuid AND action LIKE 'user.mfa%' ORDER BY created_at, id";

        var codes = turnOnTwoStep(session);
        assertThat(db.queryForList(mfaRows, String.class, user)).as("an unconfirmed key is not a change")
                .containsExactly("user.mfa_enabled account user user " + user);
        http.perform(post("/api/v1/me/mfa/recovery-codes").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"000000\"}")).andExpect(status().isBadRequest());
        codes = json.readTree(http.perform(post("/api/v1/me/mfa/recovery-codes").header("Origin", ORIGIN).cookie(session)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"" + Lenient.text(codes.get(0)) + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("recoveryCodes");
        http.perform(post("/api/v1/me/mfa/disable").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"000000\"}")).andExpect(status().isBadRequest());
        http.perform(post("/api/v1/me/mfa/disable").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"" + Lenient.text(codes.get(0)) + "\"}")).andExpect(status().isNoContent());
        // Off already: nothing changes, nothing is recorded.
        http.perform(post("/api/v1/me/mfa/disable").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"000000\"}")).andExpect(status().isNoContent());
        assertThat(db.queryForList(mfaRows, String.class, user)).as("refused attempts leave no row").containsExactly(
                "user.mfa_enabled account user user " + user, "user.mfa_recovery_codes_regenerated account user user " + user,
                "user.mfa_disabled account user user " + user);

        String org = Lenient.text(json.readTree(http.perform(post("/api/v1/orgs").header("Origin", ORIGIN).cookie(session)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Two Step Audit\",\"slug\":\"two-step-audit\"}"))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString()).path("id"));
        codes = turnOnTwoStep(session);
        http.perform(post("/api/v1/me/mfa/disable").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"" + Lenient.text(codes.get(0)) + "\"}")).andExpect(status().isNoContent());
        assertThat(db.queryForList(mfaRows, String.class, user)).as("in the person's org").endsWith(
                "user.mfa_enabled " + org + " user user " + user, "user.mfa_disabled " + org + " user user " + user).hasSize(5);
        http.perform(get("/api/v1/orgs/" + org + "/audit").param("action", "user.mfa_disabled").cookie(session))
                .andExpect(status().isOk()).andExpect(jsonPath("$.items.length()").value(1));
    }

    /** Adds an authenticator to the session's account and proves it; the recovery codes. */
    private tools.jackson.databind.JsonNode turnOnTwoStep(Cookie session) throws Exception {
        String secret = Lenient.text(json.readTree(http.perform(post("/api/v1/me/mfa").header("Origin", ORIGIN).cookie(session))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("secret"));
        long step = com.boqlet.api.identity.Totp.step(java.time.Instant.now().getEpochSecond());
        return json.readTree(http.perform(post("/api/v1/me/mfa/confirm").header("Origin", ORIGIN).cookie(session)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"" + com.boqlet.api.identity.Totp.code(secret, step) + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).path("recoveryCodes");
    }

    /**
     * Review D-47: two-step sign-in. Adding an authenticator needs a right code; then a right password alone answers
     * {@code 401 mfa_required}, a wrong code {@code 401 mfa_invalid}, the app's code or a recovery code (once) signs in;
     * a reset link sets the password without signing in; an org that requires it refuses a member without it; turning
     * it off needs a code.
     */
    @Test
    void twoStepSignInWithAnAuthenticatorAndRecoveryCodes() throws Exception {
        String email = "two-step@example.test";
        String token = "m".repeat(43);
        issue(email, token, "setup");
        Cookie session = http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", PASSWORD, "name", "Two Step",
                        "acceptTerms", true, "termsVersion", 0, "signIn", true, "deviceLabel", "Test browser"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");
        http.perform(get("/api/v1/me/mfa").cookie(session)).andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false));
        var started = json.readTree(http.perform(post("/api/v1/me/mfa").header("Origin", ORIGIN).cookie(session))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        String secret = Lenient.text(started.path("secret"));
        assertThat(Lenient.text(started.path("uri"))).startsWith("otpauth://totp/boqlet%3Atwo-step%40example.test?secret=" + secret);
        http.perform(post("/api/v1/me/mfa/confirm").header("Origin", ORIGIN).cookie(session).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"000000\"}")).andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("mfa_invalid"));
        long step = com.boqlet.api.identity.Totp.step(java.time.Instant.now().getEpochSecond());
        var confirmed = json.readTree(http.perform(post("/api/v1/me/mfa/confirm").header("Origin", ORIGIN).cookie(session)
                        .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"" + com.boqlet.api.identity.Totp.code(secret, step) + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(confirmed.path("recoveryCodes")).hasSize(10);
        String recovery = Lenient.text(confirmed.path("recoveryCodes").get(0));

        var signIn = Map.of("email", email, "password", PASSWORD, "deviceLabel", "Other browser", "takeover", true);
        http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(signIn))).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("mfa_required"));
        // QA BUG-132: the browser asks for the code question as an answer (`askCode`): a 200 that opens nothing. A
        // wrong password with it is still the 401 it was, and a wrong code still `mfa_invalid` (below).
        var asking = new java.util.HashMap<String, Object>(signIn);
        asking.put("askCode", true);
        http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(asking))).andExpect(status().isOk()).andExpect(header().doesNotExist("Set-Cookie"))
                .andExpect(content().json("{\"codeRequired\":true}", true));
        var askingWrong = new java.util.HashMap<String, Object>(asking);
        askingWrong.put("password", "not the password 1!");
        http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(askingWrong))).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("unauthenticated"));
        var askingWrongCode = new java.util.HashMap<String, Object>(asking);
        askingWrongCode.put("code", "123456");
        http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(askingWrongCode))).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("mfa_invalid"));
        var wrong = new java.util.HashMap<String, Object>(signIn);
        wrong.put("code", "123456");
        http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(wrong))).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("mfa_invalid"));
        var withRecovery = new java.util.HashMap<String, Object>(signIn);
        withRecovery.put("code", recovery);
        Cookie second = http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(withRecovery))).andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");
        http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(withRecovery))).andExpect(status().isUnauthorized()).andExpect(jsonPath("$.code").value("mfa_invalid"));
        http.perform(get("/api/v1/me/mfa").cookie(second)).andExpect(jsonPath("$.recoveryCodesLeft").value(9));

        // A reset link proves the email, not the second factor: the password is set, nobody is signed in.
        String reset = "r".repeat(43);
        issue(email, reset, "reset");
        http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", reset, "password", PASSWORD, "signIn", true, "deviceLabel", "Reset"))))
                .andExpect(status().isNoContent());
        var again = new java.util.HashMap<String, Object>(signIn);
        again.put("code", Lenient.text(confirmed.path("recoveryCodes").get(1)));
        Cookie third = http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(again))).andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");

        // Turning it off needs a code.
        http.perform(post("/api/v1/me/mfa/disable").header("Origin", ORIGIN).cookie(third).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"000000\"}")).andExpect(status().isBadRequest());
        String user = db.queryForObject("SELECT id::text FROM users WHERE email = ?", String.class, email);
        db.update("UPDATE user_mfa SET last_step = 0 WHERE user_id = ?::uuid", user);
        long now = com.boqlet.api.identity.Totp.step(java.time.Instant.now().getEpochSecond());
        http.perform(post("/api/v1/me/mfa/disable").header("Origin", ORIGIN).cookie(third).contentType(MediaType.APPLICATION_JSON)
                .content("{\"code\":\"" + com.boqlet.api.identity.Totp.code(secret, now) + "\"}")).andExpect(status().isNoContent());

        // An org that requires it refuses a member without it, except their account.
        String org = db.queryForObject("""
                INSERT INTO orgs (id, name, slug, settings) VALUES (gen_random_uuid(), 'Strict Firm', 'strict-firm-mfa', '{"requireMfa": true}'::jsonb)
                RETURNING id::text""", String.class);
        db.update("INSERT INTO memberships (org_id, user_id, role) VALUES (?::uuid, ?::uuid, 'member')", org, user);
        http.perform(get("/api/v1/orgs/" + org + "/projects").cookie(third)).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("mfa_required_by_org"));
        http.perform(get("/api/v1/me").cookie(third)).andExpect(status().isOk());
        http.perform(get("/api/v1/me/mfa").cookie(third)).andExpect(status().isOk());
    }

    /**
     * Gap G-014 (K2, A-37): a sign-in without a usable `deviceLabel` (missing, blank, over 120 characters) answers
     * {@code 400 invalid_body}, not {@code 500}; and the session's own refusal, reached past the controller, stays a
     * refusal: it doesn't mark the password sign-in's transaction (which commits on an {@code ApiException})
     * rollback-only. A right sign-in afterwards is unchanged.
     */
    @Test
    void aSignInWithoutAUsableDeviceLabelIsABadRequest() throws Exception {
        String email = "no-device@example.test";
        String token = "n".repeat(43);
        issue(email, token, "setup");
        http.perform(post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", PASSWORD, "name", "No Device",
                        "acceptTerms", true)))).andExpect(status().isNoContent());
        var missing = new java.util.HashMap<String, Object>(Map.of("email", email, "password", PASSWORD, "takeover", true));
        var bodies = new java.util.ArrayList<Map<String, Object>>(List.of(missing));
        for (String label : List.of("", "   ", "x".repeat(121))) {
            var body = new java.util.HashMap<String, Object>(missing);
            body.put("deviceLabel", label);
            bodies.add(body);
        }
        for (var body : bodies) {
            http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                            .content(json.writeValueAsString(body)))
                    .andExpect(status().isBadRequest()).andExpect(jsonPath("$.code").value("invalid_body"))
                    .andExpect(header().doesNotExist("Set-Cookie"));
        }
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> credentials.signIn(email, PASSWORD, null,
                        "z".repeat(43), null, new com.boqlet.api.identity.UserAgents.Client(null, null), true))
                .isInstanceOfSatisfying(com.boqlet.api.http.ApiException.class,
                        refused -> assertThat(refused.body().code()).isEqualTo("invalid_body"));
        assertThat(db.queryForObject("SELECT count(*) FROM sessions s JOIN users u ON u.id = s.user_id WHERE u.email = ?",
                Long.class, email)).isZero();
        var right = new java.util.HashMap<String, Object>(missing);
        right.put("deviceLabel", "Test browser");
        http.perform(post("/api/v1/auth/sign-in").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(right))).andExpect(status().isCreated())
                .andExpect(jsonPath("$.deviceLabel").value("Test browser"));
    }

    private void issue(String token, String purpose) throws Exception {
        issue(EMAIL, token, purpose);
    }

    private void issue(String email, String token, String purpose) throws Exception {
        var hash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        db.update("""
                INSERT INTO native_setup_links VALUES (?, ?, now() + interval '1 hour', ?)
                ON CONFLICT (email) DO UPDATE SET token_hash = excluded.token_hash, purpose = excluded.purpose
                """, email, hash, purpose);
    }

    private MockHttpServletRequestBuilder link(String token) throws Exception {
        return post("/api/v1/auth/setup-link").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token)));
    }

    private MockHttpServletRequestBuilder setupSigningIn(String token, String password, String name) throws Exception {
        var body = new java.util.LinkedHashMap<String, Object>(Map.of("token", token, "password", password,
                "signIn", true, "deviceLabel", "Test browser", "acceptTerms", true));
        if (name != null) body.put("name", name);
        return post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(body));
    }

    private MockHttpServletRequestBuilder setup(String token, String password) throws Exception {
        return post("/api/v1/auth/set-password").header("Origin", ORIGIN).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("token", token, "password", password, "name", "Native Pilot", "acceptTerms", true)));
    }

    private MockHttpServletRequestBuilder signIn(String password, boolean takeover) throws Exception {
        return post("/api/v1/auth/sign-in").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("email", EMAIL, "password", password, "deviceLabel", "Test", "takeover", takeover)));
    }
}
