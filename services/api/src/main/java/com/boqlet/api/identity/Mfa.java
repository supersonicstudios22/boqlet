package com.boqlet.api.identity;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.http.ApiException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Review D-47: a second sign-in factor. A person adds an authenticator (TOTP): {@link #start} makes a key, {@link
 * #confirm} proves they hold it and returns ten one-time recovery codes (shown once, stored hashed); from then on
 * native sign-in asks for a code ({@link #verify}: a TOTP code, each used once, or a recovery code, used up). Platform
 * admins must have one to use the admin console ({@code boqlet.auth.platform-admin-mfa}, on unless a test or local
 * stack turns it off); an org may require one of its members ({@code OrgSettings.requireMfa}).
 */
@Service
public class Mfa {
    public static final int RECOVERY_CODES = 10;
    private static final SecureRandom RANDOM = new SecureRandom();
    private final JdbcTemplate database;
    private final Clock clock;
    private final boolean adminRequired;
    private final AuditWriter audit;

    @Autowired
    Mfa(JdbcTemplate database, AuditWriter audit, @Value("${boqlet.auth.platform-admin-mfa:true}") boolean adminRequired) {
        this(database, audit, Clock.systemUTC(), adminRequired);
    }

    Mfa(JdbcTemplate database, AuditWriter audit, Clock clock, boolean adminRequired) {
        this.database = database;
        this.audit = audit;
        this.clock = clock;
        this.adminRequired = adminRequired;
    }

    public record Started(String secret, String uri) {}

    public record Status(boolean enabled, int recoveryCodesLeft) {}

    /** Whether platform admins need a second factor to use the admin console. */
    public boolean adminRequired() {
        return adminRequired;
    }

    public boolean enabled(UUID user) {
        return Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM user_mfa WHERE user_id = ? AND confirmed_at IS NOT NULL)", Boolean.class, user));
    }

    public Status status(UUID user) {
        var rows = database.query("SELECT confirmed_at IS NOT NULL AS on_, cardinality(recovery_hashes) AS left_ FROM user_mfa WHERE user_id = ?",
                (row, i) -> new Status(row.getBoolean("on_"), row.getInt("left_")), user);
        return rows.isEmpty() || !rows.getFirst().enabled() ? new Status(false, 0) : rows.getFirst();
    }

    /** A new key, replacing an unconfirmed one; refused while a confirmed one exists (remove it first). */
    @Transactional
    public Started start(UUID user, String email) {
        if (enabled(user)) throw failure(HttpStatus.CONFLICT, "mfa_enabled", "Two-step sign-in is already on. Turn it off first.");
        String secret = Totp.newSecret();
        database.update("""
                INSERT INTO user_mfa (user_id, secret) VALUES (?, ?)
                ON CONFLICT (user_id) DO UPDATE SET secret = EXCLUDED.secret, confirmed_at = NULL, last_step = 0,
                    recovery_hashes = '{}', updated_at = now()
                """, user, secret);
        return new Started(secret, Totp.uri(secret, email));
    }

    /** Proves the key with a code from the app; turns the factor on and returns the recovery codes (once). */
    @Transactional
    public List<String> confirm(UUID user, String code) {
        var pending = database.query("SELECT secret, last_step FROM user_mfa WHERE user_id = ? AND confirmed_at IS NULL FOR UPDATE",
                (row, i) -> new Object[]{row.getString("secret"), row.getLong("last_step")}, user);
        if (pending.isEmpty()) throw failure(HttpStatus.CONFLICT, "mfa_not_started", "Start adding an authenticator first.");
        long step = Totp.matchingStep((String) pending.getFirst()[0], code, now(), (Long) pending.getFirst()[1]);
        if (step < 0) throw failure(HttpStatus.BAD_REQUEST, "mfa_invalid", "That code is not right. Enter the code your app shows now.");
        var codes = recoveryCodes();
        database.update("UPDATE user_mfa SET confirmed_at = now(), last_step = ?, recovery_hashes = ?, updated_at = now() WHERE user_id = ?",
                step, codes.stream().map(Mfa::hash).toArray(String[]::new), user);
        audited(user, "user.mfa_enabled");
        return codes;
    }

    /** Turns the factor off; needs a current code (or a recovery code), so a stolen session alone can't. */
    @Transactional
    public void disable(UUID user, String code) {
        if (!enabled(user)) return;
        if (!verify(user, code)) throw failure(HttpStatus.BAD_REQUEST, "mfa_invalid", "That code is not right.");
        database.update("DELETE FROM user_mfa WHERE user_id = ?", user);
        audited(user, "user.mfa_disabled");
    }

    /** New recovery codes for a person with the factor on (the old ones stop working); needs a current code. */
    @Transactional
    public List<String> regenerate(UUID user, String code) {
        if (!enabled(user)) throw failure(HttpStatus.CONFLICT, "mfa_not_enabled", "Two-step sign-in is off.");
        if (!verify(user, code)) throw failure(HttpStatus.BAD_REQUEST, "mfa_invalid", "That code is not right.");
        var codes = recoveryCodes();
        database.update("UPDATE user_mfa SET recovery_hashes = ?, updated_at = now() WHERE user_id = ?",
                codes.stream().map(Mfa::hash).toArray(String[]::new), user);
        audited(user, "user.mfa_recovery_codes_regenerated");
        return codes;
    }

    /**
     * QA BUG-013: a change to the second factor is an account security event. Like a takeover (F01 §10) it is written
     * into each of the person's orgs, so an owner (whose org may require the factor) sees who turned it off; a person
     * in no org gets an account event.
     */
    private void audited(UUID user, String action) {
        var orgs = database.queryForList("SELECT org_id FROM memberships WHERE user_id = ? ORDER BY org_id", UUID.class, user);
        if (orgs.isEmpty()) orgs = java.util.Collections.singletonList(null);
        for (UUID org : orgs) {
            audit.record(new RequestContext(user, null, org, null), AuditWriter.ActorKind.USER, null, action, "user", user, null);
        }
    }

    /** A sign-in's second factor: a TOTP code not used before, or an unused recovery code (used up). */
    @Transactional
    public boolean verify(UUID user, String code) {
        if (code == null) return false;
        String given = code.replace(" ", "").replace("-", "").trim();
        var rows = database.query("""
                SELECT secret, last_step, recovery_hashes FROM user_mfa WHERE user_id = ? AND confirmed_at IS NOT NULL FOR UPDATE
                """, (row, i) -> new Object[]{row.getString("secret"), row.getLong("last_step"),
                (String[]) row.getArray("recovery_hashes").getArray()}, user);
        if (rows.isEmpty()) return false;
        long step = Totp.matchingStep((String) rows.getFirst()[0], given, now(), (Long) rows.getFirst()[1]);
        if (step >= 0) {
            database.update("UPDATE user_mfa SET last_step = ?, updated_at = now() WHERE user_id = ?", step, user);
            return true;
        }
        String hashed = hash(given.toUpperCase(java.util.Locale.ROOT));
        var left = new ArrayList<String>();
        boolean used = false;
        for (String h : (String[]) rows.getFirst()[2]) {
            if (!used && Totp.constantTimeEquals(h, hashed)) used = true;
            else left.add(h);
        }
        if (used) database.update("UPDATE user_mfa SET recovery_hashes = ?, updated_at = now() WHERE user_id = ?", left.toArray(String[]::new), user);
        return used;
    }

    private long now() {
        return Totp.step(clock.instant().getEpochSecond());
    }

    private static List<String> recoveryCodes() {
        String alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        var out = new ArrayList<String>();
        for (int n = 0; n < RECOVERY_CODES; n++) {
            var code = new StringBuilder();
            for (int i = 0; i < 10; i++) code.append(alphabet.charAt(RANDOM.nextInt(alphabet.length())));
            out.add(code.substring(0, 5) + "-" + code.substring(5));
        }
        return out;
    }

    static String hash(String recoveryCode) {
        try {
            String normal = recoveryCode.replace("-", "").toUpperCase(java.util.Locale.ROOT);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(normal.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    static ApiException failure(HttpStatus status, String code, String message) {
        return new ApiException(status, code, message, Map.of());
    }
}
