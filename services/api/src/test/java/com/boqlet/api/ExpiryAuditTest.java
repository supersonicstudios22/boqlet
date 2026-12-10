package com.boqlet.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.maintenance.Maintenance;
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
import org.springframework.test.web.servlet.MockMvc;
import org.testcontainers.postgresql.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * QA BUG-083 (permissions.md "System actions"): an invitation and an idle session the system expires are audited with
 * the system as the actor: the invitation in its org's log, the session as an account event that names the person.
 */
@SpringBootTest(properties = {"BOQLET_NATIVE_AUTH=true", "BOQLET_APP_URL=" + ExpiryAuditTest.ORIGIN,
        "boqlet.auth.invitation-secret=expiry-audit-test-signing-secret-2026", "boqlet.auth.platform-admin-mfa=false"})
@AutoConfigureMockMvc
@Testcontainers
@DirtiesContext
class ExpiryAuditTest {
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
    @Autowired Maintenance maintenance;

    @Test
    void whatTheMaintenanceTaskExpiresIsAuditedAsTheSystem() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        var signIn = new NativeSignIn(http, db, ORIGIN);
        String tag = UUID.randomUUID().toString().substring(0, 8);
        Cookie owner = signIn.browser("expiry-owner-" + tag + "@example.test", "Expiry Owner");
        String org = Lenient.text(json.readTree(http.perform(signIn.as(post("/api/v1/orgs"), owner)
                .content("{\"name\":\"Expiry Firm\",\"slug\":\"expiry-" + tag + "\"}")).andReturn().getResponse().getContentAsString()).path("id"));
        String invited = "expiry-invited-" + tag + "@example.test";
        // Written as the API stores one (the default plan's one seat is the owner's).
        String invitationId = com.boqlet.api.db.Ids.newId().toString();
        db.update("""
                INSERT INTO org_invitations (id, org_id, email, role, token_hash, expires_at, invited_by)
                SELECT ?::uuid, ?::uuid, ?, 'member', ?, now() + interval '7 days', user_id FROM memberships WHERE org_id = ?::uuid
                """, invitationId, org, invited, "hash-" + tag, org);
        String idleEmail = "expiry-idle-" + tag + "@example.test";
        signIn.browser(idleEmail, "Expiry Idle");
        String idle = db.queryForObject("SELECT id::text FROM users WHERE email = ?", String.class, idleEmail);
        String session = db.queryForObject("SELECT id::text FROM sessions WHERE user_id = ?::uuid AND status = 'active'", String.class, idle);

        maintenance.expire();
        assertThat(db.queryForObject("""
                SELECT count(*) FROM audit_events WHERE (action = 'session.expired' AND data->>'userId' = ?)
                    OR (action = 'member.invitation_expired' AND org_id = ?::uuid)
                """, Integer.class, idle, org)).as("nothing has expired yet").isZero();

        db.update("UPDATE org_invitations SET expires_at = now() - interval '1 minute' WHERE id = ?::uuid", invitationId);
        db.update("UPDATE sessions SET last_seen_at = now() - interval '60 days' WHERE id = ?::uuid", session);
        maintenance.expire();
        maintenance.expire();                                    // expired once, audited once

        assertThat(db.queryForObject("SELECT status FROM org_invitations WHERE id = ?::uuid", String.class, invitationId)).isEqualTo("expired");
        assertThat(db.queryForList("""
                SELECT actor_kind || ' ' || coalesce(actor_id::text, '-') || ' ' || org_id || ' ' || entity_type || ' ' || entity_id || ' ' || (data->>'email')
                FROM audit_events WHERE action = 'member.invitation_expired' AND org_id = ?::uuid
                """, String.class, org)).containsExactly("system - " + org + " invitation " + invitationId + " " + invited);
        assertThat(db.queryForObject("SELECT status FROM sessions WHERE id = ?::uuid", String.class, session)).isEqualTo("expired");
        assertThat(db.queryForList("""
                SELECT actor_kind || ' ' || coalesce(actor_id::text, '-') || ' ' || coalesce(org_id::text, 'account') || ' ' || entity_type || ' ' || entity_id || ' ' || (data->>'userId')
                FROM audit_events WHERE action = 'session.expired' AND data->>'userId' = ?
                """, String.class, idle)).containsExactly("system - account session " + session + " " + idle);
    }

    /** A sign-in that finds the account's idle session before the task does expires it the same way. */
    @Test
    void anIdleSessionFoundAtSignInIsAuditedAsExpired() throws Exception {
        db.update("DELETE FROM native_auth_limits");
        var signIn = new NativeSignIn(http, db, ORIGIN);
        String email = "expiry-return-" + UUID.randomUUID().toString().substring(0, 8) + "@example.test";
        signIn.browser(email, "Expiry Return");
        String user = db.queryForObject("SELECT id::text FROM users WHERE email = ?", String.class, email);
        String session = db.queryForObject("SELECT id::text FROM sessions WHERE user_id = ?::uuid AND status = 'active'", String.class, user);
        db.update("UPDATE sessions SET last_seen_at = now() - interval '60 days' WHERE id = ?::uuid", session);
        signIn.browser(email);
        assertThat(db.queryForList("""
                SELECT actor_kind || ' ' || entity_id FROM audit_events WHERE action = 'session.expired' AND data->>'userId' = ?
                """, String.class, user)).containsExactly("system " + session);
    }
}
