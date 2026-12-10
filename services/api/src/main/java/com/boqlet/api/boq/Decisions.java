package com.boqlet.api.boq;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.library.Library;
import com.boqlet.api.library.PresetCatalog;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.api.realtime.Notifications;
import com.boqlet.contract.model.*;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@Service
public class Decisions {
    /** The contract's `maxLength` of a text answer (`DecisionInput.answer` is a scalar of any type, TF-174). */
    private static final int MAX_ANSWER = 4000;
    private static final Set<String> KINDS = Set.of("unknown_name", "missing_data", "unmatched", "double_claim", "unclassified",
            "classification_conflict", "contradiction", "overlap", "duplicate_conflict", "alignment", "orphan_override",
            "stale_override");
    private final JdbcTemplate database;
    private final StoredJson json;
    private final ProjectAccess projects;
    private final OrgAccess orgs;
    private final Library library;
    private final PresetCatalog presets;
    private final BoqAccess access;
    private final Boqs boqs;
    private final AuditWriter audit;
    private final Notifications notifications;
    private final AnswerPolicy policy;

    Decisions(JdbcTemplate database, StoredJson json, ProjectAccess projects, OrgAccess orgs, Library library,
              PresetCatalog presets, BoqAccess access, Boqs boqs, AuditWriter audit, Notifications notifications, AnswerPolicy policy) {
        this.database = database;
        this.json = json;
        this.projects = projects;
        this.orgs = orgs;
        this.library = library;
        this.presets = presets;
        this.access = access;
        this.boqs = boqs;
        this.audit = audit;
        this.notifications = notifications;
        this.policy = policy;
    }

    record Saved(UUID id, UUID project, String key, String kind, JsonNode answer, String note, JsonNode question,
                 UUID actor, OffsetDateTime decidedAt, UUID promoted) {}

    public List<Decision> list(UUID project, UUID actor, String kind) {
        var scope = projects.require(project, actor);
        var rows = active(project).stream().filter(row -> kind == null || row.kind().equals(kind)).toList();
        // review D-24: how the org's other projects answered, the firm's answer, the latest proposal
        var keys = rows.stream().map(Saved::key).toList();
        var others = policy.others(scope.getOrgId(), project, actor, keys);
        var firm = policy.firm(scope.getOrgId(), keys);
        var proposals = policy.latest(rows.stream().map(Saved::id).toList());
        return rows.stream().map(row -> {
            var view = view(row);
            view.setOtherAnswers(policy.elsewhere(others.get(row.key()), row.answer(), true));
            if (firm.containsKey(row.key())) view.setFirmAnswer(firm.get(row.key()).view());
            if (proposals.containsKey(row.id())) view.setProposal(proposals.get(row.id()));
            return view;
        }).toList();
    }

    /**
     * Every answer given to one question in the project, newest first (review D-25, LEAD-006): the current one and
     * the answers replaced or cleared, with who replaced or cleared them.
     */
    public List<Decision> history(UUID project, UUID actor, String question) {
        projects.require(project, actor);
        return database.query("""
                SELECT * FROM decisions WHERE project_id = ? AND question_id = ? ORDER BY decided_at DESC, id DESC
                """, this::pastRow, project, question).stream().map(this::past).toList();
    }

    /** A decision with its answer in words (review C-18): what the decisions CSV writes next to the stored value. */
    public record ReadableDecision(Decision decision, String answer) {}

    /** The current answers, then those replaced or cleared, newest first (review D-25). */
    public List<ReadableDecision> readable(UUID project, UUID actor) {
        var scope = projects.require(project, actor);
        var terms = library.termLabels(scope.getOrgId(), project);
        var out = new ArrayList<ReadableDecision>();
        active(project).forEach(row -> out.add(new ReadableDecision(view(row), answerText(row, terms))));
        database.query("""
                SELECT * FROM decisions WHERE project_id = ? AND superseded_at IS NOT NULL ORDER BY superseded_at DESC, id DESC
                """, this::pastRow, project).forEach(row -> out.add(new ReadableDecision(past(row), answerText(row.saved(), terms))));
        return out;
    }

    /** A decision's row with who replaced or cleared it; people are read after the query (QA BUG-004), in {@link #past}. */
    private record Past(Saved saved, OffsetDateTime at, boolean cleared, UUID by) {}

