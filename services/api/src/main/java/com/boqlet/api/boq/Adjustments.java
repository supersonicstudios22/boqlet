package com.boqlet.api.boq;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.library.PresetCatalog;
import com.boqlet.api.realtime.Realtime;
import com.boqlet.contract.model.*;
import java.math.BigDecimal;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.ObjectNode;

@Service
class Adjustments {
    /** At most this many lines' before and after values in one audit event (review D-25); `more` counts the rest. */
    private static final int AUDITED_CHANGES = 100;
    /** A manual line's ID becomes its line key; the whole item is bounded like a line description (TF-174). */
    private static final int MAX_MANUAL_ID = 200;
    private static final int MAX_MANUAL_ITEM = 20_000;
    private final JdbcTemplate database;
    private final StoredJson json;
    private final BoqAccess access;
    private final Boqs boqs;
    private final BoqInputs inputs;
    private final PresetCatalog catalog;
    private final AuditWriter audit;
    private final Realtime realtime;
    private final com.boqlet.api.worker.WorkerClient worker;

    Adjustments(JdbcTemplate database, StoredJson json, BoqAccess access, Boqs boqs, BoqInputs inputs,
                PresetCatalog catalog, AuditWriter audit, Realtime realtime, com.boqlet.api.worker.WorkerClient worker) {
        this.worker = worker;
        this.database = database;
        this.json = json;
        this.access = access;
        this.boqs = boqs;
        this.inputs = inputs;
        this.catalog = catalog;
        this.audit = audit;
        this.realtime = realtime;
    }

    List<LineOverride> overrides(UUID boq, UUID actor) {
        var scope = access.bill(boq, actor);
        if (scope.revision().status() == RevisionStatus.ISSUED && scope.revision().frozen() != null) {
            return scope.revision().frozen().getAdjustments().getOverrides();
        }
        return inputs.overrides(boq, true).stream().map(doc -> json.read(doc.toString(), LineOverride.class)).toList();
    }

    List<ManualItemRecord> manual(UUID boq, UUID actor) {
        var scope = access.bill(boq, actor);
        if (scope.revision().status() == RevisionStatus.ISSUED && scope.revision().frozen() != null) {
            return scope.revision().frozen().getAdjustments().getManualItems();
        }
        return inputs.manualItems(boq, true).stream().map(doc -> json.read(doc.toString(), ManualItemRecord.class)).toList();
    }

    @Transactional
    public LineOverride write(UUID boq, UUID actor, LineOverrideInput input) {
        var scope = edit(boq, actor);
        var normalized = override(new Codes(scope), input);
        var before = priorEdits(boq, List.of(input.getLineKey()));
        atEdit(scope, List.of(normalized), before);
        UUID id = storeOverride(boq, actor, normalized);
        var data = json.object(Map.of("lineKey", input.getLineKey(), "lineKeys", List.of(input.getLineKey())));
        data.set("changes", changes(scope, before, Map.of(input.getLineKey(), normalized)));
        change(scope, actor, "line.edited", data);
        return findOverride(boq, id);
    }

