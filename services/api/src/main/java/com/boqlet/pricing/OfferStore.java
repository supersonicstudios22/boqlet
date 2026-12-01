package com.boqlet.pricing;

import com.boqlet.api.db.Ids;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.pricing.OfferMath.Frozen;
import com.boqlet.pricing.PricingApi.GroupRef;
import com.boqlet.pricing.PricingApi.ImportReport;
import com.boqlet.pricing.PricingApi.Offer;
import com.boqlet.pricing.PricingApi.OfferLine;
import com.boqlet.pricing.PricingApi.Selection;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * The stored side of offer requests (F11), shared by the firm's service (`OfferRequests`) and the vendor's (`Offers`):
 * requests, their frozen lines per update, invitations and offers. No access checks here: the callers check first.
 */
@Component
class OfferStore {
    private final JdbcTemplate database;
    private final StoredJson json;

    OfferStore(JdbcTemplate database, StoredJson json) {
        this.database = database;
        this.json = json;
    }

    record Request(UUID id, UUID org, UUID project, UUID boq, UUID revision, UUID run, String name, String message,
                   OffsetDateTime deadline, String timezone, String currency, String textSystem, boolean allowPartial,
                   BigDecimal deviation, Selection selection, int update, String status, UUID createdBy, OffsetDateTime createdAt) {
        /** Vendors may change their offers: open, and the deadline not passed (BR-45). */
        boolean takesOffers() {
            return "open".equals(status) && (deadline == null || deadline.isAfter(OffsetDateTime.now(java.time.ZoneOffset.UTC)));
        }
    }

    record Invitation(UUID id, UUID request, UUID link, String status, String declineReason, OffsetDateTime revokedAt,
                      OffsetDateTime lastActivity, String company, String email, UUID vendor, String linkStatus) {}

    record StoredOffer(UUID id, UUID invitation, int update, String status, String notes, String qualifications, LocalDate validUntil,
                       BigDecimal exchangeRate, String source, ImportReport report, OffsetDateTime submittedAt, boolean changedSinceSubmit,
                       String submittedNotes, String submittedQualifications, LocalDate submittedValidUntil) {}

    /** An offer line: the vendor's draft rate and note, and what was last submitted. */
    record StoredLine(String key, BigDecimal rate, BigDecimal submittedRate, String note, String submittedNote, UUID item,
                      boolean remembered, boolean carried) {}

    Request request(UUID id) {
        return database.query("SELECT * FROM pricing.offer_requests WHERE id = ?", this::mapRequest, id).stream().findFirst()
                .orElseThrow(OfferStore::missing);
    }

    Request lockRequest(UUID id) {
        return database.query("SELECT * FROM pricing.offer_requests WHERE id = ? FOR UPDATE", this::mapRequest, id).stream().findFirst()
                .orElseThrow(OfferStore::missing);
    }

    Request mapRequest(ResultSet row, int index) throws SQLException {
        return new Request(row.getObject("id", UUID.class), row.getObject("org_id", UUID.class), row.getObject("project_id", UUID.class),
                row.getObject("boq_id", UUID.class), row.getObject("revision_id", UUID.class), row.getObject("run_id", UUID.class),
                row.getString("name"), row.getString("message"), row.getObject("deadline", OffsetDateTime.class), row.getString("timezone"),
                row.getString("currency"), row.getString("text_system"), row.getBoolean("allow_partial"), row.getBigDecimal("deviation_pct"),
                json.read(row.getString("selection"), Selection.class), row.getInt("current_update"), row.getString("status"),
                row.getObject("created_by", UUID.class), row.getObject("created_at", OffsetDateTime.class));
    }

    List<Frozen> lines(UUID request, int update) {
        return database.query("SELECT * FROM pricing.offer_request_lines WHERE request_id = ? AND update_no = ? ORDER BY sort",
                (row, n) -> new Frozen(row.getString("line_key"), row.getString("position_no"), row.getString("code"),
                        List.of(json.read(row.getString("group_path"), GroupRef[].class)), row.getString("description"),
                        row.getString("unit"), row.getBigDecimal("quantity"), row.getString("change")), request, update);
    }

    void freeze(UUID request, int update, List<Frozen> lines) {
        int sort = 0;
        for (Frozen line : lines) {
            database.update("""
                    INSERT INTO pricing.offer_request_lines (request_id, update_no, line_key, sort, position_no, code, group_path, description,
                        unit, unit_key, quantity, change)
                    VALUES (?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?, ?)
                    """, request, update, line.key(), sort++, line.positionNo() == null ? "" : line.positionNo(), line.code(),
                    json.tree(line.path() == null ? List.of() : line.path()).toString(), line.description() == null ? "" : line.description(),
                    line.unit() == null ? "" : line.unit(), line.unitKey(), line.quantity(), line.change() == null ? "unchanged" : line.change());
        }
    }

    private static final String INVITATION = """
            SELECT i.*, l.company_name, l.email, l.vendor_user_id, l.status AS link_status
            FROM pricing.offer_invitations i JOIN pricing.vendor_links l ON l.id = i.vendor_link_id
            """;

    List<Invitation> invitations(UUID request) {
        return database.query(INVITATION + " WHERE i.request_id = ? AND i.revoked_at IS NULL ORDER BY lower(l.company_name), i.id",
                OfferStore::invitation, request);
    }

    Invitation invitation(UUID id) {
        return database.query(INVITATION + " WHERE i.id = ?", OfferStore::invitation, id).stream().findFirst().orElseThrow(OfferStore::missing);
    }

