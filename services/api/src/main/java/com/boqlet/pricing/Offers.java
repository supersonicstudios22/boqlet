package com.boqlet.pricing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.realtime.Notifications;
import com.boqlet.pricing.OfferMath.Frozen;
import com.boqlet.pricing.OfferStore.Invitation;
import com.boqlet.pricing.OfferStore.Request;
import com.boqlet.pricing.OfferStore.StoredOffer;
import com.boqlet.pricing.PricingApi.DeclineInput;
import com.boqlet.pricing.PricingApi.Offer;
import com.boqlet.pricing.PricingApi.OfferFill;
import com.boqlet.pricing.PricingApi.OfferLineInput;
import com.boqlet.pricing.PricingApi.OfferRequestLine;
import com.boqlet.pricing.PricingApi.OfferSave;
import com.boqlet.pricing.PricingApi.UpdateSummary;
import com.boqlet.pricing.PricingApi.VendorRequestDetail;
import com.boqlet.pricing.PricingApi.VendorRequestSummary;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.node.JsonNodeFactory;

/**
 * F11, the vendor's side (`/pricing/vendor/requests`): the requests sent to the vendor by every linked firm, each one's
 * lines (the current update only), and the vendor's offer: rates typed, picked from their own pricebooks (remembered for
 * this firm) or filled from those remembered matches (P33: nothing guessed), notes, submit, withdraw, decline, and the
 * Excel round-trip. Everything is keyed on the vendor's own user id through the firm's link to them: an invitation of
 * anyone else's is 404 (BR-46), and nothing of the firm but the request is read here.
 */
@Service
class Offers {
    private final PricingAccess access;
    private final OfferStore store;
    private final Pricebooks pricebooks;
    private final PriceMatches matches;
    private final JdbcTemplate database;
    private final StoredJson json;
    private final AuditWriter audit;
    private final Notifications notifications;

    Offers(PricingAccess access, OfferStore store, Pricebooks pricebooks, PriceMatches matches, JdbcTemplate database, StoredJson json,
           AuditWriter audit, Notifications notifications) {
        this.access = access;
        this.store = store;
        this.pricebooks = pricebooks;
        this.matches = matches;
        this.database = database;
        this.json = json;
        this.audit = audit;
        this.notifications = notifications;
    }

    /** What the vendor holds: the invitation, its request, the current lines. */
    private record Held(Invitation invitation, Request request, List<Frozen> lines) {
        /** May change the offer (BR-45): the request takes offers, the firm's link to the vendor is active. */
        boolean editable() {
            return request.takesOffers() && "active".equals(invitation.linkStatus());
        }
    }

    private Held held(UUID invitation, UUID actor) {
        access.vendor(actor);
        var mine = store.invitationOf(invitation, actor);
        var request = store.request(mine.request());
        return new Held(mine, request, store.lines(request.id(), request.update()));
    }

    private Held editable(UUID invitation, UUID actor) {
        var held = held(invitation, actor);
        if (!held.editable()) {
            throw new ApiException(HttpStatus.CONFLICT, "deadline_passed", "The request no longer takes offers.",
                    Map.of("status", held.request().status()));
        }
        return held;
    }

    // ───────────────────────────── the requests ─────────────────────────────

    public List<VendorRequestSummary> list(UUID actor) {
        access.vendor(actor);
        record Row(UUID invitation, String firm, String name, OffsetDateTime deadline, String timezone, String requestStatus,
                   String status, UUID org, boolean resubmit) {}
        // Whether the firm's module is on is read after the rows, not inside the row mapper (QA BUG-004).
        return database.query("""
                SELECT i.id, o.name AS firm, r.name, r.deadline, r.timezone, r.status AS request_status, i.status, r.org_id,
                       (EXISTS (SELECT 1 FROM pricing.offers f WHERE f.invitation_id = i.id AND f.update_no < r.current_update
                                AND f.submitted_at IS NOT NULL)
                        AND NOT EXISTS (SELECT 1 FROM pricing.offers f WHERE f.invitation_id = i.id AND f.update_no = r.current_update
                                AND f.status = 'submitted')) AS resubmit
                FROM pricing.offer_invitations i JOIN pricing.vendor_links l ON l.id = i.vendor_link_id
                JOIN pricing.offer_requests r ON r.id = i.request_id JOIN public.orgs o ON o.id = r.org_id
                WHERE l.vendor_user_id = ? AND i.revoked_at IS NULL
                ORDER BY (r.status = 'open') DESC, r.deadline NULLS LAST, r.created_at DESC, i.id
                """, (row, n) -> new Row(row.getObject(1, UUID.class), row.getString(2), row.getString(3),
                        row.getObject(4, OffsetDateTime.class), row.getString(5), row.getString(6), row.getString(7),
                        row.getObject(8, UUID.class), row.getBoolean(9)), actor)
                .stream().map(row -> new VendorRequestSummary(row.invitation(), row.firm(), row.name(), row.deadline(), row.timezone(),
                        row.requestStatus(), row.status(), row.resubmit() ? Boolean.TRUE : null, access.on(row.org()) ? null : Boolean.TRUE))
                .toList();
    }

