package com.boqlet.api.boq;

import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.library.PresetCatalog;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.WorkerClient;
import com.boqlet.contract.model.*;
import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.node.JsonNodeFactory;
import tools.jackson.databind.node.ObjectNode;

@Service
class PublicShares {
    private static final int PAGE_SIZE = 5000;
    private final ShareLinks links;
    private final StoredJson json;
    private final EntitlementService limits;
    private final JdbcTemplate database;
    private final ObjectStorage storage;
    private final WorkerClient worker;
    private final RunIndex index;
    private final PresetCatalog catalog;
    private final BoqExports positions;

    PublicShares(ShareLinks links, StoredJson json, EntitlementService limits, JdbcTemplate database,
                 ObjectStorage storage, WorkerClient worker, RunIndex index, PresetCatalog catalog, BoqExports positions) {
        this.links = links;
        this.json = json;
        this.limits = limits;
        this.database = database;
        this.storage = storage;
        this.worker = worker;
        this.index = index;
        this.catalog = catalog;
        this.positions = positions;
    }

    PublicShare get(String token) {
        var link = links.publicLink(token);
        var info = link.view();
        var shown = links.shown(link.shownRun());
        var response = new PublicShare(link.firm(), info.getProjectName(), info.getBoqName(), null, null, null, info.getInclude())
                .systems(List.of()).madeWithBadge(limits.enabled(link.org(), "exportWatermark"));
        // The firm's number and date formats, so the page shows numbers like its own exports (TF-021).
        database.query("SELECT settings->'numberFormat' AS number_format, settings->>'dateFormat' AS date_format FROM orgs WHERE id = ?",
                (row, index) -> {
                    if (row.getString("number_format") != null) {
                        response.numberFormat(json.read(row.getString("number_format"), PublicShareNumberFormat.class));
                    }
                    if (row.getString("date_format") != null) response.dateFormat(row.getString("date_format"));
                    return null;
                }, link.org());
        if (shown != null) {
            var run = shown.run().run();
            response.revisionLabel(shown.label()).revisionStatus(PublicShare.RevisionStatusEnum.fromValue(shown.status()))
                    .runAt(Objects.requireNonNullElse(run.getFinishedAt(), run.getCreatedAt()));
            if (run.getClassifications() != null) response.systems(run.getClassifications());
            boolean detail = enabled(info.getInclude().getLineDetail());
            boolean viewer = enabled(info.getInclude().getViewer());
            // Review C-25: the page names models and settings like the app does, never by an id; review E-28: a
            // model is its place in the shared version (1, 2, ...), which the viewer's endpoints take.
            if (viewer || detail) response.models(models(shown));
            if (detail) response.slots(slots(run));
            // Review E-28: grouped by "measured as", the sections are the rules' labels, as in the app.
            if ("~rule".equals(grouping(link, shown))) response.ruleLabels(ruleLabels(run));
        }
        links.count(link);
        return response;
    }

    LinesPage lines(String token, String cursor, String query) {
        var link = links.publicLink(token);
        // The viewer finds a line's elements in the list, as the app's does (review C-25): each one's guid, model and share.
        boolean elements = enabled(link.view().getInclude().getViewer());
        boolean marks = editMarks(link);
        var shown = links.shown(link.shownRun());
        if (shown == null) return new LinesPage(List.of()).total(0).nextCursor(null);
        int start = offset(cursor);
        String search = query == null ? "" : query.strip().toLowerCase(Locale.ROOT);
        String filter = """
                FROM run_lines WHERE run_id = ?
                AND (? = '' OR strpos(lower(head->>'description'), ?) > 0 OR EXISTS (
                    SELECT 1 FROM jsonb_each(head->'codes') code
                    WHERE strpos(lower(concat_ws(' ', code.value->>'code', code.value->>'title', code.value->>'text')), ?) > 0))
                """;
        UUID run = shown.run().run().getId();
        index.ensure(run);
        // Each line's position number in the page's grouping, as the app and the share's Excel number it (review C-26).
        var numbers = positions.numbers(run, numbering(link, shown));
        var models = ordinals(shown);
        int total = database.queryForObject("SELECT count(*) " + filter, Integer.class, run, search, search, search);
        var items = database.query("SELECT line::text, sort_index " + filter + " ORDER BY sort_index LIMIT ? OFFSET ?",
                (row, index) -> {
                    var line = json.read(line(row.getString(1), row.getInt(2), false, elements, numbers, marks, models).toString(), RunLine.class);
                    // the generated class starts `questions` as an empty list: the questions behind a line stay private (BR-56)
                    if (line.getToConfirm() != null) line.getToConfirm().setQuestions(null);
                    return line;
                },
                run, search, search, search, PAGE_SIZE, start);
        long next = (long) start + items.size();
        return new LinesPage(items).total(total).nextCursor(next < total ? Long.toString(next) : null);
    }

