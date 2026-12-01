package com.boqlet.api.identity.sso;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.http.TextInput;
import com.boqlet.api.org.Provisioning;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Review D-51: SSO sign-in through an org's OIDC connection, in three steps: {@link #start} (the authorization request,
 * its state bound to the browser), {@link #complete} (the code exchanged once, the ID token checked, the account found
 * or made and added to the org), and the session, which the caller opens the way a password sign-in does (P22).
 * Nothing here logs a code, a token, a nonce or a secret.
 */
@Service
public class SsoSignIn {
    private static final Logger LOG = LoggerFactory.getLogger(SsoSignIn.class);
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcTemplate database;
    private final SsoConnections connections;
    private final OrgDomains domains;
    private final OidcClient oidc;
    private final SecretBox secrets;
    private final Provisioning provisioning;
    private final AuditWriter audit;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;

    SsoSignIn(JdbcTemplate database, SsoConnections connections, OrgDomains domains, OidcClient oidc, SecretBox secrets,
              Provisioning provisioning, AuditWriter audit, ObjectMapper json, TransactionTemplate transactions) {
        this.database = database;
        this.connections = connections;
        this.domains = domains;
        this.oidc = oidc;
        this.secrets = secrets;
        this.provisioning = provisioning;
        this.audit = audit;
        this.json = json;
        this.transactions = transactions;
    }

    /** A checked sign-in: whose account, through which org, and where the app goes next. */
    public record Completed(UUID user, UUID org, String returnTo) {}

    /**
     * The authorization URL when the address's domain signs in with SSO, else empty. `browser` is the random value of
     * the `boqlet_sso` cookie the caller sets; only its hash is stored. `502 sso_unavailable` when the identity
     * provider's discovery document can't be read.
     */
    public Optional<String> start(String email, String returnTo, String browser) {
        var connection = connections.forEmail(email);
        if (connection.isEmpty()) return Optional.empty();
        var sso = connection.get();
        OidcClient.Discovery discovery;
        try {
            discovery = oidc.discover(sso.issuer());
        } catch (OidcClient.Refused refused) {
            LOG.warn("SSO discovery failed for org {}: {}", sso.org(), refused.reason());
            throw unavailable();
        }
        String state = random(32);
        String nonce = random(32);
        String verifier = random(48);
        database.update("""
                INSERT INTO sso_sign_ins (state_hash, org_id, browser_hash, nonce, code_verifier, return_to, expires_at)
                VALUES (?, ?, ?, ?, ?, ?, now() + interval '10 minutes')
                """, hash(state), sso.org(), hash(browser), nonce, verifier, returnTo);
        return Optional.of(oidc.authorizationUrl(discovery, sso.clientId(), connections.redirectUri(), state, nonce, verifier, email));
    }

    /**
     * Checks the identity provider's answer and returns the account to sign in. The code is exchanged once: the stored
     * verifier is cleared as it is read, and the account is written to the row, so a retry with `takeover` (P22) after
     * `409 session_active` needs only the state. Any failed check is `400 sso_failed` with `details.reason`.
     */
    public Completed complete(String state, String code, String browser) {
        if (state == null || state.isBlank() || browser == null || browser.isBlank()) throw failed("expired");
        String stateHash = hash(state);
        String browserHash = hash(browser);
        record Pending(UUID org, String nonce, String verifier, String returnTo) {}
        var pending = code == null || code.isBlank() ? null : database.query("""
                UPDATE sso_sign_ins s SET code_verifier = '' FROM sso_sign_ins old
                WHERE s.state_hash = ? AND s.browser_hash = ? AND s.expires_at > now() AND s.user_id IS NULL
                    AND s.code_verifier <> '' AND old.state_hash = s.state_hash
                RETURNING s.org_id, s.nonce, old.code_verifier, s.return_to
                """, (row, index) -> new Pending(row.getObject(1, UUID.class), row.getString(2), row.getString(3),
                        row.getString(4)), stateHash, browserHash).stream().findFirst().orElse(null);
        if (pending == null) {
            // A retry after `409 session_active`: the account was checked already.
            return database.query("""
                    SELECT user_id, org_id, return_to FROM sso_sign_ins
                    WHERE state_hash = ? AND browser_hash = ? AND expires_at > now() AND user_id IS NOT NULL
                    """, (row, index) -> new Completed(row.getObject(1, UUID.class), row.getObject(2, UUID.class),
                            row.getString(3)), stateHash, browserHash).stream().findFirst()
                    .orElseThrow(() -> failed("expired"));
        }
        var connection = connections.find(pending.org()).filter(SsoConnections.Connection::enabled)
                .orElseThrow(() -> failed("connection_disabled"));
        OidcClient.Identity identity;
        try {
            var discovery = oidc.discover(connection.issuer());
            identity = oidc.exchange(discovery, connection.clientId(), secrets.open(pending.org(), connection.sealedSecret()),
                    connections.redirectUri(), code, pending.verifier(), pending.nonce());
        } catch (OidcClient.Refused refused) {
            refuse(pending.org(), refused.reason());
            if (refused.reason().endsWith("unreachable") || refused.reason().equals("discovery_failed")) throw unavailable();
            throw failed(refused.reason());
        }
        String email = identity.email() == null ? null : identity.email().strip().toLowerCase(Locale.ROOT);
        if (email == null || email.isEmpty() || email.length() > 254) {
            refuse(pending.org(), "no_email");
            throw failed("no_email");
        }
        if (Boolean.FALSE.equals(identity.emailVerified())) {
            refuse(pending.org(), "email_unverified");
            throw failed("email_unverified");
        }
        if (!domains.covers(pending.org(), email)) {
            refuse(pending.org(), "domain_not_covered");
            throw failed("domain_not_covered");
        }
        return transactions.execute(status -> {
            UUID user = account(connection, identity, email);
            boolean deprovisioned = Boolean.TRUE.equals(database.queryForObject("""
                    SELECT EXISTS(SELECT 1 FROM org_scim_users WHERE org_id = ? AND user_id = ? AND (NOT active OR deleted_at IS NOT NULL))
                    """, Boolean.class, pending.org(), user));
            boolean member = Boolean.TRUE.equals(database.queryForObject(
                    "SELECT EXISTS(SELECT 1 FROM memberships WHERE org_id = ? AND user_id = ?)", Boolean.class, pending.org(), user));
            if (!member && deprovisioned) {
                throw new ApiException(HttpStatus.FORBIDDEN, "sso_deprovisioned",
                        "Your organisation's identity provider removed your access.", Map.of());
            }
            boolean joined = !member && provisioning.addMember(pending.org(), user, connection.defaultRole(), user,
                    AuditWriter.ActorKind.USER, "sso");
            database.update("UPDATE sso_sign_ins SET user_id = ? WHERE state_hash = ?", user, stateHash);
            var data = new LinkedHashMap<String, Object>();
            data.put("issuer", connection.issuer());
            data.put("joined", joined);
            audit.record(new RequestContext(user, null, pending.org(), null), AuditWriter.ActorKind.USER, null,
                    "auth.sso_sign_in", "user", user, json.valueToTree(data));
            return new Completed(user, pending.org(), pending.returnTo());
        });
    }