    /** The request (F11 vendor §3); opening it marks the invitation viewed. */
    @Transactional
    public VendorRequestDetail get(UUID invitation, UUID actor) {
        var held = held(invitation, actor);
        if ("invited".equals(held.invitation().status()) && held.editable()) {
            database.update("UPDATE pricing.offer_invitations SET status = 'viewed', last_activity_at = now() WHERE id = ?", invitation);
            held = held(invitation, actor);
        }
        var request = held.request();
        String firm = database.queryForObject("SELECT name FROM public.orgs WHERE id = ?", String.class, request.org());
        UpdateSummary summary = null;
        if (request.update() > 0) {
            var changes = OfferMath.diff(store.lines(request.id(), request.update() - 1), held.lines());
            summary = new UpdateSummary(changes.added().size(), changes.removed().size(), changes.changed().size());
        }
        var current = store.offer(invitation, request.update());
        boolean resubmit = request.update() > 0 && (current == null || !"submitted".equals(current.status()))
                && Boolean.TRUE.equals(database.queryForObject("""
                        SELECT EXISTS (SELECT 1 FROM pricing.offers WHERE invitation_id = ? AND update_no < ? AND submitted_at IS NOT NULL)
                        """, Boolean.class, invitation, request.update()));
        return new VendorRequestDetail(invitation, firm, request.name(), request.deadline(), request.timezone(), request.status(),
                held.invitation().status(), resubmit ? Boolean.TRUE : null, access.on(request.org()) ? null : Boolean.TRUE,
                request.message(), request.currency(), request.allowPartial(), request.update(), summary, held.invitation().declineReason(),
                held.editable());
    }

    public List<OfferRequestLine> lines(UUID invitation, UUID actor) {
        return held(invitation, actor).lines().stream().map(Frozen::view).toList();
    }

    @Transactional
    public VendorRequestSummary decline(UUID invitation, UUID actor, DeclineInput input) {
        var held = editable(invitation, actor);
        String reason = input == null ? "" : Vendors.optional(input.reason(), 2000, "reason");
        var offer = store.offer(invitation, held.request().update());
        if (offer != null && "submitted".equals(offer.status())) withdrawn(offer);
        database.update("UPDATE pricing.offer_invitations SET status = 'declined', decline_reason = ?, last_activity_at = now() WHERE id = ?",
                reason, invitation);
        tellFirm(held, "pricing.offer_declined", Map.of("reason", reason));
        record(held, actor, "pricing.offer_declined");
        return list(actor).stream().filter(s -> s.invitationId().equals(invitation)).findFirst().orElseThrow(OfferStore::missing);
    }

    // ───────────────────────────── the offer ─────────────────────────────

    /** The vendor's offer for the current update (an empty draft the first time). */
    @Transactional
    public Offer offer(UUID invitation, UUID actor) {
        var held = held(invitation, actor);
        var offer = held.editable() ? store.ensureOffer(invitation, held.request().update()) : store.offer(invitation, held.request().update());
        if (offer == null) throw OfferStore.missing();
        return store.view(offer, held.lines());
    }