    LineDetail detail(String token, String key) {
        var link = links.publicLink(token);
        var shown = links.shown(link.shownRun());
        if (!enabled(link.view().getInclude().getLineDetail()) || shown == null) throw BoqAccess.missing("line");
        UUID run = shown.run().run().getId();
        index.ensure(run);
        var numbers = positions.numbers(run, numbering(link, shown));
        var models = ordinals(shown);
        var detail = database.query("""
                SELECT line::text, sort_index FROM run_lines WHERE run_id = ? AND line_key = ?
                """, (row, index) -> {
                    // Edit marks off (review C-27): an edited line's calculation would show the measured value, so it
                    // has no shared explanation; the page says so.
                    if (!editMarks(link) && quantityEdited(json.read(row.getString(1), ObjectNode.class).get("overridden"))) return null;
                    return json.read(line(row.getString(1), row.getInt(2), true, true, numbers, true, models).toString(), LineDetail.class);
                }, run, key).stream().filter(Objects::nonNull).findFirst().orElseThrow(() -> BoqAccess.missing("line"));
        detail.setReviewComments(null);
        if (detail.getToConfirm() != null) detail.getToConfirm().setQuestions(null);
        detail.setLog(null);
        detail.setElementLog(null);
        if (enabled(link.view().getInclude().getLog())) {
            // Sorted here, not by the query: as RunReads.LINE_LOG (review G-058), so only run_log_by_line answers it.
            var entries = database.query("""
                    SELECT seq, jsonb_build_object('seq',entry->'seq','stage',entry->'stage','level',entry->'level','code',entry->'code',
                        'message',entry->'message','lineKey',entry->'lineKey')::text AS entry
                    FROM run_log_entries WHERE run_id = ? AND entry->>'lineKey' = ?
                        AND entry->>'stage' IN ('rule','quantity','deduction')
                    """, (row, index) -> Map.entry(row.getInt("seq"), row.getString("entry")), run, key);
            entries.sort(Map.Entry.comparingByKey());
            detail.setLog(new ArrayList<>(entries.stream().map(entry -> json.read(entry.getValue(), LineDetailAllOfLog.class)).toList()));
        }
        return detail;
    }

    SceneIndex scene(String token, Integer model) {
        String key = modelArtifact(token, model, "sceneKey");
        try (var stream = storage.open(key)) {
            return json.read(new String(stream.readAllBytes(), StandardCharsets.UTF_8), SceneIndex.class);
        } catch (IOException failure) {
            throw unavailable();
        }
    }

    URI geometry(String token, Integer model) {
        return storage.download(modelArtifact(token, model, "geometryKey"), "private, no-store", "model/gltf-binary");
    }