    private Past pastRow(ResultSet row, int index) throws SQLException {
        return new Past(row(row, index), row.getObject("superseded_at", OffsetDateTime.class), row.getBoolean("cleared"),
                row.getObject("superseded_by", UUID.class));
    }

    /** A replaced or cleared answer (or the current one) as the history shows it. */
    private Decision past(Past row) {
        var view = view(row.saved());
        if (row.at() != null) {
            view.setSupersededAt(row.at());
            view.setCleared(row.cleared());
            view.setSupersededBy(access.user(row.by()));
        }
        return view;
    }

    /** The answer as the app shows it: an option's label, a term's label, the special answers in words. */
    static String answerText(Saved row, Map<String, String> terms) {
        JsonNode answer = row.answer();
        if (answer == null || answer.isNull()) return "Left as it is";
        JsonNode control = row.question() == null ? null : row.question().path("answer");
        String kind = control == null ? "" : Lenient.text(control.path("kind"));
        String value = Lenient.text(answer);
        if (kind.equals("number") && value.equals("flag")) return "Flag the line";
        if (kind.equals("rule") && value.equals("exclude")) return "Exclude from the BoQ";
        if (kind.equals("choice")) {
            for (JsonNode option : control.path("options")) {
                if (option.path("value").equals(answer)) return Lenient.text(option.path("label"), value);
            }
        }
        if (kind.equals("term") || row.kind().equals("unknown_name")) return terms.getOrDefault(value, value);
        return value;
    }

    @Transactional
    public UpsertDecisions200Response save(UUID project, UUID actor, UpsertDecisionsRequest request, boolean dryRun) {
        var scope = dryRun ? projects.require(project, actor) : projects.lock(project, actor, "answerQuestions");
        projects.role(scope, "answerQuestions");
        if (scope.getStatus() == Project.StatusEnum.ARCHIVED) throw BoqAccess.failure(HttpStatus.CONFLICT,
                "project_archived", "The project is archived and read-only.");
        if (request.getDecisions().isEmpty()) throw invalid("invalid_body", "Send at least one decision.");
        var prior = new HashMap<String, Saved>();
        active(project).forEach(row -> prior.put(row.key(), row));
        var seen = new HashSet<String>();
        var updated = new LinkedHashSet<String>();
        var rows = new ArrayList<Saved>();
        var additions = new ArrayList<Saved>();
        // review C-17: a colleague's answer this request changes (asked first in the app, notified on save)
        var replaced = new ArrayList<Saved>();
        OffsetDateTime at = OffsetDateTime.now(ZoneOffset.UTC);
        for (var input : request.getDecisions()) {
            // `answer: null` is an answer (dismiss: leave it, F05 §3); only a missing answer is refused.
            var provided = input.getAnswer();
            String key = input.getQuestionId();
            if (key.isBlank() || !seen.add(key) || !KINDS.contains(input.getKind()) || provided == null || !provided.isPresent()) {
                throw invalid("invalid_body", "Provide a unique question, a supported kind and an answer.");
            }
            Saved existing = prior.get(key);
            JsonNode stored = question(project, key);
            if (stored == null && existing != null) stored = existing.question();
            JsonNode answer = json.tree(provided.get());
            check(key, input.getKind(), answer, stored);
            String note = input.getNote() == null || input.getNote().isBlank() ? null : input.getNote().strip();
            boolean answerChanged = existing == null || !same(existing.answer(), answer);
            if (answerChanged) updated.add(key);
            if (answerChanged && existing != null && existing.actor() != null && !existing.actor().equals(actor)) replaced.add(existing);
            if (!answerChanged && Objects.equals(existing.note(), note)) {
                rows.add(existing);
            } else {
                var addition = new Saved(Ids.newId(), project, key, input.getKind(), answer, note, stored, actor, at, null);
                rows.add(addition);
                additions.add(addition);
            }
        }
        var affected = affected(project, updated);
        if (!dryRun) {
            var dictionary = new ArrayList<ObjectNode>();
            var stale = new ArrayList<String>();
            for (Saved addition : additions) {
                database.update("""
                        UPDATE decisions SET superseded_at = ?, superseded_by = ? WHERE project_id = ? AND question_id = ? AND superseded_at IS NULL
                        """, at, actor, project, addition.key());
                database.update("""
                        INSERT INTO decisions (id, project_id, question_id, kind, answer, question, note, decided_by, decided_at)
                        VALUES (?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?, ?, ?)
                        """, addition.id(), project, addition.key(), addition.kind(), addition.answer().toString(),
                        addition.question() == null ? null : addition.question().toString(), addition.note(), actor, at);
                event(scope, actor, "decision.set", addition, change(prior.get(addition.key()), addition));
                if (!Boolean.FALSE.equals(request.getAddToProjectDictionary()) && promotable(addition)) {
                    dictionary.add(entry(json, addition.key(), addition.answer(), addition.note(), access.user(actor).getName(), at));
                } else if (nameKey(addition.kind(), addition.key()) && updated.contains(addition.key())) {
                    // QA BUG-008: a new answer that isn't written to the project dictionary ("leave it", or the request
                    // keeps it out) doesn't leave the earlier answer's entry there to be applied instead.
                    stale.add(entryId(addition.key()));
                }
            }
            if ((!dictionary.isEmpty() || !stale.isEmpty()) && scope.getProjectDictionaryId() != null) {
                library.publishDictionaryEntries(scope.getProjectDictionaryId(), actor, dictionary, stale, "Project decisions");
            }
            withdraw(affected, actor);
            notifyReplaced(scope, actor, replaced, rows);
        }
        if (!dryRun) affected.forEach(revision -> revision.setStatus(RevisionStatus.DRAFT));
        return new UpsertDecisions200Response(rows.stream().map(this::view).toList(), affected)
                .replacedDecisions(replaced.stream().map(this::view).toList())
                .appliesTo(appliesTo(project, seen));
    }

