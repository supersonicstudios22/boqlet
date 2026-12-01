package com.boqlet.pricing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.Csv;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.WorkerClient;
import com.boqlet.pricing.PricingApi.HistoryEntry;
import com.boqlet.pricing.PricingApi.ImportResult;
import com.boqlet.pricing.PricingApi.ItemsBatch;
import com.boqlet.pricing.PricingApi.ItemsPage;
import com.boqlet.pricing.PricingApi.Pricebook;
import com.boqlet.pricing.PricingApi.PricebookCreate;
import com.boqlet.pricing.PricingApi.PricebookItem;
import com.boqlet.pricing.PricingApi.PricebookItemInput;
import com.boqlet.pricing.PricingApi.PricebookPatch;
import com.boqlet.pricing.PricingApi.PriceSearchResult;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.io.IOException;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

/**
 * F20 §1: the firm's pricebooks. A list per org, each in one currency; items with a ref, description, unit, rate,
 * trade, price date (set when the rate changes unless given) and notes; every rate change keeps the earlier rate and
 * date in the item's history. Copy, CSV download and an import that proposes changes for review. Every member reads;
 * price editors change (owner, admin, library editor; members when the org allows it).
 */
@Service
class Pricebooks {
    static final int MAX_BATCH = 20_000;
    private static final int UPLOAD_LIMIT = 20 << 20;
    private final JdbcTemplate database;
    private final StoredJson json;
    private final PricingAccess access;
    private final PricingSettings settings;
    private final AuditWriter audit;
    private final ObjectStorage storage;
    private final WorkerClient worker;

    Pricebooks(JdbcTemplate database, StoredJson json, PricingAccess access, PricingSettings settings, AuditWriter audit,
               ObjectStorage storage, WorkerClient worker) {
        this.database = database;
        this.json = json;
        this.access = access;
        this.settings = settings;
        this.audit = audit;
        this.storage = storage;
        this.worker = worker;
    }

    /** A pricebook row with its org. */
    record Book(UUID id, UUID org, String name, String currency) {}

    public List<Pricebook> list(UUID org, UUID actor) {
        var member = access.member(org, actor);
        return database.query(SELECT + " WHERE p.org_id = ? ORDER BY lower(p.name), p.id", (row, i) -> map(row, member.org().getName()), org);
    }

    @Transactional
    public Pricebook create(UUID org, UUID actor, PricebookCreate input) {
        var member = access.priceEditor(org, actor);
        String name = name(input.name());
        String currency = input.currency() == null || input.currency().isBlank()
                ? Optional.ofNullable(member.org().getSettings()).map(s -> s.getDefaultCurrency()).orElse(null) : input.currency().strip();
        if (currency == null || currency.isBlank() || currency.length() > 64) {
            throw PricingAccess.invalid("invalid_body", "Name the pricebook's currency: the organisation has no default currency.", Map.of("field", "currency"));
        }
        UUID id = Ids.newId();
        database.update("INSERT INTO pricing.pricebooks (id, org_id, name, description, currency, created_by) VALUES (?, ?, ?, ?, ?, ?)",
                id, org, name, text(input.description(), 2000, "description"), currency, actor);
        record(org, actor, "pricing.pricebook_created", id);
        return get(id, actor);
    }

    public Pricebook get(UUID id, UUID actor) {
        var book = book(id);
        var member = access.member(book.org(), actor);
        return database.query(SELECT + " WHERE p.id = ?", (row, i) -> map(row, member.org().getName()), id).getFirst();
    }

    @Transactional
    public Pricebook update(UUID id, UUID actor, PricebookPatch patch) {
        var book = editable(id, actor);
        if (patch.name() != null) database.update("UPDATE pricing.pricebooks SET name = ?, updated_at = now() WHERE id = ?", name(patch.name()), id);
        if (patch.description() != null) {
            database.update("UPDATE pricing.pricebooks SET description = ?, updated_at = now() WHERE id = ?", text(patch.description(), 2000, "description"), id);
        }
        record(book.org(), actor, "pricing.pricebook_changed", id);
        return get(id, actor);
    }

    @Transactional
    public void delete(UUID id, UUID actor) {
        var book = editable(id, actor);
        // Remembered matches to its items now point nowhere (kept for cleanup, F20 §3); estimates keep their copied rates.
        database.update("DELETE FROM pricing.pricebooks WHERE id = ?", id);
        record(book.org(), actor, "pricing.pricebook_deleted", id);
    }

