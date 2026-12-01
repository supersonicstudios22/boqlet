package com.boqlet.pricing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.boq.BoqAccess;
import com.boqlet.api.boq.BoqReadService;
import com.boqlet.api.boq.ExportDataService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.extension.ModuleMail;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.realtime.Notifications;
import com.boqlet.contract.model.RevisionStatus;
import com.boqlet.pricing.OfferMath.Frozen;
import com.boqlet.pricing.OfferMath.Submitted;
import com.boqlet.pricing.OfferStore.Invitation;
import com.boqlet.pricing.OfferStore.Request;
import com.boqlet.pricing.PricingApi.Comparison;
import com.boqlet.pricing.PricingApi.Counts;
import com.boqlet.pricing.PricingApi.Deadline;
import com.boqlet.pricing.PricingApi.GroupRef;
import com.boqlet.pricing.PricingApi.LineChanges;
import com.boqlet.pricing.PricingApi.OfferInvitation;
import com.boqlet.pricing.PricingApi.OfferRequest;
import com.boqlet.pricing.PricingApi.OfferRequestCreate;
import com.boqlet.pricing.PricingApi.OfferRequestLine;
import com.boqlet.pricing.PricingApi.OfferRequestPatch;
import com.boqlet.pricing.PricingApi.Permissions;
import com.boqlet.pricing.PricingApi.Selection;
import com.boqlet.pricing.PricingApi.UpdateInput;
import com.boqlet.pricing.PricingApi.UpdateResult;
import com.boqlet.pricing.PricingApi.UserRef;
import com.boqlet.pricing.PricingApi.VendorChoice;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * F11, the firm's side: send the whole BoQ or a part to vendors (lines read from a run through the core's read interface
 * and frozen here, BR-40), follow the answers, send an update when the BoQ changed (BR-43), close, extend, cancel, and
 * compare the offers side by side with the firm's own estimate. No packages, sealed bids or award (P34): choosing a
 * contractor happens outside the app. Lead, estimator and approver (permissions.md); the module off for the org: 404.
 */
@Service
class OfferRequests {
    static final int MAX_VENDORS = 50;
    static final int MAX_LINES = Estimates.MAX_LINES;
    private final PricingAccess access;
    private final BoqReadService read;
    private final ExportDataService exportData;
    private final OfferStore store;
    private final Vendors vendors;
    private final Estimates estimates;
    private final PricingSettings settings;
    private final JdbcTemplate database;
    private final StoredJson json;
    private final AuditWriter audit;
    private final ModuleMail mail;
    private final Notifications notifications;

    OfferRequests(PricingAccess access, BoqReadService read, ExportDataService exportData, OfferStore store, Vendors vendors,
                  Estimates estimates, PricingSettings settings, JdbcTemplate database, StoredJson json, AuditWriter audit,
                  ModuleMail mail, Notifications notifications) {
        this.access = access;
        this.read = read;
        this.exportData = exportData;
        this.store = store;
        this.vendors = vendors;
        this.estimates = estimates;
        this.settings = settings;
        this.database = database;
        this.json = json;
        this.audit = audit;
        this.mail = mail;
        this.notifications = notifications;
    }

    // ───────────────────────────── send ─────────────────────────────

