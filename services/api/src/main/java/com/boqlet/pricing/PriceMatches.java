package com.boqlet.pricing;

import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.pricing.EstimateMath.Line;
import com.boqlet.pricing.PricingApi.MatchKey;
import com.boqlet.pricing.PricingApi.PriceMatch;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * F20 §3: remembered matches. Picking a price for a line remembers "for this item, that pricebook item", for the whole
 * org and every project: keyed by the line's item number in the grouping classification and its unit, or without an
 * item number by its normalised text and unit. "Fill remembered prices" uses them; nothing else is filled (P33).
 * A vendor's own matches (F11 vendor side, D-63) are kept per vendor and firm (`vendor_user_id`); a firm never reads
 * them, and a vendor never reads a firm's (BR-46).
 */
@Service
class PriceMatches {
    private final JdbcTemplate database;
    private final PricingAccess access;

    PriceMatches(JdbcTemplate database, PricingAccess access) {
        this.database = database;
        this.access = access;
    }

    /** The key a line is remembered by (`classification` is the estimate's grouping). */
    record Key(String classification, String itemCode, String text, String unitKey) {}

    static Key key(Line line, String grouping) {
        return key(line.itemCode(), line.description(), line.unit(), grouping);
    }

    static Key key(String itemCode, String description, String unit, String grouping) {
        String unitKey = EstimateMath.unitKey(unit);
        if (itemCode != null && !itemCode.isBlank() && grouping != null) return new Key(grouping, itemCode, "", unitKey);
        return new Key("", "", PricebookImport.normal(description), unitKey);
    }

    void remember(UUID org, Line line, String grouping, UUID item, UUID actor) {
        var key = key(line, grouping);
        database.update("""
                INSERT INTO pricing.price_matches (id, org_id, classification_id, item_code, text_key, unit, unit_key, pricebook_item_id, updated_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (org_id, classification_id, item_code, text_key, unit_key) WHERE vendor_user_id IS NULL
                DO UPDATE SET pricebook_item_id = EXCLUDED.pricebook_item_id, unit = EXCLUDED.unit, updated_by = EXCLUDED.updated_by, updated_at = now()
                """, Ids.newId(), org, key.classification(), key.itemCode(), key.text(), line.unit(), key.unitKey(), item, actor);
    }

    /** A vendor's match for one firm ("the choice is remembered for this firm", F11 vendor side §3). */
    void rememberForVendor(UUID vendor, UUID org, Key key, String unit, UUID item) {
        database.update("""
                INSERT INTO pricing.price_matches (id, org_id, vendor_user_id, classification_id, item_code, text_key, unit, unit_key,
                    pricebook_item_id, updated_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (vendor_user_id, org_id, classification_id, item_code, text_key, unit_key) WHERE vendor_user_id IS NOT NULL
                DO UPDATE SET pricebook_item_id = EXCLUDED.pricebook_item_id, unit = EXCLUDED.unit, updated_at = now()
                """, Ids.newId(), org, vendor, key.classification(), key.itemCode(), key.text(), unit, key.unitKey(), item, vendor);
    }

    /** A live match with its item, as an estimate prefills a line from it (and as a frozen estimate keeps it). */
    record Remembered(String classification, String itemCode, String text, String unitKey, UUID itemId, String ref,
                      String itemUnitKey, String rate, java.time.LocalDate priceDate, String pricebook, String currency) {
        Key key() {
            return new Key(classification, itemCode, text, unitKey);
        }
    }

    /**
     * The org's matches that still point to an item it may use: its own pricebooks', or a list a vendor shares with it now
     * (a match into a list no longer shared is not used).
     */
    List<Remembered> remembered(UUID org) {
        return database.query("""
                SELECT m.classification_id, m.item_code, m.text_key, m.unit_key, i.id, i.ref, i.unit_key AS item_unit, i.rate,
                       i.price_date, p.name, p.currency
                FROM pricing.price_matches m JOIN pricing.pricebook_items i ON i.id = m.pricebook_item_id
                JOIN pricing.pricebooks p ON p.id = i.pricebook_id
                WHERE m.org_id = ? AND m.vendor_user_id IS NULL AND """ + Pricebooks.FIRM_BOOKS,
                (row, n) -> new Remembered(row.getString(1), row.getString(2), row.getString(3), row.getString(4),
                        row.getObject(5, UUID.class), row.getString(6), row.getString(7), EstimateMath.text(row.getBigDecimal(8)),
                        row.getObject(9, java.time.LocalDate.class), row.getString(10), row.getString(11)), org, org, org);
    }

