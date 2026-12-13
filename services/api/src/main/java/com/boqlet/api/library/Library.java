package com.boqlet.api.library;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.api.worker.WorkerClient;
import com.boqlet.contract.model.*;
import java.text.Normalizer;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

import static com.boqlet.contract.model.OrgRole.*;

@Service
public class Library {
    private static final Map<PresetKind, String> CHECKS = Map.of(PresetKind.RULE_SET, "rules",
            PresetKind.DICTIONARY, "dictionaries", PresetKind.CLASSIFICATION, "classifications",
            PresetKind.RESOLUTION, "resolution", PresetKind.FEDERATION, "federation");
    private final JdbcTemplate database;
    private final StoredJson json;
    private final PresetCatalog catalog;
    private final OrgAccess orgs;
    private final ProjectAccess projects;
    private final EntitlementService limits;
    private final WorkerClient worker;
    private final AuditWriter audit;
    private final com.boqlet.api.realtime.Notifications notifications;
    private final PresetPolicy policy;

    Library(JdbcTemplate database, StoredJson json, PresetCatalog catalog, OrgAccess orgs, ProjectAccess projects,
            EntitlementService limits, WorkerClient worker, AuditWriter audit, com.boqlet.api.realtime.Notifications notifications,
            PresetPolicy policy) {
        this.policy = policy;
        this.database = database;
        this.json = json;
        this.catalog = catalog;
        this.orgs = orgs;
        this.projects = projects;
        this.limits = limits;
        this.worker = worker;
        this.audit = audit;
        this.notifications = notifications;
    }

    /** The org setting "Library changes need approval" (review D-27). */
    public boolean approvalOn(UUID org) {
        return Boolean.TRUE.equals(database.queryForObject(
                "SELECT coalesce((settings->>'libraryApproval')::boolean, false) FROM orgs WHERE id = ?", Boolean.class, org));
    }

    /** A company preset's change needs a second person while the org asks for approval (review D-27). */
    private boolean needsApproval(PresetCatalog.Head head) {
        return head.layer() == PresetLayer.ORG && approvalOn(head.org());
    }

    List<Preset> list(UUID org, UUID actor, PresetKind kind, PresetLayer layer, UUID project, boolean includeArchived) {
        var role = orgs.require(org, actor).role();
        var projectDetails = project == null ? null : projects.require(project, actor);
        if (projectDetails != null && !org.equals(projectDetails.getOrgId())) throw PresetCatalog.missing();
        // Review D-29: the pickers leave out what the org's preset policy doesn't let a new choice take.
        var rules = policy.of(org);
        return catalog.visibleHeads(org, project).stream().filter(head ->
                (kind == null || head.kind() == kind) && (layer == null || head.layer() == layer)
                        && (includeArchived || !head.archived())).map(head -> {
                    var view = view(head, switch (head.layer()) {
                        case SYSTEM -> false;
                        case ORG -> canEdit(role);
                        case PROJECT -> Boolean.TRUE.equals(projectDetails.getPermissions().get("editPresets"));
                    }, actor);
                    if (!PresetPolicy.allows(rules, head)) view.setAllowed(false);
                    return view;
                }).toList();
    }

    Preset get(UUID id, UUID actor) {
        var access = access(id, actor);
        return view(access.head(), access.edit(), actor);
    }

    PresetCatalog.Head visible(UUID id, UUID actor) {
        return access(id, actor).head();
    }

    List<PresetUsage> usage(UUID preset, UUID actor) {
        visible(preset, actor);
        return database.query("""
                SELECT pr.id AS project_id, pr.name AS project_name, b.id AS boq_id, b.name AS boq_name,
                    r.id AS revision_id, r.label, r.status, v.number,
                    (m.role IN ('owner','admin') OR pm.role IS NOT NULL OR (pr.sample AND m.role = 'library_editor')) AS member
                FROM boq_revisions r JOIN boqs b ON b.id = r.boq_id JOIN projects pr ON pr.id = b.project_id
                JOIN orgs o ON o.id = pr.org_id AND o.status <> 'deleting'
                JOIN memberships m ON m.org_id = pr.org_id AND m.user_id = ?
                LEFT JOIN project_members pm ON pm.project_id = pr.id AND pm.user_id = m.user_id
                JOIN preset_versions v ON v.preset_id = ? AND v.number IS NOT NULL AND (
                    v.id::text IN (r.inputs->>'ruleSetVersionId', r.inputs->>'federationVersionId', r.inputs->>'resolutionVersionId')
                    OR r.inputs->'classificationVersionIds' @> jsonb_build_array(v.id::text)
                    OR r.inputs->'dictionaryVersionIds' @> jsonb_build_array(v.id::text))
                WHERE m.role IN ('owner','admin','library_editor') OR pm.role IS NOT NULL
                ORDER BY lower(pr.name), lower(b.name), r.number
                """, (row, index) -> new PresetUsage(row.getObject("project_id", UUID.class), row.getString("project_name"),
                    row.getObject("boq_id", UUID.class), row.getString("boq_name"), row.getObject("revision_id", UUID.class),
                    row.getString("label"), RevisionStatus.fromValue(row.getString("status")), row.getInt("number"))
                    .member(row.getBoolean("member")), actor, preset);
    }