    @Transactional
    public void clear(UUID id, UUID actor) {
        var row = require(id);
        var project = projects.lock(row.project(), actor, "answerQuestions");
        if (database.update("""
                UPDATE decisions SET superseded_at = now(), superseded_by = ?, cleared = true WHERE id = ? AND superseded_at IS NULL
                """, actor, id) != 1) {
            throw BoqAccess.missing("decision");
        }
        // QA BUG-008: the entry the answer wrote to the project dictionary (`answer:<field>:<raw>`) goes with it, or the
        // next run still reads the name from the dictionary and doesn't ask again. A company dictionary the answer was
        // promoted to keeps its entry: that was a change to the library, made on purpose.
        if (nameKey(row.kind(), row.key()) && project.getProjectDictionaryId() != null) {
            library.publishDictionaryEntries(project.getProjectDictionaryId(), actor, List.of(), List.of(entryId(row.key())), "Answer cleared");
        }
        withdraw(affected(row.project(), Set.of(row.key())), actor);
        event(project, actor, "decision.cleared", row, change(row, null));
        if (row.actor() != null && !row.actor().equals(actor)) notifyReplaced(project, actor, List.of(row), List.of());
    }

    @Transactional
    public PresetVersion promote(UUID id, UUID actor, UUID target) {
        var row = require(id);
        // review D-26 (LEAD-005): owners, admins and library editors promote from any project of the org (the Library's
        // answers across projects); anyone else must see the project first (404), then lacks the role (403).
        UUID org = database.queryForObject("SELECT org_id FROM projects WHERE id = ?", UUID.class, row.project());
        if (!Arrays.asList(AnswerPolicy.GOVERNANCE).contains(orgs.require(org, actor).role())) projects.require(row.project(), actor);
        orgs.lock(org, actor, AnswerPolicy.GOVERNANCE);
        if (library.approvalOn(org)) throw BoqAccess.failure(HttpStatus.CONFLICT, "library_approval_required",
                "Library changes need approval: propose the answer, and another person accepts it.");
        row = require(id);
        if (!promotable(row)) throw BoqAccess.failure(HttpStatus.CONFLICT, "not_promotable", "Only a name answer can be promoted.");
        var head = presets.head(target);
        if (!org.equals(head.org()) || head.layer() != PresetLayer.ORG || head.kind() != PresetKind.DICTIONARY || head.archived()) {
            throw invalid("invalid_preset", "Choose a company dictionary from this organisation.");
        }
        var version = library.publishDictionaryEntries(target, actor, List.of(entry(json, row.key(), row.answer(), row.note(),
                access.user(actor).getName(), OffsetDateTime.now(ZoneOffset.UTC))), "Promoted project decision");
        database.update("UPDATE decisions SET promoted_to_preset_version_id = ? WHERE id = ?", version.getId(), id);
        policy.promoted(id, actor, version.getId());
        event(org, row.project(), actor, "decision.promoted", row, json.object(Map.of("presetVersionId", version.getId(),
                "presetId", target, "version", version.getNumber())).set("answer", row.answer()));
        return version;
    }