    /** Autosave: rates (typed, or picked from the vendor's own pricebook and remembered for this firm), notes, terms. */
    @Transactional
    public Offer save(UUID invitation, UUID actor, OfferSave input) {
        var held = editable(invitation, actor);
        var offer = store.ensureOffer(invitation, held.request().update());
        if (input == null) return store.view(offer, held.lines());
        BigDecimal exchange = offer.exchangeRate();
        if (input.exchangeRate() != null) {
            exchange = input.exchangeRate().isBlank() ? null : exchangeRate(input.exchangeRate());
            database.update("UPDATE pricing.offers SET exchange_rate = ? WHERE id = ?", exchange, offer.id());
        }
        if (input.notes() != null) database.update("UPDATE pricing.offers SET notes = ? WHERE id = ?", Vendors.optional(input.notes(), 10_000, "notes"), offer.id());
        if (input.qualifications() != null) {
            database.update("UPDATE pricing.offers SET qualifications = ? WHERE id = ?", Vendors.optional(input.qualifications(), 10_000, "qualifications"), offer.id());
        }
        if (input.validUntil() != null) database.update("UPDATE pricing.offers SET valid_until = ? WHERE id = ?", input.validUntil(), offer.id());
        var byKey = new HashMap<String, Frozen>();
        for (Frozen line : held.lines()) byKey.put(line.key(), line);
        var lines = input.lines() == null ? List.<OfferLineInput>of() : input.lines();
        if (lines.size() > OfferRequests.MAX_LINES) throw PricingAccess.invalid("invalid_body", "At most 5000 lines at once.", Map.of());
        var stored = store.offerLines(offer.id());
        for (int i = 0; i < lines.size(); i++) {
            var change = lines.get(i);
            Frozen line = change.lineKey() == null ? null : byKey.get(change.lineKey());
            if (line == null) throw PricingAccess.invalid("invalid_body", "The line is not in the request.", Map.of("index", i));
            String note = change.note() == null ? (stored.containsKey(line.key()) ? stored.get(line.key()).note() : null)
                    : change.note().isBlank() ? null : Vendors.optional(change.note(), 2000, "note");
            if (change.pricebookItemId() != null) {
                var item = pricebooks.pickedByVendor(change.pricebookItemId(), actor);
                BigDecimal rate = converted(item.rate(), item.currency(), held.request().currency(), exchange, i);
                store.setLine(offer.id(), line.key(), rate, note, item.id(), false, false);
                matches.rememberForVendor(actor, held.request().org(), key(held.request(), line), line.unit(), item.id());
            } else if (change.rate() != null && !change.rate().isBlank()) {
                BigDecimal rate;
                try {
                    rate = EstimateMath.parseRate(change.rate());
                } catch (IllegalArgumentException wrong) {
                    throw PricingAccess.invalid("invalid_body", wrong.getMessage(), Map.of("index", i, "field", "rate"));
                }
                store.setLine(offer.id(), line.key(), rate, note, null, false, false);
            } else if (change.rate() != null) {
                store.setLine(offer.id(), line.key(), null, note, null, false, false);
            } else {
                var was = stored.get(line.key());
                store.setLine(offer.id(), line.key(), was == null ? null : was.rate(), note, was == null ? null : was.item(),
                        was != null && was.remembered(), was != null && was.carried());
            }
        }
        touched(held, offer, "portal");
        return store.view(store.offer(invitation, held.request().update()), held.lines());
    }

    /** "Fill from my pricebook": every line without a rate that one of the vendor's matches for this firm prices. Nothing else. */
    @Transactional
    public OfferFill fill(UUID invitation, UUID actor) {
        var held = editable(invitation, actor);
        var offer = store.ensureOffer(invitation, held.request().update());
        var stored = store.offerLines(offer.id());
        var remembered = new HashMap<PriceMatches.Key, PriceMatches.Remembered>();
        for (var match : matches.rememberedByVendor(actor, held.request().org())) remembered.put(match.key(), match);
        int filled = 0;
        for (Frozen line : held.lines()) {
            var was = stored.get(line.key());
            if (was != null && was.rate() != null) continue;
            var match = remembered.get(key(held.request(), line));
            if (match == null) continue;
            BigDecimal rate;
            if (Estimates.sameCurrency(match.currency(), held.request().currency())) rate = new BigDecimal(match.rate());
            else if (offer.exchangeRate() != null) rate = new BigDecimal(match.rate()).multiply(offer.exchangeRate()).setScale(EstimateMath.RATE_SCALE, RoundingMode.HALF_UP);
            else continue;
            store.setLine(offer.id(), line.key(), rate, was == null ? null : was.note(), match.itemId(), true, false);
            filled++;
        }
        if (filled > 0) touched(held, offer, "portal");
        return new OfferFill(filled, store.view(store.offer(invitation, held.request().update()), held.lines()));
    }