    @Transactional
    public Pricebook copy(UUID id, UUID actor, String name) {
        var book = book(id);
        access.priceEditor(book.org(), actor);
        UUID copy = Ids.newId();
        database.update("""
                INSERT INTO pricing.pricebooks (id, org_id, name, description, currency, created_by)
                SELECT ?, org_id, ?, description, currency, ? FROM pricing.pricebooks WHERE id = ?
                """, copy, name == null || name.isBlank() ? name(book.name() + " (copy)") : name(name), actor, id);
        for (UUID item : database.queryForList("SELECT id FROM pricing.pricebook_items WHERE pricebook_id = ? ORDER BY id", UUID.class, id)) {
            database.update("""
                    INSERT INTO pricing.pricebook_items (id, pricebook_id, ref, description, unit, unit_key, rate, trade, tags, price_date, notes, history)
                    SELECT ?, ?, ref, description, unit, unit_key, rate, trade, tags, price_date, notes, history
                    FROM pricing.pricebook_items WHERE id = ?
                    """, Ids.newId(), copy, item);
        }
        record(book.org(), actor, "pricing.pricebook_created", copy);
        return get(copy, actor);
    }

    public ItemsPage items(UUID id, UUID actor, String cursor, Integer limit, String q, String unit, String trade) {
        var book = book(id);
        access.member(book.org(), actor);
        int size = limit == null ? 100 : Math.max(1, Math.min(limit, 1000));
        int offset;
        try {
            offset = cursor == null || cursor.isBlank() ? 0 : Math.max(0, Integer.parseInt(cursor));
        } catch (NumberFormatException wrong) {
            throw PricingAccess.invalid("invalid_parameter", "The cursor is not one this list gave.", Map.of("parameter", "cursor"));
        }
        var sql = new StringBuilder("SELECT * FROM pricing.pricebook_items WHERE pricebook_id = ?");
        var params = new ArrayList<Object>(List.of(id));
        filters(sql, params, q, unit, trade, "");
        sql.append(" ORDER BY lower(ref), lower(description), id LIMIT ? OFFSET ?");
        params.add(size + 1);
        params.add(offset);
        var rows = database.query(sql.toString(), this::item, params.toArray());
        String next = rows.size() > size ? String.valueOf(offset + size) : null;
        return new ItemsPage(List.copyOf(rows.subList(0, Math.min(size, rows.size()))), next);
    }

