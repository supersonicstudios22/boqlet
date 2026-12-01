package com.boqlet.api.identity.sso;

import static com.boqlet.contract.model.OrgRole.ADMIN;
import static com.boqlet.contract.model.OrgRole.OWNER;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.model.OrgDomain;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.IDN;
import java.security.SecureRandom;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * Review D-51: the email domains an org claims and proves with a DNS TXT record. SSO routes an address to its org only
 * through a verified domain, and SCIM provisions only addresses in one: an org can't take over addresses it doesn't
 * control. A verified domain belongs to one org (a partial unique index); claiming one another org verified is
 * `409 domain_taken`.
 */
@Service
public class OrgDomains {
    static final String TXT_PREFIX = "_boqlet-verification.";
    static final String TXT_VALUE = "boqlet-domain-verification=";
    private static final Pattern DOMAIN = Pattern.compile("(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z0-9-]{2,63}");
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final String VIEW = "domain, verification_token, verified_at, created_at";

    private final JdbcTemplate database;
    private final OrgAccess access;
    private final AuditWriter audit;
    private final ObjectMapper json;
    private final DomainVerifier verifier;
    private final TransactionTemplate transactions;

    OrgDomains(JdbcTemplate database, OrgAccess access, AuditWriter audit, ObjectMapper json, DomainVerifier verifier,
               TransactionTemplate transactions) {
        this.database = database;
        this.access = access;
        this.audit = audit;
        this.json = json;
        this.verifier = verifier;
        this.transactions = transactions;
    }

    public List<OrgDomain> list(UUID org, UUID actor) {
        OrgAccess.checkRole(access.require(org, actor).role(), OWNER, ADMIN);
        return database.query("SELECT " + VIEW + " FROM org_domains WHERE org_id = ? ORDER BY domain", OrgDomains::map, org);
    }

    public OrgDomain add(UUID org, UUID actor, String raw) {
        String domain = normalize(raw);
        return transactions.execute(status -> {
            access.lock(org, actor, OWNER);
            if (verifiedOrg(domain).filter(owner -> !owner.equals(org)).isPresent()) throw taken();
            byte[] bytes = new byte[18];
            RANDOM.nextBytes(bytes);
            int added = database.update("""
                    INSERT INTO org_domains (org_id, domain, verification_token, created_by) VALUES (?, ?, ?, ?)
                    ON CONFLICT (org_id, domain) DO NOTHING
                    """, org, domain, Base64.getUrlEncoder().withoutPadding().encodeToString(bytes), actor);
            if (added == 1) record(org, actor, "org.domain_added", Map.of("domain", domain));
            return one(org, domain);
        });
    }

    /** Looks the record up first, outside any transaction (DNS can take seconds), then marks the domain verified. */
    public OrgDomain verify(UUID org, UUID actor, String raw) {
        String domain = normalize(raw);
        OrgAccess.checkRole(access.require(org, actor).role(), OWNER);
        OrgDomain current = one(org, domain);
        if (current.getVerified()) return current;
        if (verifiedOrg(domain).isPresent()) throw taken();
        if (!verifier.hasTxtRecord(current.getTxtName(), current.getTxtValue())) {
            throw new ApiException(HttpStatus.CONFLICT, "domain_not_verified",
                    "The TXT record wasn't found. DNS changes can take a while; try again later.",
                    Map.of("txtName", current.getTxtName(), "txtValue", current.getTxtValue()));
        }
        return transactions.execute(status -> {
            access.lock(org, actor, OWNER);
            try {
                database.update("UPDATE org_domains SET verified_at = now() WHERE org_id = ? AND domain = ? AND verified_at IS NULL",
                        org, domain);
            } catch (DuplicateKeyException another) {
                throw taken();
            }
            record(org, actor, "org.domain_verified", Map.of("domain", domain));
            return one(org, domain);
        });
    }

