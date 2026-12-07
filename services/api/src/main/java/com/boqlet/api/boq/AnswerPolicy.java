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

import static com.boqlet.contract.model.OrgRole.*;

/**
 * Review D-24 (LEAD-003): one firm, consistent answers. The same question answered in the org's other active projects
 * (shown when answering and on the Decisions page), an org report of the questions answered in conflicting ways, and
 * proposals to take a project's answer for the firm: a name answer into a company dictionary, any other answer as the
 * firm's answer to that question. The firm's answer is offered, never applied: only project decisions reach the engine.
 */
@Service
public class AnswerPolicy {
    /** Who decides proposals and reads every project's answers (F05 §6, permissions.md). */
    static final OrgRole[] GOVERNANCE = {OWNER, ADMIN, LIBRARY_EDITOR};
    private static final int MAX_GROUPS = 1000;
    private static final int MAX_PROPOSALS = 500;
    private final JdbcTemplate database;
    private final StoredJson json;
    private final ProjectAccess projects;
    private final OrgAccess orgs;
    private final Library library;
    private final PresetCatalog presets;
    private final BoqAccess access;
    private final AuditWriter audit;
    private final Notifications notifications;

    AnswerPolicy(JdbcTemplate database, StoredJson json, ProjectAccess projects, OrgAccess orgs, Library library,
                 PresetCatalog presets, BoqAccess access, AuditWriter audit, Notifications notifications) {
        this.database = database;
        this.json = json;
        this.projects = projects;
        this.orgs = orgs;
        this.library = library;
        this.presets = presets;
        this.access = access;
        this.audit = audit;
        this.notifications = notifications;
    }

    /** A current answer in another project of the org; `visible` when the reader may know which project. */
    record Other(UUID project, String projectName, boolean visible, JsonNode answer, UUID by, OffsetDateTime at) {}

    /** The current answers to these questions in the org's other active projects (sample projects aside). */
    Map<String, List<Other>> others(UUID org, UUID project, UUID actor, Collection<String> keys) {
        var out = new HashMap<String, List<Other>>();
        if (keys.isEmpty()) return out;
        String[] ids = keys.toArray(String[]::new);
        database.query("""
                SELECT d.question_id, d.answer::text AS answer, d.decided_by, d.decided_at, p.id AS project_id, p.name AS project_name,
                    (EXISTS (SELECT 1 FROM memberships m WHERE m.org_id = p.org_id AND m.user_id = ? AND m.role IN ('owner','admin','library_editor'))
                     OR EXISTS (SELECT 1 FROM project_members pm WHERE pm.project_id = p.id AND pm.user_id = ?)) AS visible
                FROM decisions d JOIN projects p ON p.id = d.project_id
                WHERE p.org_id = ? AND p.id <> ? AND p.status = 'active' AND NOT p.sample AND d.superseded_at IS NULL
                    AND d.question_id = ANY (?)
                ORDER BY lower(p.name), p.id
                """, row -> {
            out.computeIfAbsent(row.getString("question_id"), key -> new ArrayList<>()).add(new Other(
                    row.getObject("project_id", UUID.class), row.getString("project_name"), row.getBoolean("visible"),
                    json.read(row.getString("answer"), JsonNode.class), row.getObject("decided_by", UUID.class),
                    row.getObject("decided_at", OffsetDateTime.class)));
        }, actor, actor, org, project, ids);
        return out;
    }

    /** The answers elsewhere that differ from `current` (all of them when it is null: not answered here). */
    List<AnswerElsewhere> elsewhere(List<Other> others, JsonNode current, boolean answered) {
        if (others == null) return List.of();
        var users = new HashMap<UUID, UserRef>();
        return others.stream().filter(other -> !answered || !Decisions.same(other.answer(), current)).map(other -> {
            var value = json.object(Map.of("decidedAt", other.at()));
            value.set("answer", other.answer());
            if (other.visible()) {
                value.put("projectId", other.project().toString()).put("projectName", other.projectName());
                var by = users.computeIfAbsent(other.by(), access::user);
                if (by != null) value.set("decidedBy", json.object(by));
            }
            return json.convert(value, AnswerElsewhere.class);
        }).toList();
    }

