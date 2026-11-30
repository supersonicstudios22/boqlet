package com.boqlet.api.identity;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.contract.model.LegalDocument;
import com.boqlet.contract.model.TermsAcceptance;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.time.OffsetDateTime;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The terms of use and the privacy notice (review D-10): Markdown the platform admin publishes,
 * a new version per publish; none published is version 0, a placeholder. Accounts record the terms
 * version they accepted; a newer one (1 or later) asks them to accept again.
 */
@Service
public class LegalDocuments {
    public static final String TERMS = "terms";
    public static final String PRIVACY = "privacy";

    private final JdbcTemplate database;
    private final AuditWriter audit;

    LegalDocuments(JdbcTemplate database, AuditWriter audit) {
        this.database = database;
        this.audit = audit;
    }

    public LegalDocument current(String kind) {
        return database.query("""
                SELECT version, body, published_at FROM legal_documents WHERE kind = ? ORDER BY version DESC LIMIT 1
                """, (row, index) -> new LegalDocument(LegalDocument.KindEnum.fromValue(kind), row.getInt("version"))
                        .body(row.getString("body")).publishedAt(row.getObject("published_at", OffsetDateTime.class)), kind)
                .stream().findFirst().orElse(new LegalDocument(LegalDocument.KindEnum.fromValue(kind), 0));
    }

    public int currentVersion(String kind) {
        Integer version = database.queryForObject("SELECT max(version) FROM legal_documents WHERE kind = ?", Integer.class, kind);
        return version == null ? 0 : version;
    }

    /** Whether either text is still a placeholder (the admin console warns before opening sign-up). */
    public boolean placeholders() {
        return currentVersion(TERMS) == 0 || currentVersion(PRIVACY) == 0;
    }

    /** Publishes the next version; serialised per kind, so two publishes can't take one number. */
    @Transactional
    public LegalDocument publish(String kind, String body, UUID by) {
        if (body == null || body.isBlank() || body.length() > 200_000) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", "The text is 1 to 200,000 characters.", Map.of());
        }
        database.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))::text", String.class, "legal:" + kind);
        database.update("""
                INSERT INTO legal_documents (kind, version, body, published_by)
                SELECT ?, coalesce(max(version), 0) + 1, ?, ? FROM legal_documents WHERE kind = ?
                """, kind, body.strip(), by, kind);
        return current(kind);
    }

    /** What `Me.terms` says: the published version, the accepted one, and whether to ask again. */
    public TermsAcceptance acceptance(UUID user) {
        int current = currentVersion(TERMS);
        record Accepted(Integer version, OffsetDateTime at) {}
        var accepted = database.queryForObject("SELECT terms_version, terms_accepted_at FROM users WHERE id = ?",
                (row, index) -> new Accepted((Integer) row.getObject("terms_version"), row.getObject("terms_accepted_at", OffsetDateTime.class)),
                user);
        boolean required = current >= 1 && (accepted.version() == null || accepted.version() < current);
        return new TermsAcceptance(current, required).accepted(accepted.version()).acceptedAt(accepted.at());
    }

    /**
     * Records that the account accepted the terms in `shown` (the version the person read; null: the
     * current one), in the caller's transaction. `409 terms_changed` when another version is current.
     */
    public void accept(UUID user, Integer shown, String via) {
        int current = currentVersion(TERMS);
        if (shown != null && shown != current) {
            throw new ApiException(HttpStatus.CONFLICT, "terms_changed",
                    "The terms were updated since you opened this page. Read them again.", Map.of("current", current));
        }
        database.update("UPDATE users SET terms_version = ?, terms_accepted_at = now() WHERE id = ?", current, user);
        audit.record(new RequestContext(user, null, null, null), AuditWriter.ActorKind.USER, null, "user.terms_accepted", "user", user,
                JsonNodeFactory.instance.objectNode().put("termsVersion", current)
                        .put("privacyVersion", currentVersion(PRIVACY)).put("via", via));
    }
}