    /** An invitation of this vendor's (by the link's vendor), not revoked; anyone else's is 404 (BR-46). */
    Invitation invitationOf(UUID id, UUID vendor) {
        return database.query(INVITATION + " WHERE i.id = ? AND l.vendor_user_id = ? AND i.revoked_at IS NULL", OfferStore::invitation, id, vendor)
                .stream().findFirst().orElseThrow(OfferStore::missing);
    }

    static Invitation invitation(ResultSet row, int index) throws SQLException {
        return new Invitation(row.getObject("id", UUID.class), row.getObject("request_id", UUID.class), row.getObject("vendor_link_id", UUID.class),
                row.getString("status"), row.getString("decline_reason"), row.getObject("revoked_at", OffsetDateTime.class),
                row.getObject("last_activity_at", OffsetDateTime.class), row.getString("company_name"), row.getString("email"),
                row.getObject("vendor_user_id", UUID.class), row.getString("link_status"));
    }

    StoredOffer offer(UUID invitation, int update) {
        return database.query("SELECT * FROM pricing.offers WHERE invitation_id = ? AND update_no = ?", this::mapOffer, invitation, update)
                .stream().findFirst().orElse(null);
    }

    /** The offer of this invitation for the update, made (empty, a draft) when there is none yet. */
    StoredOffer ensureOffer(UUID invitation, int update) {
        database.update("""
                INSERT INTO pricing.offers (id, invitation_id, update_no, status) VALUES (?, ?, ?, 'draft')
                ON CONFLICT (invitation_id, update_no) DO NOTHING
                """, Ids.newId(), invitation, update);
        return database.query("SELECT * FROM pricing.offers WHERE invitation_id = ? AND update_no = ? FOR UPDATE", this::mapOffer, invitation, update)
                .getFirst();
    }

    StoredOffer mapOffer(ResultSet row, int index) throws SQLException {
        String report = row.getString("import_report");
        return new StoredOffer(row.getObject("id", UUID.class), row.getObject("invitation_id", UUID.class), row.getInt("update_no"),
                row.getString("status"), row.getString("notes"), row.getString("qualifications"), row.getObject("valid_until", LocalDate.class),
                row.getBigDecimal("exchange_rate"), row.getString("source"), report == null ? null : json.read(report, ImportReport.class),
                row.getObject("submitted_at", OffsetDateTime.class), row.getBoolean("changed_since_submit"), row.getString("submitted_notes"),
                row.getString("submitted_qualifications"), row.getObject("submitted_valid_until", LocalDate.class));
    }

    Map<String, StoredLine> offerLines(UUID offer) {
        var result = new LinkedHashMap<String, StoredLine>();
        database.query("SELECT * FROM pricing.offer_lines WHERE offer_id = ?", (ResultSet row) -> {
            result.put(row.getString("line_key"), new StoredLine(row.getString("line_key"), row.getBigDecimal("rate"),
                    row.getBigDecimal("submitted_rate"), row.getString("note"), row.getString("submitted_note"),
                    row.getObject("pricebook_item_id", UUID.class), row.getBoolean("remembered"), row.getBoolean("carried")));
        }, offer);
        return result;
    }

    void setLine(UUID offer, String key, BigDecimal rate, String note, UUID item, boolean remembered, boolean carried) {
        database.update("""
                INSERT INTO pricing.offer_lines (offer_id, line_key, rate, note, pricebook_item_id, remembered, carried)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (offer_id, line_key) DO UPDATE SET rate = EXCLUDED.rate, note = EXCLUDED.note,
                    pricebook_item_id = EXCLUDED.pricebook_item_id, remembered = EXCLUDED.remembered, carried = EXCLUDED.carried
                """, offer, key, rate, note, item, remembered, carried);
    }

    /** The draft rates of an offer, or (`submitted`) what the firm sees. */
    static Map<String, BigDecimal> rates(Map<String, StoredLine> lines, boolean submitted) {
        var result = new HashMap<String, BigDecimal>();
        lines.forEach((key, line) -> {
            BigDecimal rate = submitted ? line.submittedRate() : line.rate();
            if (rate != null) result.put(key, rate);
        });
        return result;
    }

    /** The offer as its vendor sees it: the draft, with amounts and the total of the request's current lines. */
    Offer view(StoredOffer offer, List<Frozen> lines) {
        var stored = offerLines(offer.id());
        var rates = rates(stored, false);
        var out = new ArrayList<OfferLine>(lines.size());
        for (Frozen line : lines) {
            var mine = stored.get(line.key());
            BigDecimal rate = mine == null ? null : mine.rate();
            out.add(new OfferLine(line.key(), EstimateMath.text(rate), EstimateMath.text(EstimateMath.amount(rate, line.quantity())),
                    mine == null ? null : mine.note(), mine == null ? null : mine.item(),
                    (mine != null && mine.remembered()) ? Boolean.TRUE : null, (mine != null && mine.carried()) ? Boolean.TRUE : null));
        }
        return new Offer(offer.id(), offer.update(), offer.status(), List.copyOf(out), EstimateMath.text(OfferMath.total(lines, rates)),
                OfferMath.missing(lines, rates), offer.notes(), offer.qualifications(), offer.validUntil(),
                offer.exchangeRate() == null ? null : offer.exchangeRate().stripTrailingZeros().toPlainString(), offer.source(),
                offer.submittedAt(), offer.changedSinceSubmit() ? Boolean.TRUE : null, offer.report());
    }

    static ApiException missing() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", "The offer request was not found.", Map.of());
    }
}