    @Transactional
    public Pricebook batch(UUID id, UUID actor, ItemsBatch batch) {
        var book = editable(id, actor);
        var upsert = batch.upsert() == null ? List.<PricebookItemInput>of() : batch.upsert();
        var delete = batch.delete() == null ? List.<UUID>of() : batch.delete();
        if (upsert.size() > MAX_BATCH || delete.size() > MAX_BATCH) {
            throw PricingAccess.invalid("invalid_body", "At most 20000 items at once.", Map.of());
        }
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        database.queryForObject("SELECT id FROM pricing.pricebooks WHERE id = ? FOR UPDATE", UUID.class, id);
        for (UUID item : delete) database.update("DELETE FROM pricing.pricebook_items WHERE id = ? AND pricebook_id = ?", item, id);
        for (int i = 0; i < upsert.size(); i++) {
            var input = upsert.get(i);
            var row = valid(input, i);
            if (input.id() == null) {
                database.update("""
                        INSERT INTO pricing.pricebook_items (id, pricebook_id, ref, description, unit, unit_key, rate, trade, tags, price_date, notes)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, string_to_array(?, chr(31)), ?, ?)
                        """, Ids.newId(), id, row.ref, row.description, row.unit, EstimateMath.unitKey(row.unit), row.rate, row.trade,
                        tags(row.tags), input.priceDate() == null ? today : input.priceDate(), row.notes);
                continue;
            }
            var before = database.query("SELECT rate, price_date, history::text FROM pricing.pricebook_items WHERE id = ? AND pricebook_id = ? FOR UPDATE",
                    (r, n) -> new Object[] {r.getBigDecimal(1), r.getObject(2, LocalDate.class), r.getString(3)}, input.id(), id);
            if (before.isEmpty()) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The pricebook item was not found.", Map.of());
            BigDecimal oldRate = (BigDecimal) before.getFirst()[0];
            LocalDate oldDate = (LocalDate) before.getFirst()[1];
            boolean rateChanged = oldRate.compareTo(row.rate) != 0;
            LocalDate priceDate = input.priceDate() != null ? input.priceDate() : rateChanged ? today : oldDate;
            String history = (String) before.getFirst()[2];
            if (rateChanged) {
                var list = (com.fasterxml.jackson.databind.node.ArrayNode) json.read(history, JsonNode.class);
                list.add(JsonNodeFactory.instance.objectNode().put("rate", EstimateMath.text(oldRate)).put("priceDate", oldDate.toString())
                        .put("changedAt", OffsetDateTime.now(ZoneOffset.UTC).toString()));
                history = list.toString();
            }
            database.update("""
                    UPDATE pricing.pricebook_items SET ref = ?, description = ?, unit = ?, unit_key = ?, rate = ?, trade = ?,
                        tags = string_to_array(?, chr(31)),
                        price_date = ?, notes = ?, history = CAST(? AS jsonb), updated_at = now() WHERE id = ?
                    """, row.ref, row.description, row.unit, EstimateMath.unitKey(row.unit), row.rate, row.trade, tags(row.tags),
                    priceDate, row.notes, history, input.id());
        }
        database.update("UPDATE pricing.pricebooks SET updated_at = now() WHERE id = ?", id);
        var data = JsonNodeFactory.instance.objectNode().put("pricebookId", id.toString()).put("changed", upsert.size()).put("deleted", delete.size());
        audit.recordModule(new RequestContext(actor, null, book.org(), null), AuditWriter.ActorKind.USER, null,
                "pricing.pricebook_items_changed", "pricebook", id, data);
        return get(id, actor);
    }

    /** The pricebook as CSV, or only its header (`empty`): the columns the import reads back. */
    public ResponseEntity<String> csv(UUID id, UUID actor, boolean empty) {
        var book = book(id);
        access.member(book.org(), actor);
        var csv = new Csv().row("Ref", "Description", "Unit", "Rate", "Trade", "Price date", "Notes");
        if (!empty) {
            database.query("SELECT * FROM pricing.pricebook_items WHERE pricebook_id = ? ORDER BY lower(ref), lower(description), id",
                    (ResultSet row) -> {
                        csv.row(row.getString("ref"), row.getString("description"), row.getString("unit"),
                                EstimateMath.text(row.getBigDecimal("rate")), row.getString("trade"),
                                row.getObject("price_date", LocalDate.class).toString(), row.getString("notes"));
                    }, id);
        }
        String file = book.name().replaceAll("[^A-Za-z0-9._-]+", "_");
        return csv.download((file.isBlank() ? "pricebook" : file) + (empty ? "_template" : "") + ".csv");
    }

    /** The file's proposed changes (F20 §1); saves nothing. The engine reads the file (data only, its table reader). */
    public ImportResult importFile(UUID id, UUID actor, MultipartFile file) {
        var book = editable(id, actor);
        if (file == null || file.isEmpty()) throw PricingAccess.invalid("invalid_file", "Choose a .xlsx or .csv file.", Map.of());
        if (file.getSize() > UPLOAD_LIMIT) throw PricingAccess.invalid("invalid_file", "The file is larger than 20 MB.", Map.of());
        String name = Optional.ofNullable(file.getOriginalFilename()).orElse("pricebook.csv");
        String key = "internal/pricebooks/" + actor + "/" + Ids.newId();
        JsonNode table;
        try {
            storage.put(key, "application/octet-stream", file.getBytes());
            table = worker.rpc("codelist-read", Map.of("fileKey", key, "fileName", name), JsonNode.class);
        } catch (IOException unreadable) {
            throw PricingAccess.invalid("invalid_file", "The file could not be read.", Map.of());
        } catch (ApiException engine) {
            if (engine.status() == HttpStatus.BAD_REQUEST) throw PricingAccess.invalid("invalid_file", engine.getMessage(), Map.of());
            throw engine;
        } finally {
            storage.delete(key);
        }
        var rows = new ArrayList<List<String>>();
        JsonNode sheet = table.path("sheets").path(0);
        for (JsonNode row : sheet.path("rows")) {
            var cells = new ArrayList<String>();
            row.forEach(cell -> cells.add(cell.isNull() ? "" : cell.asText()));
            rows.add(cells);
        }
        var existing = database.query("SELECT * FROM pricing.pricebook_items WHERE pricebook_id = ?", (row, i) -> new PricebookImport.Existing(
                row.getObject("id", UUID.class), row.getString("ref"), row.getString("description"), row.getString("unit"),
                row.getBigDecimal("rate"), row.getString("trade"), row.getObject("price_date", LocalDate.class), row.getString("notes")), book.id());
        try {
            return PricebookImport.diff(rows, existing);
        } catch (IllegalArgumentException wrong) {
            throw PricingAccess.invalid("invalid_file", wrong.getMessage(), Map.of());
        }
    }