    @Transactional
    public OfferRequest send(UUID boq, UUID actor, OfferRequestCreate input) {
        var scope = access.offers(boq, actor);
        access.requireOffersOpen(scope, actor);
        UUID org = scope.project().getOrgId();
        if (input == null || input.selection() == null) throw PricingAccess.invalid("invalid_body", "Choose the lines to send.", Map.of());
        var choices = input.vendors() == null ? List.<VendorChoice>of() : input.vendors();
        if (choices.isEmpty() || choices.size() > MAX_VENDORS) {
            throw PricingAccess.invalid("invalid_body", "Choose 1 to 50 vendors.", Map.of("field", "vendors"));
        }
        // The version sent: the BoQ's current one, or a saved version of it (BR-40, `offersFromSavedVersionsOnly`).
        BoqAccess.Version version = input.revisionId() == null ? scope.revision() : access.revision(input.revisionId(), actor).revision();
        if (!version.bill().equals(boq)) throw PricingAccess.invalid("invalid_body", "The version is not one of this BoQ's.", Map.of("field", "revisionId"));
        if (Boolean.TRUE.equals(settings.get(org).offersFromSavedVersionsOnly()) && version.status() != RevisionStatus.ISSUED) {
            throw new ApiException(HttpStatus.CONFLICT, "revision_not_saved", "Your organisation sends only saved versions; save the version first.", Map.of());
        }
        if (version.run() == null) throw new ApiException(HttpStatus.CONFLICT, "no_run", "Generate the BoQ before sending it.", Map.of());
        var selected = select(version.run(), actor, blank(input.textSystem()), input.selection());
        var lines = selected.lines();
        String textSystem = selected.system();
        String name = input.name() == null || input.name().isBlank() ? defaultName(scope, lines) : Vendors.required(input.name(), 200, "name");
        String message = Vendors.optional(input.message(), 10_000, "message");
        String currency = input.currency() == null || input.currency().isBlank() ? scope.project().getCurrency() : input.currency().strip();
        if (currency == null || currency.isBlank() || currency.length() > 64) {
            throw PricingAccess.invalid("invalid_body", "Name the request's currency.", Map.of("field", "currency"));
        }
        if (input.deadline() != null && !input.deadline().isAfter(OffsetDateTime.now(java.time.ZoneOffset.UTC))) {
            throw PricingAccess.invalid("invalid_body", "The deadline is in the past.", Map.of("field", "deadline"));
        }
        UUID id = Ids.newId();
        database.update("""
                INSERT INTO pricing.offer_requests (id, org_id, project_id, boq_id, revision_id, run_id, name, message, deadline, timezone,
                    currency, text_system, allow_partial, selection, status, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), 'open', ?)
                """, id, org, scope.project().getId(), boq, version.id(), version.run(), name, message, input.deadline(),
                Vendors.optional(input.timezone(), 64, "timezone"), currency, textSystem, !Boolean.FALSE.equals(input.allowPartial()),
                json.tree(input.selection()).toString(), actor);
        store.freeze(id, 0, lines);
        invite(store.request(id), org, actor, choices);
        audit.recordModule(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, scope.project().getId(),
                "pricing.offer_request_sent", "offer_request", id,
                JsonNodeFactory.instance.objectNode().put("lines", lines.size()).put("vendors", choices.size()));
        return view(store.request(id), scope, actor, false);
    }

    /** The selected lines, and the classification their item numbers and texts come from (the request's or the run's first). */
    record Selected(String system, List<Frozen> lines) {}

    /** The selected lines of a run, frozen: whole BoQ, line keys, sections (codes) or elements, less the excluded keys. */
    Selected select(UUID run, UUID actor, String textSystem, Selection selection) {
        var data = exportData.forRun(run, actor, textSystem);
        String grouping = textSystem != null ? textSystem : Estimates.grouping(data);
        var all = Estimates.lines(data, grouping);
        Set<String> chosen;
        if (Boolean.TRUE.equals(selection.wholeBoq())) {
            chosen = null;
        } else {
            chosen = new LinkedHashSet<>();
            var keys = selection.lineKeys() == null ? List.<String>of() : selection.lineKeys();
            var guids = selection.elementGuids() == null ? List.<String>of() : selection.elementGuids();
            if (!keys.isEmpty() || !guids.isEmpty()) {
                chosen.addAll(read.resolve(run, actor, grouping == null ? "" : grouping, new BoqReadService.Selection(keys, List.of(), guids)));
            }
            if (selection.byCode() != null) {
                for (var codes : selection.byCode()) {
                    if (codes == null || codes.codes() == null || codes.codes().isEmpty()) continue;
                    String system = codes.system() == null || codes.system().isBlank() ? grouping : codes.system();
                    chosen.addAll(read.resolve(run, actor, system == null ? "" : system, new BoqReadService.Selection(List.of(), codes.codes(), List.of())));
                }
            }
        }
        var excluded = selection.excludeLineKeys() == null ? Set.<String>of() : Set.copyOf(selection.excludeLineKeys());
        var result = new ArrayList<Frozen>();
        for (EstimateMath.Line line : all) {
            if (chosen != null && !chosen.contains(line.key())) continue;
            if (excluded.contains(line.key())) continue;
            var path = line.path().stream().map(step -> new GroupRef(step.code(), step.title())).toList();
            result.add(new Frozen(line.key(), line.positionNo(), line.itemCode(), path, line.description(), line.unit(), line.quantity(), "unchanged"));
        }
        if (result.isEmpty()) throw PricingAccess.invalid("empty_selection", "The selection has no lines of the BoQ.", Map.of());
        if (result.size() > MAX_LINES) throw PricingAccess.invalid("invalid_body", "At most 5000 lines per request.", Map.of());
        return new Selected(grouping, List.copyOf(result));
    }