    List<QuestionWithDecision> questions(RunCatalog.Entry run, UUID actor) {
        var current = new HashMap<String, Saved>();
        active(run.project()).forEach(row -> current.put(row.key(), row));
        var original = new HashMap<String, JsonNode>();
        var rows = new LinkedHashMap<String, ObjectNode>();
        database.query("SELECT question::text FROM run_questions WHERE run_id = ? ORDER BY sort_index", row -> {
            var question = json.read(row.getString(1), ObjectNode.class);
            rows.put(Lenient.text(question.path("id")), question);
        }, run.run().getId());
        // The questions this run raised that a decision answered (the engine says which, TF-137); a run made before
        // that is known lists every decision of its snapshot, as before.
        var answered = new java.util.HashSet<String>();
        String used = database.queryForObject("SELECT answered_questions::text FROM runs WHERE id = ?", String.class, run.run().getId());
        if (used != null) json.read(used, JsonNode.class).forEach(id -> answered.add(Lenient.text(id)));
        for (JsonNode applied : run.snapshot().path("decisions")) {
            var key = Lenient.text(applied.path("questionId"));
            original.put(key, applied.get("answer"));
            if (applied.path("question").isObject() && (used == null || answered.contains(key)) && !rows.containsKey(key)) {
                rows.put(key, forProject(json.object(applied.path("question"))));
            }
        }
        var ordered = new ArrayList<>(rows.values());
        ordered.sort(Comparator.<ObjectNode, Boolean>comparing(row -> current.containsKey(Lenient.text(row.path("id"))))
                .thenComparing(row -> !Lenient.asBoolean(row.path("blocking"))).thenComparing(row -> Lenient.text(row.path("kind")))
                .thenComparingInt(row -> -Lenient.asInt(row.path("occurrences"))).thenComparing(row -> Lenient.text(row.path("id"))));
        // review D-24: how the org's other projects answered each question, and the firm's answer
        var keys = ordered.stream().map(row -> Lenient.text(row.path("id"))).toList();
        var others = policy.others(run.org(), run.project(), actor, keys);
        var firm = policy.firm(run.org(), keys);
        return ordered.stream().map(row -> {
            String key = Lenient.text(row.path("id"));
            Saved now = current.get(key);
            if (now != null) row.set("decision", json.object(view(now)));
            row.put("answeredAfterRun", !same(original.get(key), now == null ? null : now.answer()));
            var question = json.read(row.toString(), QuestionWithDecision.class);
            var elsewhere = policy.elsewhere(others.get(key), now == null ? null : now.answer(), now != null);
            if (!elsewhere.isEmpty()) question.setOtherAnswers(elsewhere);
            if (firm.containsKey(key)) question.setFirmAnswer(firm.get(key).view());
            return question;
        }).toList();
    }

    private static final Map<String, String> SETTINGS_WORDS = Map.of("geometry", "measured from the geometry",
            "reported", "stated in the file");

    /**
     * A stored question listed again for a run that applied the project's decision on it (review G-105). One the firm's
     * resolution settings had answered (`settingsAnswer`, E-46) is now the project's: the run used the project's
     * answer, so it loses `settingsAnswer` and asks which answer this project uses, the firm's as background
     * (`question.settings_for_project`, the same params). Its id stays (CLAUDE.md rule 9); any other question is
     * listed as it was asked.
     */
    static ObjectNode forProject(ObjectNode stored) {
        if (!stored.hasNonNull("settingsAnswer")) return stored;
        var question = stored.deepCopy();
        String firm = Lenient.text(question.path("settingsAnswer"));
        question.remove("settingsAnswer");
        question.put("code", "question.settings_for_project");
        var params = question.path("params");
        String answer = Lenient.text(params.path("answer"), firm);
        question.put("message", "%d x %s '%s': your firm's resolution settings use the %s %s. Which should this project use?"
                .formatted(Lenient.asInt(params.path("count"), Lenient.asInt(question.path("occurrences"))), Lenient.text(params.path("ifcClass")),
                        Lenient.text(params.path("typeName")), Lenient.text(params.path("quantity")), SETTINGS_WORDS.getOrDefault(answer, answer)));
        return question;
    }