    /** Submit (F11 vendor §3): every line with a quantity needs a rate unless the request allows partial offers. */
    @Transactional
    public Offer submit(UUID invitation, UUID actor) {
        var held = editable(invitation, actor);
        var offer = store.ensureOffer(invitation, held.request().update());
        var stored = store.offerLines(offer.id());
        var rates = OfferStore.rates(stored, false);
        int missing = OfferMath.missing(held.lines(), rates);
        if (held.lines().stream().noneMatch(line -> rates.containsKey(line.key()))) {
            throw new ApiException(HttpStatus.CONFLICT, "offer_empty", "Give a rate for at least one line.", Map.of());
        }
        if (!held.request().allowPartial() && missing > 0) {
            throw new ApiException(HttpStatus.CONFLICT, "offer_incomplete", "Every line with a quantity needs a rate.", Map.of("missing", missing));
        }
        database.update("UPDATE pricing.offer_lines SET submitted_rate = rate, submitted_note = note WHERE offer_id = ?", offer.id());
        database.update("""
                UPDATE pricing.offers SET status = 'submitted', submitted_at = now(), submitted_notes = notes,
                    submitted_qualifications = qualifications, submitted_valid_until = valid_until, changed_since_submit = false,
                    updated_at = now() WHERE id = ?
                """, offer.id());
        database.update("UPDATE pricing.offer_invitations SET status = 'submitted', decline_reason = NULL, last_activity_at = now() WHERE id = ?",
                invitation);
        database.update("UPDATE pricing.vendor_links SET last_activity_at = now() WHERE id = ?", held.invitation().link());
        String total = EstimateMath.text(OfferMath.total(held.lines(), rates));
        tellFirm(held, "pricing.offer_submitted", total == null ? Map.of() : Map.of("total", total, "currency", held.request().currency()));
        record(held, actor, "pricing.offer_submitted");
        return store.view(store.offer(invitation, held.request().update()), held.lines());
    }

    /** Withdraw while open: the firm no longer sees it; the draft stays the vendor's. */
    @Transactional
    public Offer withdraw(UUID invitation, UUID actor) {
        var held = editable(invitation, actor);
        var offer = store.offer(invitation, held.request().update());
        if (offer == null || !"submitted".equals(offer.status())) {
            throw new ApiException(HttpStatus.CONFLICT, "not_submitted", "There is no submitted offer to withdraw.", Map.of());
        }
        withdrawn(offer);
        database.update("UPDATE pricing.offer_invitations SET status = 'viewed', last_activity_at = now() WHERE id = ?", invitation);
        record(held, actor, "pricing.offer_withdrawn");
        return store.view(store.offer(invitation, held.request().update()), held.lines());
    }

    private void withdrawn(StoredOffer offer) {
        database.update("UPDATE pricing.offer_lines SET submitted_rate = NULL, submitted_note = NULL WHERE offer_id = ?", offer.id());
        database.update("UPDATE pricing.offers SET status = 'withdrawn', changed_since_submit = false, updated_at = now() WHERE id = ?", offer.id());
    }

    // ───────────────────────────── Excel round-trip ─────────────────────────────