    private static String defaultName(BoqAccess.Scope scope, List<Frozen> lines) {
        String section = lines.getFirst().path().isEmpty() ? "" : lines.getFirst().path().getFirst().title();
        String name = scope.bill().name() + (section == null || section.isBlank() ? "" : " – " + section);
        return name.length() > 200 ? name.substring(0, 200) : name;
    }

    /** Invitations for the chosen vendors (existing links of this org, or new vendors invited inline); each told. */
    private List<UUID> invite(Request request, UUID org, UUID actor, List<VendorChoice> choices) {
        var links = new LinkedHashSet<UUID>();
        for (var choice : choices) {
            if (choice == null) continue;
            if (choice.vendorLinkId() != null) {
                var link = vendors.link(choice.vendorLinkId());
                if (!link.org().equals(org) || "removed".equals(link.status())) throw Vendors.missing();
                links.add(link.id());
            } else if (choice.invite() != null) {
                access.vendorEditor(org, actor);
                links.add(vendors.create(org, actor, choice.invite()).id());
            } else {
                throw PricingAccess.invalid("invalid_body", "Choose a vendor or invite one.", Map.of("field", "vendors"));
            }
        }
        var made = new ArrayList<UUID>();
        for (UUID link : links) {
            UUID id = Ids.newId();
            int inserted = database.update("""
                    INSERT INTO pricing.offer_invitations (id, request_id, vendor_link_id, status) VALUES (?, ?, ?, 'invited')
                    ON CONFLICT (request_id, vendor_link_id) DO UPDATE SET revoked_at = NULL, status = 'invited'
                        WHERE pricing.offer_invitations.revoked_at IS NOT NULL
                    """, id, request.id(), link);
            if (inserted == 0) continue;
            UUID invitation = database.queryForObject("SELECT id FROM pricing.offer_invitations WHERE request_id = ? AND vendor_link_id = ?",
                    UUID.class, request.id(), link);
            made.add(invitation);
            tell(store.invitation(invitation), request, VendorMail.OFFER_REQUESTED, "pricing.offer_requested", Map.of());
        }
        return made;
    }

    /** A vendor told by email (their link's address) and, with an account, in the app (no org: they aren't a member). */
    private void tell(Invitation invitation, Request request, String mailKind, String kind, Map<String, Object> extra) {
        if (!"active".equals(invitation.linkStatus()) || invitation.vendor() == null) return;
        var params = new LinkedHashMap<String, Object>(Map.of("invitationId", invitation.id().toString()));
        params.putAll(extra);
        mail.send(request.org(), mailKind, invitation.email(), params);
        String firm = database.queryForObject("SELECT name FROM public.orgs WHERE id = ?", String.class, request.org());
        var shown = new LinkedHashMap<String, Object>(Map.of("firm", firm, "request", request.name()));
        shown.putAll(extra);
        notifications.send(invitation.vendor(), null, null, kind, null, shown, "/vendor/requests/" + invitation.id(), "offer_invitation",
                invitation.id());
    }

    // ───────────────────────────── read ─────────────────────────────

