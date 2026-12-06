package com.boqlet.api.boq;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.api.realtime.Notifications;
import com.boqlet.contract.model.*;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Boqs {
    private final JdbcTemplate database;
    private final StoredJson json;
    private final BoqAccess access;
    private final ProjectAccess projects;
    private final BoqInputs inputs;
    private final RunCatalog runs;
    private final BoqExports exports;
    private final AuditWriter audit;
    private final Notifications notifications;

    Boqs(JdbcTemplate database, StoredJson json, BoqAccess access, ProjectAccess projects, BoqInputs inputs,
         RunCatalog runs, BoqExports exports, AuditWriter audit, Notifications notifications) {
        this.database = database;
        this.json = json;
        this.access = access;
        this.projects = projects;
        this.inputs = inputs;
        this.runs = runs;
        this.exports = exports;
        this.audit = audit;
        this.notifications = notifications;
    }

    @Transactional
    public Boq create(UUID project, UUID actor, CreateBoqRequest request) {
        var scope = projects.lock(project, actor, "editBoqs");
        var defaults = inputs.defaults(scope);
        var parameters = inputs.merge(defaults, request.getInputs());
        inputs.validate(scope, actor, parameters, defaults);
        if (request.getInputs() != null && request.getInputs().getModels() != null) inputs.scopes(parameters);
        UUID boq = Ids.newId();
        UUID revision = Ids.newId();
        database.update("INSERT INTO boqs (id, project_id, name, description, current_revision_id, created_by) VALUES (?, ?, ?, ?, ?, ?)",
                boq, project, text(request.getName(), "A BoQ name is required."), request.getDescription(), revision, actor);
        insertRevision(boq, revision, 1, parameters, null, null);
        var created = access.bill(boq, actor);
        event(created, actor, "boq.created", "boq", boq, Map.of());
        return access.view(created, actor);
    }

    @Transactional
    public Boq update(UUID boq, UUID actor, UpdateBoqRequest request) {
        Boolean archived = request.getArchived();
        if (Boolean.TRUE.equals(archived)) {
            throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_body", "Archive with POST /boqs/{boqId}/archive.");
        }
        // `archived: false` restores an archived BoQ: the lead's, like archiving (F04 §6).
        boolean restore = Boolean.FALSE.equals(archived);
        var scope = access.lockBill(boq, actor, restore ? "archive" : "editBoqs");
        // The project action `archive` stays allowed on an archived project (to unarchive it); its BoQs don't (TF-012).
        if (restore) BoqAccess.writable(scope);
        if (restore && scope.bill().archived()) {
            database.update("UPDATE boqs SET archived = false, updated_at = now() WHERE id = ?", boq);
            event(scope, actor, "boq.restored", "boq", boq, Map.of("name", scope.bill().name()));
            scope = access.bill(boq, actor);
        }
        if (request.getName() == null && request.getDescription() == null) return access.view(scope, actor);
        access.checkOpen(scope, true);
        database.update("""
                UPDATE boqs SET name = coalesce(?, name), description = coalesce(?, description), updated_at = now()
                WHERE id = ?
                """, request.getName() == null ? null : text(request.getName(), "A BoQ name is required."), request.getDescription(), boq);
        event(scope, actor, "boq.updated", "boq", boq, Map.of());
        return access.view(access.bill(boq, actor), actor);
    }

    @Transactional
    public Boq archive(UUID boq, UUID actor) {
        // Archiving is the lead's (F04 §6), as the BoQ's `archive` permission says.
        var scope = access.lockBill(boq, actor, "archive");
        BoqAccess.writable(scope);
        if (!scope.bill().archived()) {
            database.update("UPDATE boqs SET archived = true, updated_at = now() WHERE id = ?", boq);
            event(scope, actor, "boq.archived", "boq", boq, Map.of());
        }
        return access.view(access.bill(boq, actor), actor);
    }

    @Transactional
    public BoqRevision updateInputs(UUID revision, UUID actor, RevisionInputsPartial patch) {
        var scope = access.lockRevision(revision, actor, "editBoqs");
        live(scope);
        var input = inputs.merge(scope.revision().inputs(), patch);
        inputs.validate(scope.project(), actor, input, scope.revision().inputs(), scope.revision().inputs().getModels().size());
        // A scope given here is checked like a model's own (TF-074); the models' stored scopes were checked already.
        if (patch != null && patch.getModels() != null) inputs.scopes(input);
        if (!input.equals(scope.revision().inputs())) {
            database.update("UPDATE boq_revisions SET inputs = CAST(? AS jsonb), updated_at = now() WHERE id = ?",
                    json.object(input).toString(), revision);
            withdrawIfReview(scope, actor, "edited");
            event(scope, actor, "revision.inputs_updated", "revision", revision, Map.of());
        }
        return revision(revision, actor);
    }

    @Transactional
    public BoqRevision issue(UUID id, UUID actor, IssueRevisionRequest request) {
        var existing = access.revision(id, actor);
        boolean approval = access.approval(existing.project(), actor);
        var scope = access.lockRevision(id, actor, approval ? "approve" : "saveVersion");
        live(scope);
        if (approval) {
            if (scope.revision().status() != RevisionStatus.APPROVED) throw conflict("not_approved", "Approve this version before saving.");
            fourEyes(scope, actor);
            if (access.approverSaves(scope, actor)) {
                // Review D-28 (DEC-61): strict four-eyes, the approver doesn't also save.
                throw new ApiException(HttpStatus.FORBIDDEN, "approver_not_saver", "Someone other than the approver saves this version.",
                        Map.of("required", "approver"));
            }
        } else {
            if (scope.revision().status() != RevisionStatus.DRAFT) throw conflict("revision_in_review", "This version is in review.");
            confirmManual(request.getNotModelledConfirmed());
        }
        save(scope, actor, request.getLabel(), request.getNote(), true);
        return revision(id, actor);
    }

    @Transactional
    public BoqRevision submit(UUID id, UUID actor, SubmitRevisionRequest request) {
        var scope = access.lockRevision(id, actor, "saveVersion");
        live(scope);
        if (!access.approval(scope.project(), actor)) throw conflict("approval_off", "Approval is disabled for this organisation.");
        if (scope.revision().status() != RevisionStatus.DRAFT) throw transition("This version is in review already.", scope.revision().status().getValue());
        confirmManual(request.getNotModelledConfirmed());
        var reviewers = new LinkedHashSet<>(request.getReviewerIds());
        if (reviewers.isEmpty() || reviewers.stream().anyMatch(Objects::isNull)) {
            throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_body", "Choose reviewers.");
        }
        // The same list the picker shows (review B-14).
        var candidates = new HashSet<UUID>();
        for (var candidate : projects.reviewerCandidates(scope.project().getId())) candidates.add(candidate.getUser().getId());
        for (UUID reviewer : reviewers) {
            if (!candidates.contains(reviewer)) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_reviewer", "Choose project leads or approvers.", Map.of("userId", reviewer));
            }
        }
        var run = ready(scope);
        String membership = "{" + reviewers.stream().map(UUID::toString).reduce((first, second) -> first + "," + second).orElse("") + "}";
        database.update("""
                UPDATE boq_revisions SET status = 'in_review', reviewers = CAST(? AS uuid[]), submitted_by = ?, submitted_at = now(),
                    approved_by = NULL, approved_at = NULL, updated_at = now() WHERE id = ?
                """, membership, actor, id);
        if (request.getMessage() != null && !request.getMessage().isBlank()) {
            addComment(id, actor, request.getMessage().strip(), null, null);
        }
        // Review D-28 (and D-25's "what changed"): the event names whom the version was sent to.
        var names = reviewers.stream().map(access::user).filter(Objects::nonNull).map(UserRef::getName).toList();
        event(scope, actor, "revision.submitted", "revision", id, Map.of("reviewers", reviewers.size(),
                "reviewerIds", List.copyOf(reviewers), "reviewerNames", String.join(", ", names)));
        // Review C-49 (G-009): the reviewers' notice carries the submitter's message and how many questions are open.
        var asked = new LinkedHashMap<String, Object>();
        asked.put("openQuestions", openQuestions(scope.project().getId(), run.run().getId()));
        if (request.getMessage() != null && !request.getMessage().isBlank()) asked.put("message", request.getMessage().strip());
        for (UUID reviewer : reviewers) if (!reviewer.equals(actor)) notify(scope, reviewer, "revision.review_requested", "reviews", "review", actor, asked);
        return revision(id, actor);
    }

    @Transactional
    public BoqRevision review(UUID id, UUID actor, String comment, boolean approve) {
        var scope = access.lockRevision(id, actor, "approve");
        live(scope);
        if (scope.revision().status() != RevisionStatus.IN_REVIEW) throw transition("This version is not in review.", scope.revision().status().getValue());
        if (access.notChosen(scope, actor)) {
            // Review D-28 (DEC-61): the org asks for the named checker; who was asked is in the details.
            throw new ApiException(HttpStatus.FORBIDDEN, "not_chosen_reviewer", "Only the reviewers this version was sent to may approve it or request changes.",
                    Map.of("required", "approver", "reviewerIds", scope.revision().reviewers()));
        }
        if (approve) {
            fourEyes(scope, actor);
            ready(scope);
            database.update("""
                    UPDATE boq_revisions SET status = 'approved', approved_by = ?, approved_at = now(), updated_at = now() WHERE id = ?
                    """, actor, id);
            addComment(id, actor, comment == null ? "" : comment.strip(), null, "approved");
        } else {
            addComment(id, actor, text(comment, "Say what should change."), null, "changes_requested");
            database.update("""
                    UPDATE boq_revisions SET status = 'draft', approved_by = NULL, approved_at = NULL, updated_at = now() WHERE id = ?
                    """, id);
        }
        String kind = approve ? "revision.approved" : "revision.changes_requested";
        boolean chosen = scope.revision().reviewers().contains(actor);
        event(scope, actor, kind, "revision", id, Map.of("chosenReviewer", chosen));
        if (scope.revision().submitter() != null && !scope.revision().submitter().equals(actor)) {
            // QA BUG-079: the submitter's notice carries what the reviewer wrote, so the email says what to change.
            notify(scope, scope.revision().submitter(), kind, "reviews", "review", actor,
                    comment == null || comment.isBlank() ? Map.of() : Map.of("comment", comment.strip()));
        }
        // Review D-28 (LEAD-009): the other chosen reviewers learn that someone handled the review.
        for (UUID reviewer : scope.revision().reviewers()) {
            if (!reviewer.equals(actor) && !reviewer.equals(scope.revision().submitter())) notify(scope, reviewer, kind, "reviews", "review", actor, Map.of());
        }
        return revision(id, actor);
    }

    @Transactional
    public BoqRevision withdraw(UUID id, UUID actor) {
        var scope = access.lockRevision(id, actor, "view");
        BoqAccess.writable(scope);
        live(scope);
        if (!BoqAccess.allowed(access.viewRevision(scope, actor).getPermissions(), "withdraw")) {
            var state = scope.revision().status();
            // A role that may not withdraw is a 403 (TF-030); a version that isn't in review is the transition's 409.
            if (state == RevisionStatus.IN_REVIEW || state == RevisionStatus.APPROVED) {
                // QA BUG-009: an approver the version was not sent to is told so, as on approve and request changes.
                if (BoqAccess.allowed(scope.project().getPermissions(), "approve") && access.notChosen(scope, actor)) {
                    throw new ApiException(HttpStatus.FORBIDDEN, "not_chosen_reviewer", "Only the reviewers this version was sent to may end its review.",
                            Map.of("required", "approver", "reviewerIds", scope.revision().reviewers()));
                }
                throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "Your role cannot withdraw this review.", Map.of("required", "estimator"));
            }
            throw transition("The review cannot be withdrawn.", state.getValue());
        }
        withdrawIfReview(scope, actor, "withdrawn");
        return revision(id, actor);
    }

    @Transactional
    public ReviewComment comment(UUID id, UUID actor, AddReviewCommentRequest request) {
        var scope = access.lockRevision(id, actor, "view");
        BoqAccess.writable(scope);
        live(scope);
        if (scope.revision().status() != RevisionStatus.IN_REVIEW) throw transition("This version is not in review.", scope.revision().status().getValue());
        if (!BoqAccess.allowed(access.viewRevision(scope, actor).getPermissions(), "comment")) {
            throw new com.boqlet.api.http.ApiException(HttpStatus.FORBIDDEN, "forbidden", "Your role cannot comment on this review.", Map.of("required", "estimator"));
        }
        UUID comment = addComment(id, actor, text(request.getText(), "The comment is empty."), request.getLineKey(), null);
        // BR-51 (TF-091): a review comment changes data. The text stays in the review; the event says where.
        var where = new java.util.LinkedHashMap<String, Object>(Map.of("commentId", comment));
        if (request.getLineKey() != null) where.put("lineKey", request.getLineKey());
        event(scope, actor, "revision.commented", "revision", id, where);
        return access.comments(id, null).stream().filter(value -> value.getId().equals(comment)).findFirst().orElseThrow();
    }

    @Transactional
    public Boq confirm(UUID id, UUID actor, ConfirmBoqRequest request) {
        var scope = access.lockBill(id, actor, "confirm");
        boolean approval = access.approval(scope.project(), actor);
        if (!approval && scope.project().getMyRole() != ProjectRole.LEAD) {
            throw new com.boqlet.api.http.ApiException(HttpStatus.FORBIDDEN, "forbidden", "Only a project lead can confirm this BoQ.", Map.of("required", "lead"));
        }
        if (scope.bill().status() == Boq.StatusEnum.CONFIRMED) throw transition("The BoQ is already confirmed.", scope.bill().status().getValue());
        live(scope);
        if (scope.revision().status() == RevisionStatus.IN_REVIEW) throw conflict("revision_in_review", "Finish or withdraw the review first.");
        var previous = scope.bill().latest() == null ? null : access.readVersion(scope.bill().latest());
        boolean changed = previous == null || !Objects.equals(previous.run(), scope.revision().run()) || !access.pending(scope).isEmpty();
        UUID saved = scope.bill().latest();
        if (changed) {
            if (approval) throw conflict("not_saved", "Approve and save this version before confirming the BoQ.");
            confirmManual(request == null ? null : request.getNotModelledConfirmed());
            save(scope, actor, request.getLabel(), request.getNote(), false);
            saved = scope.revision().id();
        }
        database.update("""
                UPDATE boqs SET status = 'confirmed', current_revision_id = ?, confirmed_by = ?, confirmed_at = now(),
                    updated_at = now() WHERE id = ?
                """, saved, actor, id);
        event(scope, actor, "boq.confirmed", "boq", id, Map.of("revisionId", saved));
        notifyMembers(scope, actor, "boq.confirmed", "versions", null, Map.of());
        return access.view(access.bill(id, actor), actor);
    }

    @Transactional
    public Boq reopen(UUID id, UUID actor, String reason) {
        var scope = access.lockBill(id, actor, "reopen");
        if (scope.bill().archived()) throw conflict("boq_archived", "The BoQ is archived.");
        if (scope.bill().status() != Boq.StatusEnum.CONFIRMED) throw transition("Only a confirmed BoQ can be reopened.", scope.bill().status().getValue());
        String why = text(reason, "Say why the BoQ is reopened.");
        UUID working = database.query("""
                SELECT id FROM boq_revisions WHERE boq_id = ? AND status <> 'issued'
                """, (row, index) -> row.getObject("id", UUID.class), id).stream().findFirst().orElse(null);
        if (working == null) {
            working = Ids.newId();
            insertRevision(id, working, scope.revision().number() + 1, scope.revision().inputs(), scope.revision().run(), scope.revision().id());
        }
        database.update("""
                UPDATE boqs SET status = 'working', current_revision_id = ?, confirmed_by = NULL, confirmed_at = NULL,
                    updated_at = now() WHERE id = ?
                """, working, id);
        event(scope, actor, "boq.reopened", "boq", id, Map.of("reason", why));
        notifyMembers(scope, actor, "boq.reopened", "versions", null, Map.of("reason", why));
        return access.view(access.bill(id, actor), actor);
    }

    void withdrawIfReview(BoqAccess.Scope scope, UUID actor, String reason) {
        int update = database.update("""
                UPDATE boq_revisions SET status = 'draft', approved_by = NULL, approved_at = NULL,
                    submitted_by = NULL, submitted_at = NULL, reviewers = '{}', updated_at = now()
                WHERE id = ? AND status IN ('in_review', 'approved')
                """, scope.revision().id());
        if (update > 0) {
            event(scope, actor, "revision.review_withdrawn", "revision", scope.revision().id(), Map.of("reason", reason));
            for (UUID reviewer : scope.revision().reviewers()) {
                if (!actor.equals(reviewer)) notify(scope, reviewer, "revision.review_withdrawn", null, "review", actor, Map.of());
            }
        }
    }

    /** The reviewer picker's choices (review B-14): anyone who can see the version may ask. */
    public List<ProjectMember> reviewerCandidates(UUID id, UUID actor) {
        var scope = access.revision(id, actor);
        return projects.reviewerCandidates(scope.project().getId());
    }

    private BoqRevision revision(UUID id, UUID actor) {
        return access.viewRevision(access.revision(id, actor), actor);
    }

    private RunCatalog.Entry ready(BoqAccess.Scope scope) {
        var revision = scope.revision();
        if (revision.run() == null) throw notReady("no_run", "Generate the BoQ before saving.", List.of());
        var run = runs.require(revision.run());
        if (run.resultKey() == null || Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM runs WHERE revision_id = ? AND status IN ('queued','running'))
                """, Boolean.class, revision.id()))) {
            throw notReady("run_not_finished", "Wait for the run to finish.", List.of());
        }
        var pending = access.pending(scope);
        if (!pending.isEmpty()) throw notReady("pending", "Generate again with the current inputs and adjustments.", pending);
        return run;
    }

    private void save(BoqAccess.Scope scope, UUID actor, String proposed, String note, boolean openNext) {
        var rev = scope.revision();
        var run = ready(scope);
        String label = proposed == null || proposed.isBlank() ? label(rev.number()) : proposed.strip();
        UUID id = scope.bill().id();
        if (labelTaken(id, rev.id(), label)) {
            throw new ApiException(HttpStatus.CONFLICT, "label_taken", "That version label is already used.", Map.of("label", label));
        }
        OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC);
        UUID export = exports.schedule(scope, run, actor, null, true, label, note, at).export();
        var frozen = json.object(Map.of("runId", run.run().getId(), "exportIds", List.of(export),
                "adjustments", Map.of("overrides", inputs.overrides(id, true), "manualItems", inputs.manualItems(id, true))));
        database.update("""
                UPDATE boq_revisions SET status = 'issued', label = ?, label_case_duplicate = false, issued_by = ?, issued_at = ?, issue_note = ?,
                    open_questions_at_save = ?, frozen = CAST(? AS jsonb), updated_at = now() WHERE id = ?
                """, label, actor, at, note, Optional.ofNullable(run.run().getStats().getBlockingQuestions()).orElse(0), frozen.toString(), rev.id());
        UUID current = rev.id();
        if (openNext) {
            current = Ids.newId();
            insertRevision(id, current, rev.number() + 1, rev.inputs(), run.run().getId(), rev.id());
        }
        database.update("UPDATE boqs SET latest_issued_revision_id = ?, current_revision_id = ?, updated_at = now() WHERE id = ?",
                rev.id(), current, id);
        event(scope, actor, "version.saved", "revision", rev.id(),
                Map.of("label", label, "runId", run.run().getId(), "boqId", scope.bill().id(), "revisionId", rev.id()));
        notifyMembers(scope, actor, "version.saved", null, "versions", Map.of());
    }

    /**
     * BR-26: whether another version of the BoQ (than `except`) has this label. Letter case doesn't make a label new
     * ("c" beside "C" reads as one version on paper and in Excel, QA BUG-077); `boq_revision_label_once` (V63) backs it.
     */
    boolean labelTaken(UUID boq, UUID except, String label) {
        return Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM boq_revisions WHERE boq_id = ? AND id IS DISTINCT FROM CAST(? AS uuid) AND lower(label) = lower(?))
                """, Boolean.class, boq, except, label));
    }

    private void insertRevision(UUID boq, UUID id, int number, RevisionInputs input, UUID run, UUID parent) {
        while (labelTaken(boq, null, label(number))) number++;
        database.update("""
                INSERT INTO boq_revisions (id, boq_id, number, label, inputs, current_run_id, based_on_revision_id)
                VALUES (?, ?, ?, ?, CAST(? AS jsonb), ?, ?)
                """, id, boq, number, label(number), json.object(input).toString(), run, parent);
    }

    private UUID addComment(UUID revision, UUID actor, String text, String line, String outcome) {
        UUID id = Ids.newId();
        database.update("INSERT INTO review_comments (id, revision_id, author_id, text, line_key, outcome) VALUES (?, ?, ?, ?, ?, ?)",
                id, revision, actor, text, line, outcome);
        return id;
    }

    private void live(BoqAccess.Scope scope) {
        access.checkOpen(scope, true);
        if (!scope.revision().id().equals(scope.bill().current())) throw conflict("revision_locked", "This version is read-only.");
    }

    private void fourEyes(BoqAccess.Scope scope, UUID actor) {
        if (access.fourEyes(scope, actor)) {
            // permissions.md "Errors": every 403 says which role would do (TF-013); here a different approver.
            throw new com.boqlet.api.http.ApiException(HttpStatus.FORBIDDEN, "four_eyes", "A different reviewer must approve or save this version.", Map.of("required", "approver"));
        }
    }

    private void event(BoqAccess.Scope scope, UUID actor, String action, String type, UUID entity, Map<String, ?> details) {
        audit.record(new RequestContext(actor, null, scope.project().getOrgId(), null), AuditWriter.ActorKind.USER,
                scope.project().getId(), action, type, entity, json.object(details));
    }

    /** The run's questions without a current decision: the BoQ's "open questions" (as the project card counts them, C-50). */
    private int openQuestions(UUID project, UUID run) {
        Integer open = database.queryForObject("""
                SELECT count(*) FROM run_questions q WHERE q.run_id = ?
                    AND NOT EXISTS(SELECT 1 FROM decisions d WHERE d.project_id = ? AND d.question_id = q.question_id AND d.superseded_at IS NULL)
                """, Integer.class, run, project);
        return open == null ? 0 : open;
    }

    private void notifyMembers(BoqAccess.Scope scope, UUID actor, String kind, String category, String tab, Map<String, String> extra) {
        for (UUID member : notifications.projectAudience(scope.project().getOrgId(), scope.project().getId(), actor)) {
            notify(scope, member, kind, category, tab, actor, extra);
        }
    }

    /**
     * Every notification says who did it (`by`), and a reopen why (`reason`): the app's texts need them (TF-097);
     * and in which project, for the bell, the notifications page and the email's subject (review C-49, G-009).
     */
    private void notify(BoqAccess.Scope scope, UUID recipient, String kind, String category, String tab, UUID actor,
                        Map<String, ?> extra) {
        UUID org = scope.project().getOrgId();
        UUID project = scope.project().getId();
        UUID boq = scope.bill().id();
        String url = notifications.projectUrl(org, project) + "/boqs/" + boq + (tab == null ? "" : "?tab=" + tab);
        var params = new java.util.LinkedHashMap<String, Object>(Map.of("boq", scope.bill().name(),
                "revision", scope.revision().label(), "label", scope.revision().label()));
        var by = access.user(actor);
        if (by != null) params.put("by", by.getName());
        if (scope.project().getName() != null) params.put("project", scope.project().getName());
        params.putAll(extra);
        notifications.send(recipient, org, project, kind, category, params,
                url, kind.startsWith("revision.") ? "revision" : "boq",
                kind.startsWith("revision.") ? scope.revision().id() : boq);
    }

    /** state-machines.md: a refused transition names the current state (TF-030). */
    static ApiException transition(String message, String state) {
        return new ApiException(HttpStatus.CONFLICT, "invalid_transition", message, Map.of("state", state));
    }

    private static ApiException conflict(String code, String message) {
        return BoqAccess.failure(HttpStatus.CONFLICT, code, message);
    }

    private static ApiException notReady(String reason, String message, List<String> pending) {
        return new ApiException(HttpStatus.CONFLICT, "not_ready", message,
                pending.isEmpty() ? Map.of("reason", reason) : Map.of("reason", reason, "pendingChanges", pending));
    }

    private static void confirmManual(Boolean value) {
        if (!Boolean.TRUE.equals(value)) throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_body",
                "Confirm that the work outside the models has been included.", Map.of("field", "notModelledConfirmed"));
    }

    private static String text(String input, String message) {
        if (input == null || input.isBlank()) throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_body", message);
        return input.strip();
    }

    static String label(int number) {
        var label = new StringBuilder();
        for (int remaining = number; remaining > 0; remaining = (remaining - 1) / 26) {
            label.append((char) ('A' + (remaining - 1) % 26));
        }
        return label.reverse().toString();
    }
}