    /** A vendor's matches for one firm, into the vendor's own pricebooks. */
    List<Remembered> rememberedByVendor(UUID vendor, UUID org) {
        return database.query("""
                SELECT m.classification_id, m.item_code, m.text_key, m.unit_key, i.id, i.ref, i.unit_key AS item_unit, i.rate,
                       i.price_date, p.name, p.currency
                FROM pricing.price_matches m JOIN pricing.pricebook_items i ON i.id = m.pricebook_item_id
                JOIN pricing.pricebooks p ON p.id = i.pricebook_id
                WHERE m.vendor_user_id = ? AND m.org_id = ? AND p.vendor_user_id = m.vendor_user_id
                """, (row, n) -> new Remembered(row.getString(1), row.getString(2), row.getString(3), row.getString(4),
                        row.getObject(5, UUID.class), row.getString(6), row.getString(7), EstimateMath.text(row.getBigDecimal(8)),
                        row.getObject(9, java.time.LocalDate.class), row.getString(10), row.getString(11)), vendor, org);
    }

    public List<PriceMatch> list(UUID org, UUID actor) {
        access.member(org, actor);
        return database.query("""
                SELECT m.*, i.ref, i.description AS item_description, p.name AS book_name
                FROM pricing.price_matches m
                LEFT JOIN (pricing.pricebook_items i JOIN pricing.pricebooks p ON p.id = i.pricebook_id AND """ + Pricebooks.FIRM_BOOKS + """
                    ) ON i.id = m.pricebook_item_id
                WHERE m.org_id = ? AND m.vendor_user_id IS NULL
                ORDER BY m.pricebook_item_id IS NOT NULL, m.item_code, m.text_key, m.unit_key
                """, (row, n) -> view(row, null), org, org, org);
    }

    /** The vendor's own matches, all firms or one (`forOrgId`). */
    public List<PriceMatch> listVendor(UUID actor, UUID org) {
        access.vendor(actor);
        return database.query("""
                SELECT m.*, i.ref, i.description AS item_description, p.name AS book_name
                FROM pricing.price_matches m
                LEFT JOIN (pricing.pricebook_items i JOIN pricing.pricebooks p ON p.id = i.pricebook_id AND p.vendor_user_id = ?)
                    ON i.id = m.pricebook_item_id
                WHERE m.vendor_user_id = ? AND (CAST(? AS uuid) IS NULL OR m.org_id = ?)
                ORDER BY m.org_id, m.pricebook_item_id IS NOT NULL, m.item_code, m.text_key, m.unit_key
                """, (row, n) -> view(row, row.getObject("org_id", UUID.class)), actor, actor, org, org);
    }

    private static PriceMatch view(java.sql.ResultSet row, UUID forOrg) throws java.sql.SQLException {
        String ref = row.getString("ref");
        UUID item = ref == null ? null : row.getObject("pricebook_item_id", UUID.class);
        var key = new MatchKey(blank(row.getString("item_code")), blank(row.getString("classification_id")),
                blank(row.getString("text_key")), row.getString("unit"));
        return new PriceMatch(row.getObject("id", UUID.class), key, item, row.getString("book_name"), ref,
                row.getString("item_description"), item == null ? Boolean.TRUE : null, row.getObject("updated_at", OffsetDateTime.class), forOrg);
    }

    /** A firm's match (its price editors), or a vendor's own (the vendor). Anyone else's: 404. */
    @Transactional
    public void delete(UUID match, UUID actor) {
        var owner = database.query("SELECT org_id, vendor_user_id FROM pricing.price_matches WHERE id = ?",
                        (row, n) -> new UUID[] {row.getObject(1, UUID.class), row.getObject(2, UUID.class)}, match)
                .stream().findFirst().orElseThrow(PriceMatches::missing);
        if (owner[1] != null) {
            if (!owner[1].equals(actor)) throw missing();
            access.vendor(actor);
        } else {
            access.priceEditor(owner[0], actor);
        }
        database.update("DELETE FROM pricing.price_matches WHERE id = ?", match);
    }

    private static ApiException missing() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", "The match was not found.", Map.of());
    }

    private static String blank(String value) {
        return value == null || value.isEmpty() ? null : value;
    }
}