    /** The firm's answer to a question, as shown and as stored. */
    record Firm(FirmAnswer view, JsonNode answer) {}

    /** The firm's answer to each of these questions: the latest accepted proposal of an answer that is not a name. */
    Map<String, Firm> firm(UUID org, Collection<String> keys) {
        var out = new HashMap<String, Firm>();
        if (keys.isEmpty()) return out;
        record Accepted(String question, ObjectNode value, JsonNode answer, UUID by) {}
        var accepted = new ArrayList<Accepted>();
        database.query("""
                SELECT DISTINCT ON (question_id) id, question_id, answer::text AS answer, decided_by, decided_at
                FROM decision_proposals WHERE org_id = ? AND status = 'accepted' AND kind <> 'unknown_name' AND question_id = ANY (?)
                ORDER BY question_id, decided_at DESC, id DESC
                """, row -> {
            var value = json.object(Map.of("proposalId", row.getObject("id", UUID.class), "acceptedAt", row.getObject("decided_at", OffsetDateTime.class)));
            JsonNode answer = json.read(row.getString("answer"), JsonNode.class);
            value.set("answer", answer);
            accepted.add(new Accepted(row.getString("question_id"), value, answer, row.getObject("decided_by", UUID.class)));
        }, org, keys.toArray(String[]::new));
        // People are read after the rows, never from inside the row callback (QA BUG-004: a second connection).
        for (var row : accepted) {
            var by = access.user(row.by());
            if (by != null) row.value().set("acceptedBy", json.object(by));
            out.put(row.question(), new Firm(json.convert(row.value(), FirmAnswer.class), row.answer()));
        }
        return out;
    }

    /** The latest proposal of each of these decisions. */
    Map<UUID, ProposalRef> latest(Collection<UUID> decisions) {
        var out = new HashMap<UUID, ProposalRef>();
        if (decisions.isEmpty()) return out;
        database.query("""
                SELECT DISTINCT ON (decision_id) decision_id, id, status FROM decision_proposals WHERE decision_id::text = ANY (?)
                ORDER BY decision_id, proposed_at DESC, id DESC
                """, row -> {
            out.put(row.getObject("decision_id", UUID.class), new ProposalRef(row.getObject("id", UUID.class),
                    ProposalRef.StatusEnum.fromValue(row.getString("status"))));
        }, (Object) decisions.stream().map(UUID::toString).toArray(String[]::new));
        return out;
    }