    public void remove(UUID org, UUID actor, String raw) {
        String domain = normalize(raw);
        transactions.executeWithoutResult(status -> {
            access.lock(org, actor, OWNER);
            OrgDomain current = one(org, domain);
            boolean enabled = Boolean.TRUE.equals(database.query(
                    "SELECT enabled FROM org_sso_connections WHERE org_id = ?", (row, i) -> row.getBoolean(1), org)
                    .stream().findFirst().orElse(false));
            long verified = database.queryForObject(
                    "SELECT count(*) FROM org_domains WHERE org_id = ? AND verified_at IS NOT NULL", Long.class, org);
            if (enabled && current.getVerified() && verified <= 1) {
                throw new ApiException(HttpStatus.CONFLICT, "sso_needs_domain",
                        "SSO is on: it needs a verified domain. Turn it off first.", Map.of());
            }
            database.update("DELETE FROM org_domains WHERE org_id = ? AND domain = ?", org, domain);
            record(org, actor, "org.domain_removed", Map.of("domain", domain, "wasVerified", current.getVerified()));
        });
    }

    /** The active or suspended org that verified the domain. */
    public Optional<UUID> verifiedOrg(String domain) {
        return database.queryForList("""
                SELECT d.org_id FROM org_domains d JOIN orgs o ON o.id = d.org_id
                WHERE d.domain = ? AND d.verified_at IS NOT NULL AND o.status <> 'deleting'
                """, UUID.class, domain).stream().findFirst();
    }

    /** Whether the address is in one of the org's verified domains. */
    public boolean covers(UUID org, String email) {
        String domain = domainOf(email);
        return domain != null && Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM org_domains WHERE org_id = ? AND domain = ? AND verified_at IS NOT NULL)
                """, Boolean.class, org, domain));
    }

    public boolean anyVerified(UUID org) {
        return Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM org_domains WHERE org_id = ? AND verified_at IS NOT NULL)", Boolean.class, org));
    }

    /** The lower-case domain of an address, or null when it has none. */
    public static String domainOf(String email) {
        if (email == null) return null;
        int at = email.lastIndexOf('@');
        if (at < 1 || at == email.length() - 1) return null;
        try {
            return IDN.toASCII(email.substring(at + 1).strip(), IDN.ALLOW_UNASSIGNED).toLowerCase(Locale.ROOT);
        } catch (IllegalArgumentException invalid) {
            return null;
        }
    }

    static String normalize(String raw) {
        String domain;
        try {
            domain = raw == null ? "" : IDN.toASCII(raw.strip().replaceAll("\\.$", ""), IDN.ALLOW_UNASSIGNED).toLowerCase(Locale.ROOT);
        } catch (IllegalArgumentException invalid) {
            domain = "";
        }
        if (!DOMAIN.matcher(domain).matches()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_domain", "Enter a domain such as example.com.", Map.of());
        }
        return domain;
    }

    private OrgDomain one(UUID org, String domain) {
        return database.query("SELECT " + VIEW + " FROM org_domains WHERE org_id = ? AND domain = ?", OrgDomains::map, org, domain)
                .stream().findFirst().orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "not_found",
                        ApiException.NOT_FOUND_MESSAGE, Map.of()));
    }

    private void record(UUID org, UUID actor, String action, Map<String, ?> data) {
        audit.record(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, null, action, "org", org,
                json.valueToTree(data));
    }

    private static ApiException taken() {
        return new ApiException(HttpStatus.CONFLICT, "domain_taken", "Another organisation has verified this domain.", Map.of());
    }

    private static OrgDomain map(ResultSet row, int index) throws SQLException {
        String domain = row.getString("domain");
        var verifiedAt = row.getObject("verified_at", OffsetDateTime.class);
        return new OrgDomain(domain, verifiedAt != null, TXT_PREFIX + domain, TXT_VALUE + row.getString("verification_token"),
                row.getObject("created_at", OffsetDateTime.class)).verifiedAt(verifiedAt);
    }
}
