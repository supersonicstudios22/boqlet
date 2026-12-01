package com.boqlet.pricing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.boq.BoqAccess;
import com.boqlet.api.boq.BoqExports;
import com.boqlet.api.boq.BoqReadService;
import com.boqlet.api.boq.ExportDataService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.contract.model.Job;
import com.boqlet.contract.model.RevisionRef;
import com.boqlet.contract.model.Run;
import com.boqlet.contract.model.RunLine;
import com.boqlet.contract.model.RunLineCodesValue;
import com.boqlet.contract.model.RunLineOverridden;
import com.boqlet.pricing.EstimateMath.Line;
import com.boqlet.pricing.EstimateMath.Price;
import com.boqlet.pricing.PriceMatches.Remembered;
import com.boqlet.pricing.PricingApi.Estimate;
import com.boqlet.pricing.PricingApi.EstimateLine;
import com.boqlet.pricing.PricingApi.EstimateLineInput;
import com.boqlet.pricing.PricingApi.EstimateLinesBatch;
import com.boqlet.pricing.PricingApi.EstimateSettings;
import com.boqlet.pricing.PricingApi.FillResult;
import com.boqlet.pricing.PricingApi.PriceSource;
import com.boqlet.pricing.PricingApi.RateEntry;
import com.boqlet.pricing.PricingApi.SavedEstimate;
import com.boqlet.pricing.PricingApi.SectionRef;
import com.boqlet.pricing.PricingApi.Totals;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.math.BigDecimal;
import java.sql.ResultSet;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The firm's estimate of a BoQ (F20 §2, the Pricing tab). The lines of a run, read through the core's read interface
 * (`BoqReadService`, `ExportDataService`), each priced, in this order: its own price (a pick from a pricebook or a
 * typed rate, kept by line key so it follows the BoQ from run to run), else its remembered match (F20 §3, shown as
 * "remembered"), else the firm's rate list by item code and unit (D-60). One currency, the project's: a price in
 * another is never used (no exchange rates). A saved version gets a frozen copy (`EstimateVersions`). It stores
 * nothing in core tables and changes no quantity, line or classification (BR-02 extended to pricing).
 */
@Service
class Estimates {
    static final int MAX_LINES = 5000;
    private final PricingAccess access;
    private final BoqReadService read;
    private final ExportDataService exportData;
    private final BoqExports exports;
    private final RateList rates;
    private final PricingSettings settings;
    private final Pricebooks pricebooks;
    private final PriceMatches matches;
    private final JdbcTemplate database;
    private final StoredJson json;
    private final AuditWriter audit;
    private final OfferRates offers;

    Estimates(PricingAccess access, BoqReadService read, ExportDataService exportData, BoqExports exports, RateList rates,
              PricingSettings settings, Pricebooks pricebooks, PriceMatches matches, JdbcTemplate database, StoredJson json,
              AuditWriter audit, OfferRates offers) {
        this.offers = offers;
        this.access = access;
        this.read = read;
        this.exportData = exportData;
        this.exports = exports;
        this.rates = rates;
        this.settings = settings;
        this.pricebooks = pricebooks;
        this.matches = matches;
        this.database = database;
        this.json = json;
        this.audit = audit;
    }

    /** A stored estimate: the working one (`revision` null) or a saved version's frozen copy. */
    record Stored(UUID id, UUID org, UUID revision, UUID run, BigDecimal tax, String frozen, OffsetDateTime frozenAt) {}

    /** What a frozen estimate keeps besides its lines: the rate list in force and the remembered matches, when saved. */
    record Snapshot(List<RateEntry> rates, List<Remembered> remembered) {}

