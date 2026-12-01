package com.boqlet.pricing;

import com.boqlet.api.http.ApiException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * "Use these rates" (F11 §3): a vendor's submitted rate for one line, from an offer on the same BoQ, for the firm's
 * estimate. Only what the vendor submitted (never a draft) and only for the BoQ the request was sent from.
 */
@Component
class OfferRates {
    private final JdbcTemplate database;

    OfferRates(JdbcTemplate database) {
        this.database = database;
    }

    /** The rate taken: the offer, its vendor (the firm's name for them), the request's currency, the line's unit, the day submitted. */
    record Offered(UUID offer, BigDecimal rate, String unit, String currency, String vendor, LocalDate date) {}

    Offered rate(UUID offer, UUID boq, String lineKey) {
        var found = database.query("""
                SELECT f.id, r.currency, l.company_name, f.submitted_at, f.update_no, r.id AS request_id
                FROM pricing.offers f JOIN pricing.offer_invitations i ON i.id = f.invitation_id
                JOIN pricing.offer_requests r ON r.id = i.request_id JOIN pricing.vendor_links l ON l.id = i.vendor_link_id
                WHERE f.id = ? AND r.boq_id = ? AND f.status = 'submitted'
                """, (row, n) -> new Object[] {row.getString(2), row.getString(3), row.getObject(4, OffsetDateTime.class), row.getInt(5),
                        row.getObject(6, UUID.class)}, offer, boq).stream().findFirst()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "not_found", "The offer was not found.", Map.of()));
        var line = database.query("""
                SELECT o.submitted_rate, rl.unit FROM pricing.offer_lines o
                JOIN pricing.offer_request_lines rl ON rl.request_id = ? AND rl.update_no = ? AND rl.line_key = o.line_key
                WHERE o.offer_id = ? AND o.line_key = ? AND o.submitted_rate IS NOT NULL
                """, (row, n) -> new Object[] {row.getBigDecimal(1), row.getString(2)}, found[4], found[3], offer, lineKey).stream().findFirst()
                .orElseThrow(() -> PricingAccess.invalid("offer_line_missing", "The offer has no rate for this line.", Map.of("lineKey", lineKey)));
        var submitted = (OffsetDateTime) found[2];
        return new Offered(offer, (BigDecimal) line[0], (String) line[1], (String) found[0], (String) found[1],
                submitted == null ? null : submitted.withOffsetSameInstant(ZoneOffset.UTC).toLocalDate());
    }
}