    public List<OfferRequest> list(UUID project, UUID actor, String status, UUID boq) {
        access.offersOfProject(project, actor);
        var sql = new StringBuilder("SELECT * FROM pricing.offer_requests WHERE project_id = ?");
        var params = new ArrayList<Object>(List.of(project));
        if (status != null && !status.isBlank()) {
            if (!List.of("open", "closed", "cancelled").contains(status)) {
                throw PricingAccess.invalid("invalid_parameter", "Unknown status.", Map.of("parameter", "status"));
            }
            sql.append(" AND status = ?");
            params.add(status);
        }
        if (boq != null) {
            sql.append(" AND boq_id = ?");
            params.add(boq);
        }
        sql.append(" ORDER BY created_at DESC, id");
        var result = new ArrayList<OfferRequest>();
        for (Request request : database.query(sql.toString(), store::mapRequest, params.toArray())) {
            result.add(view(request, access.offers(request.boq(), actor), actor, false));
        }
        return result;
    }

    public OfferRequest get(UUID id, UUID actor) {
        var request = store.request(id);
        var scope = access.offers(request.boq(), actor);
        return view(request, scope, actor, true);
    }

    public List<OfferRequestLine> lines(UUID id, UUID actor, Integer update) {
        var request = store.request(id);
        access.offers(request.boq(), actor);
        int which = update == null ? request.update() : update;
        if (which < 0 || which > request.update()) throw PricingAccess.invalid("invalid_parameter", "No such update.", Map.of("parameter", "update"));
        return store.lines(id, which).stream().map(Frozen::view).toList();
    }

    public List<OfferInvitation> invitations(UUID id, UUID actor) {
        var request = store.request(id);
        access.offers(request.boq(), actor);
        var lines = store.lines(id, request.update());
        var result = new ArrayList<OfferInvitation>();
        for (Invitation invitation : store.invitations(id)) {
            var offer = store.offer(invitation.id(), request.update());
            String total = null;
            OffsetDateTime submitted = null;
            if (offer != null && "submitted".equals(offer.status())) {
                total = EstimateMath.text(OfferMath.total(lines, OfferStore.rates(store.offerLines(offer.id()), true)));
                submitted = offer.submittedAt();
            }
            result.add(new OfferInvitation(invitation.id(), invitation.link(), invitation.company(), invitation.status(),
                    invitation.declineReason(), submitted, total, invitation.lastActivity(), "active".equals(invitation.linkStatus())));
        }
        return result;
    }

    OfferRequest view(Request request, BoqAccess.Scope scope, UUID actor, boolean checkChanged) {
        var counts = database.queryForObject("""
                SELECT (SELECT count(*) FROM pricing.offer_request_lines WHERE request_id = ? AND update_no = ?),
                       count(*) FILTER (WHERE i.revoked_at IS NULL),
                       count(*) FILTER (WHERE i.revoked_at IS NULL AND i.status = 'submitted'),
                       count(*) FILTER (WHERE i.revoked_at IS NULL AND i.status = 'declined')
                FROM pricing.offer_invitations i WHERE i.request_id = ?
                """, (row, n) -> new Counts(row.getInt(1), row.getInt(2), row.getInt(3), row.getInt(4)), request.id(), request.update(), request.id());
        Boolean changed = null;
        if (checkChanged && "open".equals(request.status())) changed = changed(request, scope, actor);
        UserRef creator = request.createdBy() == null ? null : database.query("SELECT id, name FROM public.users WHERE id = ?",
                (row, n) -> new UserRef(row.getObject(1, UUID.class), row.getString(2), null), request.createdBy()).stream().findFirst().orElse(null);
        return new OfferRequest(request.id(), request.project(), request.boq(), request.revision(), request.run(), changed, request.name(),
                request.message(), request.deadline(), request.timezone(), request.currency(), request.textSystem(), request.allowPartial(),
                request.deviation(), request.selection(), request.update(), request.status(), counts, creator, request.createdAt(),
                new Permissions(!"cancelled".equals(request.status())));
    }

    /** "The BoQ changed since this was sent" (F11 §2): the BoQ's current run gives other lines for the same selection. */
    private boolean changed(Request request, BoqAccess.Scope scope, UUID actor) {
        UUID run = scope.revision().run();
        if (run == null || run.equals(request.run())) return false;
        try {
            var now = select(run, actor, request.textSystem(), request.selection()).lines();
            var diff = OfferMath.diff(store.lines(request.id(), request.update()), now);
            return !diff.added().isEmpty() || !diff.removed().isEmpty() || !diff.changed().isEmpty();
        } catch (ApiException empty) {
            return true;
        }
    }