    PresetCatalog.Head requireEditor(UUID id, UUID actor) {
        var access = access(id, actor);
        if (!access.edit()) throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "You cannot edit this preset.",
                Map.of("required", access.head().layer() == PresetLayer.PROJECT ? "estimator" : "library_editor"));
        return access.head();
    }

    List<TermInfo> terms(UUID org, UUID actor, UUID project, String query, String category) {
        orgs.require(org, actor);
        if (project != null && !org.equals(projects.require(project, actor).getOrgId())) throw PresetCatalog.missing();
        return termsFor(catalog.visibleHeads(org, project), query, category);
    }

    /** The project's visible terms of one category (reviews D-06b/D-07: the list the name suggester picks from). */
    public List<TermInfo> termsOf(UUID org, UUID project, String category) {
        return termsFor(catalog.visibleHeads(org, project), null, category);
    }

    /** Each visible term's label by id, for text written outside the app (the decisions CSV, review C-18). */
    public Map<String, String> termLabels(UUID org, UUID project) {
        var out = new HashMap<String, String>();
        termsFor(catalog.visibleHeads(org, project), null, null).forEach(term -> out.put(term.getId(), term.getLabel()));
        return out;
    }

    List<TermInfo> termsFor(List<PresetCatalog.Head> heads, String query, String category) {
        var terms = new TreeMap<String, TermInfo>();
        heads.stream().filter(head -> head.kind() == PresetKind.DICTIONARY && !head.archived() && head.published() != null)
                .sorted(Comparator.comparingInt(head -> switch (head.layer()) { case SYSTEM -> 0; case ORG -> 1; case PROJECT -> 2; }))
                .forEach(head -> {
                    for (JsonNode term : catalog.version(head.published()).doc().path("terms")) {
                        String id = Lenient.text(term.path("id"));
                        var info = new TermInfo(id, Lenient.text(term.path("label")), Lenient.text(term.path("category")))
                                .layer(head.layer()).parent(Lenient.text(term.path("broader"), null));
                        // translations and aliases for the term search (review C-16)
                        term.path("labels").properties().forEach(label -> {
                            if (label.getValue().isString()) info.putLabelsItem(label.getKey(), Lenient.text(label.getValue()));
                        });
                        for (JsonNode alias : term.path("aliases")) if (alias.isString()) info.addAliasesItem(Lenient.text(alias));
                        terms.put(id, info);
                    }
                });
        String text = query == null ? "" : query.strip().toLowerCase(Locale.ROOT);
        return terms.values().stream().filter(term -> (category == null || category.equals(term.getCategory()))
                && searchText(term).contains(text)).toList();
    }

    /** What `q` matches: the id, the label, its translations and the aliases (review C-16). */
    private static String searchText(TermInfo term) {
        var text = new StringBuilder(term.getId()).append(' ').append(term.getLabel());
        if (term.getLabels() != null) term.getLabels().values().forEach(label -> text.append(' ').append(label));
        if (term.getAliases() != null) term.getAliases().forEach(alias -> text.append(' ').append(alias));
        return text.toString().toLowerCase(Locale.ROOT);
    }

    List<PresetVersionInfo> versions(UUID id, UUID actor) {
        access(id, actor);
        return catalog.versions(id).stream().map(PresetCatalog.Version::info).toList();
    }

    PresetVersion version(UUID id, UUID actor) {
        var version = catalog.version(id);
        var head = access(version.preset(), actor).head();
        Object flattened = head.kind() == PresetKind.RULE_SET
                ? check(head.kind(), version.doc(), version.parent()).getFlattened().orElse(null) : null;
        return version.response(flattened);
    }

    @Transactional
    public Preset create(UUID org, UUID actor, PresetCreate request) {
        UUID project = request.getProjectId();
        if (project != null) {
            if (!org.equals(projects.lock(project, actor, "editPresets").getOrgId())) throw PresetCatalog.missing();
        } else {
            orgs.lock(org, actor, OWNER, ADMIN, LIBRARY_EDITOR);
            long count = database.queryForObject("""
                    SELECT count(*) FROM presets WHERE org_id = ? AND kind = ? AND layer = 'org' AND NOT archived
                    """, Long.class, org, request.getKind().getValue());
            limits.checkCapacity(org, actor, "libraryOrgPresets", count);
        }
        String name = label(request.getName());
        String candidate = request.getSlug() == null || request.getSlug().isBlank() ? name : request.getSlug();
        String slug = uniqueSlug(org, request.getKind(), candidate);
        PresetKind kind = request.getKind();
        var mode = request.getStart().getMode();
        PresetCatalog.Version source = null;
        PresetCatalog.Head sourceHead = null;
        if (mode != PresetCreateStart.ModeEnum.EMPTY) {
            if (request.getStart().getFromVersionId() == null) throw invalid("A source version is required.");
            source = catalog.version(request.getStart().getFromVersionId());
            sourceHead = visible(source.preset(), actor);
            if (sourceHead.kind() != kind || sourceHead.unavailable() != null) throw invalid("Choose a source of the same preset kind.");
        }
        UUID parent = null;
        ObjectNode doc;
        if (mode == PresetCreateStart.ModeEnum.PATCH) {
            if (kind != PresetKind.RULE_SET || source.draft() || !canUseParent(sourceHead, org, project)) {
                throw invalid("Choose a published rule set within reach of the new preset.");
            }
            parent = source.id();
            doc = json.object(Map.of("schemaVersion", "1.0", "id", slug, "name", name, "version", "0.1.0",
                    "extends", Lenient.text(source.doc().path("id")), "meta", Map.of(), "params", Map.of()));
        } else if (source != null) {
            doc = source.doc().deepCopy();
            parent = source.parent();
            if (parent != null && !canUseParent(catalog.head(catalog.version(parent).preset()), org, project)) {
                var flat = check(kind, doc, parent).getFlattened().orElse(null);
                if (flat == null) throw invalid("The source rule set must be valid to copy it across scopes.");
                doc = json.object(flat);
                parent = null;
            }
            rename(kind, doc, slug, name);
        } else {
            doc = blank(kind, slug, name, project == null ? "company" : "project");
        }
        UUID id = Ids.newId();
        UUID draft = Ids.newId();
        var checked = check(kind, doc, parent);
        database.update("""
                INSERT INTO presets (id, org_id, project_id, layer, kind, slug, name, description, based_on, draft_version_id, updated_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, id, org, project, project == null ? "org" : "project", kind.getValue(), slug, name,
                request.getDescription(), request.getBasedOn(), draft, actor);
        insertDraft(draft, id, doc, parent, null, stored(checked), actor);
        event(catalog.head(id), actor, "preset.created");
        return view(catalog.head(id), true, actor);
    }

    CheckResponse check(PresetKind kind, ObjectNode doc, UUID parent) {
        var folder = CHECKS.get(kind);
        if (folder == null) return new CheckResponse(true, List.of());
        var resolved = kind == PresetKind.RULE_SET ? catalog.rules(doc, parent) : new PresetCatalog.Rules(doc, List.of());
        return worker.rpc("check", Map.of("kind", folder, "doc", resolved.doc(), "library", resolved.library()), CheckResponse.class);
    }

    CheckResponse check(CheckPresetRequest request, UUID actor) {
        UUID parent = request.getParentVersionIds() == null || request.getParentVersionIds().isEmpty()
                ? null : request.getParentVersionIds().getFirst();
        if (parent != null) {
            var parentHead = visible(catalog.version(parent).preset(), actor);
            if (parentHead.kind() != PresetKind.RULE_SET || request.getKind() != PresetKind.RULE_SET) {
                throw invalid("Only rule sets have a parent version.");
            }
        }
        return check(request.getKind(), document(request.getDoc().orElse(null)), parent);
    }

    /** "Reads as" and samples for item texts, filled by the engine (review B-13); nothing is read or saved. */
    ItemTextSamples sampleItemTexts(SampleItemTextsRequest request) {
        return worker.rpc("item-text-sample", Map.of("items", request.getItems()), ItemTextSamples.class);
    }

    /** A rule set's slot renamed by the engine, which parses the expressions (review B-13); nothing is saved. */
    ParamRename renameParam(RenamePresetParamRequest request, UUID actor) {
        var doc = document(request.getDoc().orElse(null));
        // The rule sets the document extends (QA BUG-128): their slots are its slots too.
        UUID parent = request.getParentVersionIds() == null || request.getParentVersionIds().isEmpty()
                ? null : request.getParentVersionIds().getFirst();
        if (parent != null && visible(catalog.version(parent).preset(), actor).kind() != PresetKind.RULE_SET) {
            throw invalid("Only rule sets have a parent version.");
        }
        var resolved = catalog.rules(doc, parent);
        // Two keys of `params` would become one: a slot lost, its uses reading the other slot (QA BUG-071).
        boolean renamed = !request.getTo().equals(request.getFrom());
        if (renamed && (doc.path("params").has(request.getTo())
                || resolved.library().stream().anyMatch(inherited -> inherited.path("params").has(request.getTo())))) {
            throw new ApiException(HttpStatus.CONFLICT, "id_taken",
                    "The slot name '" + request.getTo() + "' is already used.", Map.of());
        }
        // The document goes as it came (its own `extends`); the chain is only read for the names it holds.
        return worker.rpc("rename-param", Map.of("doc", doc,
                "from", request.getFrom(), "to", request.getTo()), ParamRename.class);
    }

    @Transactional
    public PresetVersion save(UUID id, UUID actor, SaveDraftRequest request, String ifMatch) {
        var head = editable(id, actor);
        var prior = head.draft() == null ? null : catalog.version(head.draft());
        if (prior != null && prior.submitted()) throw submittedDraft();
        if (ifMatch != null && (prior == null || !prior.tag().equals(ifMatch))) {
            throw new ApiException(HttpStatus.CONFLICT, "draft_conflict", "The draft changed after it was opened.",
                    prior == null ? Map.of() : Map.of("etag", prior.tag(), "updatedAt", prior.updated()));
        }
        var doc = document(request.getDoc().orElse(null));
        UUID parent = prior == null ? (head.published() == null ? null : catalog.version(head.published()).parent()) : prior.parent();
        if (parent != null) {
            var newest = catalog.head(catalog.version(parent).preset()).published();
            if (newest != null) parent = newest;
        }
        List<Object> problems = stored(check(head.kind(), doc, parent));
        UUID draft = prior == null ? Ids.newId() : prior.id();
        if (prior == null) {
            insertDraft(draft, head.id(), doc, parent, head.published(), problems, actor);
        } else {
            database.update("""
                    UPDATE preset_versions SET doc = CAST(? AS jsonb), extends_version_id = ?, problems = CAST(? AS jsonb),
                        etag = etag + 1, updated_by = ?, updated_at = now() WHERE id = ?
                    """, doc.toString(), parent, encodeProblems(problems), actor, draft);
        }
        database.update("UPDATE presets SET draft_version_id = ?, updated_by = ?, updated_at = now() WHERE id = ?", draft, actor, id);
        return catalog.version(draft).response(null);
    }

    @Transactional
    public PresetVersion publish(UUID id, UUID actor, String changeNote) {
        var head = editable(id, actor);
        if (needsApproval(head)) throw new ApiException(HttpStatus.CONFLICT, "library_approval_required",
                "Library changes need approval: submit the draft for approval.", Map.of());
        return release(head, actor, changeNote);
    }

    /**
     * Review D-27: with "Library changes need approval" on, a company preset's draft is submitted with its change note;
     * another owner, admin or library editor approves it (which publishes it) or sends it back.
     */
    @Transactional
    public PresetVersion submit(UUID id, UUID actor, String changeNote) {
        var head = editable(id, actor);
        if (!needsApproval(head)) throw new ApiException(HttpStatus.CONFLICT, "library_approval_off",
                "This preset needs no approval: publish the draft.", Map.of());
        if (changeNote == null || changeNote.isBlank()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "change_note_required", "Say what changed in this version.", Map.of());
        }
        var draft = draft(head);
        if (draft.submitted()) throw submittedDraft();
        var checked = check(head.kind(), draft.doc(), draft.parent());
        if (!checked.getOk()) throw new ApiException(HttpStatus.CONFLICT, "draft_has_problems",
                "Fix the draft before submitting it.", Map.of("problems", checked.getProblems()));
        database.update("UPDATE preset_versions SET submitted_by = ?, submitted_at = now(), change_note = ? WHERE id = ?",
                actor, changeNote.strip(), draft.id());
        event(head, actor, "preset.submitted", Map.of("note", changeNote.strip()));
        var by = name(actor);
        for (UUID person : reviewers(head.org(), actor)) {
            notifications.send(person, head.org(), null, "preset.submitted", null, Map.of("by", by, "preset", head.name()),
                    presetUrl(head), "preset", head.id());
        }
        return catalog.version(draft.id()).response(null);
    }

    @Transactional
    public PresetVersion approve(UUID id, UUID actor) {
        var head = editable(id, actor);
        var draft = draft(head);
        if (!draft.submitted()) throw notSubmitted();
        if (actor.equals(draft.submitterId())) throw new ApiException(HttpStatus.FORBIDDEN, "four_eyes",
                "Someone other than the person who submitted it approves it.", Map.of("required", "library_editor"));
        var published = release(head, actor, draft.note());
        event(head, actor, "preset.approved", Map.of("version", published.getNumber(), "submittedBy", draft.submitter() == null ? "" : draft.submitter().getName()));
        if (draft.submitterId() != null) notifications.send(draft.submitterId(), head.org(), null, "preset.approved", null,
                Map.of("by", name(actor), "preset", head.name(), "version", published.getNumber()), presetUrl(head), "preset", head.id());
        return published;
    }

    /** Another editor sends a submitted draft back with a comment; its submitter withdraws it. */
    @Transactional
    public PresetVersion sendBack(UUID id, UUID actor, String comment) {
        var head = editable(id, actor);
        var draft = draft(head);
        if (!draft.submitted()) throw notSubmitted();
        database.update("UPDATE preset_versions SET submitted_by = NULL, submitted_at = NULL WHERE id = ?", draft.id());
        boolean own = actor.equals(draft.submitterId());
        String text = comment == null || comment.isBlank() ? null : comment.strip();
        event(head, actor, own ? "preset.submission_withdrawn" : "preset.changes_requested", text == null ? Map.of() : Map.of("comment", text));
        if (!own && draft.submitterId() != null) {
            var params = new LinkedHashMap<String, Object>(Map.of("by", name(actor), "preset", head.name()));
            if (text != null) params.put("comment", text);
            notifications.send(draft.submitterId(), head.org(), null, "preset.changes_requested", null, params, presetUrl(head), "preset", head.id());
        }
        return catalog.version(draft.id()).response(null);
    }

    /** Who reviews a library change: the org's other owners, admins and library editors. */
    private List<UUID> reviewers(UUID org, UUID actor) {
        return database.queryForList("""
                SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
                WHERE m.org_id = ? AND m.role IN ('owner','admin','library_editor') AND m.user_id <> ?
                """, UUID.class, org, actor);
    }

    private String name(UUID user) {
        return database.query("SELECT name FROM users WHERE id = ?", (row, index) -> row.getString(1), user).stream().findFirst().orElse("");
    }

    private String presetUrl(PresetCatalog.Head head) {
        String slug = database.queryForObject("SELECT slug FROM orgs WHERE id = ?", String.class, head.org());
        return "/" + slug + "/library/" + head.kind().getValue() + "/" + head.id();
    }

    private static ApiException submittedDraft() {
        return new ApiException(HttpStatus.CONFLICT, "draft_submitted", "The draft is submitted for approval: send it back before changing it.", Map.of());
    }

    private static ApiException notSubmitted() {
        return new ApiException(HttpStatus.CONFLICT, "not_submitted", "The draft is not submitted for approval.", Map.of());
    }

    private PresetVersion release(PresetCatalog.Head head, UUID actor, String changeNote) {
        UUID id = head.id();
        if (changeNote == null || changeNote.isBlank()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "change_note_required", "Say what changed in this version.", Map.of());
        }
        var draft = draft(head);
        var doc = draft.doc();
        List<String> merged = List.of();
        if (stale(head, draft)) {
            // A-43: a version was published after this draft started (a promoted name answer, a colleague's
            // publish). A dictionary takes that version's changes where the draft left them alone; anything
            // else, or a conflict, is refused until the draft is rebased: never silently overwritten.
            var latest = catalog.version(head.published());
            if (head.kind() != PresetKind.DICTIONARY) throw stale(draft, latest, List.of());
            var result = DraftMerge.merge(catalog.version(draft.base()).doc(), draft.doc(), latest.doc(), Map.of());
            if (!result.conflicts().isEmpty()) throw stale(draft, latest, List.copyOf(result.conflicts()));
            doc = result.doc();
            merged = List.copyOf(result.taken());
            database.update("UPDATE preset_versions SET doc = CAST(? AS jsonb), base_version_id = ? WHERE id = ?",
                    doc.toString(), latest.id(), draft.id());
        }
        var checked = check(head.kind(), doc, draft.parent());
        if (!checked.getOk()) throw new ApiException(HttpStatus.CONFLICT, "draft_has_problems",
                "Fix the draft before publishing.", Map.of("problems", checked.getProblems()));
        int number = database.queryForObject("SELECT coalesce(max(number), 0) + 1 FROM preset_versions WHERE preset_id = ?",
                Integer.class, id);
        database.update("""
                UPDATE preset_versions SET status = 'published', number = ?, change_note = ?, problems = '[]',
                    published_by = ?, published_at = now(), updated_by = ?, updated_at = now() WHERE id = ?
                """, number, changeNote.strip(), actor, actor, draft.id());
        database.update("""
                UPDATE presets SET draft_version_id = NULL, latest_published_version_id = ?, updated_by = ?, updated_at = now()
                WHERE id = ?
                """, draft.id(), actor, id);
        // review D-25: the version and its change note, so the audit says what was published
        event(head, actor, "preset.published", Map.of("version", number, "note", changeNote.strip()));
        followers(id, draft.id(), actor);
        var published = catalog.version(draft.id()).response(checked.getFlattened().orElse(null));
        if (!merged.isEmpty()) published.setMerged(merged);
        return published;
    }

    /**
     * Review E-36: what "rebase on latest" meets, so the app offers a choice per conflicting dictionary entry: the
     * same merge as {@link #rebase}, without choices, and each conflict's three values.
     */
    DraftRebase draftRebase(UUID id, UUID actor) {
        var head = visible(id, actor);
        var out = new DraftRebase(false, new ArrayList<>());
        if (head.draft() == null) return out;
        var draft = catalog.version(head.draft());
        if (!stale(head, draft)) return out;
        var latest = catalog.version(head.published());
        out.behind(true).baseNumber(draft.baseNumber()).latestNumber(latest.number());
        if (head.kind() != PresetKind.DICTIONARY) return out;
        var base = catalog.version(draft.base()).doc();
        for (String key : DraftMerge.merge(base, draft.doc(), latest.doc(), Map.of()).conflicts()) {
            out.addConflictsItem(new ParentRebaseConflict(key).mine(DraftMerge.at(draft.doc(), key))
                    .base(DraftMerge.at(base, key)).theirs(DraftMerge.at(latest.doc(), key)));
        }
        return out;
    }

    /**
     * A-43 "rebase on latest": the draft starts again from the latest version. A dictionary merges it entry by
     * entry, each conflict settled by `choices` (`entries:<id>`, `field:<name>`) or else by `keep`; another kind
     * keeps its document (`mine`) or takes the latest version's (`theirs`).
     */
    @Transactional
    public PresetVersion rebase(UUID id, UUID actor, RebaseDraftRequest request) {
        var head = editable(id, actor);
        var draft = draft(head);
        if (draft.submitted()) throw submittedDraft();
        if (!stale(head, draft)) return draft.response(null);
        var latest = catalog.version(head.published());
        var keep = request.getKeep() == DraftSide.THEIRS ? DraftMerge.Side.THEIRS : DraftMerge.Side.MINE;
        var choices = new HashMap<String, DraftMerge.Side>();
        if (request.getChoices() != null) request.getChoices().forEach((key, side) ->
                choices.put(key, side == DraftSide.THEIRS ? DraftMerge.Side.THEIRS : DraftMerge.Side.MINE));
        ObjectNode doc = draft.doc();
        UUID parent = draft.parent();
        if (head.kind() == PresetKind.DICTIONARY) {
            var base = catalog.version(draft.base()).doc();
            var first = DraftMerge.merge(base, draft.doc(), latest.doc(), choices);
            first.conflicts().forEach(conflict -> choices.put(conflict, keep));
            doc = DraftMerge.merge(base, draft.doc(), latest.doc(), choices).doc();
        } else if (keep == DraftMerge.Side.THEIRS) {
            doc = latest.doc().deepCopy();
            parent = latest.parent();
        }
        database.update("""
                UPDATE preset_versions SET doc = CAST(? AS jsonb), extends_version_id = ?, base_version_id = ?,
                    problems = CAST(? AS jsonb), etag = etag + 1, updated_by = ?, updated_at = now() WHERE id = ?
                """, doc.toString(), parent, latest.id(), encodeProblems(stored(check(head.kind(), doc, parent))),
                actor, draft.id());
        database.update("UPDATE presets SET updated_by = ?, updated_at = now() WHERE id = ?", actor, id);
        event(head, actor, "preset.draft_rebased");
        return catalog.version(draft.id()).response(null);
    }

    /**
     * Review D-35b: a "Based on it" rule set (its draft, else its latest version), the original's version it extends,
     * the original and the original's latest version. Null for a preset that extends nothing.
     */
    private record Lineage(PresetCatalog.Version own, PresetCatalog.Version pinned, PresetCatalog.Head original,
                           PresetCatalog.Version latest) {
        boolean behind() {
            return latest != null && !latest.id().equals(pinned.id());
        }
    }

    private Lineage lineage(PresetCatalog.Head head) {
        if (head.kind() != PresetKind.RULE_SET) return null;
        var own = current(head);
        if (own == null || own.parent() == null) return null;
        var pinned = catalog.version(own.parent());
        var original = catalog.head(pinned.preset());
        return new Lineage(own, pinned, original, original.published() == null ? null : catalog.version(original.published()));
    }

    /** The preset's draft, else its latest version; null for neither. */
    private PresetCatalog.Version current(PresetCatalog.Head head) {
        UUID id = head.draft() != null ? head.draft() : head.published();
        return id == null ? null : catalog.version(id);
    }

    /** A rule-set version as the engine flattens it (its chain resolved). */
    private ObjectNode flattened(PresetCatalog.Version version) {
        var flat = check(PresetKind.RULE_SET, version.doc(), version.parent()).getFlattened();
        if (flat == null || !flat.isPresent() || flat.get() == null) {
            throw new ApiException(HttpStatus.CONFLICT, "original_unreadable", "The rule set this one is based on can't be read.", Map.of());
        }
        return json.object(flat.get());
    }

    /** "Rebase on version n" (review D-35b): whether the clone is behind its original, and the conflicts a rebase meets. */
    ParentRebase parentRebase(UUID id, UUID actor) {
        var line = lineage(visible(id, actor));
        if (line == null) return new ParentRebase(false, new ArrayList<>());
        var out = new ParentRebase(line.behind(), new ArrayList<>()).originalPresetId(line.original().id())
                .originalName(line.original().name()).pinnedVersionId(line.pinned().id()).pinnedNumber(line.pinned().number());
        if (line.latest() != null) out.latestVersionId(line.latest().id()).latestNumber(line.latest().number());
        if (line.behind()) {
            var result = DraftMerge.rebasePatch(line.own().doc(), flattened(line.pinned()), flattened(line.latest()), Map.of(),
                    DraftMerge.Side.MINE);
            result.conflicts().forEach(conflict -> out.addConflictsItem(new ParentRebaseConflict(conflict.key())
                    .mine(conflict.mine()).base(conflict.base()).theirs(conflict.theirs())));
        }
        return out;
    }

    /**
     * Review D-35b, "Rebase on version n": a "Based on it" rule set pinned to an older version of its original gets a
     * draft (its own, or a new one from its latest version) that extends the original's latest version. What it
     * changes and the original did not stays; each conflict keeps the clone's change or takes the original's
     * (A-43's merge, `DraftMerge.rebasePatch`), as the person chose after seeing them (`GET .../parent-rebase`).
     */
    @Transactional
    public PresetVersion rebaseOnParent(UUID id, UUID actor, RebaseDraftRequest request) {
        var head = editable(id, actor);
        var line = lineage(head);
        if (line == null || !line.behind()) throw new ApiException(HttpStatus.CONFLICT, "not_behind",
                "This rule set already extends the latest version of the one it is based on.", Map.of());
        if (line.own().submitted()) throw submittedDraft();
        var keep = request.getKeep() == DraftSide.THEIRS ? DraftMerge.Side.THEIRS : DraftMerge.Side.MINE;
        var choices = new HashMap<String, DraftMerge.Side>();
        if (request.getChoices() != null) request.getChoices().forEach((key, side) ->
                choices.put(key, side == DraftSide.THEIRS ? DraftMerge.Side.THEIRS : DraftMerge.Side.MINE));
        var result = DraftMerge.rebasePatch(line.own().doc(), flattened(line.pinned()), flattened(line.latest()), choices, keep);
        UUID parent = line.latest().id();
        var problems = stored(check(head.kind(), result.doc(), parent));
        UUID draft;
        if (line.own().draft()) {
            draft = line.own().id();
            database.update("""
                    UPDATE preset_versions SET doc = CAST(? AS jsonb), extends_version_id = ?, problems = CAST(? AS jsonb),
                        etag = etag + 1, updated_by = ?, updated_at = now() WHERE id = ?
                    """, result.doc().toString(), parent, encodeProblems(problems), actor, draft);
        } else {
            draft = Ids.newId();
            insertDraft(draft, head.id(), result.doc(), parent, line.own().id(), problems, actor);
            database.update("UPDATE presets SET draft_version_id = ? WHERE id = ?", draft, id);
        }
        database.update("UPDATE presets SET updated_by = ?, updated_at = now() WHERE id = ?", actor, id);
        var kept = result.conflicts().stream().map(DraftMerge.PatchConflict::key).filter(key -> !result.taken().contains(key)).toList();
        event(head, actor, "preset.rebased_on_original", Map.of("original", line.original().name(),
                "from", Objects.requireNonNullElse(line.pinned().number(), 0), "to", Objects.requireNonNullElse(line.latest().number(), 0),
                "kept", kept, "taken", List.copyOf(result.taken())));
        return catalog.version(draft).response(null);
    }

    /** A preset an id rename reads (review D-35b): its current document and how it relates to the renamed one. */
    private record RenameTarget(PresetCatalog.Head head, PresetCatalog.Version version, IdRenameDocument.RelationEnum relation) {}

    /**
     * Review D-35b: an item (`rule`) or term id renamed with its references, by the engine (`rename-id`, which parses
     * every expression as a run does, like the slot rename of B-13). Reach: a rule id in this rule set and the rule
     * sets based on it, down the chain (they extend its ids); the org's classification maps that code by it are only
     * listed, since a map may serve other rule sets with an item of the same id. A term in the org's own dictionaries,
     * rule sets and classification maps (a project dictionary's term: that project's presets), since a term id is one
     * vocabulary across them. System presets are never changed. Every change is a draft (a preset's own, or a new one
     * from its latest version) for its editors to check and publish: no published version, so no BoQ, moves.
     */
    @Transactional
    public IdRename renameId(UUID id, UUID actor, RenamePresetIdRequest request) {
        boolean apply = Boolean.TRUE.equals(request.getApply());
        var head = apply ? editable(id, actor) : requireEditor(id, actor);
        boolean rule = request.getWhat() == RenamePresetIdRequest.WhatEnum.RULE;
        if (head.kind() != (rule ? PresetKind.RULE_SET : PresetKind.DICTIONARY)) {
            throw invalid(rule ? "Items are renamed in a rule set." : "Terms are renamed in a dictionary.");
        }
        var own = current(head);
        if (own == null) throw invalid("The preset has no document yet.");
        if (own.submitted()) throw submittedDraft();
        String from = request.getFrom(), to = request.getTo();
        if (rule && own.parent() != null) {
            var inherited = ruleIds(flattened(catalog.version(own.parent())));
            if (inherited.contains(from)) throw new ApiException(HttpStatus.CONFLICT, "id_inherited",
                    "'" + from + "' comes from the rule set this one is based on: rename it there.", Map.of());
            if (inherited.contains(to)) throw idTaken(to);
        }
        // QA BUG-072: an id of the rule set's own document is taken too (the engine refuses it, as `engine_input`).
        if (rule && !to.equals(from) && ruleIds(own.doc()).contains(to)) throw idTaken(to);
        if (!rule && termsFor(catalog.visibleHeads(head.org(), head.project()), null, null).stream()
                .anyMatch(term -> term.getId().equals(to))) throw idTaken(to);
        var targets = new ArrayList<RenameTarget>();
        targets.add(new RenameTarget(head, own, IdRenameDocument.RelationEnum.SELF));
        if (rule) {
            for (var clone : basedOn(head.id())) {
                var version = current(clone);
                if (version != null) targets.add(new RenameTarget(clone, version, IdRenameDocument.RelationEnum.BASED_ON));
            }
        }
        var kinds = rule ? List.of(PresetKind.CLASSIFICATION) : List.of(PresetKind.DICTIONARY, PresetKind.RULE_SET, PresetKind.CLASSIFICATION);
        for (var other : orgPresets(head, kinds)) {
            var version = current(other);
            if (version != null) targets.add(new RenameTarget(other, version, IdRenameDocument.RelationEnum.REFERS));
        }
        // The engine renames in batches; each batch starts with the document that defines the id (it checks it there).
        var renamed = new ArrayList<JsonNode>();
        for (int start = 0; start < targets.size(); start += RENAME_BATCH) {
            var docs = new ArrayList<Map<String, Object>>();
            if (start > 0) docs.add(renameDoc(targets.getFirst()));
            targets.subList(start, Math.min(targets.size(), start + RENAME_BATCH)).forEach(target -> docs.add(renameDoc(target)));
            var results = worker.rpc("rename-id", Map.of("what", rule ? "rule" : "term", "from", from, "to", to, "docs", docs),
                    JsonNode.class).path("results");
            for (int n = start > 0 ? 1 : 0; n < results.size(); n++) renamed.add(results.get(n));
        }
        var out = new IdRename(rule ? IdRename.WhatEnum.RULE : IdRename.WhatEnum.TERM, from, to, apply, new ArrayList<>(), List.of());
        for (int n = 0; n < targets.size(); n++) {
            var target = targets.get(n);
            JsonNode result = renamed.get(n);
            var changes = new ArrayList<String>();
            result.path("changes").forEach(change -> changes.add(Lenient.text(change)));
            if (n > 0 && changes.isEmpty()) continue;
            var doc = (ObjectNode) result.path("doc");
            IdRenameDocument.StatusEnum status;
            if (n == 0) {
                status = apply ? IdRenameDocument.StatusEnum.WRITTEN : IdRenameDocument.StatusEnum.PLANNED;
                out.setProblems(check(head.kind(), doc, own.parent()).getProblems());
            } else if (rule && target.relation() == IdRenameDocument.RelationEnum.REFERS) {
                status = IdRenameDocument.StatusEnum.LISTED;
            } else if (Lenient.asBoolean(result.path("clash"))) {
                status = IdRenameDocument.StatusEnum.CLASH;
            } else if (target.head().layer() == PresetLayer.SYSTEM || !canWrite(target.head(), actor)) {
                status = IdRenameDocument.StatusEnum.READ_ONLY;
            } else if (target.version().submitted()) {
                status = IdRenameDocument.StatusEnum.SUBMITTED;
            } else {
                status = apply ? IdRenameDocument.StatusEnum.WRITTEN : IdRenameDocument.StatusEnum.PLANNED;
            }
            if (status == IdRenameDocument.StatusEnum.WRITTEN) {
                writeDraft(target.head(), doc, actor);
                event(target.head(), actor, "preset.id_renamed", Map.of("what", rule ? "rule" : "term", "from", from, "to", to,
                        "changes", changes.size(), "source", head.id().toString()));
            }
            out.addDocumentsItem(new IdRenameDocument(target.head().id(), target.head().name(), target.head().kind(),
                    target.head().layer(), target.relation(), status, changes));
        }
        return out;
    }

    private static final int RENAME_BATCH = 200;

    private static Map<String, Object> renameDoc(RenameTarget target) {
        return Map.of("kind", CHECKS.get(target.head().kind()), "doc", target.version().doc());
    }

    private static ApiException idTaken(String to) {
        return new ApiException(HttpStatus.CONFLICT, "id_taken", "The id '" + to + "' is already used.", Map.of());
    }

    private static Set<String> ruleIds(ObjectNode rules) {
        var ids = new HashSet<String>();
        for (String list : List.of("items", "derived", "manual")) rules.path(list).forEach(entry -> ids.add(Lenient.text(entry.path("id"))));
        return ids;
    }

    /** The rule sets based on this one (their draft or latest version extends one of its versions), down the chain. */
    private List<PresetCatalog.Head> basedOn(UUID preset) {
        var out = new ArrayList<PresetCatalog.Head>();
        var seen = new HashSet<UUID>(List.of(preset));
        var queue = new ArrayDeque<UUID>(List.of(preset));
        while (!queue.isEmpty()) {
            for (UUID clone : database.queryForList("""
                    SELECT DISTINCT p.id FROM presets p
                    JOIN preset_versions v ON v.id = coalesce(p.draft_version_id, p.latest_published_version_id)
                    JOIN preset_versions parent ON parent.id = v.extends_version_id
                    WHERE parent.preset_id = ? AND NOT p.archived
                    """, UUID.class, queue.poll())) {
                if (seen.add(clone)) {
                    out.add(catalog.head(clone));
                    queue.add(clone);
                }
            }
        }
        return out;
    }

    /** The org's own presets of these kinds besides this one (a project preset: that project's), not archived. */
    private List<PresetCatalog.Head> orgPresets(PresetCatalog.Head head, List<PresetKind> kinds) {
        var names = kinds.stream().map(PresetKind::getValue).toList();
        var ids = head.project() == null
                ? database.queryForList("""
                        SELECT id FROM presets WHERE org_id = ? AND layer <> 'system' AND NOT archived AND id <> ?
                            AND kind = ANY (?) ORDER BY layer, lower(name), id
                        """, UUID.class, head.org(), head.id(), names.toArray(String[]::new))
                : database.queryForList("""
                        SELECT id FROM presets WHERE project_id = ? AND NOT archived AND id <> ? AND kind = ANY (?)
                        ORDER BY lower(name), id
                        """, UUID.class, head.project(), head.id(), names.toArray(String[]::new));
        return ids.stream().map(catalog::head).toList();
    }

    /** The actor may edit the preset (its layer's rights; a project the actor can't open counts as no). */
    private boolean canWrite(PresetCatalog.Head head, UUID actor) {
        try {
            return !head.archived() && rights(head, actor);
        } catch (ApiException notVisible) {
            return false;
        }
    }

    /** The renamed document as the preset's draft: its own (checked again), or a new one from its latest version. */
    private void writeDraft(PresetCatalog.Head target, ObjectNode doc, UUID actor) {
        database.queryForObject("SELECT id FROM presets WHERE id = ? FOR UPDATE", UUID.class, target.id());
        var head = catalog.head(target.id());
        var version = current(head);
        var problems = stored(check(head.kind(), doc, version.parent()));
        if (version.draft()) {
            database.update("""
                    UPDATE preset_versions SET doc = CAST(? AS jsonb), problems = CAST(? AS jsonb), etag = etag + 1,
                        updated_by = ?, updated_at = now() WHERE id = ?
                    """, doc.toString(), encodeProblems(problems), actor, version.id());
        } else {
            UUID draft = Ids.newId();
            insertDraft(draft, head.id(), doc, version.parent(), version.id(), problems, actor);
            database.update("UPDATE presets SET draft_version_id = ? WHERE id = ?", draft, head.id());
        }
        database.update("UPDATE presets SET updated_by = ?, updated_at = now() WHERE id = ?", actor, head.id());
    }

    /** The draft started from a version older than the latest one (A-43). */
    private static boolean stale(PresetCatalog.Head head, PresetCatalog.Version draft) {
        return head.published() != null && draft.base() != null && !draft.base().equals(head.published());
    }

    private static ApiException stale(PresetCatalog.Version draft, PresetCatalog.Version latest, List<String> conflicts) {
        return new ApiException(HttpStatus.CONFLICT, "draft_stale",
                "Version " + latest.number() + " was published after this draft started from version " + draft.baseNumber() + ".",
                Map.of("baseNumber", draft.baseNumber(), "latestNumber", latest.number(), "latestVersionId", latest.id(),
                        "conflicts", conflicts));
    }

    /**
     * P54 Q58 (TF-140): the "Based on it" clones of a preset follow it at once. Each clone whose draft or latest
     * version extends an earlier version of it gets a draft that extends the version just published (its own
     * draft rebased, or a new one from its latest version), checked again, for its editors to publish.
     */
    private void followers(UUID preset, UUID published, UUID actor) {
        var clones = database.queryForList("""
                SELECT DISTINCT p.id FROM presets p
                JOIN preset_versions v ON v.id = coalesce(p.draft_version_id, p.latest_published_version_id)
                JOIN preset_versions parent ON parent.id = v.extends_version_id
                WHERE parent.preset_id = ? AND p.id <> ? AND NOT p.archived AND v.extends_version_id <> ?
                """, UUID.class, preset, preset, published);
        for (UUID clone : clones) {
            var head = catalog.head(clone);
            if (head.draft() != null) {
                var prior = catalog.version(head.draft());
                database.update("""
                        UPDATE preset_versions SET extends_version_id = ?, problems = CAST(? AS jsonb), etag = etag + 1,
                            updated_at = now(), submitted_by = NULL, submitted_at = NULL WHERE id = ?
                        """, published, encodeProblems(stored(check(head.kind(), prior.doc(), published))), prior.id());
            } else {
                var latest = catalog.version(head.published());
                UUID draft = Ids.newId();
                insertDraft(draft, clone, latest.doc().deepCopy(), published, latest.id(),
                        stored(check(head.kind(), latest.doc(), published)), actor);
                database.update("UPDATE presets SET draft_version_id = ?, updated_at = now() WHERE id = ?", draft, clone);
            }
            event(head, actor, "preset.rebased");
        }
    }

    /**
     * `doc`'s entries with `added` first (each replaces the entry with its id), then the others in their order,
     * without those whose ids are in `removed`. True when one of `removed` was there.
     */
    private static boolean mergeEntries(ObjectNode doc, List<ObjectNode> added, Collection<String> removed) {
        var merged = new LinkedHashMap<String, JsonNode>();
        added.forEach(entry -> merged.put(Lenient.text(entry.path("id")), entry));
        boolean left = false;
        for (JsonNode entry : doc.path("entries")) {
            String id = Lenient.text(entry.path("id"));
            if (removed.contains(id)) left = true;
            else merged.putIfAbsent(id, entry);
        }
        var values = doc.putArray("entries");
        merged.values().forEach(values::add);
        return left;
    }

    @Transactional
    public PresetVersion publishDictionaryEntries(UUID preset, UUID actor, List<ObjectNode> entries, String note) {
        return publishDictionaryEntries(preset, actor, entries, List.of(), note);
    }

    /**
     * A new published version of a dictionary with `entries` added (an entry with the same id is replaced) and the
     * entries whose ids are in `removed` left out (QA BUG-008: an answer that was cleared takes its entry with it).
     * The added entries come first (QA BUG-028): the engine takes the first entry that matches a name, so an answer
     * appended after an older entry for the same name would never apply. The older entry stays, for what else it matches.
     * An open draft gets the same change. Null, and nothing published, when there is nothing to add and none of
     * `removed` is in the dictionary.
     */
    @Transactional
    public PresetVersion publishDictionaryEntries(UUID preset, UUID actor, List<ObjectNode> entries, Collection<String> removed, String note) {
        var head = editable(preset, actor);
        if (head.kind() != PresetKind.DICTIONARY || head.published() == null) {
            throw invalid("Choose a published dictionary.");
        }
        var current = catalog.version(head.published());
        var doc = current.doc().deepCopy();
        boolean left = mergeEntries(doc, entries, removed);
        if (entries.isEmpty() && !left) return null;
        int number = current.number() + 1;
        doc.put("version", Integer.toString(number));
        // Entries are checked by the engine; leaving some out of a published (checked) dictionary needs no check.
        var checked = entries.isEmpty() ? null : check(head.kind(), doc, null);
        if (checked != null && !checked.getOk()) throw new ApiException(HttpStatus.CONFLICT, "draft_has_problems",
                "The decision would make the dictionary invalid.", Map.of("problems", checked.getProblems()));
        UUID version = Ids.newId();
        database.update("""
                INSERT INTO preset_versions (id, preset_id, number, status, doc, change_note, published_by, published_at, updated_by)
                VALUES (?, ?, ?, 'published', CAST(? AS jsonb), ?, ?, now(), ?)
                """, version, preset, number, doc.toString(), note, actor, actor);
        database.update("UPDATE presets SET latest_published_version_id = ?, updated_at = now(), updated_by = ? WHERE id = ?",
                version, actor, preset);
        if (head.draft() != null) {
            // A-43: an open draft gets the entries too, so its editor sees them (a save with the old ETag answers
            // draft_conflict); publishing it would merge them in any case.
            var open = catalog.version(head.draft());
            var draftDoc = open.doc().deepCopy();
            mergeEntries(draftDoc, entries, removed);
            // A draft's problems are the engine's; a removal alone keeps the ones it had (its next save checks it again).
            String problems = entries.isEmpty() ? null : encodeProblems(stored(check(head.kind(), draftDoc, null)));
            database.update("""
                    UPDATE preset_versions SET doc = CAST(? AS jsonb), problems = coalesce(CAST(? AS jsonb), problems), etag = etag + 1,
                        updated_at = now(), submitted_by = NULL, submitted_at = NULL WHERE id = ?
                    """, draftDoc.toString(), problems, open.id());
        }
        var data = new LinkedHashMap<String, Object>(Map.of("version", number, "note", note, "entries", entries.size()));
        if (left) data.put("removed", removed.size());
        event(head, actor, "preset.published", data);
        return catalog.version(version).response(null);
    }

    @Transactional
    public void discard(UUID id, UUID actor) {
        var head = editable(id, actor);
        if (head.draft() == null) return;
        database.update("UPDATE presets SET draft_version_id = NULL, updated_by = ?, updated_at = now() WHERE id = ?", actor, id);
        database.update("DELETE FROM preset_versions WHERE id = ?", head.draft());
        event(head, actor, "preset.draft_discarded");
    }

    @Transactional
    public Preset update(UUID id, UUID actor, UpdatePresetRequest request) {
        var head = editable(id, actor);
        if (request.getDefaultForNewProjects() != null && request.getDefaultForNewProjects() != head.orgDefault()) {
            defaultFor(head, actor, request.getDefaultForNewProjects());
        }
        database.update("""
                UPDATE presets SET name = coalesce(?, name), description = coalesce(?, description),
                    starred = coalesce(?, starred), updated_by = ?, updated_at = now() WHERE id = ?
                """, request.getName() == null ? null : label(request.getName()), request.getDescription(),
                request.getStarred(), actor, id);
        event(head, actor, "preset.updated");
        return view(catalog.head(id), true, actor);
    }

    @Transactional
    public Preset archive(UUID id, UUID actor) {
        var head = lock(id, actor);
        if (!head.archived()) {
            database.update("""
                    UPDATE presets SET archived = true, starred = false, org_default = false, updated_by = ?, updated_at = now()
                    WHERE id = ?
                    """, actor, id);
            event(head, actor, "preset.archived");
        }
        return view(catalog.head(id), false, actor);
    }

    /**
     * Review D-35: an archived preset back in the Library; its favourite mark and default stay cleared. A company
     * preset needs room in the plan's `libraryOrgPresets` (`402 limit_reached`), as creating one does.
     */
    @Transactional
    public Preset unarchive(UUID id, UUID actor) {
        var head = lock(id, actor);
        if (head.archived()) {
            // QA BUG-044: back in the Library it counts against the plan again, as a new one does (archived ones don't).
            if (head.project() == null) {
                long count = database.queryForObject("""
                        SELECT count(*) FROM presets WHERE org_id = ? AND kind = ? AND layer = 'org' AND NOT archived
                        """, Long.class, head.org(), head.kind().getValue());
                limits.checkCapacity(head.org(), actor, "libraryOrgPresets", count);
            }
            database.update("UPDATE presets SET archived = false, updated_by = ?, updated_at = now() WHERE id = ?", actor, id);
            event(head, actor, "preset.unarchived");
        }
        var back = access(id, actor);
        return view(back.head(), back.edit(), actor);
    }

    /**
     * Review A-45 (DEC-45): "Default for new projects" is set deliberately by a library editor and audited
     * (`preset.default_set` / `preset.default_cleared`); one rule set per org (choosing one clears the other),
     * classifications and dictionaries may be several. Only published org presets of those kinds.
     */
    private void defaultFor(PresetCatalog.Head head, UUID actor, boolean on) {
        if (on) {
            if (head.layer() != PresetLayer.ORG
                    || !Set.of(PresetKind.RULE_SET, PresetKind.CLASSIFICATION, PresetKind.DICTIONARY).contains(head.kind())) {
                throw invalid("Only company rule sets, classifications and dictionaries can be defaults for new projects.");
            }
            if (head.published() == null) throw invalid("Publish the preset before making it a default for new projects.");
            if (head.kind() == PresetKind.RULE_SET) {
                for (UUID other : database.queryForList("""
                        SELECT id FROM presets WHERE org_id = ? AND layer = 'org' AND kind = 'rule_set' AND org_default AND id <> ?
                        FOR UPDATE
                        """, UUID.class, head.org(), head.id())) {
                    database.update("UPDATE presets SET org_default = false WHERE id = ?", other);
                    event(catalog.head(other), actor, "preset.default_cleared");
                }
            }
        }
        database.update("UPDATE presets SET org_default = ? WHERE id = ?", on, head.id());
        event(head, actor, on ? "preset.default_set" : "preset.default_cleared");
    }

    private PresetCatalog.Head editable(UUID id, UUID actor) {
        var head = lock(id, actor);
        if (head.archived()) throw new ApiException(HttpStatus.CONFLICT, "preset_archived", "The preset is archived.", Map.of());
        return head;
    }

    private PresetCatalog.Head lock(UUID id, UUID actor) {
        var head = visible(id, actor);
        switch (head.layer()) {
            case SYSTEM -> throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "System presets are read-only.", Map.of());
            case ORG -> orgs.lock(head.org(), actor, OWNER, ADMIN, LIBRARY_EDITOR);
            case PROJECT -> projects.lock(head.project(), actor, "editPresets");
        }
        database.queryForObject("SELECT id FROM presets WHERE id = ? FOR UPDATE", UUID.class, id);
        return catalog.head(id);
    }

    /**
     * The version is the current draft of a preset of this kind that the actor may edit, in the org
     * (or project) being previewed: a preview may use it as another input (the setup wizard previews
     * its step's draft with the rule-set draft of step 1, TF-133).
     */
    public boolean ownDraft(PresetCatalog.Version version, PresetKind kind, UUID org, UUID project, UUID actor) {
        if (!version.draft()) return false;
        var head = catalog.head(version.preset());
        if (head.kind() != kind || !version.id().equals(head.draft()) || head.unavailable() != null
                || head.layer() == PresetLayer.SYSTEM || !org.equals(head.org())
                || (head.project() != null && !head.project().equals(project))) {
            return false;
        }
        try {
            return access(head.id(), actor).edit();
        } catch (ApiException notVisible) {
            return false;
        }
    }

    private Access access(UUID id, UUID actor) {
        var head = catalog.head(id);
        return new Access(head, rights(head, actor) && !head.archived());
    }

    /** Whether the actor may edit the preset's layer, archived or not (an archived preset is edited only after un-archiving). */
    private boolean rights(PresetCatalog.Head head, UUID actor) {
        return switch (head.layer()) {
            case SYSTEM -> false;
            case ORG -> canEdit(orgs.require(head.org(), actor).role());
            case PROJECT -> Boolean.TRUE.equals(projects.require(head.project(), actor).getPermissions().get("editPresets"));
        };
    }

    private Preset view(PresetCatalog.Head head, boolean edit, UUID actor) {
        var view = new Preset(head.id(), head.kind(), head.layer(), head.slug(), head.name(), head.archived())
                .orgId(head.org()).projectId(head.project()).description(head.description()).basedOn(head.basedOn())
                .starred(Boolean.TRUE.equals(head.starred()) ? Boolean.TRUE : null)
                .example(head.example() ? Boolean.TRUE : null)
                .defaultForNewProjects(head.layer() == PresetLayer.ORG ? head.orgDefault() : null).updatedBy(head.editor()).updatedAt(head.updated()).usedByCount(usage(head.id(), actor).size())
                .permissions(permissions(head, edit, actor));
        if (head.published() != null) view.setLatestPublishedVersion(catalog.version(head.published()).info());
        if (head.draft() != null) view.setDraft(catalog.version(head.draft()).info());
        if (head.unavailable() != null) view.available(false).unavailableReason(head.unavailable());
        else if (head.kind() == PresetKind.CLASSIFICATION) view.setAvailable(true);
        return view;
    }

    /** Review D-27: with approval on, a company preset is submitted and approved by another editor, not published. */
    private Map<String, Boolean> permissions(PresetCatalog.Head head, boolean edit, UUID actor) {
        boolean approval = edit && needsApproval(head);
        var draft = head.draft() == null ? null : catalog.version(head.draft());
        boolean submitted = draft != null && draft.submitted();
        // Review D-35: who may bring an archived preset back (looked up only for archived ones, so lists pay nothing).
        boolean unarchive = head.archived() && rights(head, actor);
        return Map.of("edit", edit, "archive", edit, "unarchive", unarchive, "publish", edit && !approval, "preview", head.unavailable() == null,
                "submit", approval && draft != null && !submitted, "approve", edit && submitted && !actor.equals(draft.submitterId()));
    }

    PresetCatalog.Version draft(PresetCatalog.Head head) {
        if (head.draft() == null) throw new ApiException(HttpStatus.CONFLICT, "no_draft", "The preset has no draft.", Map.of());
        return catalog.version(head.draft());
    }

    /** A new draft; `base` is the published version it starts from (A-43), null for a preset never published. */
    private void insertDraft(UUID version, UUID preset, ObjectNode doc, UUID parent, UUID base, List<?> problems, UUID actor) {
        database.update("""
                INSERT INTO preset_versions (id, preset_id, status, doc, extends_version_id, base_version_id, problems, etag, updated_by)
                VALUES (?, ?, 'draft', CAST(? AS jsonb), ?, ?, CAST(? AS jsonb), 0, ?)
                """, version, preset, doc.toString(), parent, base, encodeProblems(problems), actor);
    }

    private void event(PresetCatalog.Head head, UUID actor, String action) {
        event(head, actor, action, Map.of());
    }

    private void event(PresetCatalog.Head head, UUID actor, String action, Map<String, ?> extra) {
        audit.record(new RequestContext(actor, null, head.org(), null), AuditWriter.ActorKind.USER, head.project(),
                action, "preset", head.id(), json.object(extra).put("kind", head.kind().getValue()));
    }

    private ObjectNode document(Object raw) {
        if (!(raw instanceof Map<?, ?> || raw instanceof ObjectNode)) throw invalid("The preset document must be an object.");
        return json.object(raw);
    }

    /**
     * A check's problems as a draft stores them (DEC-420): each with its code and params when the engine gave them
     * for every problem, else the messages. {@link PresetCatalog} reads both forms.
     */
    private static List<Object> stored(CheckResponse checked) {
        var details = checked.getProblemDetails();
        if (details != null && details.size() == checked.getProblems().size()) return List.copyOf(details);
        return List.copyOf(checked.getProblems());
    }

    private String encodeProblems(List<?> values) {
        var problems = json.object(Map.of("problems", values));
        return problems.get("problems").toString();
    }

    private String uniqueSlug(UUID org, PresetKind kind, String candidate) {
        String base = Normalizer.normalize(candidate, Normalizer.Form.NFD).replaceAll("\\p{M}+", "")
                .toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "-").replaceAll("^-|-$", "");
        if (base.isEmpty()) base = "preset";
        if (base.length() > 65) base = base.substring(0, 65).replaceFirst("-$", "");
        var existing = new HashSet<>(database.queryForList("""
                SELECT slug FROM presets WHERE kind = ? AND (org_id = ? OR layer = 'system')
                """, String.class, kind.getValue(), org));
        String slug = base;
        for (int suffix = 2; existing.contains(slug); suffix++) slug = base + "-" + suffix;
        return slug;
    }

    private ObjectNode blank(PresetKind kind, String slug, String name, String layer) {
        ObjectNode doc = switch (kind) {
            case RULE_SET -> json.object(Map.of("schemaVersion", "1.0", "version", "0.1.0",
                    "meta", Map.of("unitSystem", "metric", "locale", "en"), "params", Map.of(),
                    "defaults", Map.of("rounding", Map.of("step", 0.01, "mode", "nearest", "at", "line"),
                            "onMissing", "flag", "breakdown", "element"), "items", List.of(), "derived", List.of(), "manual", List.of()));
            case DICTIONARY -> json.object(Map.of("schemaVersion", "1.0", "version", "0.1.0", "layer", layer,
                    "terms", List.of(), "entries", List.of(), "extractors", List.of()));
            case CLASSIFICATION -> json.object(Map.of(
                    "codeList", Map.of("schemaVersion", "1.0", "version", "0.1.0", "kind", "company",
                            "separator", ".", "levels", List.of("Section", "Item"), "codes", List.of()),
                    "map", Map.of("schemaVersion", "1.0", "version", "0.1.0", "sources", List.of("decision", "map"),
                            "rules", List.of(), "onUnmapped", "flag", "onConflict", "first")));
            case FEDERATION -> catalog.system(kind, "federation-default").doc().deepCopy();
            case RESOLUTION -> catalog.system(kind, "resolution-default").doc().deepCopy();
        };
        rename(kind, doc, slug, name);
        return doc;
    }

    private static void rename(PresetKind kind, ObjectNode doc, String slug, String name) {
        if (kind == PresetKind.CLASSIFICATION) {
            ((ObjectNode) doc.get("codeList")).put("id", slug).put("name", name);
            ((ObjectNode) doc.get("map")).put("id", slug + "-map").put("name", name + ": map").put("codeList", slug);
        } else {
            doc.put("id", slug).put("name", name);
        }
    }

    private static boolean canEdit(OrgRole role) {
        return role == OWNER || role == ADMIN || role == LIBRARY_EDITOR;
    }

    private static boolean canUseParent(PresetCatalog.Head head, UUID org, UUID project) {
        return head.layer() == PresetLayer.SYSTEM
                || (org.equals(head.org()) && (head.project() == null || head.project().equals(project)));
    }

    private static String label(String input) {
        if (input.isBlank()) throw invalid("A preset name is required.");
        return input.strip();
    }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", message, Map.of());
    }

    private record Access(PresetCatalog.Head head, boolean edit) {}
}