    /** The project's name answers as dictionary entries (review D-39: the setup wizard's "start from a BoQ"). */
    List<ObjectNode> nameEntries(UUID project, UUID actor, OffsetDateTime at) {
        String by = access.user(actor).getName();
        var out = new ArrayList<ObjectNode>();
        for (Saved row : active(project)) {
            if (promotable(row.kind(), row.answer(), row.key())) out.add(entry(json, row.key(), row.answer(), row.note(), by, at));
        }
        return out;
    }

    private List<Saved> active(UUID project) {
        return database.query("""
                SELECT * FROM decisions WHERE project_id = ? AND superseded_at IS NULL ORDER BY decided_at DESC, id DESC
                """, this::row, project);
    }

    private Saved require(UUID id) {
        return database.query("SELECT * FROM decisions WHERE id = ? AND superseded_at IS NULL", this::row, id)
                .stream().findFirst().orElseThrow(() -> BoqAccess.missing("decision"));
    }

    private Saved row(ResultSet row, int index) throws SQLException {
        return new Saved(row.getObject("id", UUID.class), row.getObject("project_id", UUID.class), row.getString("question_id"),
                row.getString("kind"), json.read(row.getString("answer"), JsonNode.class), row.getString("note"),
                json.read(row.getString("question"), JsonNode.class), row.getObject("decided_by", UUID.class),
                row.getObject("decided_at", OffsetDateTime.class), row.getObject("promoted_to_preset_version_id", UUID.class));
    }