    /** Org report (review D-24): every question answered in the org's active projects, conflicts first. */
    public OrgAnswers report(UUID org, UUID actor, boolean conflictsOnly) {
        OrgAccess.checkRole(orgs.require(org, actor).role(), GOVERNANCE);
        record Row(UUID id, String key, String kind, JsonNode answer, JsonNode question, UUID by, OffsetDateTime at,
                   boolean promoted, UUID project, String projectName) {}
        var byQuestion = new LinkedHashMap<String, List<Row>>();
        database.query("""
                SELECT d.id, d.question_id, d.kind, d.answer::text AS answer, d.question::text AS question, d.decided_by,
                    d.decided_at, d.promoted_to_preset_version_id IS NOT NULL AS promoted, p.id AS project_id, p.name AS project_name
                FROM decisions d JOIN projects p ON p.id = d.project_id
                WHERE p.org_id = ? AND p.status = 'active' AND NOT p.sample AND d.superseded_at IS NULL
                ORDER BY d.question_id, lower(p.name), p.id
                """, row -> {
            byQuestion.computeIfAbsent(row.getString("question_id"), key -> new ArrayList<>()).add(new Row(
                    row.getObject("id", UUID.class), row.getString("question_id"), row.getString("kind"),
                    json.read(row.getString("answer"), JsonNode.class), json.read(row.getString("question"), JsonNode.class),
                    row.getObject("decided_by", UUID.class), row.getObject("decided_at", OffsetDateTime.class),
                    row.getBoolean("promoted"), row.getObject("project_id", UUID.class), row.getString("project_name")));
        }, org);
        var firm = firm(org, byQuestion.keySet());
        var open = new HashMap<String, Integer>();
        database.query("SELECT question_id, count(*) FROM decision_proposals WHERE org_id = ? AND status = 'open' GROUP BY question_id",
                row -> { open.put(row.getString(1), row.getInt(2)); }, org);
        var users = new HashMap<UUID, UserRef>();
        var groups = new ArrayList<OrgAnswerGroup>();
        for (var entry : byQuestion.entrySet()) {
            var rows = entry.getValue();
            var answers = new LinkedHashMap<String, ObjectNode>();
            for (Row row : rows) {
                var group = answers.computeIfAbsent(key(row.answer()), ignored -> {
                    var value = json.object(Map.of());
                    value.set("answer", row.answer());
                    value.putArray("decisions");
                    return value;
                });
                var decision = json.object(Map.of("decisionId", row.id(), "projectId", row.project(), "projectName", row.projectName(),
                        "decidedAt", row.at(), "promoted", row.promoted()));
                var by = users.computeIfAbsent(row.by(), access::user);
                if (by != null) decision.set("decidedBy", json.object(by));
                group.withArray("decisions").add(decision);
            }
            Firm firmAnswer = firm.get(entry.getKey());
            boolean conflict = answers.size() > 1 || (firmAnswer != null && rows.stream().anyMatch(row -> !Decisions.same(row.answer(), firmAnswer.answer())));
            if (conflictsOnly && !conflict) continue;
            JsonNode question = rows.stream().map(Row::question).filter(Objects::nonNull).findFirst().orElse(null);
            var value = json.object(Map.of("questionId", entry.getKey(), "kind", rows.getFirst().kind(),
                    "summary", question == null ? entry.getKey() : Lenient.text(question.path("message"), entry.getKey()),
                    "conflict", conflict, "openProposals", open.getOrDefault(entry.getKey(), 0)));
            describe(value, question);
            value.putArray("answers").addAll(answers.values());
            var group = json.convert(value, OrgAnswerGroup.class);
            if (firmAnswer != null) group.setFirmAnswer(firmAnswer.view());
            groups.add(group);
        }
        groups.sort(Comparator.<OrgAnswerGroup, Boolean>comparing(group -> !group.getConflict())
                .thenComparing(group -> -group.getAnswers().stream().mapToInt(answer -> answer.getDecisions().size()).sum())
                .thenComparing(OrgAnswerGroup::getQuestionId));
        boolean truncated = groups.size() > MAX_GROUPS;
        return new OrgAnswers(truncated ? groups.subList(0, MAX_GROUPS) : groups, truncated);
    }

    /** Equal answers share a key (numbers by value). */
    private static String key(JsonNode answer) {
        if (answer != null && answer.isNumber()) return "n:" + Lenient.decimalValue(answer).stripTrailingZeros().toPlainString();
        return String.valueOf(answer);
    }

    private void describe(ObjectNode value, JsonNode question) {
        if (question == null) return;
        if (question.path("code").isString()) value.put("questionCode", Lenient.text(question.path("code")));
        if (question.path("params").isObject()) value.set("questionParams", question.get("params"));
        if (question.has("answer")) value.set("answerType", question.get("answer"));
    }