    URI workbook(String token) {
        var link = links.publicLink(token);
        var shown = links.shown(link.shownRun());
        var options = link.view().getInclude();
        if (shown == null || !enabled(options.getExcel())) throw BoqAccess.missing("export");
        var run = shown.run().run();
        var metadata = new LinkedHashMap<String, Object>();
        metadata.put("publicShare", true);
        // Review C-22 (DEC-40): the page offers the workbook to send unless the link says otherwise; its
        // Calculation follows "line detail". The working workbook keeps the sheets the other includes allow.
        boolean issue = options.getExcelProfile() == null || options.getExcelProfile() == ShareInclude.ExcelProfileEnum.ISSUE;
        metadata.put("profile", issue ? BoqExports.ISSUE : BoqExports.WORKING);
        if (issue && enabled(options.getLineDetail())) metadata.put("calculation", true);
        metadata.put("firm", link.firm());
        metadata.put("publicLog", enabled(options.getLog()));
        metadata.put("publicLineDetail", enabled(options.getLineDetail()));
        metadata.put("project", link.view().getProjectName());
        metadata.put("boq", link.view().getBoqName());
        metadata.put("revision", shown.label());
        metadata.put("status", "issued".equals(shown.status()) ? "issued" : "working");
        metadata.put("generatedAt", Objects.requireNonNullElse(run.getFinishedAt(), run.getCreatedAt()).toString());
        metadata.put("date", BoqExports.readableDate(Objects.requireNonNullElse(run.getFinishedAt(), run.getCreatedAt()),
                // An org without a date format reads null: the locale's long date (findFirst() refuses a null).
                database.queryForList("SELECT settings->>'dateFormat' FROM orgs WHERE id = ?", String.class, link.org())
                        .stream().filter(Objects::nonNull).findFirst().orElse(null), null));
        metadata.put("classifications", run.getClassifications() == null ? List.of() : run.getClassifications());
        metadata.put("watermark", limits.enabled(link.org(), "exportWatermark"));
        if (options.getGroupBy() != null) metadata.put("groupBy", options.getGroupBy());
        UUID variant = UUID.nameUUIDFromBytes(json.object(metadata).toString().getBytes(StandardCharsets.UTF_8));
        String prefix = ObjectStorage.orgPrefix(link.org()) + "share-links/" + link.view().getId()
                + "/" + run.getId() + "/" + variant + "/";
        String key = prefix + "export.xlsx";
        if (!storage.exists(key)) {
            try {
                var result = worker.run("export_xlsx", Map.of("jobId", Ids.newId(), "type", "export_xlsx",
                        "orgId", link.org(), "attempt", 1, "contract", "1", "outputPrefix", prefix,
                        "input", Map.of("resultKey", shown.run().resultKey(), "meta", metadata)), ignored -> {});
                if (!"succeeded".equals(Lenient.text(result.path("status")))
                        || !key.equals(Lenient.text(result.path("output").path("xlsxKey")))) throw unavailable();
            } catch (InterruptedException failure) {
                Thread.currentThread().interrupt();
                throw unavailable();
            } catch (IOException failure) {
                throw unavailable();
            }
        }
        var current = links.publicLink(token);
        if (!options.equals(current.view().getInclude()) || !run.getId().equals(current.shownRun())) throw BoqAccess.missing("export");
        return storage.downloadAttachment(key, BoqExports.XLSX, "BoQ.xlsx");
    }

    private ObjectNode line(String value, int index, boolean detail, boolean elements, String[] numbers, boolean marks,
                            Map<String, String> models) {
        return publicLine(json.read(value, ObjectNode.class), index, detail, elements, numbers, marks, models);
    }

    /**
     * A stored run line as the share shows it, changed in place: the fields the public may see (BR-56), with the
     * engine's {@code display} values (review D-09), so the share shows the project's imperial units too.
     */
    static ObjectNode publicLine(ObjectNode source, int index, boolean detail, boolean elements, String[] numbers, boolean marks) {
        return publicLine(source, index, detail, elements, numbers, marks, Map.of());
    }

    /**
     * {@link #publicLine(ObjectNode, int, boolean, boolean, String[], boolean)} with each trace element's model named
     * by its place in the shared version (`models`: model version id → "1", "2", ...; review E-28), never by its id. A
     * model the map doesn't know is dropped from the element.
     */
    static ObjectNode publicLine(ObjectNode source, int index, boolean detail, boolean elements, String[] numbers, boolean marks,
                                 Map<String, String> models) {
        JsonNode edit = source.get("overridden");
        // An excluded line is shown as excluded, like the sheet shows it (TF-033); why stays private (BR-56).
        source.retain("key", "ruleId", "ruleKind", "description", "unit", "quantity", "source",
                "family", "keys", "trace", "codes", "location", "tags", "excluded", "toConfirm", "display");
        source.put("sortIndex", index);
        if (index < numbers.length && numbers[index] != null) source.put("positionNo", numbers[index]);
        // A line to confirm is marked so, and says how many of its elements were measured (review C-26);
        // the questions behind it stay private (BR-56).
        if (source.get("toConfirm") instanceof ObjectNode confirm) confirm.retain("measured", "elements");
        source.putArray("notes"); // the team's notes stay private; the field is required (TF-085)
        // P54 Q52 (TF-086): an edited quantity is shown as edited, with the engine's value; who and why stay private.
        // Off (review C-27), the edited quantity is shown as the quantity: no mark, no measured value, no element
        // shares (they add up to the measured value).
        boolean edited = quantityEdited(edit);
        if (marks && edited) {
            var shown = source.putObject("overridden");
            shown.putArray("fields").add("quantity");
            shown.set("engineQuantity", edit.get("engineQuantity"));
            shown.set("quantity", edit.get("quantity"));
        }
        if (source.get("trace") instanceof ObjectNode trace) {
            trace.retain("formula", "params", "elements", "sourceLine", "steps");
            for (var step : trace.path("steps")) {
                if (step.path("params") instanceof ObjectNode params) params.remove(List.of("by", "reason", "note"));
            }
            for (var element : trace.path("elements")) {
                // the decisions an element rests on name who answered (A-06): private, like notes (BR-56)
                if (element instanceof ObjectNode item) {
                    item.remove(List.of("note", "decisions"));
                    // Review E-28: the model by its place in the share, not its version id.
                    if (item.has("model")) {
                        String place = models.get(Lenient.text(item.path("model")));
                        if (place == null) item.remove("model");
                        else item.put("model", place);
                    }
                }
                // its measured inputs stay (C-10), without the question that chose a value (N-07)
                for (var input : element.path("inputs")) {
                    if (input instanceof ObjectNode fields) fields.remove("question");
                }
            }
            if (!detail) {
                var summary = JsonNodeFactory.instance.arrayNode();
                if (elements) {
                    for (var element : trace.path("elements")) {
                        var item = summary.addObject();
                        item.set("guid", element.get("guid"));
                        item.set("quantity", edited && !marks ? null : element.get("quantity"));
                        if (element.has("model")) item.set("model", element.get("model"));
                    }
                }
                trace.set("elements", summary);
                trace.remove("steps");
            }
        }
        return source;
    }