    /** "Pick a price" (F20 §2): the org's pricebook items (vendors' shared lists: WP-D16), by text, unit and trade. */
    public List<PriceSearchResult> search(UUID org, UUID actor, String q, String unit, String trade, Integer limit) {
        var member = access.member(org, actor);
        int size = limit == null ? 50 : Math.max(1, Math.min(limit, 200));
        LocalDate staleBefore = LocalDate.now(ZoneOffset.UTC).minusMonths(settings.get(org).stalePriceMonths());
        var sql = new StringBuilder("""
                SELECT i.*, p.id AS book_id, p.name AS book_name, p.currency AS book_currency
                FROM pricing.pricebook_items i JOIN pricing.pricebooks p ON p.id = i.pricebook_id WHERE p.org_id = ?
                """);
        var params = new ArrayList<Object>(List.of(org));
        filters(sql, params, q, unit, trade, "i.");
        sql.append(" ORDER BY lower(i.description), lower(p.name), i.id LIMIT ?");
        params.add(size);
        return database.query(sql.toString(), (row, i) -> {
            var item = item(row, i);
            return new PriceSearchResult(row.getObject("book_id", UUID.class), row.getString("book_name"), "org", member.org().getName(),
                    row.getString("book_currency"), item, item.priceDate().isBefore(staleBefore) ? Boolean.TRUE : null);
        }, params.toArray());
    }

    /** An item with its pricebook, for a pick: must be one of the org's. */
    record Picked(UUID id, UUID pricebook, String pricebookName, String currency, String ref, String unit, BigDecimal rate, LocalDate priceDate) {}