    @Transactional
    public ApplyLineEdits200Response batch(UUID boq, UUID actor, ApplyLineEditsRequest input) {
        // QA BUG-001: whatever the batch's size it costs the same statements. The codes on offer, the engine's
        // quantities, the IDs already taken and the answer are each one read, and the lines are stored as one batch
        // each: per line they made a 5,000-row import hold its transaction (and what it locks) for minutes.
        var scope = edit(boq, actor);
        var codes = new Codes(scope);
        var overrides = new LinkedHashMap<String, ObjectNode>();
        for (var row : safe(input.getOverrides())) {
            var edit = override(codes, row);
            if (overrides.putIfAbsent(Lenient.text(edit.path("lineKey")), edit) != null) {
                throw bad("invalid_body", "A line is edited twice in the same request.");
            }
        }
        var manual = new LinkedHashMap<String, ObjectNode>();
        for (var row : safe(input.getManualItems())) {
            var edit = manual(codes, row);
            if (manual.putIfAbsent(Lenient.text(edit.path("item").path("id")), edit) != null) {
                throw duplicateManual();
            }
        }
        formulas(manual.values());
        if (!manual.isEmpty() && Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM manual_items WHERE boq_id = ? AND item->'item'->>'id' = ANY (?))
                """, Boolean.class, boq, manual.keySet().toArray(String[]::new)))) throw duplicateManual();
        var edited = new LinkedHashSet<>(overrides.keySet());
        edited.addAll(safe(input.getRemoveOverrideLineKeys()));
        var before = priorEdits(boq, edited);
        atEdit(scope, overrides.values(), before);
        UUID job = input.getImportJobId();
        if (job != null && !Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM jobs j JOIN boq_revisions r ON r.id = j.subject_id
                    WHERE j.id = ? AND j.type = 'import_boq_edits' AND r.boq_id = ?)
                """, Boolean.class, job, boq))) {
            throw bad("invalid_body", "The import job is not one of this BoQ's.");
        }
        // QA BUG-003: an import's proposal carries only the fields changed in the workbook, so it is laid over the
        // line's stored edit. Any other batch sends each line's whole edit (the sheet restores a field by leaving it out).
        if (job != null) overrides.replaceAll((line, edit) -> over(before.get(line), edit));
        if (!safe(input.getRemoveOverrideLineKeys()).isEmpty()) {
            database.update("DELETE FROM line_overrides WHERE boq_id = ? AND line_key = ANY (?)", boq,
                    input.getRemoveOverrideLineKeys().toArray(String[]::new));
        }
        database.batchUpdate(STORE_OVERRIDE, overrides.values().stream()
                .map(edit -> new Object[]{Ids.newId(), boq, Lenient.text(edit.path("lineKey")), edit.toString(), actor}).toList());
        var added = new ArrayList<UUID>();
        database.batchUpdate("INSERT INTO manual_items (id, boq_id, item, created_by) VALUES (?, ?, CAST(? AS jsonb), ?)",
                manual.values().stream().map(item -> {
                    added.add(Ids.newId());
                    return new Object[]{added.getLast(), boq, item.toString(), actor};
                }).toList());
        var keys = new LinkedHashSet<>(edited);
        keys.addAll(manual.keySet());
        var after = new LinkedHashMap<String, ObjectNode>(overrides);
        safe(input.getRemoveOverrideLineKeys()).forEach(line -> after.putIfAbsent(line, null));
        var data = json.object(Map.of("lines", overrides.size(), "manualLines", added.size(), "lineKeys", keys));
        data.set("changes", changes(scope, before, after));
        if (!manual.isEmpty()) {
            var items = data.putArray("manualItems");
            manual.values().stream().limit(AUDITED_CHANGES).forEach(item -> items.add(item.get("item")));
        }
        // review D-25: an Excel import's edits say so (F12), with the job they came from
        if (job != null) data.put("importJobId", job.toString());
        change(scope, actor, job != null ? "edits.imported" : "line.edited", data);
        // The answer from one read of each list (it was one read per line: N lines, N² documents).
        var storedEdits = overrides.isEmpty() ? Map.<String, ObjectNode>of() : by(inputs.overrides(boq, true), "lineKey");
        var storedItems = added.isEmpty() ? Map.<String, ObjectNode>of() : by(inputs.manualItems(boq, true), "id");
        return new ApplyLineEdits200Response()
                .overrides(overrides.keySet().stream().map(line -> json.read(storedEdits.get(line).toString(), LineOverride.class)).toList())
                .manualItems(added.stream().map(id -> json.read(storedItems.get(id.toString()).toString(), ManualItemRecord.class)).toList());
    }

    private static Map<String, ObjectNode> by(List<ObjectNode> documents, String field) {
        var out = new HashMap<String, ObjectNode>();
        for (ObjectNode document : documents) out.put(Lenient.text(document.path(field)), document);
        return out;
    }

    @Transactional
    public void removeOverride(UUID id, UUID actor) {
        UUID boq = target(id, "line_overrides");
        var scope = edit(boq, actor);
        var prior = database.query("SELECT line_key, edit::text FROM line_overrides WHERE id = ?",
                (row, index) -> Map.entry(row.getString(1), json.read(row.getString(2), ObjectNode.class)), id)
                .stream().findFirst().orElseThrow(() -> BoqAccess.missing("line edit"));
        database.update("DELETE FROM line_overrides WHERE id = ?", id);
        String key = prior.getKey();
        var data = json.object(Map.of("overrideId", id, "lineKeys", List.of(key)));
        var after = new HashMap<String, ObjectNode>();
        after.put(key, null);
        data.set("changes", changes(scope, Map.of(key, prior.getValue()), after));
        change(scope, actor, "line.restored", data);
    }

    @Transactional
    public ManualItemRecord add(UUID boq, UUID actor, ManualItemInput input) {
        var scope = edit(boq, actor);
        var item = manual(new Codes(scope), input);
        formulas(List.of(item));
        free(boq, item, null);
        UUID id = storeManual(boq, null, actor, item);
        var data = json.object(Map.of("manualItemId", id, "lineKeys", List.of(input.getItem().get("id"))));
        data.set("after", item.get("item"));
        change(scope, actor, "manual_line.added", data);
        return findManual(boq, id);
    }

    @Transactional
    public ManualItemRecord update(UUID id, UUID actor, ManualItemInput input) {
        UUID boq = target(id, "manual_items");
        var scope = edit(boq, actor);
        var before = manualItem(id);
        var item = manual(new Codes(scope), input);
        formulas(List.of(item));
        free(boq, item, id);
        storeManual(boq, id, actor, item);
        var data = json.object(Map.of("manualItemId", id, "lineKeys", List.of(input.getItem().get("id"))));
        if (before != null) data.set("before", before);
        data.set("after", item.get("item"));
        change(scope, actor, "manual_line.updated", data);
        return findManual(boq, id);
    }

    @Transactional
    public void removeManual(UUID id, UUID actor) {
        UUID boq = target(id, "manual_items");
        var scope = edit(boq, actor);
        var before = manualItem(id);
        String key = database.query("DELETE FROM manual_items WHERE id = ? RETURNING item->'item'->>'id'",
                (row, index) -> row.getString(1), id).stream().findFirst().orElseThrow(() -> BoqAccess.missing("manual item"));
        var data = json.object(Map.of("manualItemId", id, "lineKeys", List.of(key)));
        if (before != null) data.set("before", before);
        change(scope, actor, "manual_line.removed", data);
    }

    @Transactional
    public BoqPresence presence(UUID boq, UUID actor, String line) {
        var scope = access.bill(boq, actor);
        database.update("""
                INSERT INTO boq_presence (boq_id, user_id, line_key, expires_at) VALUES (?, ?, ?, now() + interval '45 seconds')
                ON CONFLICT (boq_id, user_id) DO UPDATE SET line_key = excluded.line_key, expires_at = excluded.expires_at
                """, boq, actor, line);
        var presence = present(scope);
        realtime.project(scope.project().getOrgId(), scope.project().getId(), "boq.presence", presence);
        return presence;
    }

    private BoqPresence present(BoqAccess.Scope scope) {
        return new BoqPresence(scope.bill().id(), database.query("""
                SELECT p.user_id, u.name, p.line_key FROM boq_presence p JOIN users u ON u.id = p.user_id
                JOIN memberships m ON m.user_id = p.user_id AND m.org_id = ?
                LEFT JOIN project_members pm ON pm.project_id = ? AND pm.user_id = p.user_id
                WHERE p.boq_id = ? AND p.expires_at > now() AND u.deleted_at IS NULL
                    AND (m.role IN ('owner','admin') OR pm.user_id IS NOT NULL) ORDER BY u.name, u.id
                """, (row, index) -> new BoqPresenceUsersInner(row.getObject("user_id", UUID.class), row.getString("name"))
                .lineKey(row.getString("line_key")), scope.project().getOrgId(), scope.project().getId(), scope.bill().id()));
    }

    @Transactional
    public void leave(UUID boq, UUID actor) {
        var scope = access.bill(boq, actor);
        if (database.update("DELETE FROM boq_presence WHERE boq_id = ? AND user_id = ?", boq, actor) > 0) {
            realtime.project(scope.project().getOrgId(), scope.project().getId(), "boq.presence", present(scope));
        }
    }

    private BoqAccess.Scope edit(UUID boq, UUID actor) {
        var scope = access.lockBill(boq, actor, "editLines");
        access.checkOpen(scope, true);
        return scope;
    }

    private ObjectNode override(Codes codes, LineOverrideInput input) {
        String key = required(input.getLineKey(), "A line edit needs a line key.");
        var output = json.object(Map.of("lineKey", key));
        boolean suppliedQuantity = input.getQuantity().isPresent();
        if (suppliedQuantity) {
            var quantity = input.getQuantity().get();
            if (quantity == null) output.putNull("quantity");
            else if (quantity.signum() < 0) throw bad("invalid_quantity", "Enter a quantity of zero or more.");
            else output.put("quantity", inRange(quantity));
        }
        if (input.getUnit() != null) {
            if (!suppliedQuantity) throw BoqAccess.failure(HttpStatus.CONFLICT, "unit_needs_quantity", "A unit change needs a quantity.");
            output.put("unit", Units.require(required(input.getUnit(), "The unit can't be empty.")));
        }
        if (input.getDescription() != null) output.put("description", required(input.getDescription(), "The description can't be empty."));
        if (input.getCodes() != null && !input.getCodes().isEmpty()) {
            codes.check(input.getCodes());
            output.set("codes", json.object(input.getCodes()));
        }
        if (input.getSortAfter().isPresent()) {
            String after = input.getSortAfter().get();
            if (key.equals(after)) throw bad("invalid_body", "A line cannot follow itself.");
            output.put("sortAfter", after);
        }
        boolean exclude = Boolean.TRUE.equals(input.getExcluded());
        if (exclude) output.put("excluded", true);
        if (output.size() == 1) throw bad("invalid_body", "There is no change to save.");
        if ((exclude || suppliedQuantity) && (input.getReason() == null || input.getReason().isBlank())) {
            throw bad("reason_required", "A quantity edit or exclusion needs a reason.");
        }
        if (input.getReason() != null && !input.getReason().isBlank()) output.put("reason", input.getReason().strip());
        return output;
    }

    /**
     * An edit laid over the line's stored one (QA BUG-003): the fields it carries replace the stored ones, a code per
     * classification, and everything else stays: the quantity edit with its reason and the engine quantity it was made
     * on, the exclusion, the text, the place.
     */
    private static ObjectNode over(ObjectNode stored, ObjectNode edit) {
        if (stored == null) return edit;
        ObjectNode merged = stored.deepCopy();
        edit.properties().forEach(field -> {
            if (field.getKey().equals("codes") && merged.path("codes").isObject()) {
                ((ObjectNode) merged.get("codes")).setAll((ObjectNode) field.getValue());
            } else {
                merged.set(field.getKey(), field.getValue());
            }
        });
        return merged;
    }

    /**
     * What an edit keeps of its line in the run it was made on, in one read for all the edits.
     *
     * <p>Review D-36 (BR-09): a quantity edit keeps the engine's quantity of the line (the engine's own value, under
     * any earlier edit), so a later run can say when the model moved it. Unknown (no run, or a line the run doesn't
     * have) leaves it out: such an edit is never called stale.
     *
     * <p>QA BUG-076: every edit keeps the line's description as the run showed it ({@code descriptionAtEdit}), so the
     * question about an edit whose line is gone names the line and not its key. A line the run doesn't have keeps the
     * description its stored edit had ({@code before}); an edit of a key no run had has none.
     */
    private void atEdit(BoqAccess.Scope scope, Collection<ObjectNode> edits, Map<String, ObjectNode> before) {
        var byLine = new HashMap<String, ObjectNode>();
        for (ObjectNode edit : edits) {
            String line = Lenient.text(edit.path("lineKey"));
            byLine.put(line, edit);
            ObjectNode stored = before.get(line);
            if (stored != null && stored.hasNonNull("descriptionAtEdit")) edit.set("descriptionAtEdit", stored.get("descriptionAtEdit"));
        }
        UUID run = scope.revision().run();
        if (run == null || byLine.isEmpty()) return;
        database.query("""
                SELECT line_key, CASE WHEN jsonb_exists(line->'overridden'->'fields', 'quantity') THEN line->'overridden'->'engineQuantity'
                            ELSE line->'quantity' END, line->>'description'
                FROM run_lines WHERE run_id = ? AND line_key = ANY (?)
                """, row -> {
            ObjectNode output = byLine.get(row.getString(1));
            if (output.has("quantity")) {
                JsonNode value = json.read(row.getString(2), JsonNode.class);
                if (value == null || value.isNull()) output.putNull("engineQuantityAtEdit");
                else if (value.isNumber()) output.set("engineQuantityAtEdit", value);
            }
            String description = row.getString(3);
            if (description != null && !description.isBlank()) output.put("descriptionAtEdit", description);
        }, run, byLine.keySet().toArray(String[]::new));
    }

    /** A manual line as it is stored, checked; whether its ID is free is the caller's check ({@link #free}, or the batch's). */
    private ObjectNode manual(Codes codes, ManualItemInput input) {
        var item = json.object(input.getItem());
        // The item is an engine document (Map in the generated DTO), so the contract's limits can't reach it (TF-174).
        if (Lenient.text(item.path("id")).length() > MAX_MANUAL_ID || item.toString().length() > MAX_MANUAL_ITEM) {
            throw bad("invalid_body", "A manual line has an ID of at most " + MAX_MANUAL_ID + " characters and at most "
                    + MAX_MANUAL_ITEM + " characters in all.");
        }
        shape(item);
        required(Lenient.text(item.path("id")), "A manual line needs an ID.");
        required(Lenient.text(item.path("description")), "A manual line needs a description.");
        required(Lenient.text(item.path("unit")), "A manual line needs a unit.");
        Units.require(Lenient.text(item.path("unit")));
        required(Lenient.text(item.path("kind")), "A manual line needs a kind.");
        if (item.hasNonNull("quantity") && (!item.get("quantity").isNumber() || Lenient.decimalValue(item.get("quantity")).signum() < 0)) {
            throw bad("invalid_quantity", "Enter a quantity of zero or more.");
        }
        for (String number : List.of("quantity", "amount")) if (item.path(number).isNumber()) inRange(Lenient.decimalValue(item.get(number)));
        var output = json.object(Map.of("item", item));
        if (input.getCodes() != null && !input.getCodes().isEmpty()) {
            codes.check(input.getCodes());
            output.set("codes", json.object(input.getCodes()));
        }
        if (input.getSortHint() != null) output.put("sortHint", input.getSortHint());
        return output;
    }

    /**
     * The formulas of manual lines about to be stored are read by the engine's own parser (rule 4: no second
     * evaluator here), all in one call; one it can't read is {@code 400 invalid_formula} naming the lines
     * (QA BUG-030: it was stored, and every later run failed on it).
     */
    private void formulas(Collection<ObjectNode> manual) {
        var items = manual.stream().map(row -> row.path("item")).filter(item -> item.path("formula").isString()).toList();
        if (items.isEmpty()) return;
        var checked = worker.rpc("expr-check", Map.of("context", "line",
                "exprs", items.stream().map(item -> Lenient.text(item.path("formula"))).toList()), JsonNode.class);
        var results = checked == null ? null : checked.path("results");
        if (results == null || !results.isArray() || results.size() != items.size()) {
            throw BoqAccess.failure(HttpStatus.SERVICE_UNAVAILABLE, "engine_unavailable", "The formula could not be checked; try again.");
        }
        var unread = new ArrayList<Map<String, Object>>();
        for (int i = 0; i < items.size(); i++) {
            if (results.get(i).isString()) {
                unread.add(Map.of("id", Lenient.text(items.get(i).path("id")), "formula", Lenient.text(items.get(i).path("formula")),
                        "problem", Lenient.text(results.get(i))));
            }
        }
        if (unread.isEmpty()) return;
        throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_formula",
                unread.size() == 1 ? "The formula of manual line " + unread.get(0).get("id") + " can't be read."
                        : "The formulas of " + unread.size() + " manual lines can't be read.",
                Map.of("items", unread, "problems", unread.stream().map(item -> item.get("problem")).toList()));
    }

    /** No other manual line of the BoQ (than `id`, when it is being changed) has this one's ID. */
    private void free(UUID boq, ObjectNode manual, UUID id) {
        if (Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM manual_items WHERE boq_id = ? AND item->'item'->>'id' = ?
                    AND id IS DISTINCT FROM CAST(? AS uuid))
                """, Boolean.class, boq, Lenient.text(manual.path("item").path("id")), id))) throw duplicateManual();
    }

    private static final Set<String> MANUAL_FIELDS = Set.of("id", "codes", "kind", "description", "unit", "quantity",
            "formula", "amount", "tags", "enabled");
    private static final Set<String> MANUAL_KINDS = Set.of("preliminary", "provisional_sum", "lump_sum", "daywork", "other");

    /**
     * The engine's `ManualItem` shape (rule-set.schema.json), checked here so a bad item is refused when it is
     * added, not by every later run (TF-075). Optional fields sent as null are left out.
     */
    private static void shape(ObjectNode item) {
        var nulls = new ArrayList<String>();
        item.propertyNames().forEach(field -> {
            if (!MANUAL_FIELDS.contains(field)) throw bad("invalid_body", "A manual line has no field " + field + ".");
            if (item.get(field).isNull() && !Set.of("id", "kind", "description", "unit").contains(field)) nulls.add(field);
        });
        item.remove(nulls);
        if (!item.path("id").isString() || !item.path("unit").isString()) throw bad("invalid_body", "A manual line needs a text ID and unit.");
        if (!MANUAL_KINDS.contains(Lenient.text(item.path("kind")))) {
            throw bad("invalid_body", "A manual line's kind is one of " + String.join(", ", new java.util.TreeSet<>(MANUAL_KINDS)) + ".");
        }
        if (!(item.path("description").isString() || param(item.path("description")))) throw bad("invalid_body", "A manual line needs a text description.");
        for (String number : List.of("quantity", "amount")) {
            if (item.has(number) && !(item.get(number).isNumber() || param(item.get(number)))) throw bad("invalid_body", "A manual line's " + number + " is a number.");
        }
        if (item.has("formula") && !(item.get("formula").isString() || param(item.get("formula")))) throw bad("invalid_body", "A manual line's formula is text.");
        if (item.has("enabled") && !(item.get("enabled").isBoolean() || param(item.get("enabled")))) throw bad("invalid_body", "A manual line's enabled is true or false.");
        if (item.has("tags") && !(item.get("tags").isArray() && java.util.stream.StreamSupport.stream(item.get("tags").spliterator(), false).allMatch(JsonNode::isString))) {
            throw bad("invalid_body", "A manual line's tags are texts.");
        }
        if (item.has("codes") && !(item.get("codes").isObject() && java.util.stream.StreamSupport.stream(item.get("codes").spliterator(), false).allMatch(JsonNode::isString))) {
            throw bad("invalid_body", "A manual line's codes are texts by classification.");
        }
    }

    /** A slot filled from the rule set's params: `{"param": "name"}`. */
    private static boolean param(JsonNode value) {
        return value.isObject() && value.size() == 1 && value.path("param").isString();
    }

    /** The codes the BoQ's classifications offer, read when a line first names one and once for a whole request. */
    private final class Codes {
        private final BoqAccess.Scope scope;
        private Map<String, Set<String>> available;

        Codes(BoqAccess.Scope scope) { this.scope = scope; }

        void check(Map<String, String> values) {
            if (available == null) {
                available = new HashMap<>();
                for (UUID version : scope.revision().inputs().getClassificationVersionIds()) {
                    JsonNode list = catalog.version(version).doc().path("codeList");
                    var codes = new HashSet<String>();
                    for (JsonNode code : list.path("codes")) codes.add(Lenient.text(code.path("code")));
                    available.put(Lenient.text(list.path("id")), codes);
                }
            }
            values.forEach((system, code) -> {
                if (!available.getOrDefault(system, Set.of()).contains(code)) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "unknown_code", "The code is unavailable in this BoQ.",
                            Map.of("system", system, "code", code));
                }
            });
        }
    }

    private static final String STORE_OVERRIDE = """
            INSERT INTO line_overrides (id, boq_id, line_key, edit, created_by)
            VALUES (?, ?, ?, CAST(? AS jsonb), ?)
            ON CONFLICT (boq_id, line_key) DO UPDATE SET edit = excluded.edit, created_by = excluded.created_by,
                updated_at = now()
            """;

    private UUID storeOverride(UUID boq, UUID actor, ObjectNode edit) {
        return database.queryForObject(STORE_OVERRIDE + " RETURNING id", UUID.class, Ids.newId(), boq,
                Lenient.text(edit.path("lineKey")), edit.toString(), actor);
    }

    private UUID storeManual(UUID boq, UUID prior, UUID actor, ObjectNode item) {
        if (prior != null) {
            if (database.update("UPDATE manual_items SET item = CAST(? AS jsonb), updated_at = now() WHERE id = ?",
                    item.toString(), prior) != 1) throw BoqAccess.missing("manual item");
            return prior;
        }
        UUID id = Ids.newId();
        database.update("INSERT INTO manual_items (id, boq_id, item, created_by) VALUES (?, ?, CAST(? AS jsonb), ?)",
                id, boq, item.toString(), actor);
        return id;
    }

    private LineOverride findOverride(UUID boq, UUID id) {
        return json.read(find(inputs.overrides(boq, true), id).toString(), LineOverride.class);
    }

    private ManualItemRecord findManual(UUID boq, UUID id) {
        return json.read(find(inputs.manualItems(boq, true), id).toString(), ManualItemRecord.class);
    }

    private static ObjectNode find(List<ObjectNode> items, UUID id) {
        return items.stream().filter(item -> Lenient.text(item.path("id")).equals(id.toString())).findFirst().orElseThrow();
    }

    private UUID target(UUID id, String table) {
        return database.query("SELECT boq_id FROM " + table + " WHERE id = ?", (row, index) -> row.getObject(1, UUID.class), id)
                .stream().findFirst().orElseThrow(() -> BoqAccess.missing("adjustment"));
    }

    private void change(BoqAccess.Scope scope, UUID actor, String action, ObjectNode data) {
        database.update("UPDATE boqs SET updated_at = now() WHERE id = ?", scope.bill().id());
        boqs.withdrawIfReview(scope, actor, "edited");
        audit.record(new RequestContext(actor, null, scope.project().getOrgId(), null), AuditWriter.ActorKind.USER,
                scope.project().getId(), action, "boq", scope.bill().id(), data);
    }

    /** The lines' edits as they were before this change (none: the line as computed). */
    private Map<String, ObjectNode> priorEdits(UUID boq, Collection<String> keys) {
        var out = new HashMap<String, ObjectNode>();
        if (keys.isEmpty()) return out;
        database.query("SELECT line_key, edit::text FROM line_overrides WHERE boq_id = ? AND line_key = ANY (?)", row -> {
            out.put(row.getString(1), json.read(row.getString(2), ObjectNode.class));
        }, boq, keys.toArray(String[]::new));
        return out;
    }

    private ObjectNode manualItem(UUID id) {
        return database.query("SELECT item->'item' FROM manual_items WHERE id = ?",
                (row, index) -> json.read(row.getString(1), ObjectNode.class), id).stream().findFirst().orElse(null);
    }

    /**
     * Review D-25 (LEAD-006): what each line was and became. Per line `before` and `after` are its edit (absent: none,
     * the line as computed), and `computed` the quantity the current run gives it; at most {@link #AUDITED_CHANGES}
     * lines, `more` counting the rest.
     */
    private tools.jackson.databind.node.ArrayNode changes(BoqAccess.Scope scope, Map<String, ObjectNode> before,
                                                                  Map<String, ObjectNode> after) {
        var keys = after.keySet().stream().limit(AUDITED_CHANGES).toList();
        var computed = new HashMap<String, JsonNode>();
        UUID run = scope.revision().run();
        if (run != null && !keys.isEmpty()) {
            database.query("SELECT line_key, line->'quantity' FROM run_lines WHERE run_id = ? AND line_key = ANY (?)", row -> {
                computed.put(row.getString(1), json.read(row.getString(2), JsonNode.class));
            }, run, keys.toArray(String[]::new));
        }
        var out = json.object(Map.of()).putArray("changes");
        for (String key : keys) {
            var change = out.addObject().put("lineKey", key);
            if (before.get(key) != null) change.set("before", before.get(key));
            if (after.get(key) != null) change.set("after", after.get(key));
            if (computed.get(key) != null && !computed.get(key).isNull()) change.set("computed", computed.get(key));
        }
        if (after.size() > keys.size()) out.addObject().put("more", after.size() - keys.size());
        return out;
    }

    /**
     * QA BUG-073: a quantity (and a manual line's amount) is below 10^12, where a JSON number still keeps three
     * decimals exactly in every client; a larger one (20 typed digits) was stored with its last digits rounded away.
     */
    static final BigDecimal QUANTITY_LIMIT = BigDecimal.valueOf(1_000_000_000_000L);

    private static BigDecimal inRange(BigDecimal number) {
        if (number.abs().compareTo(QUANTITY_LIMIT) >= 0) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_quantity", "Enter a number below 1,000,000,000,000.",
                    Map.of("below", QUANTITY_LIMIT));
        }
        return number;
    }

    private static String required(String text, String message) {
        if (text == null || text.isBlank()) throw bad("invalid_body", message);
        return text.strip();
    }

    private static ApiException duplicateManual() {
        return BoqAccess.failure(HttpStatus.CONFLICT, "duplicate_id", "Another manual item uses that ID.");
    }

    private static ApiException bad(String code, String message) {
        return BoqAccess.failure(HttpStatus.BAD_REQUEST, code, message);
    }

    private static <T> List<T> safe(List<T> list) { return list == null ? List.of() : list; }
}