    /** Review E-28: a shared model by its place (1 for the first, the first when not given), resolved through the token. */
    private String modelArtifact(String token, Integer requested, String artifact) {
        var link = links.publicLink(token);
        var shown = links.shown(link.shownRun());
        if (!enabled(link.view().getInclude().getViewer()) || shown == null) throw BoqAccess.missing("model");
        var versions = versions(shown);
        int place = requested == null ? 1 : requested;
        if (place < 1 || place > versions.size()) throw BoqAccess.missing("model");
        UUID version = versions.get(place - 1);
        return database.query("""
                SELECT v.artifacts->>CAST(? AS text) FROM model_versions v JOIN models m ON m.id = v.model_id
                WHERE v.id = ? AND m.project_id = ? AND v.org_id = ? AND v.status = 'ready'
                """, (row, index) -> row.getString(1), artifact, version, link.view().getProjectId(), link.org())
                .stream().filter(Objects::nonNull).findFirst().orElseThrow(() -> BoqAccess.missing("model"));
    }

    /** Each shared model version with its file name (the app's `Run.models`), else its discipline, as the app's viewer names it. */
    private static List<PublicShareModelsInner> models(ShareLinks.Shown shown) {
        var names = new HashMap<String, String>();
        if (shown.run().run().getModels() != null) {
            for (var model : shown.run().run().getModels()) {
                if (model.getId() != null && model.getFileName() != null) names.put(model.getId(), model.getFileName());
            }
        }
        var out = new ArrayList<PublicShareModelsInner>();
        int place = 0;
        for (var model : shown.run().snapshot().path("inputs").path("models")) {
            String version = Lenient.text(model.path("modelVersionId"));
            out.add(new PublicShareModelsInner(++place, names.getOrDefault(version, Lenient.text(model.path("discipline"), ""))));
        }
        return out;
    }

    /** Review E-28: each shared model version's place in the share ("1", "2", ...), which the public responses show. */
    private static Map<String, String> ordinals(ShareLinks.Shown shown) {
        var out = new HashMap<String, String>();
        int place = 0;
        for (var model : shown.run().snapshot().path("inputs").path("models")) {
            out.put(Lenient.text(model.path("modelVersionId")), Integer.toString(++place));
        }
        return out;
    }

    /**
     * Review E-28: the run's rule labels by rule id, for the "measured as" sections: the rule set's items and derived
     * lines along its version chain (a child's label over its parent's), as the app's sheet reads them.
     */
    private Map<String, String> ruleLabels(Run run) {
        var out = new TreeMap<String, String>();
        UUID id = run.getSnapshotVersions() == null ? null : run.getSnapshotVersions().getRuleSetVersionId();
        if (id == null) return out;
        var rules = catalog.rules(catalog.version(id));
        var chain = new ArrayList<ObjectNode>(rules.library());
        Collections.reverse(chain);
        chain.add(rules.doc());
        for (var doc : chain) {
            for (String list : List.of("items", "derived")) {
                for (var rule : doc.path(list)) {
                    if (rule.path("id").isString() && rule.path("label").isString() && !Lenient.text(rule.path("label")).isBlank()) {
                        out.put(Lenient.text(rule.path("id")), Lenient.text(rule.path("label")));
                    }
                }
            }
        }
        return out;
    }