    /** The request as a workbook with the vendor's draft rates (F11 vendor §4). */
    public ResponseEntity<byte[]> workbook(UUID invitation, UUID actor) {
        var held = held(invitation, actor);
        var offer = store.offer(invitation, held.request().update());
        var rates = new HashMap<String, BigDecimal>();
        var notes = new HashMap<String, String>();
        if (offer != null) {
            store.offerLines(offer.id()).forEach((key, line) -> {
                if (line.rate() != null) rates.put(key, line.rate());
                if (line.note() != null) notes.put(key, line.note());
            });
        }
        byte[] file = RequestWorkbook.write(held.request().name(), held.lines(), rates, notes);
        String name = held.request().name().replaceAll("[^A-Za-z0-9._-]+", "_");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + (name.isBlank() ? "offer" : name) + ".xlsx\"")
                .body(file);
    }

    /** The filled workbook back (.xlsx or .csv): rates into the draft, with a report; never submitted by itself. */
    @Transactional
    public Offer importFile(UUID invitation, UUID actor, MultipartFile file) {
        var held = editable(invitation, actor);
        var rows = pricebooks.readTable(actor, file, "offer.xlsx");
        OfferImport.Result result;
        try {
            result = OfferImport.read(rows, held.lines());
        } catch (IllegalArgumentException wrong) {
            throw PricingAccess.invalid("invalid_file", wrong.getMessage(), Map.of());
        }
        var offer = store.ensureOffer(invitation, held.request().update());
        var stored = store.offerLines(offer.id());
        var keys = new java.util.LinkedHashSet<String>(result.rates().keySet());
        keys.addAll(result.notes().keySet());
        for (String key : keys) {
            var was = stored.get(key);
            BigDecimal rate = result.rates().containsKey(key) ? result.rates().get(key) : was == null ? null : was.rate();
            String note = result.notes().containsKey(key) ? result.notes().get(key) : was == null ? null : was.note();
            boolean same = was != null && was.rate() != null && rate != null && was.rate().compareTo(rate) == 0;
            store.setLine(offer.id(), key, rate, note, same ? was.item() : null, same && was.remembered(), false);
        }
        database.update("UPDATE pricing.offers SET import_report = CAST(? AS jsonb) WHERE id = ?", json.tree(result.report()).toString(), offer.id());
        touched(held, offer, "excel");
        return store.view(store.offer(invitation, held.request().update()), held.lines());
    }

    // ───────────────────────────── helpers ─────────────────────────────

    /** A change to the offer: a submitted one keeps what the firm sees until submitted again; a withdrawn one is a draft again. */
    private void touched(Held held, StoredOffer offer, String source) {
        database.update("""
                UPDATE pricing.offers SET source = ?, updated_at = now(),
                    status = CASE WHEN status = 'withdrawn' THEN 'draft' ELSE status END,
                    changed_since_submit = (status = 'submitted') WHERE id = ?
                """, source, offer.id());
        database.update("""
                UPDATE pricing.offer_invitations SET status = CASE WHEN status IN ('invited', 'declined') THEN 'viewed' ELSE status END,
                    last_activity_at = now() WHERE id = ?
                """, held.invitation().id());
    }

    /** The key a vendor's match is remembered by for this firm: the line's item number in the request's classification and unit. */
    private static PriceMatches.Key key(Request request, Frozen line) {
        return PriceMatches.key(line.code(), line.description(), line.unit(), request.textSystem());
    }

    private static BigDecimal converted(BigDecimal rate, String from, String to, BigDecimal exchange, int index) {
        if (Estimates.sameCurrency(from, to)) return rate;
        if (exchange == null) {
            throw new ApiException(HttpStatus.CONFLICT, "currency_mismatch",
                    "The pricebook is in another currency than the request: enter the exchange rate first.", Map.of("index", index, "currency", from));
        }
        return rate.multiply(exchange).setScale(EstimateMath.RATE_SCALE, RoundingMode.HALF_UP);
    }

    /** An exchange rate as the API is sent it: a plain number with a point (QA BUG-110: a comma is refused, never guessed). */
    static BigDecimal exchangeRate(String text) {
        try {
            if (!NumberMarks.plain(text.strip())) throw new NumberFormatException();
            var value = new BigDecimal(text.strip());
            if (value.signum() <= 0 || value.stripTrailingZeros().scale() > 8 || value.precision() - value.scale() > 12) throw new NumberFormatException();
            return value;
        } catch (NumberFormatException wrong) {
            throw PricingAccess.invalid("invalid_body", "The exchange rate is a plain number above 0 with a point before at most 8 decimals, as 117.25.", Map.of("field", "exchangeRate"));
        }
    }

    /** The firm told: the request's sender, in the app and by email (the module's `offers` category). */
    private void tellFirm(Held held, String kind, Map<String, Object> extra) {
        var request = held.request();
        if (request.createdBy() == null || !access.on(request.org())) return;
        var params = new LinkedHashMap<String, Object>(Map.of("vendor", held.invitation().company(), "request", request.name()));
        params.putAll(extra);
        String url = notifications.projectUrl(request.org(), request.project()) + "/boqs/" + request.boq() + "?tab=offers";
        notifications.send(request.createdBy(), request.org(), request.project(), kind, VendorMail.CATEGORY, params, url, "offer_request", request.id());
    }

    private void record(Held held, UUID actor, String action) {
        audit.recordModule(new RequestContext(actor, null, held.request().org(), null), AuditWriter.ActorKind.USER, held.request().project(),
                action, "offer_invitation", held.invitation().id(), JsonNodeFactory.instance.objectNode()
                        .put("requestId", held.request().id().toString()).put("vendorLinkId", held.invitation().link().toString()));
    }
}