    // ───────────────────────────── change ─────────────────────────────

    @Transactional
    public OfferRequest update(UUID id, UUID actor, OfferRequestPatch patch) {
        var request = store.lockRequest(id);
        var scope = manageable(request, actor);
        if (patch.name() != null) database.update("UPDATE pricing.offer_requests SET name = ?, updated_at = now() WHERE id = ?",
                Vendors.required(patch.name(), 200, "name"), id);
        if (patch.message() != null) database.update("UPDATE pricing.offer_requests SET message = ?, updated_at = now() WHERE id = ?",
                Vendors.optional(patch.message(), 10_000, "message"), id);
        if (patch.deviationThresholdPct() != null) {
            if (patch.deviationThresholdPct().signum() < 0 || patch.deviationThresholdPct().compareTo(BigDecimal.valueOf(1000)) > 0) {
                throw PricingAccess.invalid("invalid_body", "The deviation threshold is 0 to 1000 %.", Map.of("field", "deviationThresholdPct"));
            }
            database.update("UPDATE pricing.offer_requests SET deviation_pct = ?, updated_at = now() WHERE id = ?", patch.deviationThresholdPct(), id);
        }
        record(request, actor, "pricing.offer_request_changed", Map.of());
        return view(store.request(id), scope, actor, false);
    }

    /**
     * "Send update" (F11 §2, BR-43): the same selection read from the BoQ's current run, frozen as update n+1 with each line
     * marked added or changed; every offer of update n is superseded and its vendor gets a draft with the rates carried over
     * by line key and unit, to submit again. `dryRun` answers the changes only.
     */
    @Transactional
    public UpdateResult sendUpdate(UUID id, UUID actor, UpdateInput input) {
        var request = store.lockRequest(id);
        var scope = manageable(request, actor);
        if (!"open".equals(request.status())) {
            throw new ApiException(HttpStatus.CONFLICT, "request_not_open", "Reopen the request (extend its deadline) to send an update.", Map.of());
        }
        UUID run = scope.revision().run();
        if (run == null) throw new ApiException(HttpStatus.CONFLICT, "no_run", "Generate the BoQ before sending an update.", Map.of());
        var before = store.lines(id, request.update());
        var after = OfferMath.marked(before, select(run, actor, request.textSystem(), request.selection()).lines());
        LineChanges changes = OfferMath.diff(before, after);
        boolean dry = input != null && Boolean.TRUE.equals(input.dryRun());
        if (dry) return new UpdateResult(request.update(), changes);
        if (changes.added().isEmpty() && changes.removed().isEmpty() && changes.changed().isEmpty()) {
            throw new ApiException(HttpStatus.CONFLICT, "nothing_changed", "The lines are the same as those sent.", Map.of());
        }
        int next = request.update() + 1;
        store.freeze(id, next, after);
        database.update("""
                UPDATE pricing.offer_requests SET current_update = ?, run_id = ?, revision_id = ?, updated_at = now() WHERE id = ?
                """, next, run, scope.revision().id(), id);
        var summary = Map.<String, Object>of("update", next, "added", changes.added().size(), "removed", changes.removed().size(),
                "changed", changes.changed().size());
        for (Invitation invitation : store.invitations(id)) {
            var previous = store.offer(invitation.id(), request.update());
            if (previous != null) {
                var stored = store.offerLines(previous.id());
                // The vendor's latest rates: the draft, which holds the submitted ones unless changed since.
                var carried = OfferMath.carry(before, OfferStore.rates(stored, false), after);
                database.update("UPDATE pricing.offers SET status = 'superseded', updated_at = now() WHERE id = ?", previous.id());
                var draft = store.ensureOffer(invitation.id(), next);
                database.update("""
                        UPDATE pricing.offers SET notes = ?, qualifications = ?, valid_until = ?, exchange_rate = ? WHERE id = ?
                        """, previous.notes(), previous.qualifications(), previous.validUntil(), previous.exchangeRate(), draft.id());
                for (var entry : carried.entrySet()) {
                    var line = stored.get(entry.getKey());
                    store.setLine(draft.id(), entry.getKey(), entry.getValue(), line == null ? null : line.note(),
                            line == null ? null : line.item(), line != null && line.remembered(), true);
                }
            }
            if ("submitted".equals(invitation.status())) {
                database.update("UPDATE pricing.offer_invitations SET status = 'viewed' WHERE id = ?", invitation.id());
            }
            String note = input == null ? null : input.note();
            var extra = new LinkedHashMap<String, Object>(summary);
            if (note != null && !note.isBlank()) extra.put("note", Vendors.optional(note, 2000, "note"));
            tell(invitation, request, VendorMail.OFFER_UPDATED, "pricing.offer_updated", extra);
        }
        record(request, actor, "pricing.offer_request_updated", summary);
        return new UpdateResult(next, changes);
    }