    Picked picked(UUID item, UUID org) {
        return database.query("""
                SELECT i.id, i.ref, i.unit, i.rate, i.price_date, p.id AS book_id, p.name, p.currency
                FROM pricing.pricebook_items i JOIN pricing.pricebooks p ON p.id = i.pricebook_id WHERE i.id = ? AND p.org_id = ?
                """, (row, n) -> new Picked(row.getObject("id", UUID.class), row.getObject("book_id", UUID.class), row.getString("name"),
                        row.getString("currency"), row.getString("ref"), row.getString("unit"), row.getBigDecimal("rate"),
                        row.getObject("price_date", LocalDate.class)), item, org)
                .stream().findFirst().orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "not_found", "The pricebook item was not found.", Map.of()));
    }

    Book book(UUID id) {
        return database.query("SELECT id, org_id, name, currency FROM pricing.pricebooks WHERE id = ?", (row, i) -> new Book(
                        row.getObject("id", UUID.class), row.getObject("org_id", UUID.class), row.getString("name"), row.getString("currency")), id)
                .stream().findFirst().orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "not_found", "The pricebook was not found.", Map.of()));
    }

    private Book editable(UUID id, UUID actor) {
        var book = book(id);
        access.priceEditor(book.org(), actor);
        return book;
    }

    private void record(UUID org, UUID actor, String action, UUID pricebook) {
        audit.recordModule(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, null, action, "pricebook", pricebook,
                JsonNodeFactory.instance.objectNode());
    }

    private static final String SELECT = """
            SELECT p.*, (SELECT count(*) FROM pricing.pricebook_items i WHERE i.pricebook_id = p.id) AS items FROM pricing.pricebooks p
            """;

    private static Pricebook map(ResultSet row, String owner) throws SQLException {
        return new Pricebook(row.getObject("id", UUID.class), "org", owner, row.getString("name"), row.getString("description"),
                row.getString("currency"), row.getInt("items"), row.getObject("updated_at", OffsetDateTime.class), null);
    }

    private PricebookItem item(ResultSet row, int index) throws SQLException {
        var history = new ArrayList<HistoryEntry>();
        for (JsonNode entry : json.read(row.getString("history"), JsonNode.class)) {
            history.add(new HistoryEntry(entry.path("rate").asText(), LocalDate.parse(entry.path("priceDate").asText()),
                    OffsetDateTime.parse(entry.path("changedAt").asText())));
        }
        var tags = row.getArray("tags");
        return new PricebookItem(row.getObject("id", UUID.class), row.getString("ref"), row.getString("description"), row.getString("unit"),
                EstimateMath.text(row.getBigDecimal("rate")), row.getString("trade"),
                tags == null ? List.of() : List.of((String[]) tags.getArray()), row.getObject("price_date", LocalDate.class),
                row.getString("notes"), List.copyOf(history));
    }

    private static void filters(StringBuilder sql, List<Object> params, String q, String unit, String trade, String alias) {
        if (q != null && !q.isBlank()) {
            String lower = q.strip().toLowerCase(Locale.ROOT);
            sql.append(" AND (strpos(lower(").append(alias).append("description), ?) > 0 OR strpos(lower(").append(alias).append("ref), ?) > 0)");
            params.add(lower);
            params.add(lower);
        }
        if (unit != null && !unit.isBlank()) {
            sql.append(" AND ").append(alias).append("unit_key = ?");
            params.add(EstimateMath.unitKey(unit));
        }
        if (trade != null && !trade.isBlank()) {
            sql.append(" AND lower(").append(alias).append("trade) = ?");
            params.add(trade.strip().toLowerCase(Locale.ROOT));
        }
    }

    private record Row(String ref, String description, String unit, BigDecimal rate, String trade, List<String> tags, String notes) {}

    private static Row valid(PricebookItemInput input, int index) {
        String description = input.description() == null ? "" : input.description().strip();
        String unit = input.unit() == null ? "" : input.unit().strip();
        if (description.isEmpty() || description.length() > 2000) throw field(index, "description", "Every item needs a description (2000 characters at most).");
        if (unit.isEmpty() || unit.length() > 32) throw field(index, "unit", "Every item needs a unit (32 characters at most).");
        BigDecimal rate;
        try {
            rate = EstimateMath.parseRate(input.rate());
        } catch (IllegalArgumentException wrong) {
            throw field(index, "rate", wrong.getMessage());
        }
        String ref = input.ref() == null ? "" : input.ref().strip();
        if (ref.length() > 200) throw field(index, "ref", "A ref is 200 characters at most.");
        String trade = input.trade() == null ? "" : input.trade().strip();
        if (trade.length() > 200) throw field(index, "trade", "A trade is 200 characters at most.");
        String notes = input.notes() == null ? "" : input.notes().strip();
        if (notes.length() > 4000) throw field(index, "notes", "Notes are 4000 characters at most.");
        var tags = input.tags() == null ? List.<String>of()
                : input.tags().stream().map(t -> t.replaceAll("\\p{Cntrl}", "").strip()).filter(t -> !t.isEmpty()).toList();
        if (tags.size() > 50) throw field(index, "tags", "An item has 50 tags at most.");
        return new Row(ref, description, unit, rate, trade, tags, notes);
    }

    /** Tags as one text for `string_to_array(?, chr(31))` (a tag never holds the unit separator: control characters are stripped). */
    private static String tags(List<String> tags) {
        return String.join("\u001f", tags);
    }

    private static String name(String name) {
        String plain = name == null ? "" : name.strip();
        if (plain.isEmpty() || plain.length() > 200) throw PricingAccess.invalid("invalid_body", "A pricebook needs a name (200 characters at most).", Map.of("field", "name"));
        return plain;
    }

    private static String text(String value, int max, String field) {
        String plain = value == null ? "" : value.strip();
        if (plain.length() > max) throw PricingAccess.invalid("invalid_body", "The text is too long.", Map.of("field", field));
        return plain;
    }

    private static ApiException field(int index, String field, String message) {
        return PricingAccess.invalid("invalid_body", message, Map.of("index", index, "field", field));
    }
}
