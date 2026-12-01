package com.boqlet.api.identity.sso;

import static com.boqlet.contract.model.OrgRole.ADMIN;
import static com.boqlet.contract.model.OrgRole.OWNER;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.model.OrgRole;
import com.boqlet.contract.model.SsoConnection;
import com.boqlet.contract.model.SsoConnectionUpdate;
import com.boqlet.contract.model.SsoDefaultRole;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Review D-51: an org's OIDC connection. Owners configure it, owners and admins read it (never its client secret).
 * Saving reads the issuer's discovery document first, outside the transaction, so a typo is caught when it is made
 * and not at someone's sign-in.
 */
@Service
public class SsoConnections {
    private final JdbcTemplate database;
    private final OrgAccess access;
    private final OrgDomains domains;
    private final OidcClient oidc;
    private final SecretBox secrets;
    private final AuditWriter audit;
    private final ObjectMapper json;
    private final TransactionTemplate transactions;
    private final String appUrl;

    SsoConnections(JdbcTemplate database, OrgAccess access, OrgDomains domains, OidcClient oidc, SecretBox secrets,
                   AuditWriter audit, ObjectMapper json, TransactionTemplate transactions,
                   @Value("${BOQLET_APP_URL:}") String appUrl) {
        this.database = database;
        this.access = access;
        this.domains = domains;
        this.oidc = oidc;
        this.secrets = secrets;
        this.audit = audit;
        this.json = json;
        this.transactions = transactions;
        this.appUrl = appUrl.replaceAll("/+$", "");
    }

    /** A stored connection, for sign-in (the secret still sealed). */
    public record Connection(UUID org, String issuer, String clientId, String sealedSecret, OrgRole defaultRole,
                             boolean enabled, boolean enforced) {}

    /** The redirect URI every connection registers: the app's callback page. */
    public String redirectUri() {
        return appUrl + "/sso/callback";
    }

    public Optional<SsoConnection> get(UUID org, UUID actor) {
        OrgAccess.checkRole(access.require(org, actor).role(), OWNER, ADMIN);
        return find(org).map(this::view);
    }

    public SsoConnection put(UUID org, UUID actor, SsoConnectionUpdate update) {
        OrgAccess.checkRole(access.require(org, actor).role(), OWNER);
        boolean enabled = Boolean.TRUE.equals(update.getEnabled());
        boolean enforced = Boolean.TRUE.equals(update.getEnforced());
        if (enforced && !enabled) throw invalid("Requiring SSO needs SSO turned on.");
        String issuer = update.getIssuer().strip();
        String clientId = update.getClientId().strip();
        if (clientId.isEmpty()) throw invalid("Enter the client ID.");
        oidc.forget(issuer);
        OidcClient.Discovery discovery;
        try {
            discovery = oidc.discover(issuer);
        } catch (OidcClient.Refused refused) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "sso_discovery_failed",
                    "The issuer's discovery document couldn't be used: " + refused.getMessage(), Map.of("reason", refused.reason()));
        }
        String secret = update.getClientSecret() == null || update.getClientSecret().isBlank() ? null : update.getClientSecret();
        String sealed = secret == null ? null : secrets.seal(org, secret);
        return transactions.execute(status -> {
            access.lock(org, actor, OWNER);
            var before = find(org);
            if (sealed == null && before.isEmpty()) throw invalid("Enter the client secret.");
            if (enabled && !domains.anyVerified(org)) {
                throw new ApiException(HttpStatus.CONFLICT, "sso_needs_domain", "Verify a domain before turning SSO on.", Map.of());
            }
            database.update("""
                    INSERT INTO org_sso_connections (org_id, issuer, client_id, client_secret, default_role, enabled, enforced, created_by)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT (org_id) DO UPDATE SET issuer = excluded.issuer, client_id = excluded.client_id,
                        client_secret = coalesce(?, org_sso_connections.client_secret), default_role = excluded.default_role,
                        enabled = excluded.enabled, enforced = excluded.enforced, updated_at = now()
                    """, org, discovery.issuer(), clientId, sealed == null ? before.get().sealedSecret() : sealed,
                    update.getDefaultRole().getValue(), enabled, enforced, actor, sealed);
            var data = new LinkedHashMap<String, Object>();
            data.put("issuer", discovery.issuer());
            data.put("clientId", clientId);
            data.put("defaultRole", update.getDefaultRole().getValue());
            data.put("enabled", enabled);
            data.put("enforced", enforced);
            data.put("secretChanged", sealed != null);
            data.put("created", before.isEmpty());
            record(org, actor, "sso.connection_saved", data);
            return view(find(org).orElseThrow());
        });
    }

    public void delete(UUID org, UUID actor) {
        transactions.executeWithoutResult(status -> {
            access.lock(org, actor, OWNER);
            if (database.update("DELETE FROM org_sso_connections WHERE org_id = ?", org) == 1) {
                record(org, actor, "sso.connection_deleted", Map.of());
            }
        });
    }

    /** The enabled connection of the org that verified the address's domain (active orgs only). */
    public Optional<Connection> forEmail(String email) {
        String domain = OrgDomains.domainOf(email);
        if (domain == null) return Optional.empty();
        return database.query("""
                SELECT c.* FROM org_sso_connections c
                JOIN org_domains d ON d.org_id = c.org_id AND d.domain = ? AND d.verified_at IS NOT NULL
                JOIN orgs o ON o.id = c.org_id AND o.status = 'active'
                WHERE c.enabled
                """, SsoConnections::map, domain).stream().findFirst();
    }

    /** Whether password sign-in is refused for the address (`403 sso_required`). */
    public boolean enforcedFor(String email) {
        return forEmail(email).map(Connection::enforced).orElse(false);
    }

    public Optional<Connection> find(UUID org) {
        return database.query("SELECT * FROM org_sso_connections WHERE org_id = ?", SsoConnections::map, org).stream().findFirst();
    }

    /** The role SCIM and SSO give a new member: the connection's default, else `member`. */
    public OrgRole defaultRole(UUID org) {
        return find(org).map(Connection::defaultRole).orElse(OrgRole.MEMBER);
    }

    private SsoConnection view(Connection connection) {
        var updated = database.queryForObject("SELECT updated_at FROM org_sso_connections WHERE org_id = ?",
                OffsetDateTime.class, connection.org());
        return new SsoConnection(connection.issuer(), connection.clientId(), connection.sealedSecret() != null,
                SsoDefaultRole.fromValue(connection.defaultRole().getValue()), connection.enabled(), connection.enforced(),
                redirectUri()).updatedAt(updated);
    }

    private void record(UUID org, UUID actor, String action, Map<String, ?> data) {
        audit.record(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, null, action, "org", org,
                json.valueToTree(data));
    }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", message, Map.of());
    }

    private static Connection map(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new Connection(row.getObject("org_id", UUID.class), row.getString("issuer"), row.getString("client_id"),
                row.getString("client_secret"), OrgRole.fromValue(row.getString("default_role")), row.getBoolean("enabled"),
                row.getBoolean("enforced"));
    }
}