    @Transactional
    public OfferRequest close(UUID id, UUID actor) {
        var request = store.lockRequest(id);
        var scope = manageable(request, actor);
        if (!"open".equals(request.status())) throw invalidStatus(request.status());
        database.update("UPDATE pricing.offer_requests SET status = 'closed', closed_at = now(), updated_at = now() WHERE id = ?", id);
        for (Invitation invitation : store.invitations(id)) tell(invitation, request, VendorMail.OFFER_CLOSED, "pricing.offer_closed", Map.of());
        record(request, actor, "pricing.offer_request_closed", Map.of());
        return view(store.request(id), scope, actor, false);
    }

    /** A new deadline; a closed request opens again for every invited vendor (BR-45). */
    @Transactional
    public OfferRequest extend(UUID id, UUID actor, Deadline input) {
        var request = store.lockRequest(id);
        var scope = manageable(request, actor);
        if ("cancelled".equals(request.status())) throw invalidStatus(request.status());
        if (input == null || input.deadline() == null || !input.deadline().isAfter(OffsetDateTime.now(java.time.ZoneOffset.UTC))) {
            throw PricingAccess.invalid("invalid_body", "Choose a deadline in the future.", Map.of("field", "deadline"));
        }
        database.update("""
                UPDATE pricing.offer_requests SET deadline = ?, timezone = coalesce(?, timezone), status = 'open', closed_at = NULL,
                    updated_at = now() WHERE id = ?
                """, input.deadline(), input.timezone() == null ? null : Vendors.optional(input.timezone(), 64, "timezone"), id);
        record(request, actor, "pricing.offer_request_extended", Map.of());
        return view(store.request(id), scope, actor, false);
    }

    @Transactional
    public OfferRequest cancel(UUID id, UUID actor) {
        var request = store.lockRequest(id);
        var scope = manageable(request, actor);
        if ("cancelled".equals(request.status())) return view(request, scope, actor, false);
        database.update("UPDATE pricing.offer_requests SET status = 'cancelled', closed_at = now(), updated_at = now() WHERE id = ?", id);
        if ("open".equals(request.status())) {
            for (Invitation invitation : store.invitations(id)) tell(invitation, request, VendorMail.OFFER_CLOSED, "pricing.offer_closed", Map.of());
        }
        record(request, actor, "pricing.offer_request_cancelled", Map.of());
        return view(store.request(id), scope, actor, false);
    }

    @Transactional
    public List<OfferInvitation> addInvitations(UUID id, UUID actor, List<VendorChoice> choices) {
        var request = store.lockRequest(id);
        manageable(request, actor);
        if (!"open".equals(request.status())) throw invalidStatus(request.status());
        if (choices == null || choices.isEmpty()) throw PricingAccess.invalid("invalid_body", "Choose a vendor.", Map.of("field", "vendors"));
        if (store.invitations(id).size() + choices.size() > MAX_VENDORS) {
            throw PricingAccess.invalid("invalid_body", "At most 50 vendors per request.", Map.of("field", "vendors"));
        }
        invite(request, request.org(), actor, choices);
        record(request, actor, "pricing.offer_request_changed", Map.of("vendorsAdded", choices.size()));
        return invitations(id, actor);
    }