    private Decision view(Saved row) {
        var value = json.object(Map.of("id", row.id(), "projectId", row.project(), "questionId", row.key(),
                "kind", row.kind(), "answer", row.answer(), "decidedAt", row.decidedAt()));
        if (row.note() != null) value.put("note", row.note());
        value.put("summary", row.question() == null ? row.key() : Lenient.text(row.question().path("message"), row.key()));
        if (row.question() != null) {
            value.set("answerType", row.question().get("answer"));
            // the question's sentence as the Questions tab writes it (review C-18)
            if (row.question().path("code").isString()) value.put("questionCode", Lenient.text(row.question().path("code")));
            if (row.question().path("params").isObject()) value.set("questionParams", row.question().get("params"));
        }
        if (row.promoted() != null) value.put("promotedToPresetVersionId", row.promoted().toString());
        var actor = access.user(row.actor());
        if (actor != null) value.set("decidedBy", json.object(actor));
        boolean used = Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS (
                    SELECT 1 FROM boqs b JOIN boq_revisions r ON r.id = b.current_revision_id
                    JOIN runs n ON n.id = r.current_run_id
                    WHERE b.project_id = ? AND NOT b.archived AND EXISTS (
                        SELECT 1 FROM jsonb_array_elements(n.input_snapshot->'decisions') d
                        WHERE d->>'questionId' = ? AND d->'answer' = CAST(? AS jsonb)))
                """, Boolean.class, row.project(), row.key(), row.answer().toString()));
        value.put("usedByLatestRuns", used);
        return json.read(value.toString(), Decision.class);
    }

    private JsonNode question(UUID project, String key) {
        return database.query("""
                SELECT q.question::text FROM run_questions q JOIN runs n ON n.id = q.run_id
                JOIN boq_revisions r ON r.id = n.revision_id JOIN boqs b ON b.id = r.boq_id
                WHERE b.project_id = ? AND q.question_id = ? ORDER BY n.created_at DESC LIMIT 1
                """, (row, index) -> json.read(row.getString(1), JsonNode.class), project, key)
                .stream().findFirst().orElse(null);
    }

    private List<RevisionRef> affected(UUID project, Set<String> keys) {
        if (keys.isEmpty()) return List.of();
        var candidates = database.query("""
                SELECT b.id, b.name, r.id AS revision_id, r.label, r.status, r.current_run_id FROM boq_revisions r
                JOIN boqs b ON b.id = r.boq_id WHERE b.project_id = ? AND b.status = 'working' AND NOT b.archived
                    AND r.id = b.current_revision_id AND r.status IN ('in_review', 'approved') ORDER BY r.id
                """, (row, index) -> new Candidate(new RevisionRef(row.getObject("id", UUID.class), row.getString("name"),
                    row.getObject("revision_id", UUID.class), row.getString("label"), RevisionStatus.fromValue(row.getString("status"))),
                    row.getObject("current_run_id", UUID.class)), project);
        return candidates.stream().filter(item -> item.run() != null && keys.stream().anyMatch(key ->
                Boolean.TRUE.equals(database.queryForObject("""
                        SELECT EXISTS(SELECT 1 FROM run_questions WHERE run_id = ? AND question_id = ?)
                           OR EXISTS(SELECT 1 FROM runs n, jsonb_array_elements(n.input_snapshot->'decisions') d
                                     WHERE n.id = ? AND d->>'questionId' = ?)
                        """, Boolean.class, item.run(), key, item.run(), key)))).map(Candidate::revision).toList();
    }

    /**
     * The current versions of the project's working BoQs whose latest run asked or used one of these questions
     * (review C-17): a decision is project-wide, so it applies to each of them.
     */
    private List<RevisionRef> appliesTo(UUID project, Set<String> keys) {
        if (keys.isEmpty()) return List.of();
        String[] ids = keys.toArray(String[]::new);
        return database.query("""
                SELECT b.id, b.name, r.id AS revision_id, r.label, r.status FROM boqs b
                JOIN boq_revisions r ON r.id = b.current_revision_id
                WHERE b.project_id = ? AND b.status = 'working' AND NOT b.archived AND r.current_run_id IS NOT NULL
                    AND (EXISTS (SELECT 1 FROM run_questions q WHERE q.run_id = r.current_run_id AND q.question_id = ANY (?))
                      OR EXISTS (SELECT 1 FROM runs n, jsonb_array_elements(n.input_snapshot->'decisions') d
                                 WHERE n.id = r.current_run_id AND d->>'questionId' = ANY (?)))
                ORDER BY b.name, b.id
                """, (row, index) -> new RevisionRef(row.getObject("id", UUID.class), row.getString("name"),
                    row.getObject("revision_id", UUID.class), row.getString("label"), RevisionStatus.fromValue(row.getString("status"))),
                project, ids, ids);
    }

    /**
     * Each person whose answer was replaced hears it once per request (review C-17): who replaced it, how many, and
     * what the first one was about. In the app only (no email category); the link opens the project's decisions.
     */
    private void notifyReplaced(Project project, UUID actor, List<Saved> replaced, List<Saved> now) {
        var byAuthor = new LinkedHashMap<UUID, List<Saved>>();
        replaced.forEach(row -> byAuthor.computeIfAbsent(row.actor(), key -> new ArrayList<>()).add(row));
        var by = access.user(actor);
        String url = notifications.projectUrl(project.getOrgId(), project.getId()) + "/decisions";
        for (var entry : byAuthor.entrySet()) {
            Saved first = entry.getValue().getFirst();
            var answer = now.stream().filter(row -> row.key().equals(first.key())).findFirst().map(Saved::answer).orElse(null);
            var params = new LinkedHashMap<String, Object>();
            params.put("by", by == null ? "" : by.getName());
            params.put("project", project.getName());
            params.put("count", entry.getValue().size());
            params.put("subject", subject(first.question(), first.key()));
            params.put("previous", text(first.answer()));
            params.put("answer", text(answer));
            notifications.send(entry.getKey(), project.getOrgId(), project.getId(), "decision.replaced", null, params,
                    url, "decision", first.id());
        }
    }

    /** What a question is about, for a person: the raw name, the element type or name, else its id. */
    static String subject(JsonNode question, String key) {
        if (question != null) {
            if (question.path("raw").isString()) return Lenient.text(question.path("raw"));
            JsonNode params = question.path("params");
            for (String field : List.of("typeName", "name", "description")) {
                if (params.path(field).isString() && !Lenient.text(params.path(field)).isBlank()) return Lenient.text(params.path(field));
            }
        }
        return key;
    }

    static String text(JsonNode answer) {
        return answer == null || answer.isNull() ? "" : Lenient.text(answer);
    }

    private void withdraw(List<RevisionRef> revisions, UUID actor) {
        for (var revision : revisions) boqs.withdrawIfReview(access.revision(revision.getRevisionId(), actor), actor, "decision_changed");
    }

    private void check(String key, String kind, JsonNode answer, JsonNode question) {
        if (!(answer.isNull() || answer.isNumber() || answer.isBoolean() || answer.isString())) {
            throw badAnswer(key, "Choose a scalar answer.");
        }
        if (answer.isString() && Lenient.text(answer).length() > MAX_ANSWER) {
            throw invalid("invalid_body", "An answer has at most " + MAX_ANSWER + " characters.");
        }
        if (answer.isNumber() && Lenient.decimalValue(answer).signum() < 0) throw badAnswer(key, "Enter zero or more.");
        if (question == null) return;
        if (!kind.equals(Lenient.text(question.path("kind")))) throw invalid("invalid_body", "The question has a different kind.");
        if (answer.isNull()) return;
        JsonNode control = question.path("answer");
        switch (Lenient.text(control.path("kind"))) {
            case "number" -> {
                if (!answer.isNumber() && !Lenient.text(answer).equals("flag")) throw badAnswer(key, "Enter a number or flag the line.");
            }
            case "choice" -> {
                boolean valid = false;
                for (JsonNode option : control.path("options")) if (option.path("value").equals(answer)) valid = true;
                if (!valid) throw badAnswer(key, "Choose one of the available options.");
            }
            default -> {
                if (!answer.isString() || Lenient.text(answer).isBlank()) throw badAnswer(key, "Choose a non-empty answer.");
            }
        }
    }

    static boolean same(JsonNode a, JsonNode b) {
        if (a != null && b != null && a.isNumber() && b.isNumber()) return Lenient.decimalValue(a).compareTo(Lenient.decimalValue(b)) == 0;
        return Objects.equals(a, b);
    }

    private static boolean promotable(Saved row) {
        return promotable(row.kind(), row.answer(), row.key());
    }

    /** A name answer that can be a dictionary entry: a term for `name:<field>:<raw>`. */
    static boolean promotable(String kind, JsonNode answer, String key) {
        return answer.isString() && nameKey(kind, key);
    }

    /** A name question's key, `name:<field>:<raw>`. */
    private static boolean nameKey(String kind, String key) {
        return kind.equals("unknown_name") && key.startsWith("name:") && key.indexOf(':', 5) > 5;
    }

    /** The id of the dictionary entry an answer to the name question `key` writes: `answer:<field>:<raw>`. */
    private static String entryId(String key) {
        return "answer:" + key.substring(5);
    }

    static ObjectNode entry(StoredJson json, String key, JsonNode answer, String note, String actor, OffsetDateTime at) {
        int separator = key.indexOf(':', 5);
        String field = key.substring(5, separator);
        String raw = key.substring(separator + 1);
        var value = json.object(Map.of("id", "answer:" + field + ":" + raw, "field", field, "match", Map.of("exact", raw),
                "caseSensitive", true, "term", Lenient.text(answer), "source", "user", "createdBy", actor, "createdAt", at.toLocalDate().toString()));
        if (note != null) value.put("note", note);
        return value;
    }

    /**
     * What an answer change was (review D-25, LEAD-006): `before` (the earlier answer) and who gave it (`beforeBy`),
     * `after`, the note. A key is absent when there was nothing (no earlier answer, a clear); an earlier "leave it"
     * (`null`) has `beforeBy` and no `before`, as the API leaves nulls out.
     */
    private ObjectNode change(Saved before, Saved after) {
        var data = json.object(Map.of());
        if (before != null) {
            data.set("before", before.answer());
            var by = access.user(before.actor());
            if (by != null) data.put("beforeBy", by.getName());
        }
        if (after != null) {
            data.set("after", after.answer());
            if (after.note() != null) data.put("note", after.note());
        }
        return data;
    }

    private void event(Project project, UUID actor, String action, Saved decision, ObjectNode data) {
        event(project.getOrgId(), project.getId(), actor, action, decision, data);
    }

    private void event(UUID org, UUID project, UUID actor, String action, Saved decision, ObjectNode data) {
        var details = data.put("questionId", decision.key()).put("kind", decision.kind());
        audit.record(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, project, action, "decision",
                decision.id(), details);
    }

    private static ApiException invalid(String code, String message) {
        return BoqAccess.failure(HttpStatus.BAD_REQUEST, code, message);
    }

    private static ApiException badAnswer(String id, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_answer", message, Map.of("questionId", id));
    }

    private record Candidate(RevisionRef revision, UUID run) {}
}