    @Transactional
    public DecisionProposal propose(UUID decision, UUID actor, String note) {
        var row = current(decision);
        UUID org = orgOf(row.project());
        var role = orgs.require(org, actor).role();
        boolean governs = Arrays.asList(GOVERNANCE).contains(role);
        if (!governs) {
            var project = projects.require(row.project(), actor);
            projects.role(project, "answerQuestions");
        }
        orgs.lock(org, actor);
        row = current(decision);
        if (row.kind().equals("unknown_name") && !Decisions.promotable(row.kind(), row.answer(), row.key())) {
            throw BoqAccess.failure(HttpStatus.CONFLICT, "not_promotable", "This name answer can't go into a dictionary.");
        }
        if (Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM decision_proposals WHERE decision_id = ? AND status = 'open')", Boolean.class, decision))) {
            throw BoqAccess.failure(HttpStatus.CONFLICT, "already_proposed", "This answer is already proposed.");
        }
        String text = note == null || note.isBlank() ? null : note.strip();
        UUID id = Ids.newId();
        database.update("""
                INSERT INTO decision_proposals (id, org_id, project_id, decision_id, question_id, kind, answer, question, note, proposed_by)
                VALUES (?, ?, ?, ?, ?, ?, CAST(? AS jsonb), CAST(? AS jsonb), ?, ?)
                """, id, org, row.project(), decision, row.key(), row.kind(), row.answer().toString(),
                row.question() == null ? null : row.question().toString(), text, actor);
        var data = json.object(Map.of("questionId", row.key(), "kind", row.kind(), "proposalId", id));
        data.set("answer", row.answer());
        audit.record(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, row.project(), "decision.proposed",
                "decision", decision, data);
        var by = access.user(actor);
        String project = database.queryForObject("SELECT name FROM projects WHERE id = ?", String.class, row.project());
        String url = "/" + database.queryForObject("SELECT slug FROM orgs WHERE id = ?", String.class, org) + "/library/answers";
        for (UUID person : deciders(org, actor)) {
            notifications.send(person, org, null, "decision.proposed", null, Map.of("by", by == null ? "" : by.getName(),
                    "project", project, "subject", Decisions.subject(row.question(), row.key()), "answer", Decisions.text(row.answer())),
                    url, "decision_proposal", id);
        }
        return proposal(id);
    }

    /** Library editors decide proposals; an org with none asks its owners and admins. */
    private List<UUID> deciders(UUID org, UUID actor) {
        var editors = database.queryForList("""
                SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
                WHERE m.org_id = ? AND m.role = 'library_editor' AND m.user_id <> ?
                """, UUID.class, org, actor);
        if (!editors.isEmpty()) return editors;
        return database.queryForList("""
                SELECT m.user_id FROM memberships m JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
                WHERE m.org_id = ? AND m.role IN ('owner','admin') AND m.user_id <> ?
                """, UUID.class, org, actor);
    }

    public List<DecisionProposal> list(UUID org, UUID actor, String status) {
        OrgAccess.checkRole(orgs.require(org, actor).role(), GOVERNANCE);
        if (status != null && !Set.of("open", "accepted", "declined").contains(status)) {
            throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_query", "Status is open, accepted or declined.");
        }
        return database.query("""
                SELECT p.*, pr.name AS project_name FROM decision_proposals p LEFT JOIN projects pr ON pr.id = p.project_id
                WHERE p.org_id = ? AND (CAST(? AS text) IS NULL OR p.status = ?) ORDER BY p.proposed_at DESC, p.id DESC LIMIT ?
                """, this::proposalRow, org, status, status, MAX_PROPOSALS).stream().map(this::view).toList();
    }

    @Transactional
    public DecisionProposal accept(UUID id, UUID actor, UUID dictionary) {
        var proposal = open(id, actor);
        // review D-27: with "Library changes need approval" on, someone other than the proposer accepts
        if (proposal.by().equals(actor) && library.approvalOn(proposal.org())) throw new ApiException(HttpStatus.FORBIDDEN,
                "four_eyes", "Someone other than the person who proposed it accepts it.", Map.of("required", "library_editor"));
        UUID version = null;
        if (proposal.kind().equals("unknown_name")) {
            if (dictionary == null) throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_body", "Choose a company dictionary.");
            var head = presets.head(dictionary);
            if (!proposal.org().equals(head.org()) || head.layer() != PresetLayer.ORG || head.kind() != PresetKind.DICTIONARY || head.archived()) {
                throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_preset", "Choose a company dictionary from this organisation.");
            }
            var by = access.user(actor);
            version = library.publishDictionaryEntries(dictionary, actor, List.of(Decisions.entry(json, proposal.key(), proposal.answer(),
                    proposal.note(), by == null ? "" : by.getName(), OffsetDateTime.now(ZoneOffset.UTC))), "Accepted proposal").getId();
            if (proposal.decision() != null) {
                database.update("""
                        UPDATE decisions SET promoted_to_preset_version_id = ? WHERE id = ? AND superseded_at IS NULL AND answer = CAST(? AS jsonb)
                        """, version, proposal.decision(), proposal.answer().toString());
            }
        }
        database.update("""
                UPDATE decision_proposals SET status = 'accepted', decided_by = ?, decided_at = now(), preset_version_id = ? WHERE id = ?
                """, actor, version, id);
        var data = json.object(Map.of("questionId", proposal.key(), "kind", proposal.kind(), "proposalId", id));
        data.set("answer", proposal.answer());
        if (version != null) data.put("presetVersionId", version.toString());
        decided(proposal, actor, "decision.proposal_accepted", data, Map.of());
        return proposal(id);
    }

    @Transactional
    public DecisionProposal decline(UUID id, UUID actor, String reason) {
        var proposal = open(id, actor);
        String text = reason == null || reason.isBlank() ? null : reason.strip();
        database.update("UPDATE decision_proposals SET status = 'declined', decided_by = ?, decided_at = now(), reason = ? WHERE id = ?",
                actor, text, id);
        var data = json.object(Map.of("questionId", proposal.key(), "kind", proposal.kind(), "proposalId", id));
        if (text != null) data.put("reason", text);
        decided(proposal, actor, "decision.proposal_declined", data, text == null ? Map.of() : Map.of("reason", text));
        return proposal(id);
    }

    /** A promotion settles the decision's open proposal (it was taken). */
    void promoted(UUID decision, UUID actor, UUID version) {
        database.update("""
                UPDATE decision_proposals SET status = 'accepted', decided_by = ?, decided_at = now(), preset_version_id = ?
                WHERE decision_id = ? AND status = 'open'
                """, actor, version, decision);
    }

    private void decided(Stored proposal, UUID actor, String action, ObjectNode data, Map<String, String> extra) {
        audit.record(new RequestContext(actor, null, proposal.org(), null), AuditWriter.ActorKind.USER, proposal.project(), action,
                "decision_proposal", proposal.id(), data);
        if (proposal.by().equals(actor)) return;
        var by = access.user(actor);
        var params = new LinkedHashMap<String, Object>(Map.of("by", by == null ? "" : by.getName(),
                "subject", Decisions.subject(proposal.question(), proposal.key()), "answer", Decisions.text(proposal.answer())));
        params.putAll(extra);
        String slug = database.queryForObject("SELECT slug FROM orgs WHERE id = ?", String.class, proposal.org());
        String url = proposal.project() == null ? "/" + slug + "/projects" : "/" + slug + "/projects/" + proposal.project() + "/decisions";
        notifications.send(proposal.by(), proposal.org(), null, action, null, params, url, "decision_proposal", proposal.id());
    }

    private record Stored(UUID id, UUID org, UUID project, UUID decision, String key, String kind, JsonNode answer,
                          JsonNode question, String note, UUID by, String status) {}

    private Stored open(UUID id, UUID actor) {
        var proposal = stored(id).orElseThrow(() -> BoqAccess.missing("proposal"));
        orgs.lock(proposal.org(), actor, GOVERNANCE);
        proposal = stored(id).orElseThrow(() -> BoqAccess.missing("proposal"));
        if (!proposal.status().equals("open")) {
            throw BoqAccess.failure(HttpStatus.CONFLICT, "proposal_closed", "The proposal was already decided.");
        }
        return proposal;
    }

    private Optional<Stored> stored(UUID id) {
        return database.query("SELECT * FROM decision_proposals WHERE id = ?", (row, index) -> new Stored(
                row.getObject("id", UUID.class), row.getObject("org_id", UUID.class), row.getObject("project_id", UUID.class),
                row.getObject("decision_id", UUID.class), row.getString("question_id"), row.getString("kind"),
                json.read(row.getString("answer"), JsonNode.class), json.read(row.getString("question"), JsonNode.class),
                row.getString("note"), row.getObject("proposed_by", UUID.class), row.getString("status")), id).stream().findFirst();
    }

    private DecisionProposal proposal(UUID id) {
        return database.query("""
                SELECT p.*, pr.name AS project_name FROM decision_proposals p LEFT JOIN projects pr ON pr.id = p.project_id WHERE p.id = ?
                """, this::proposalRow, id).stream().map(this::view).toList().getFirst();
    }

    /** A proposal's row; the people on it are read afterwards ({@link #view}), not while the row is open (QA BUG-004). */
    private record ProposalRow(ObjectNode value, UUID proposedBy, UUID decidedBy) {}

    private DecisionProposal view(ProposalRow row) {
        var by = access.user(row.proposedBy());
        if (by != null) row.value().set("proposedBy", json.object(by));
        var decider = access.user(row.decidedBy());
        if (decider != null) row.value().set("decidedBy", json.object(decider));
        return json.convert(row.value(), DecisionProposal.class);
    }

    private ProposalRow proposalRow(ResultSet row, int index) throws SQLException {
        JsonNode question = json.read(row.getString("question"), JsonNode.class);
        String key = row.getString("question_id");
        var value = json.object(Map.of("id", row.getObject("id", UUID.class), "questionId", key, "kind", row.getString("kind"),
                "summary", question == null ? key : Lenient.text(question.path("message"), key),
                "proposedAt", row.getObject("proposed_at", OffsetDateTime.class), "status", row.getString("status")));
        value.set("answer", json.read(row.getString("answer"), JsonNode.class));
        describe(value, question);
        if (row.getObject("project_id") != null) value.put("projectId", row.getObject("project_id", UUID.class).toString());
        if (row.getString("project_name") != null) value.put("projectName", row.getString("project_name"));
        if (row.getObject("decision_id") != null) value.put("decisionId", row.getObject("decision_id", UUID.class).toString());
        if (row.getString("note") != null) value.put("note", row.getString("note"));
        if (row.getString("reason") != null) value.put("reason", row.getString("reason"));
        if (row.getObject("preset_version_id") != null) value.put("presetVersionId", row.getObject("preset_version_id", UUID.class).toString());
        if (row.getObject("decided_at") != null) value.set("decidedAt", json.tree(row.getObject("decided_at", OffsetDateTime.class)));
        return new ProposalRow(value, row.getObject("proposed_by", UUID.class), row.getObject("decided_by", UUID.class));
    }

    private Decisions.Saved current(UUID decision) {
        return database.query("SELECT * FROM decisions WHERE id = ? AND superseded_at IS NULL", (row, index) -> new Decisions.Saved(
                row.getObject("id", UUID.class), row.getObject("project_id", UUID.class), row.getString("question_id"),
                row.getString("kind"), json.read(row.getString("answer"), JsonNode.class), row.getString("note"),
                json.read(row.getString("question"), JsonNode.class), row.getObject("decided_by", UUID.class),
                row.getObject("decided_at", OffsetDateTime.class), row.getObject("promoted_to_preset_version_id", UUID.class)),
                decision).stream().findFirst().orElseThrow(() -> BoqAccess.missing("decision"));
    }

    private UUID orgOf(UUID project) {
        return database.queryForObject("SELECT org_id FROM projects WHERE id = ?", UUID.class, project);
    }
}
