package com.boqlet.api;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.boqlet.api.db.Lenient;
import jakarta.servlet.http.Cookie;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.AbstractMockHttpServletRequestBuilder;
import tools.jackson.databind.ObjectMapper;

/**
 * How the Java tests sign in (P50, D209): natively, as the pilot does. A person's account is made from a setup link
 * (written as `ops/pilot/issue-setup-link.sh` writes one) and `POST /auth/set-password`, which signs them in; each
 * further browser is its own native session (`POST /auth/sign-in`). A request carries the session's cookie and the
 * app's Origin (`BOQLET_APP_URL`), which every state-changing request needs.
 */
final class NativeSignIn {
    /** Every person the Java tests make signs in with this password. */
    static final String PASSWORD = "a long harness test password";
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final ObjectMapper JSON = Lenient.mapper();

    private final MockMvc http;
    private final JdbcTemplate database;
    private final String origin;

    NativeSignIn(MockMvc http, JdbcTemplate database, String origin) {
        this.http = http;
        this.database = database;
        this.origin = origin;
    }

    /**
     * A browser signed in as `email`: the first one makes the account (a setup link, its password set and signed in
     * at once, review C-28); a later one signs in again and takes the account's session over (one session per
     * account, BR-54), as a person on another device does.
     */
    Cookie browser(String email) throws Exception {
        return browser(email, email);
    }

    /** {@link #browser(String)}; a new account gets `name`. */
    Cookie browser(String email, String name) throws Exception {
        boolean exists = Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM users WHERE lower(email) = lower(?) AND deleted_at IS NULL)", Boolean.class, email));
        var response = exists ? signIn(email, true) : http.perform(post("/api/v1/auth/set-password").header("Origin", origin)
                .contentType(MediaType.APPLICATION_JSON).content(JSON.writeValueAsString(Map.of("token", setupLink(database, email),
                        "password", PASSWORD, "name", name, "acceptTerms", true, "signIn", true, "deviceLabel", "Test browser"))));
        return response.andExpect(status().isCreated()).andReturn().getResponse().getCookie("boqlet_session");
    }

    /** `POST /auth/sign-in` as `email` with the harness's password, from a new browser. */
    ResultActions signIn(String email, boolean takeover) throws Exception {
        return http.perform(post("/api/v1/auth/sign-in").header("Origin", origin).contentType(MediaType.APPLICATION_JSON)
                .content(JSON.writeValueAsString(Map.of("email", email, "password", PASSWORD, "deviceLabel", "Test browser",
                        "takeover", takeover))));
    }

    /** `request` from the browser that holds `cookie`: its session and the app's Origin. */
    <B extends AbstractMockHttpServletRequestBuilder<B>> B as(B request, Cookie cookie) {
        return request.cookie(cookie).header("Origin", origin).contentType(MediaType.APPLICATION_JSON);
    }

    /** A one-hour setup link for `email`, as the operator issues one: only its SHA-256 is stored. The raw token. */
    static String setupLink(JdbcTemplate database, String email) throws Exception {
        byte[] random = new byte[32];
        RANDOM.nextBytes(random);
        String token = Base64.getUrlEncoder().withoutPadding().encodeToString(random);
        String digest = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8)));
        database.update("""
                INSERT INTO native_setup_links (email, token_hash, expires_at, purpose) VALUES (lower(?), ?, now() + interval '1 hour', 'setup')
                ON CONFLICT (email) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at, purpose = excluded.purpose
                """, email, digest);
        return token;
    }
}