    /** The sign-in's state is used up once the session is open. */
    public void finish(String state) {
        database.update("DELETE FROM sso_sign_ins WHERE state_hash = ?", hash(state));
    }

    @Scheduled(fixedDelay = 3_600_000)
    void clearExpired() {
        database.update("DELETE FROM sso_sign_ins WHERE expires_at <= now()");
    }

    /**
     * The account behind the identity: by the provider's subject, else by address (the org verified the domain, so its
     * provider speaks for the address), else a new account without a password (just-in-time provisioning). A deleted
     * account stays deleted (`403 account_deleted`).
     */
    private UUID account(SsoConnections.Connection connection, OidcClient.Identity identity, String email) {
        var linked = database.queryForList("SELECT user_id FROM sso_identities WHERE issuer = ? AND subject = ?", UUID.class,
                connection.issuer(), identity.subject()).stream().findFirst();
        UUID user = linked.orElseGet(() -> database.queryForList("SELECT id FROM users WHERE lower(email) = ?", UUID.class, email)
                .stream().findFirst().orElse(null));
        if (user == null) {
            UUID created = Ids.newId();
            String name = name(identity.name(), email);
            String locale = identity.locale() == null || identity.locale().isBlank() || identity.locale().length() > 64
                    ? "en" : identity.locale();
            database.update("""
                    INSERT INTO users (id, auth_subject, email, name, locale) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
                    """, created, "sso:" + created, email, name, locale);
            user = database.queryForObject("SELECT id FROM users WHERE lower(email) = ?", UUID.class, email);
            if (user.equals(created)) {
                audit.record(new RequestContext(user, null, null, null), AuditWriter.ActorKind.USER, null, "user.created",
                        "user", user, json.valueToTree(Map.of("via", "sso", "orgId", connection.org().toString())));
            }
        }
        if (Boolean.TRUE.equals(database.queryForObject("SELECT deleted_at IS NOT NULL FROM users WHERE id = ?", Boolean.class, user))) {
            throw new ApiException(HttpStatus.FORBIDDEN, "account_deleted", "This account has been deleted.", Map.of());
        }
        database.update("""
                INSERT INTO sso_identities (issuer, subject, user_id, org_id, last_sign_in_at) VALUES (?, ?, ?, ?, now())
                ON CONFLICT (issuer, subject) DO UPDATE SET last_sign_in_at = now()
                """, connection.issuer(), identity.subject(), user, connection.org());
        return user;
    }

    /** The provider's name, kept to the contract's 120 characters and the name rule (TF-176); else the address. */
    static String name(String given, String email) {
        if (given == null || given.isBlank()) return email;
        String name = given.strip();
        if (name.length() > 120) name = name.substring(0, Character.isHighSurrogate(name.charAt(119)) ? 119 : 120);
        try {
            return TextInput.name(name, "name");
        } catch (ApiException unsafe) {
            return email;
        }
    }

    /** A refused sign-in, in the org's audit (reason only), in its own transaction. */
    private void refuse(UUID org, String reason) {
        LOG.info("SSO sign-in refused for org {}: {}", org, reason);
        transactions.executeWithoutResult(status -> audit.record(new RequestContext(null, null, org, null),
                AuditWriter.ActorKind.SYSTEM, null, "auth.sso_sign_in_failed", "org", org,
                json.valueToTree(Map.of("reason", reason))));
    }

    private static ApiException failed(String reason) {
        return new ApiException(HttpStatus.BAD_REQUEST, "sso_failed", "The sign-in with your organisation didn't work. Try again.",
                Map.of("reason", reason));
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.BAD_GATEWAY, "sso_unavailable",
                "Your organisation's sign-in service couldn't be reached. Try again in a moment.", Map.of());
    }

    static String random(int bytes) {
        byte[] value = new byte[bytes];
        RANDOM.nextBytes(value);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(value);
    }

    static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