    /** The working estimate, or a saved version's frozen one (`revision`). */
    public Estimate get(UUID boq, UUID actor, UUID revision) {
        var scope = access.estimate(boq, actor);
        if (revision == null) return working(scope, actor);
        var stored = stored(boq, revision);
        if (stored == null) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "This version has no frozen estimate.", Map.of());
        var snapshot = json.read(stored.frozen(), Snapshot.class);
        var inForce = new HashMap<RateList.Key, RateEntry>();
        for (RateEntry entry : snapshot.rates()) inForce.put(new RateList.Key(entry.code(), EstimateMath.unitKey(entry.unit())), entry);
        var priced = compute(scope, stored.run(), actor, stored.frozenAt().toLocalDate(), false, stored, inForce, snapshot.remembered());
        return withVersions(priced.estimate(), scope, actor);
    }

    private Estimate working(BoqAccess.Scope scope, UUID actor) {
        UUID org = scope.project().getOrgId();
        Run run = read.current(scope.bill().id(), actor);
        LocalDate today = today();
        var priced = compute(scope, run == null ? null : run.getId(), actor, today, access.canEdit(scope, actor),
                stored(scope.bill().id(), null), rates.inForce(org, today), matches.remembered(org));
        return withVersions(priced.estimate(), scope, actor);
    }

    /** Set or clear rates on the working estimate, all or nothing (F20 §2 "Pick a price", "Type a rate", "clear"). */
    @Transactional
    public Estimate setLines(UUID boq, UUID actor, EstimateLinesBatch batch) {
        var scope = access.estimate(boq, actor);
        access.requireEdit(scope, actor);
        var inputs = batch == null || batch.lines() == null ? List.<EstimateLineInput>of() : batch.lines();
        if (inputs.size() > MAX_LINES) throw PricingAccess.invalid("invalid_body", "At most 5000 lines at once.", Map.of());
        Run run = read.current(boq, actor);
        if (run == null) throw new ApiException(HttpStatus.CONFLICT, "no_run", "Generate the BoQ before pricing it.", Map.of());
        UUID org = scope.project().getOrgId();
        var data = exportData.forRun(run.getId(), actor, null);
        String grouping = grouping(data);
        var byKey = new HashMap<String, Line>();
        for (Line line : lines(data, grouping)) byKey.put(line.key(), line);
        var estimate = ensureWorking(org, boq);
        String currency = scope.project().getCurrency();
        for (int i = 0; i < inputs.size(); i++) {
            var input = inputs.get(i);
            Line line = input.lineKey() == null ? null : byKey.get(input.lineKey());
            if (line == null) {
                throw PricingAccess.invalid("invalid_body", "The line is not in the BoQ's current run.",
                        input.lineKey() == null ? Map.of("index", i) : Map.of("index", i, "lineKey", input.lineKey()));
            }
            String note = input.note() == null || input.note().isBlank() ? null : input.note().strip();
            if (note != null && note.length() > 2000) throw PricingAccess.invalid("invalid_body", "A note is 2000 characters at most.", Map.of("index", i));
            if (input.offerId() != null) {
                // "Use these rates" (F11 §3): the vendor's submitted rate for this line, from an offer on this BoQ.
                var offered = offers.rate(input.offerId(), boq, line.key());
                if (!sameCurrency(offered.currency(), currency)) {
                    throw new ApiException(HttpStatus.CONFLICT, "currency_mismatch",
                            "The offer is in another currency than the project; exchange rates are not supported.",
                            Map.of("index", i, "currency", offered.currency()));
                }
                boolean otherUnit = !EstimateMath.unitKey(offered.unit()).equals(EstimateMath.unitKey(line.unit()));
                if (otherUnit && !Boolean.TRUE.equals(input.confirmUnitMismatch())) {
                    throw new ApiException(HttpStatus.CONFLICT, "unit_mismatch", "The offered line's unit is not the line's; confirm to use it.",
                            Map.of("index", i, "unit", offered.unit()));
                }
                upsertOffer(estimate.id(), line.key(), offered, otherUnit, note, actor);
            } else if (input.pricebookItemId() != null) {
                var item = pricebooks.picked(input.pricebookItemId(), org);
                if (!sameCurrency(item.currency(), currency)) {
                    throw new ApiException(HttpStatus.CONFLICT, "currency_mismatch",
                            "The pricebook is in another currency than the project; exchange rates are not supported.",
                            Map.of("index", i, "currency", item.currency()));
                }
                boolean otherUnit = !EstimateMath.unitKey(item.unit()).equals(EstimateMath.unitKey(line.unit()));
                if (otherUnit && !Boolean.TRUE.equals(input.confirmUnitMismatch())) {
                    throw new ApiException(HttpStatus.CONFLICT, "unit_mismatch", "The item's unit is not the line's; confirm to use it.",
                            Map.of("index", i, "unit", item.unit()));
                }
                upsert(estimate.id(), line.key(), item.rate(), "pricebook", item.id(), bookName(item), item.ref(), item.priceDate(),
                        false, otherUnit, note, actor);
                matches.remember(org, line, grouping, item.id(), actor);
            } else if (input.rate() != null) {
                BigDecimal rate;
                try {
                    rate = EstimateMath.parseRate(input.rate());
                } catch (IllegalArgumentException wrong) {
                    throw PricingAccess.invalid("invalid_body", wrong.getMessage(), Map.of("index", i, "field", "rate"));
                }
                upsert(estimate.id(), line.key(), rate, "manual", null, null, null, today(), false, false, note, actor);
            } else {
                database.update("DELETE FROM pricing.estimate_lines WHERE estimate_id = ? AND line_key = ?", estimate.id(), line.key());
            }
        }
        touch(estimate, scope, actor, "pricing.estimate_changed", inputs.size());
        return working(scope, actor);
    }

    /** The working estimate's tax percentage; one currency, so no exchange rates (F20 §2). */
    @Transactional
    public Estimate putSettings(UUID boq, UUID actor, EstimateSettings input) {
        var scope = access.estimate(boq, actor);
        access.requireEdit(scope, actor);
        if (input.exchangeRates() != null && !input.exchangeRates().isEmpty()) {
            throw PricingAccess.invalid("no_exchange_rates", "An estimate has one currency, the project's; exchange rates are not supported.", Map.of());
        }
        BigDecimal tax = null;
        if (input.taxPct() != null && !input.taxPct().isBlank()) {
            try {
                tax = EstimateMath.parsePercent(input.taxPct());
            } catch (IllegalArgumentException wrong) {
                throw PricingAccess.invalid("invalid_body", wrong.getMessage(), Map.of("field", "taxPct"));
            }
        }
        var estimate = ensureWorking(scope.project().getOrgId(), boq);
        database.update("UPDATE pricing.estimates SET tax_pct = ? WHERE id = ?", tax, estimate.id());
        touch(estimate, scope, actor, "pricing.estimate_changed", 0);
        return working(scope, actor);
    }

    /**
     * "Fill remembered prices" (F20 §2): every line without a price of its own that its remembered match prices gets
     * that rate as its own, marked remembered, so a later change to the pricebook doesn't move it. Nothing else.
     */
    @Transactional
    public FillResult fillRemembered(UUID boq, UUID actor) {
        var scope = access.estimate(boq, actor);
        access.requireEdit(scope, actor);
        Run run = read.current(boq, actor);
        if (run == null) throw new ApiException(HttpStatus.CONFLICT, "no_run", "Generate the BoQ before pricing it.", Map.of());
        UUID org = scope.project().getOrgId();
        var estimate = ensureWorking(org, boq);
        var priced = compute(scope, run.getId(), actor, today(), true, estimate, rates.inForce(org, today()), matches.remembered(org));
        int filled = 0;
        for (EstimateLine line : priced.estimate().lines()) {
            var from = priced.prefilled().get(line.lineKey());
            if (from == null) continue;
            upsert(estimate.id(), line.lineKey(), new BigDecimal(from.rate()), "pricebook", from.itemId(), from.pricebook(), from.ref(),
                    from.priceDate(), true, Boolean.TRUE.equals(line.unitMismatch()), null, actor);
            filled++;
        }
        if (filled > 0) touch(estimate, scope, actor, "pricing.estimate_changed", filled);
        return new FillResult(filled, working(scope, actor));
    }

    /** The priced BoQ (F20 §5): the core's working workbook of the current run, its Rate column from this estimate. */
    public Job export(UUID boq, UUID actor) {
        access.estimate(boq, actor);
        Run run = read.current(boq, actor);
        if (run == null) throw new ApiException(HttpStatus.CONFLICT, "no_run", "Generate the BoQ before exporting it.", Map.of());
        return exports.startRun(run.getId(), actor, null, "working", false);
    }

    /**
     * The Rate column of a run's working workbook (`CoreModule.workbookRates`): every priced line's rate, for a person
     * who may see the estimate; nothing for anyone else or with the module off. A saved version's run uses its frozen
     * estimate; any other run the working one, as it prices today.
     */
    Map<String, BigDecimal> workbookRates(UUID actor, UUID boq, UUID run) {
        var scope = access.bill(boq, actor);
        if (!access.seesEstimate(scope)) return Map.of();
        UUID org = scope.project().getOrgId();
        var frozen = database.query("SELECT * FROM pricing.estimates WHERE boq_id = ? AND run_id = ? AND revision_id IS NOT NULL ORDER BY frozen_at DESC LIMIT 1",
                this::stored, boq, run).stream().findFirst().orElse(null);
        Priced priced;
        if (frozen != null) {
            var snapshot = json.read(frozen.frozen(), Snapshot.class);
            var inForce = new HashMap<RateList.Key, RateEntry>();
            for (RateEntry entry : snapshot.rates()) inForce.put(new RateList.Key(entry.code(), EstimateMath.unitKey(entry.unit())), entry);
            priced = compute(scope, run, actor, frozen.frozenAt().toLocalDate(), false, frozen, inForce, snapshot.remembered());
        } else {
            priced = compute(scope, run, actor, today(), false, stored(boq, null), rates.inForce(org, today()), matches.remembered(org));
        }
        var result = new LinkedHashMap<String, BigDecimal>();
        for (EstimateLine line : priced.estimate().lines()) {
            if (line.rate() != null) result.put(line.lineKey(), new BigDecimal(line.rate()));
        }
        return result;
    }

    /**
     * A saved version's frozen estimate (F20 §2 "freezes its own copy of the estimate for that version"): the working
     * estimate's own prices and tax, the rate list in force and the remembered matches, as they are now. Once per version.
     */
    @Transactional
    public void freeze(UUID org, UUID boq, UUID revision, UUID run) {
        var working = stored(boq, null);
        if (org == null) org = working == null ? null : working.org();
        if (org == null || !access.on(org)) return;
        var snapshot = new Snapshot(List.copyOf(rates.inForce(org, today()).values()), matches.remembered(org));
        UUID id = Ids.newId();
        int made = database.update("""
                INSERT INTO pricing.estimates (id, org_id, boq_id, revision_id, run_id, tax_pct, frozen_rates, frozen_at)
                VALUES (?, ?, ?, ?, ?, ?, CAST(? AS jsonb), now())
                ON CONFLICT (revision_id) WHERE revision_id IS NOT NULL DO NOTHING
                """, id, org, boq, revision, run, working == null ? null : working.tax(), json.tree(snapshot).toString());
        if (made == 0 || working == null) return;
        database.update("""
                INSERT INTO pricing.estimate_lines (estimate_id, line_key, rate, source_kind, pricebook_item_id, pricebook_name, item_ref,
                    price_date, remembered, unit_mismatch, note, updated_by, updated_at, offer_id, vendor_name)
                SELECT ?, line_key, rate, source_kind, pricebook_item_id, pricebook_name, item_ref, price_date, remembered, unit_mismatch,
                    note, updated_by, updated_at, offer_id, vendor_name FROM pricing.estimate_lines WHERE estimate_id = ?
                """, id, working.id());
    }

    /** An estimate computed, and the lines priced from a remembered match without a price of their own. */
    record Priced(Estimate estimate, Map<String, Remembered> prefilled) {}

    Priced compute(BoqAccess.Scope scope, UUID run, UUID actor, LocalDate date, boolean canEdit, Stored stored,
                   Map<RateList.Key, RateEntry> inForce, List<Remembered> remembered) {
        UUID org = scope.project().getOrgId();
        String currency = scope.project().getCurrency();
        int stale = settings.get(org).stalePriceMonths();
        BigDecimal tax = stored == null ? null : stored.tax();
        UUID revision = stored == null ? null : stored.revision();
        if (run == null) {
            return new Priced(new Estimate(scope.bill().id(), revision, null, null, date, currency, EstimateMath.text(tax), Map.of(), canEdit,
                    List.of(), List.of(), new Totals(Map.of(), EstimateMath.text(BigDecimal.ZERO), null, null, 0), List.of()), Map.of());
        }
        var data = exportData.forRun(run, actor, null);
        String grouping = grouping(data);
        var lines = lines(data, grouping);
        var own = stored == null ? Map.<String, Price>of() : own(stored.id());
        var byKey = new HashMap<PriceMatches.Key, Remembered>();
        for (Remembered r : remembered) byKey.put(r.key(), r);
        var prices = new HashMap<String, Price>();
        var prefilled = new HashMap<String, Remembered>();
        Set<String> otherCurrency = new HashSet<>();
        for (Line line : lines) {
            Price mine = own.get(line.key());
            if (mine != null) {
                prices.put(line.key(), mine);
                continue;
            }
            Remembered match = byKey.get(PriceMatches.key(line, grouping));
            if (match != null && sameCurrency(match.currency(), currency)) {
                boolean otherUnit = !match.itemUnitKey().equals(EstimateMath.unitKey(line.unit()));
                prices.put(line.key(), new Price(new BigDecimal(match.rate()),
                        PriceSource.pricebook(match.itemId(), match.pricebook(), match.ref(), true), match.priceDate(), otherUnit, null));
                prefilled.put(line.key(), match);
                continue;
            }
            if (line.itemCode() == null) continue;
            var entry = inForce.get(new RateList.Key(line.itemCode(), EstimateMath.unitKey(line.unit())));
            if (entry == null) continue;
            if (!sameCurrency(entry.currency(), currency)) {
                otherCurrency.add(line.key());
                continue;
            }
            prices.put(line.key(), new Price(new BigDecimal(entry.rate()), PriceSource.rateList(), entry.validFrom(), false, null));
        }
        var priced = EstimateMath.price(lines, prices, otherCurrency, tax, date, stale);
        return new Priced(new Estimate(scope.bill().id(), revision, run, grouping, date, currency, EstimateMath.text(tax), Map.of(), canEdit,
                priced.lines(), priced.sections(), priced.totals(), List.of()), prefilled);
    }

    private Estimate withVersions(Estimate estimate, BoqAccess.Scope scope, UUID actor) {
        var frozen = new HashMap<UUID, OffsetDateTime>();
        database.query("SELECT revision_id, frozen_at FROM pricing.estimates WHERE boq_id = ? AND revision_id IS NOT NULL",
                (ResultSet row) -> {
                    frozen.put(row.getObject(1, UUID.class), row.getObject(2, OffsetDateTime.class));
                }, scope.bill().id());
        var versions = new ArrayList<SavedEstimate>();
        if (!frozen.isEmpty()) {
            for (RevisionRef saved : read.saved(scope.bill().id(), actor)) {
                if (frozen.containsKey(saved.getRevisionId())) versions.add(new SavedEstimate(saved.getRevisionId(), saved.getLabel(), frozen.get(saved.getRevisionId())));
            }
        }
        return new Estimate(estimate.boqId(), estimate.revisionId(), estimate.runId(), estimate.grouping(), estimate.date(), estimate.currency(),
                estimate.taxPct(), estimate.exchangeRates(), estimate.canEdit(), estimate.lines(), estimate.sections(), estimate.totals(),
                List.copyOf(versions));
    }

    private Map<String, Price> own(UUID estimate) {
        var result = new HashMap<String, Price>();
        database.query("SELECT * FROM pricing.estimate_lines WHERE estimate_id = ?", (ResultSet row) -> {
            String kind = row.getString("source_kind");
            var source = switch (kind) {
                case "manual" -> PriceSource.manual();
                case "offer" -> PriceSource.offer(row.getObject("offer_id", UUID.class), row.getString("vendor_name"));
                default -> PriceSource.pricebook(row.getObject("pricebook_item_id", UUID.class), row.getString("pricebook_name"),
                        row.getString("item_ref"), row.getBoolean("remembered") ? Boolean.TRUE : null);
            };
            result.put(row.getString("line_key"), new Price(row.getBigDecimal("rate"), source, row.getObject("price_date", LocalDate.class),
                    row.getBoolean("unit_mismatch"), row.getString("note")));
        }, estimate);
        return result;
    }

    private void upsert(UUID estimate, String line, BigDecimal rate, String kind, UUID item, String book, String ref, LocalDate date,
                        boolean remembered, boolean otherUnit, String note, UUID actor) {
        database.update("""
                INSERT INTO pricing.estimate_lines (estimate_id, line_key, rate, source_kind, pricebook_item_id, pricebook_name, item_ref,
                    price_date, remembered, unit_mismatch, note, updated_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT (estimate_id, line_key) DO UPDATE SET rate = EXCLUDED.rate, source_kind = EXCLUDED.source_kind,
                    pricebook_item_id = EXCLUDED.pricebook_item_id, pricebook_name = EXCLUDED.pricebook_name, item_ref = EXCLUDED.item_ref,
                    price_date = EXCLUDED.price_date, remembered = EXCLUDED.remembered, unit_mismatch = EXCLUDED.unit_mismatch,
                    note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = now(), offer_id = NULL, vendor_name = NULL
                """, estimate, line, rate, kind, item, book, ref, date, remembered, otherUnit, note, actor);
    }

    /** A line priced from a vendor's offer: its rate, the offer and vendor as the source, the day it was submitted (BR-48). */
    private void upsertOffer(UUID estimate, String line, OfferRates.Offered offered, boolean otherUnit, String note, UUID actor) {
        database.update("""
                INSERT INTO pricing.estimate_lines (estimate_id, line_key, rate, source_kind, offer_id, vendor_name, price_date,
                    unit_mismatch, note, updated_by)
                VALUES (?, ?, ?, 'offer', ?, ?, ?, ?, ?, ?)
                ON CONFLICT (estimate_id, line_key) DO UPDATE SET rate = EXCLUDED.rate, source_kind = 'offer', offer_id = EXCLUDED.offer_id,
                    vendor_name = EXCLUDED.vendor_name, pricebook_item_id = NULL, pricebook_name = NULL, item_ref = NULL,
                    price_date = EXCLUDED.price_date, remembered = false, unit_mismatch = EXCLUDED.unit_mismatch, note = EXCLUDED.note,
                    updated_by = EXCLUDED.updated_by, updated_at = now()
                """, estimate, line, offered.rate(), offered.offer(), offered.vendor(), offered.date(), otherUnit, note, actor);
    }

    /** A vendor's shared list shows by the vendor too: "Acme Tiles: 2026 list" (BR-48 "vendor list"). */
    private static String bookName(Pricebooks.Picked item) {
        return item.vendorName() == null ? item.pricebookName() : item.vendorName() + ": " + item.pricebookName();
    }

    /** The working estimate's rate per line of the BoQ's current run, for an offer comparison's "our estimate" column. */
    Map<String, BigDecimal> currentRates(BoqAccess.Scope scope, UUID actor) {
        UUID org = scope.project().getOrgId();
        Run run = read.current(scope.bill().id(), actor);
        if (run == null) return Map.of();
        var priced = compute(scope, run.getId(), actor, today(), false, stored(scope.bill().id(), null), rates.inForce(org, today()),
                matches.remembered(org));
        var result = new HashMap<String, BigDecimal>();
        for (EstimateLine line : priced.estimate().lines()) {
            if (line.rate() != null) result.put(line.lineKey(), new BigDecimal(line.rate()));
        }
        return result;
    }

    private Stored stored(UUID boq, UUID revision) {
        return revision == null
                ? database.query("SELECT * FROM pricing.estimates WHERE boq_id = ? AND revision_id IS NULL", this::stored, boq).stream().findFirst().orElse(null)
                : database.query("SELECT * FROM pricing.estimates WHERE boq_id = ? AND revision_id = ?", this::stored, boq, revision).stream().findFirst().orElse(null);
    }

    private Stored stored(ResultSet row, int index) throws java.sql.SQLException {
        return new Stored(row.getObject("id", UUID.class), row.getObject("org_id", UUID.class), row.getObject("revision_id", UUID.class),
                row.getObject("run_id", UUID.class), row.getBigDecimal("tax_pct"), row.getString("frozen_rates"),
                row.getObject("frozen_at", OffsetDateTime.class));
    }

    /** The working estimate's row, made on the first change; locked for the rest of the transaction. */
    private Stored ensureWorking(UUID org, UUID boq) {
        database.update("""
                INSERT INTO pricing.estimates (id, org_id, boq_id) VALUES (?, ?, ?)
                ON CONFLICT (boq_id) WHERE revision_id IS NULL DO NOTHING
                """, Ids.newId(), org, boq);
        return database.query("SELECT * FROM pricing.estimates WHERE boq_id = ? AND revision_id IS NULL FOR UPDATE", this::stored, boq).getFirst();
    }

    private void touch(Stored estimate, BoqAccess.Scope scope, UUID actor, String action, int lines) {
        database.update("UPDATE pricing.estimates SET updated_at = now() WHERE id = ?", estimate.id());
        var data = JsonNodeFactory.instance.objectNode().put("boqId", scope.bill().id().toString()).put("lines", lines);
        audit.recordModule(new RequestContext(actor, null, scope.project().getOrgId(), null), AuditWriter.ActorKind.USER,
                scope.project().getId(), action, "boq", scope.bill().id(), data);
    }

    static String grouping(ExportDataService.Data data) {
        return data.classifications().isEmpty() ? null : data.classifications().getFirst().getId();
    }

    /** The run's lines as the estimate shows them: position number, item code and sections in the grouping classification. */
    static List<Line> lines(ExportDataService.Data data, String grouping) {
        var result = new ArrayList<Line>(data.rows().size());
        for (RunLine row : data.rows()) {
            RunLineCodesValue code = grouping == null || row.getCodes() == null ? null : row.getCodes().get(grouping);
            var path = new ArrayList<SectionRef>();
            if (code != null && code.getPath() != null) code.getPath().forEach(step -> path.add(new SectionRef(step.getCode(), step.getTitle())));
            String position = data.positionNumbers().get(row.getKey());
            if (position == null) position = row.getPositionNo() == null ? "" : row.getPositionNo();
            BigDecimal quantity = row.getQuantity() == null ? null : row.getQuantity().orElse(null);
            result.add(new Line(row.getKey(), position, code == null ? null : code.getCode(), List.copyOf(path),
                    description(row, code), row.getUnit(), quantity));
        }
        return result;
    }

    /** The line's text as the sheet shows it: an edited description, else the code's item text, else the measured one. */
    static String description(RunLine row, RunLineCodesValue code) {
        RunLineOverridden overridden = row.getOverridden();
        boolean edited = overridden != null && overridden.getFields() != null
                && overridden.getFields().contains(RunLineOverridden.FieldsEnum.DESCRIPTION);
        if (!edited && code != null && code.getText() != null && !code.getText().isBlank()) return code.getText();
        return row.getDescription();
    }

    static boolean sameCurrency(String a, String b) {
        return a != null && b != null && a.strip().equalsIgnoreCase(b.strip());
    }

    static LocalDate today() {
        return LocalDate.now(ZoneOffset.UTC);
    }
}
