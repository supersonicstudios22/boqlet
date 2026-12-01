package com.boqlet.pricing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.pricing.PricingApi.RateBatch;
import com.boqlet.pricing.PricingApi.RateEntry;
import com.boqlet.pricing.PricingApi.RateEntryInput;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * D-60: the firm's rate list, a rate per item code and unit from a date. An estimate prices a line whose code (in
 * the BoQ's grouping classification) and unit match an entry with the entry in force on its date, in the
 * estimate's currency (no exchange rates). The firm keeps the list; nothing is guessed: a line without a code, or
 * with a code the list doesn't have, stays unpriced (P33).
 */
@Service
class RateList {
    static final int MAX_BATCH = 5000;
    private final JdbcTemplate database;
    private final PricingAccess access;
    private final AuditWriter audit;

    RateList(JdbcTemplate database, PricingAccess access, AuditWriter audit) {
        this.database = database;
        this.access = access;
        this.audit = audit;
    }

    /** The entry an estimate uses for a code and unit (`EstimateMath.unitKey`). */
    record Key(String code, String unitKey) {}

    public List<RateEntry> list(UUID org, UUID actor, String query) {
        access.member(org, actor);
        return entries(org, query);
    }

    @Transactional
    public List<RateEntry> batch(UUID org, UUID actor, RateBatch batch) {
        var member = access.priceEditor(org, actor);
        var upsert = batch.upsert() == null ? List.<RateEntryInput>of() : batch.upsert();
        var delete = batch.delete() == null ? List.<UUID>of() : batch.delete();
        if (upsert.size() > MAX_BATCH || delete.size() > MAX_BATCH) {
            throw PricingAccess.invalid("invalid_body", "At most 5000 entries at once.", Map.of());
        }
        String defaultCurrency = member.org().getSettings() == null ? null : member.org().getSettings().getDefaultCurrency();
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        database.queryForObject("SELECT pg_advisory_xact_lock(hashtextextended(?, 0))", Object.class, "pricing-rates:" + org);
        for (UUID id : delete) database.update("DELETE FROM pricing.rates WHERE id = ? AND org_id = ?", id, org);
        var seen = new HashSet<String>();
        for (int i = 0; i < upsert.size(); i++) {
            var input = upsert.get(i);
            var row = valid(input, i, defaultCurrency, today);
            if (!seen.add(row.code() + "\u0000" + row.unitKey() + "\u0000" + row.validFrom())) throw exists(row, i);
            UUID id = input.id() == null ? Ids.newId() : input.id();
            // Code, unit and date are unique together: a clash is 409 for the whole batch (nothing is applied).
            if (!database.queryForList("""
                    SELECT id FROM pricing.rates WHERE org_id = ? AND code = ? AND unit_key = ? AND valid_from = ? AND id <> ?
                    """, UUID.class, org, row.code(), row.unitKey(), row.validFrom(), id).isEmpty()) throw exists(row, i);
            try {
                if (input.id() == null) {
                    database.update("""
                            INSERT INTO pricing.rates (id, org_id, code, unit, unit_key, description, rate, currency, valid_from, updated_by)
                            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """, id, org, row.code(), row.unit(), row.unitKey(), row.description(), row.rate(), row.currency(),
                            row.validFrom(), actor);
                } else if (database.update("""
                        UPDATE pricing.rates SET code = ?, unit = ?, unit_key = ?, description = ?, rate = ?, currency = ?,
                            valid_from = ?, updated_by = ?, updated_at = now() WHERE id = ? AND org_id = ?
                        """, row.code(), row.unit(), row.unitKey(), row.description(), row.rate(), row.currency(), row.validFrom(),
                        actor, id, org) == 0) {
                    throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The rate entry was not found.", Map.of());
                }
            } catch (DuplicateKeyException clash) {
                throw exists(row, i);
            }
        }
        var data = JsonNodeFactory.instance.objectNode().put("changed", upsert.size()).put("deleted", delete.size());
        audit.recordModule(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, null,
                "pricing.rates_changed", "org", org, data);
        return entries(org, null);
    }

    /** The entries in force on `date`: per code and unit, the newest from that date or before. */
    Map<Key, RateEntry> inForce(UUID org, LocalDate date) {
        var result = new HashMap<Key, RateEntry>();
        database.query("""
                SELECT DISTINCT ON (code, unit_key) * FROM pricing.rates
                WHERE org_id = ? AND valid_from <= ? ORDER BY code, unit_key, valid_from DESC
                """, (ResultSet row) -> {
                    var entry = map(row, 0);
                    result.put(new Key(entry.code(), row.getString("unit_key")), entry);
                }, org, date);
        return result;
    }

    private List<RateEntry> entries(UUID org, String query) {
        if (query == null || query.isBlank()) {
            return database.query("SELECT * FROM pricing.rates WHERE org_id = ? ORDER BY code, unit_key, valid_from DESC, id",
                    this::map, org);
        }
        String lower = query.strip().toLowerCase(Locale.ROOT);
        return database.query("""
                SELECT * FROM pricing.rates WHERE org_id = ?
                  AND (strpos(lower(code), ?) > 0 OR strpos(lower(description), ?) > 0)
                ORDER BY code, unit_key, valid_from DESC, id
                """, this::map, org, lower, lower);
    }

    private RateEntry map(ResultSet row, int index) throws SQLException {
        return new RateEntry(row.getObject("id", UUID.class), row.getString("code"), row.getString("description"),
                row.getString("unit"), EstimateMath.text(row.getBigDecimal("rate")), row.getString("currency"),
                row.getObject("valid_from", LocalDate.class), row.getObject("updated_at", OffsetDateTime.class));
    }

    private record Row(String code, String unit, String unitKey, String description, BigDecimal rate, String currency,
                       LocalDate validFrom) {}

    private static Row valid(RateEntryInput input, int index, String defaultCurrency, LocalDate today) {
        String code = input.code() == null ? "" : input.code().strip();
        String unit = input.unit() == null ? "" : input.unit().strip();
        if (code.isEmpty() || code.length() > 200) throw field(index, "code", "Every entry needs a code (200 characters at most).");
        if (unit.isEmpty() || unit.length() > 32) throw field(index, "unit", "Every entry needs a unit (32 characters at most).");
        BigDecimal rate;
        try {
            rate = EstimateMath.parseRate(input.rate());
        } catch (IllegalArgumentException wrong) {
            throw field(index, "rate", wrong.getMessage());
        }
        String currency = input.currency() == null || input.currency().isBlank() ? defaultCurrency : input.currency().strip();
        if (currency == null || currency.isBlank() || currency.length() > 64) {
            throw field(index, "currency", "Name the currency: the organisation has no default currency.");
        }
        String description = input.description() == null ? "" : input.description().strip();
        if (description.length() > 2000) throw field(index, "description", "A description is 2000 characters at most.");
        return new Row(code, unit, EstimateMath.unitKey(unit), description, rate, currency,
                input.validFrom() == null ? today : input.validFrom());
    }

    private static ApiException field(int index, String field, String message) {
        return PricingAccess.invalid("invalid_body", message, Map.of("index", index, "field", field));
    }

    private static ApiException exists(Row row, int index) {
        return new ApiException(HttpStatus.CONFLICT, "rate_exists", "The rate list already has an entry for this code, unit and date.",
                Map.of("index", index, "code", row.code()));
    }
}
