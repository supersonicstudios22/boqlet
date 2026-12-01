package com.boqlet.api.scim;

import static com.boqlet.contract.model.OrgRole.ADMIN;
import static com.boqlet.contract.model.OrgRole.OWNER;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.model.ScimTokenCreated;
import com.boqlet.contract.model.ScimTokenInfo;
import com.boqlet.contract.model.UserRef;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Review D-51: an org's SCIM bearer token. Owners make it (shown once; only its sha256 is kept) and revoke it; owners and
 * admins see when it was made and last used. One active token per org: a new one revokes the last.
 */
@Service
public class ScimTokens {
    static final String PREFIX = "scim_";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcTemplate database;
    private final OrgAccess access;
    private final AuditWriter audit;
    private final ObjectMapper json;
    private final String baseUrl;

    ScimTokens(JdbcTemplate database, OrgAccess access, AuditWriter audit, ObjectMapper json,
               @Value("${BOQLET_APP_URL:}") String appUrl) {
        this.database = database;
        this.access = access;
        this.audit = audit;
        this.json = json;
        this.baseUrl = appUrl.replaceAll("/+$", "") + "/api/v1/scim/v2";
    }

    /** The SCIM base URL the identity provider is given (the edge routes `/api/v1` to the API). */
    public String baseUrl() {
        return baseUrl;
    }

    public Optional<ScimTokenInfo> info(UUID org, UUID actor) {
        OrgAccess.checkRole(access.require(org, actor).role(), OWNER, ADMIN);
        return database.query("""
                SELECT t.created_at, t.last_used_at, u.id AS user_id, u.name, u.email FROM org_scim_tokens t
                LEFT JOIN users u ON u.id = t.created_by AND u.deleted_at IS NULL
                WHERE t.org_id = ? AND t.revoked_at IS NULL
                """, (row, index) -> {
            var info = new ScimTokenInfo(row.getObject("created_at", OffsetDateTime.class), baseUrl)
                    .lastUsedAt(row.getObject("last_used_at", OffsetDateTime.class));
            UUID by = row.getObject("user_id", UUID.class);
            if (by != null) info.setCreatedBy(new UserRef(by, row.getString("name")).email(row.getString("email")));
            return info;
        }, org).stream().findFirst();
    }

    @Transactional
    public ScimTokenCreated create(UUID org, UUID actor) {
        access.lock(org, actor, OWNER);
        int revoked = database.update("UPDATE org_scim_tokens SET revoked_at = now() WHERE org_id = ? AND revoked_at IS NULL", org);
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String token = PREFIX + Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        UUID id = Ids.newId();
        var created = database.queryForObject("""
                INSERT INTO org_scim_tokens (id, org_id, token_hash, created_by) VALUES (?, ?, ?, ?) RETURNING created_at
                """, OffsetDateTime.class, id, org, hash(token), actor);
        record(org, actor, "scim.token_created", Map.of("tokenId", id.toString(), "replaced", revoked > 0));
        var answer = new ScimTokenCreated(created, baseUrl, token);
        info(org, actor).map(ScimTokenInfo::getCreatedBy).ifPresent(answer::setCreatedBy);
        return answer;
    }

    @Transactional
    public void revoke(UUID org, UUID actor) {
        access.lock(org, actor, OWNER);
        if (database.update("UPDATE org_scim_tokens SET revoked_at = now() WHERE org_id = ? AND revoked_at IS NULL", org) > 0) {
            record(org, actor, "scim.token_revoked", Map.of());
        }
    }

    /** The token's org and id, for an `Authorization: Bearer` header; empty for a missing, unknown or revoked token. */
    public Optional<Caller> authenticate(String authorization) {
        if (authorization == null || !authorization.regionMatches(true, 0, "Bearer ", 0, 7)) return Optional.empty();
        String token = authorization.substring(7).strip();
        if (!token.startsWith(PREFIX) || token.length() > 100) return Optional.empty();
        var caller = database.query("""
                SELECT t.id, t.org_id, t.last_used_at IS NULL OR t.last_used_at < now() - interval '1 minute' AS stale
                FROM org_scim_tokens t JOIN orgs o ON o.id = t.org_id
                WHERE t.token_hash = ? AND t.revoked_at IS NULL AND o.status <> 'deleting'
                """, (row, index) -> new Seen(new Caller(row.getObject("id", UUID.class), row.getObject("org_id", UUID.class)),
                        row.getBoolean("stale")), hash(token)).stream().findFirst();
        caller.filter(Seen::stale).ifPresent(seen ->
                database.update("UPDATE org_scim_tokens SET last_used_at = now() WHERE id = ?", seen.caller().token()));
        return caller.map(Seen::caller);
    }

    /** Who calls: the org's token. */
    public record Caller(UUID token, UUID org) {}

    private record Seen(Caller caller, boolean stale) {}

    private void record(UUID org, UUID actor, String action, Map<String, ?> data) {
        audit.record(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, null, action, "org", org,
                json.valueToTree(data));
    }

    static String hash(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }
}