    /**
     * The run's rule-set settings as the page labels them (review C-25): params merged along the version chain as
     * the engine flattens them (by name, the child's fields over its parent's), then only label, type, unit and
     * option texts. Values stay with the line traces that used them.
     */
    private Map<String, PublicShareSlotsValue> slots(Run run) {
        var out = new TreeMap<String, PublicShareSlotsValue>();
        UUID id = run.getSnapshotVersions() == null ? null : run.getSnapshotVersions().getRuleSetVersionId();
        if (id == null) return out;
        var rules = catalog.rules(catalog.version(id));
        var chain = new ArrayList<ObjectNode>(rules.library());
        Collections.reverse(chain);
        chain.add(rules.doc());
        var params = new LinkedHashMap<String, ObjectNode>();
        for (var doc : chain) {
            doc.path("params").properties().forEach(entry -> {
                if (!(entry.getValue() instanceof ObjectNode fields)) return;
                params.computeIfAbsent(entry.getKey(), name -> JsonNodeFactory.instance.objectNode()).setAll(fields);
            });
        }
        params.forEach((name, param) -> {
            PublicShareSlotsValue.TypeEnum type;
            try {
                type = PublicShareSlotsValue.TypeEnum.fromValue(Lenient.text(param.path("type")));
            } catch (IllegalArgumentException unknown) {
                return;
            }
            var slot = new PublicShareSlotsValue(Lenient.text(param.path("label"), ""), type);
            if (param.path("unit").isString()) slot.unit(Lenient.text(param.path("unit")));
            if (param.path("optionLabels") instanceof ObjectNode labels) {
                var texts = new LinkedHashMap<String, String>();
                labels.properties().forEach(option -> texts.put(option.getKey(), Lenient.text(option.getValue())));
                slot.optionLabels(texts);
            }
            out.put(name, slot);
        });
        return out;
    }

    private static List<UUID> versions(ShareLinks.Shown shown) {
        var versions = new ArrayList<UUID>();
        for (var model : shown.run().snapshot().path("inputs").path("models")) {
            versions.add(UUID.fromString(Lenient.text(model.path("modelVersionId"))));
        }
        return versions;
    }

    /** The share's grouping system: the link's, else the run's first classification; none numbers 1, 2, 3. */
    private static String grouping(ShareLinks.Link link, ShareLinks.Shown shown) {
        if (link.view().getInclude().getGroupBy() != null) return link.view().getInclude().getGroupBy();
        return primary(shown);
    }

    /**
     * The classification the position numbers come from: the grouping one, or under a built-in grouping (`~storey`,
     * `~rule`, review E-28) the run's first, as the app's sheet and the Excel number them (BoqExports).
     */
    private static String numbering(ShareLinks.Link link, ShareLinks.Shown shown) {
        String group = grouping(link, shown);
        return BoqExports.builtIn(group) ? primary(shown) : group;
    }

    private static String primary(ShareLinks.Shown shown) {
        var systems = shown.run().run().getClassifications();
        return systems == null || systems.isEmpty() ? null : systems.getFirst().getId();
    }

    /** Edit marks are shown unless the link turns them off (P54 Q52, review C-27). */
    private static boolean editMarks(ShareLinks.Link link) { return !Boolean.FALSE.equals(link.view().getInclude().getEditMarks()); }

    private static boolean quantityEdited(JsonNode edit) {
        return edit != null && java.util.stream.StreamSupport.stream(edit.path("fields").spliterator(), false)
                .anyMatch(field -> Lenient.text(field).equals("quantity"));
    }

    private static boolean enabled(Boolean value) { return Boolean.TRUE.equals(value); }

    private static int offset(String cursor) {
        if (cursor == null) return 0;
        try {
            int value = Integer.parseInt(cursor);
            if (value >= 0) return value;
        } catch (NumberFormatException ignored) {
            // Return the contract's invalid cursor error.
        }
        throw BoqAccess.failure(HttpStatus.BAD_REQUEST, "invalid_parameter", "The cursor is invalid.");
    }

    private static RuntimeException unavailable() {
        return BoqAccess.failure(HttpStatus.SERVICE_UNAVAILABLE, "artifact_unavailable", "The shared artifact is unavailable.");
    }
}