    /** Take a vendor off the request: they no longer see it (their offer stays stored, unseen). */
    @Transactional
    public void revoke(UUID invitationId, UUID actor) {
        var invitation = store.invitation(invitationId);
        var request = store.lockRequest(invitation.request());
        manageable(request, actor);
        database.update("UPDATE pricing.offer_invitations SET revoked_at = now() WHERE id = ? AND revoked_at IS NULL", invitationId);
        record(request, actor, "pricing.offer_request_changed", Map.of("vendorRevoked", invitation.link().toString()));
    }

    @Transactional
    public void remind(UUID invitationId, UUID actor) {
        var invitation = store.invitation(invitationId);
        if (invitation.revokedAt() != null) throw OfferStore.missing();
        var request = store.request(invitation.request());
        manageable(request, actor);
        if (!request.takesOffers()) throw invalidStatus(request.status());
        if (List.of("submitted", "declined").contains(invitation.status())) {
            throw new ApiException(HttpStatus.CONFLICT, "already_answered", "This vendor has answered.", Map.of("status", invitation.status()));
        }
        tell(invitation, request, VendorMail.OFFER_REMINDER, "pricing.offer_reminder", Map.of());
    }

    /** Close the open requests whose deadline passed (a module task, every few minutes; the system actor). */
    void closeDue() {
        database.update("""
                UPDATE pricing.offer_requests SET status = 'closed', closed_at = now(), updated_at = now()
                WHERE status = 'open' AND deadline IS NOT NULL AND deadline <= now()
                """);
    }

    // ───────────────────────────── compare ─────────────────────────────

    /**
     * F11 §3: every vendor's submitted rates for the current update, totals and ranking, lowest and median per line, and
     * the firm's own estimate rate when the BoQ has one. An offer not submitted (a draft, withdrawn) is not shown.
     */
    public Comparison comparison(UUID id, UUID actor, boolean fillMissing) {
        var request = store.request(id);
        var scope = access.offers(request.boq(), actor);
        var lines = store.lines(id, request.update());
        var submitted = new ArrayList<Submitted>();
        for (Invitation invitation : store.invitations(id)) {
            var offer = store.offer(invitation.id(), request.update());
            if (offer == null || !"submitted".equals(offer.status())) continue;
            var stored = store.offerLines(offer.id());
            var notes = new HashMap<String, String>();
            stored.forEach((key, line) -> {
                if (line.submittedNote() != null) notes.put(key, line.submittedNote());
            });
            submitted.add(new Submitted(invitation.id(), invitation.company(), offer.id(), OfferStore.rates(stored, true), notes,
                    offer.submittedAt(), offer.submittedValidUntil(), offer.submittedQualifications(), offer.submittedNotes()));
        }
        Map<String, BigDecimal> estimate = Estimates.sameCurrency(request.currency(), scope.project().getCurrency())
                ? estimates.currentRates(scope, actor) : Map.of();
        return OfferMath.compare(id, request.update(), request.currency(), request.deviation(), lines, submitted, estimate, fillMissing);
    }

    // ───────────────────────────── helpers ─────────────────────────────

    private BoqAccess.Scope manageable(Request request, UUID actor) {
        var scope = access.offers(request.boq(), actor);
        access.requireOffersOpen(scope, actor);
        if ("cancelled".equals(request.status())) throw invalidStatus(request.status());
        return scope;
    }

    private void record(Request request, UUID actor, String action, Map<String, Object> data) {
        var node = JsonNodeFactory.instance.objectNode();
        data.forEach((key, value) -> node.put(key, String.valueOf(value)));
        audit.recordModule(new RequestContext(actor, null, request.org(), null), AuditWriter.ActorKind.USER, request.project(), action,
                "offer_request", request.id(), node);
    }

    private static ApiException invalidStatus(String status) {
        return new ApiException(HttpStatus.CONFLICT, "invalid_status", "The request is " + status + ".", Map.of("status", status));
    }

    private static String blank(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }
}
