package com.boqlet.api.boq;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.extension.CoreModules;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.Jobs;
import com.boqlet.contract.model.*;
import java.net.URI;
import java.time.OffsetDateTime;
import java.util.*;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BoqExports {
    static final String XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    private final JdbcTemplate database;
    private final StoredJson json;
    private final Jobs jobs;
    private final Runs runs;
    private final BoqAccess boqs;
    private final ProjectAccess projects;
    private final OrgAccess orgs;
    private final EntitlementService limits;
    private final ObjectStorage storage;
    private final AuditWriter audit;
    private final RunIndex index;
    private final CoreModules modules;
    /** Position numbers of recently read runs (TF-179): at most 16 runs and groupings, about 1 MB each at 20,000 lines. */
    private final Map<String, String[]> numbers = Collections.synchronizedMap(new LinkedHashMap<>(16, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, String[]> eldest) {
            return size() > 16;
        }
    });

    BoqExports(JdbcTemplate database, StoredJson json, Jobs jobs, Runs runs, BoqAccess boqs, ProjectAccess projects,
               OrgAccess orgs, EntitlementService limits, ObjectStorage storage, AuditWriter audit, RunIndex index,
               CoreModules modules) {
        this.database = database;
        this.json = json;
        this.jobs = jobs;
        this.runs = runs;
        this.boqs = boqs;
        this.projects = projects;
        this.orgs = orgs;
        this.limits = limits;
        this.storage = storage;
        this.audit = audit;
        this.index = index;
        this.modules = modules;
    }

    /**
     * The groupings every run has besides its classifications (review C-07, DEC-58): by storey and by the rule that
     * measured the line ("measured as"). A view of the same lines; the engine export knows them (`export_xlsx.py`).
     */
    static final Set<String> BUILT_IN_GROUPINGS = Set.of("~storey", "~rule");

    /** A built-in grouping; null (a run without a classification) is none. `Set.of` refuses null lookups. */
    static boolean builtIn(String group) {
        return group != null && BUILT_IN_GROUPINGS.contains(group);
    }

    /** Review C-22 (DEC-40): the workbook to send, and the audit workbook with every sheet. */
    static final String ISSUE = "issue", WORKING = "working";

    public Job startRun(UUID runId, UUID actor, String groupBy) {
        return startRun(runId, actor, groupBy, null, false);
    }

    /** Review D-40: the export formats besides the workbook, each a file of its own (extension, kind). */
    record Format(String extension, String suffix, String kind) {}

    static final Map<String, Format> FORMATS = Map.of(
            "xlsx", new Format(".xlsx", "", "boq_xlsx"),
            "csv", new Format(".csv", "", "boq_csv"),
            "pdf", new Format(".pdf", "", "boq_pdf"),
            "dimsheet", new Format(".xlsx", "_dimensions", "boq_dimsheet"),
            "ifc", new Format(".ifc", "_cost-schedule", "boq_ifc"));

    /**
     * A run in a format other than the workbook (review D-40): always a new file from the stored run, a saved
     * version's with that version's label, note and time (its frozen workbook stays the one file it keeps).
     */
    @Transactional
    public Job startRun(UUID runId, UUID actor, String groupBy, String profile, boolean calculation, String format) {
        return startRun(runId, actor, groupBy, profile, calculation, format, null);
    }

    /**
     * `revisionId`: the version the file is for (QA BUG-108). Right after a version is saved the working version has
     * no run of its own and shares the saved one's, so the run alone does not say whose file is wanted: without it
     * the working version's, with it the named version's (its label, note and time; listed with it).
     */
    @Transactional
    public Job startRun(UUID runId, UUID actor, String groupBy, String profile, boolean calculation, String format, UUID revisionId) {
        if (format == null || format.equals("xlsx")) return startRun(runId, actor, groupBy, profile, calculation, revisionId);
        if (!FORMATS.containsKey(format)) {
            throw new com.boqlet.api.http.ApiException(HttpStatus.BAD_REQUEST, "invalid_body", "Unknown export format.", Map.of("format", format));
        }
        var run = runs.visible(runId, actor);
        if (groupBy != null && !builtIn(groupBy) && (run.run().getClassifications() == null
                || run.run().getClassifications().stream().noneMatch(system -> groupBy.equals(system.getId())))) {
            throw new com.boqlet.api.http.ApiException(HttpStatus.BAD_REQUEST, "invalid_body",
                    "groupBy is not a classification of this run, ~storey or ~rule.", Map.of("groupBy", groupBy));
        }
        var scope = named(run, actor, revisionId);
        if (scope == null) {
            scope = boqs.bill(run.boq(), actor);
            if (!runId.equals(scope.revision().run())) scope = boqs.revision(run.run().getRevisionId(), actor);
        }
        var version = scope.revision();
        boolean saved = version.status() == RevisionStatus.ISSUED;
        var entry = schedule(scope, run, actor, groupBy, saved, version.label(), saved ? version.issueNote() : null,
                saved ? version.issued() : null, saved && version.issuer() != null ? version.issuer() : actor,
                profile == null ? (saved ? ISSUE : WORKING) : profile, calculation, format);
        return jobs.get(entry.job(), actor);
    }

    /**
     * A run's Excel. `profile` null is the default for the run (DEC-40): `working` for a working version's run, the
     * frozen `issue` file for a saved version's run. Another profile of a saved version's run (or `issue` with the
     * Calculation) is a new file written from the same stored run, with the version's label, note and time.
     */
    @Transactional
    public Job startRun(UUID runId, UUID actor, String groupBy, String profile, boolean calculation) {
        return startRun(runId, actor, groupBy, profile, calculation, (UUID) null);
    }

    /** The version an export names, checked to be one this run is of; null when the request names none. */
    private BoqAccess.Scope named(RunCatalog.Entry run, UUID actor, UUID revisionId) {
        if (revisionId == null) return null;
        UUID runId = run.run().getId();
        var scope = boqs.revision(revisionId, actor);
        var version = scope.revision();
        boolean saved = version.status() == RevisionStatus.ISSUED;
        UUID of = !saved ? version.run() : version.frozen() == null || version.frozen().getRunId() == null ? version.run()
                : version.frozen().getRunId();
        if (!scope.bill().id().equals(run.boq()) || !runId.equals(of)) {
            throw new com.boqlet.api.http.ApiException(HttpStatus.BAD_REQUEST, "invalid_body",
                    "revisionId is not a version this run belongs to.", Map.of("field", "revisionId"));
        }
        return scope;
    }

    @Transactional
    public Job startRun(UUID runId, UUID actor, String groupBy, String profile, boolean calculation, UUID revisionId) {
        var run = runs.visible(runId, actor);
        var named = named(run, actor, revisionId);
        var systems = run.run().getClassifications() == null ? List.<PublicShareSystemsInner>of() : run.run().getClassifications();
        if (groupBy != null && !builtIn(groupBy) && systems.stream().noneMatch(system -> groupBy.equals(system.getId()))) {
            throw new com.boqlet.api.http.ApiException(HttpStatus.BAD_REQUEST, "invalid_body",
                    "groupBy is not a classification of this run, ~storey or ~rule.", Map.of("groupBy", groupBy));
        }
        // BR-25: a saved version's run (unless it is also the working version's current run) answers the file
        // frozen with it, every time: the job that wrote that file.
        var frozen = database.query("""
                SELECT e.job_id, j.status, r.id AS revision_id FROM boq_revisions r
                JOIN exports e ON e.id = (r.frozen->'exportIds'->>0)::uuid LEFT JOIN jobs j ON j.id = e.job_id
                WHERE r.status = 'issued' AND r.frozen->>'runId' = ? AND e.job_id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM boqs b JOIN boq_revisions w ON w.id = b.current_revision_id
                                  WHERE b.id = r.boq_id AND w.status <> 'issued' AND w.current_run_id = ?)
                ORDER BY r.number LIMIT 1
                """, (row, index) -> new Frozen(row.getObject("job_id", UUID.class), row.getString("status"),
                        row.getObject("revision_id", UUID.class)), runId.toString(), runId).stream().findFirst().orElse(null);
        if (named != null) {
            // The request says whose file it wants: the named saved version's frozen file, or none for the working version.
            frozen = named.revision().status() != RevisionStatus.ISSUED ? null : database.query("""
                    SELECT e.job_id, j.status, r.id AS revision_id FROM boq_revisions r
                    JOIN exports e ON e.id = (r.frozen->'exportIds'->>0)::uuid LEFT JOIN jobs j ON j.id = e.job_id
                    WHERE r.id = ? AND e.job_id IS NOT NULL
                    """, (row, index) -> new Frozen(row.getObject("job_id", UUID.class), row.getString("status"),
                            row.getObject("revision_id", UUID.class)), revisionId).stream().findFirst().orElse(null);
        }
        if (frozen != null && (WORKING.equals(profile) || calculation)) {
            var saved = boqs.revision(frozen.revision(), actor);
            var version = saved.revision();
            var other = schedule(saved, run, actor, groupBy, true, version.label(), version.issueNote(), version.issued(),
                    version.issuer(), profile == null ? ISSUE : profile, calculation);
            return jobs.get(other.job(), actor);
        }
        if (frozen != null && Set.of("failed", "cancelled").contains(frozen.status())) {
            // P54 Q49 (TF-057): a saved version's Excel that couldn't be built is built again from its stored run and
            // the version's own label, note, issuer and time, so the file is the one saving would have written.
            var saved = boqs.revision(frozen.revision(), actor);
            var version = saved.revision();
            var rebuilt = schedule(saved, run, actor, null, true, version.label(), version.issueNote(), version.issued(), version.issuer());
            database.update("""
                    UPDATE boq_revisions SET frozen = jsonb_set(frozen, '{exportIds,0}', to_jsonb(?::text)), updated_at = now() WHERE id = ?
                    """, rebuilt.export().toString(), version.id());
            return jobs.get(rebuilt.job(), actor);
        }
        if (frozen != null) return jobs.get(frozen.job(), actor);
        var scope = named != null ? named : boqs.bill(run.boq(), actor);
        if (named == null && (!runId.equals(scope.revision().run()) || scope.revision().status() == RevisionStatus.ISSUED)) {
            scope = boqs.revision(run.run().getRevisionId(), actor);
        }
        var entry = schedule(scope, run, actor, groupBy, false, scope.revision().label(), null, null, actor,
                profile == null ? WORKING : profile, calculation);
        return jobs.get(entry.job(), actor);
    }

    /** The file written when a version is saved: started by the save, not by a person waiting for it (QA BUG-047). */
    Scheduled schedule(BoqAccess.Scope scope, RunCatalog.Entry run, UUID actor, String groupBy, boolean frozen,
                       String label, String note, OffsetDateTime issued) {
        return schedule(scope, run, actor, groupBy, frozen, label, note, issued, actor, frozen ? ISSUE : WORKING, false, "xlsx",
                Jobs.SAVED_VERSION_EXPORT);
    }

    private record Frozen(UUID job, String status, UUID revision) {}

    /** A saved version's frozen file is the issue workbook (DEC-40); any other export starts as the working one. */
    Scheduled schedule(BoqAccess.Scope scope, RunCatalog.Entry run, UUID actor, String groupBy, boolean frozen,
                       String label, String note, OffsetDateTime issued, UUID issuer) {
        return schedule(scope, run, actor, groupBy, frozen, label, note, issued, issuer, frozen ? ISSUE : WORKING, false);
    }

    Scheduled schedule(BoqAccess.Scope scope, RunCatalog.Entry run, UUID actor, String groupBy, boolean frozen,
                       String label, String note, OffsetDateTime issued, UUID issuer, String profile, boolean calculation) {
        return schedule(scope, run, actor, groupBy, frozen, label, note, issued, issuer, profile, calculation, "xlsx");
    }

    Scheduled schedule(BoqAccess.Scope scope, RunCatalog.Entry run, UUID actor, String groupBy, boolean frozen,
                       String label, String note, OffsetDateTime issued, UUID issuer, String profile, boolean calculation,
                       String format) {
        return schedule(scope, run, actor, groupBy, frozen, label, note, issued, issuer, profile, calculation, format, Jobs.EXPORT);
    }

    private Scheduled schedule(BoqAccess.Scope scope, RunCatalog.Entry run, UUID actor, String groupBy, boolean frozen,
                               String label, String note, OffsetDateTime issued, UUID issuer, String profile, boolean calculation,
                               String format, int priority) {
        if (run.resultKey() == null) throw BoqAccess.failure(HttpStatus.CONFLICT, "no_run", "Generate the BoQ before exporting.");
        var project = scope.project();
        var revision = scope.revision();
        var currentId = run.run().getId();
        var org = orgs.require(project.getOrgId(), actor).org();
        var settings = org.getSettings();
        var metadata = new LinkedHashMap<String, Object>();
        metadata.put("profile", profile);
        if (ISSUE.equals(profile) && calculation) metadata.put("calculation", true);
        metadata.put("firm", org.getName());
        if (project.getClient() != null && !project.getClient().isBlank()) metadata.put("client", project.getClient());
        metadata.put("project", project.getName());
        metadata.put("boq", scope.bill().name());
        metadata.put("boqId", scope.bill().id().toString());
        metadata.put("revision", label);
        metadata.put("status", frozen || revision.status() == RevisionStatus.ISSUED ? "issued" : "working");
        metadata.put("generatedAt", Optional.ofNullable(run.run().getFinishedAt()).orElse(run.run().getCreatedAt()).toString());
        metadata.put("modelName", run.run().getModels() == null ? "" : run.run().getModels().stream()
                .map(RunModelsInner::getFileName).filter(Objects::nonNull).reduce((before, after) -> before + ", " + after).orElse(""));
        String group = groupBy == null ? primary(run) : groupBy;
        if (group != null) metadata.put("groupBy", group);
        metadata.put("classifications", run.run().getClassifications() == null ? List.of() : run.run().getClassifications());
        // Grouped by storey or rule (review C-07), a view: Ref and the numbers stay those of the first classification.
        metadata.put("positionNumbers", positions(currentId, builtIn(group) ? primary(run) : group));
        // The separator those numbers use, so the edits import reads a typed position's section (review C-23).
        metadata.put("separator", separator(currentId, builtIn(group) ? primary(run) : group));
        // The sheet's order, with reorders and placed manual lines (F06-AC3, BR-28; TF-049).
        metadata.put("lineOrder", database.queryForList("SELECT line_key FROM run_lines WHERE run_id = ? ORDER BY sort_index",
                String.class, currentId));
        metadata.put("locale", project.getLocale());
        if (settings.getNumberFormat() != null) metadata.put("numberFormat", settings.getNumberFormat());
        if (limits.enabled(project.getOrgId(), "exportWatermark")) metadata.put("watermark", true);
        if (issued != null) {
            metadata.put("issuedAt", issued.toString());
            var by = boqs.user(issuer == null ? actor : issuer);
            metadata.put("issuedBy", by == null ? "" : by.getName());
        }
        if (note != null && !note.isBlank()) metadata.put("issueNote", note.strip());
        // A-41 (CAS-002): the working version's current run exported while edits or answers wait for the next run
        // says on its Cover what it leaves out.
        if (!frozen && revision.status() != RevisionStatus.ISSUED && currentId.equals(revision.run())) {
            var pending = boqs.pending(scope);
            if (!pending.isEmpty()) metadata.put("pendingChanges", pending);
        }
        OffsetDateTime time = issued == null ? OffsetDateTime.now(java.time.ZoneOffset.UTC) : issued;
        OffsetDateTime ran = Optional.ofNullable(run.run().getFinishedAt()).orElse(run.run().getCreatedAt());
        // The issue Cover's date: when the version was saved, else when the run finished; in the firm's format.
        metadata.put("date", readableDate(issued == null ? ran : issued, settings.getDateFormat(),
                Optional.ofNullable(project.getLocale()).orElse(settings.getDefaultLocale())));
        String file = fileName(project.getCode() == null ? project.getName() : project.getCode(), scope.bill().name(), label,
                time.toLocalDate(), ran);
        // A file other than the default for its run says which it is: a saved version's working workbook, a working
        // version's issue workbook (the frozen file and the sheet's Excel keep their names).
        String suffix = profile.equals(frozen ? ISSUE : WORKING) && !calculation ? "" : "_" + profile + (calculation ? "-calculation" : "");
        if (!format.equals("xlsx")) {
            // Review D-40: another format is never the frozen file; its name says its format (`_dimensions`, `.csv`).
            var kind = FORMATS.get(format);
            return enqueue(project, actor, revision.id(), kind.kind(), "run", currentId,
                    file.substring(0, file.length() - ".xlsx".length()) + suffix + kind.suffix() + kind.extension(),
                    Map.of("resultKey", run.resultKey(), "meta", metadata, "format", format));
        }
        file = file.substring(0, file.length() - ".xlsx".length()) + suffix + ".xlsx";
        if (WORKING.equals(profile)) {
            // D-60: a module's rates in the yellow Rate column of the firm's own workbook; never in the issue
            // workbook, which goes to the people who price it.
            var rates = new LinkedHashMap<String, String>();
            modules.workbookRates(actor, scope.bill().id(), currentId).forEach((line, rate) -> rates.put(line, rate.toPlainString()));
            if (!rates.isEmpty()) metadata.put("rates", rates);
        }
        return enqueue(project, actor, revision.id(), workbookKind(frozen, profile, calculation), "run", currentId,
                file, Map.of("resultKey", run.resultKey(), "meta", metadata), priority);
    }

    /**
     * The kind of a run's workbook. `issued_boq_xlsx` is only the file frozen with a saved version (BR-25): the issue
     * workbook written when it is saved, or written again after that job failed. A workbook written on demand from a
     * saved version's run (its working workbook, the issue workbook with the Calculation) is an ordinary `boq_xlsx`
     * (QA BUG-040): it is not the issued file, so it is purged like any export, stays out of the org's data export
     * and its download is not audited as an issued download.
     */
    static String workbookKind(boolean saved, String profile, boolean calculation) {
        return saved && ISSUE.equals(profile) && !calculation ? "issued_boq_xlsx" : "boq_xlsx";
    }

    public Scheduled enqueue(Project project, UUID actor, UUID revision, String kind, String subjectType,
                             UUID subject, String file, Map<String, ?> input) {
        return enqueue(project, actor, revision, kind, subjectType, subject, file, input, Jobs.EXPORT);
    }

    private Scheduled enqueue(Project project, UUID actor, UUID revision, String kind, String subjectType,
                              UUID subject, String file, Map<String, ?> input, int priority) {
        UUID id = Ids.newId();
        UUID job = jobs.enqueue("export_xlsx", project.getOrgId(), project.getId(), actor, "export", id,
                ObjectStorage.orgPrefix(project.getOrgId()) + "exports/" + id + "/", input, priority);
        database.update("""
                INSERT INTO exports (id, org_id, project_id, revision_id, kind, subject_type, subject_id, file_name, job_id, created_by)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, id, project.getOrgId(), project.getId(), revision, kind, subjectType, subject, file, job, actor);
        record(project.getOrgId(), project.getId(), actor, "export.created", id);
        return new Scheduled(id, job);
    }

    public List<Export> list(UUID revision, UUID actor) {
        boqs.revision(revision, actor);
        return database.query("SELECT * FROM exports WHERE revision_id = ? AND storage_key IS NOT NULL ORDER BY created_at DESC",
                this::row, revision).stream().map(this::named).map(Entry::view).toList();
    }

    public Export get(UUID id, UUID actor) {
        return visible(id, actor).view();
    }

    @Transactional
    public URI download(UUID id, UUID actor) {
        var row = visible(id, actor);
        if (row.key() == null) {
            // QA BUG-036: the export exists and the caller may see it; its job has not written the file (yet).
            String status = database.query("SELECT status FROM jobs WHERE id = ?", (job, index) -> job.getString("status"),
                    row.view().getJobId()).stream().findFirst().orElse("failed");
            throw new com.boqlet.api.http.ApiException(HttpStatus.CONFLICT, "export_not_ready",
                    "The export's file isn't written yet.", Map.of("status", status));
        }
        if (row.view().getKind().equals("issued_boq_xlsx")) record(row.org(), row.project(), actor, "export.downloaded", id);
        return storage.downloadAttachment(row.key(), mediaType(row.view().getFileName()), row.view().getFileName());
    }

    Map<String, String> positions(UUID run, String group) {
        var positions = new LinkedHashMap<String, String>();
        for (Numbered line : numbering(run, group)) positions.put(line.key(), line.position());
        return positions;
    }

    /**
     * Position numbers by sort index, for reading pages of lines. A run's lines and their order never
     * change once indexed (a purged index is rebuilt the same), so they are kept per run and grouping:
     * a page no longer reads every line of the run (TF-179).
     */
    String[] numbers(UUID run, String group) {
        String key = run + "|" + group;
        String[] cached = numbers.get(key);
        if (cached != null) return cached;
        var lines = numbering(run, group);
        String[] byIndex = new String[lines.stream().mapToInt(Numbered::index).max().orElse(-1) + 1];
        for (Numbered line : lines) byIndex[line.index()] = line.position();
        numbers.put(key, byIndex);
        return byIndex;
    }

    /**
     * The lines a grouping numbers (arguments: the classification, the run): every line of the run, read from its head
     * (V59), not its whole JSON (G-052: the first page of a 50,000-line sheet waits for it).
     */
    static final String NUMBERING = """
            SELECT line_key, sort_index, head->'codes'->CAST(? AS text)->>'code' AS code FROM run_lines
            WHERE run_id = ? AND NOT coalesce((head->>'excluded')::boolean, false) ORDER BY sort_index
            """;

    private List<Numbered> numbering(UUID run, String group) {
        index.ensure(run);
        var rows = database.query(NUMBERING, (row, index) -> new Numbered(row.getString("line_key"), row.getInt("sort_index"), row.getString("code")),
                group, run);
        var counts = new HashMap<String, Integer>();
        String separator = separator(run, group);
        var out = new ArrayList<Numbered>(rows.size());
        int index = 0;
        for (Numbered line : rows) {
            String code = line.code() == null ? "0" : line.code();
            out.add(line.at(group == null ? Integer.toString(++index) : code + separator + counts.merge(code, 1, Integer::sum)));
        }
        return out;
    }

    /** The grouping code list's separator in a run (`.` when it has none, or with no grouping). */
    String separator(UUID run, String group) {
        if (group == null) return ".";
        return database.query("""
                SELECT v.doc->'codeList'->>'separator' AS separator FROM runs r
                CROSS JOIN LATERAL jsonb_array_elements_text(r.snapshot_versions->'classificationVersionIds') chosen(id)
                JOIN preset_versions v ON v.id = chosen.id::uuid
                WHERE r.id = ? AND v.doc->'codeList'->>'id' = ?
                """, (row, index) -> Optional.ofNullable(row.getString("separator")).filter(value -> !value.isBlank()).orElse("."),
                run, group).stream().findFirst().orElse(".");
    }

    private static String primary(RunCatalog.Entry run) {
        var systems = run.run().getClassifications();
        return systems == null || systems.isEmpty() ? null : systems.getFirst().getId();
    }

    private Entry visible(UUID id, UUID actor) {
        var row = database.query("SELECT * FROM exports WHERE id = ?", this::row, id)
                .stream().findFirst().map(this::named).orElseThrow(() -> BoqAccess.missing("export"));
        projects.require(row.project(), actor);
        return row;
    }

    private Entry row(java.sql.ResultSet row, int ignored) throws java.sql.SQLException {
        var view = new Export(row.getObject("id", UUID.class), row.getString("kind"), row.getString("file_name"),
                row.getObject("created_at", OffsetDateTime.class)).subjectType(row.getString("subject_type"))
                .subjectId(row.getString("subject_id")).sizeBytes(row.getObject("size_bytes") == null ? null
                        : Math.toIntExact(row.getLong("size_bytes"))).jobId(row.getObject("job_id", UUID.class));
        return new Entry(view, row.getObject("org_id", UUID.class), row.getObject("project_id", UUID.class), row.getString("storage_key"),
                row.getObject("created_by", UUID.class));
    }

    /** Who made the export, read after its row and not inside the row mapper (QA BUG-004: a second connection). */
    private Entry named(Entry entry) {
        entry.view().createdBy(boqs.user(entry.creator()));
        return entry;
    }

    private void record(UUID org, UUID project, UUID actor, String action, UUID id) {
        audit.record(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, project,
                action, "export", id, json.object(Map.of()));
    }

    /** F12: `{projectCode or name}_{boqName}_Rev{label}_{yyyy-mm-dd}.xlsx`, sanitised. */
    static String fileName(String project, String boq, String label, java.time.LocalDate date) {
        return safe(project) + "_" + safe(boq) + "_Rev" + safe(label) + "_" + date + ".xlsx";
    }

    /**
     * A run's Excel also names the run, by when it finished (UTC, `_run<yyyyMMdd-HHmmss>`): two runs' files differ
     * (A-41, CAS-027), and a run from another day isn't read as today's.
     */
    static String fileName(String project, String boq, String label, java.time.LocalDate date, OffsetDateTime run) {
        String name = fileName(project, boq, label, date);
        return name.substring(0, name.length() - ".xlsx".length()) + "_run" + RUN_TIME.format(run) + ".xlsx";
    }

    /**
     * A change report names both runs it compares, by when each finished (UTC, `_changes_run<from>-<to>`, review E-12,
     * N-22): two reports of one version on one day differ, and the name says which runs were compared.
     */
    static String changesFileName(String project, String boq, String label, java.time.LocalDate date, OffsetDateTime from,
                                  OffsetDateTime to) {
        String name = fileName(project, boq, label, date);
        return name.substring(0, name.length() - ".xlsx".length()) + "_changes_run" + RUN_TIME.format(from) + "-"
                + RUN_TIME.format(to) + ".xlsx";
    }

    private static final java.util.regex.Pattern DATE_TOKENS = java.util.regex.Pattern.compile("yyyy|yy|MM|M|dd|d");

    /**
     * A day as the firm writes dates (review C-22): the org's `dateFormat` with the app's tokens (yyyy, yy, MM, M, dd,
     * d; everything else as written, `boq-format.ts`), else the locale's long date ("28 November 2026"). UTC.
     */
    static String readableDate(OffsetDateTime when, String pattern, String locale) {
        var day = when.atZoneSameInstant(java.time.ZoneOffset.UTC).toLocalDate();
        if (pattern != null && !pattern.isBlank()) {
            return DATE_TOKENS.matcher(pattern.strip()).replaceAll(token -> switch (token.group()) {
                case "yyyy" -> String.format("%04d", day.getYear());
                case "yy" -> String.format("%02d", day.getYear() % 100);
                case "MM" -> String.format("%02d", day.getMonthValue());
                case "M" -> Integer.toString(day.getMonthValue());
                case "dd" -> String.format("%02d", day.getDayOfMonth());
                default -> Integer.toString(day.getDayOfMonth());
            });
        }
        Locale tag = locale == null || locale.isBlank() ? Locale.ENGLISH : Locale.forLanguageTag(locale);
        return java.time.format.DateTimeFormatter.ofLocalizedDate(java.time.format.FormatStyle.LONG).withLocale(tag).format(day);
    }

    private static final java.time.format.DateTimeFormatter RUN_TIME =
            java.time.format.DateTimeFormatter.ofPattern("yyyyMMdd-HHmmss").withZone(java.time.ZoneOffset.UTC);

    private static String safe(String value) {
        String clean = value.strip().replaceAll("[^\\p{L}\\p{N}_.-]+", "_");
        return clean.isEmpty() ? "boq" : clean.substring(0, Math.min(clean.length(), 64));
    }

    public record Scheduled(UUID export, UUID job) {}
    private record Entry(Export view, UUID org, UUID project, String key, UUID creator) {}
    private record Numbered(String key, int index, String code, String position) {
        Numbered(String key, int index, String code) {
            this(key, index, code, null);
        }

        Numbered at(String number) {
            return new Numbered(key, index, code, number);
        }
    }

    /** The file's media type from its name (review D-40: the formats share one exports table). */
    static String mediaType(String fileName) {
        String name = fileName == null ? "" : fileName.toLowerCase(java.util.Locale.ROOT);
        if (name.endsWith(".csv")) return "text/csv; charset=utf-8";
        if (name.endsWith(".pdf")) return "application/pdf";
        if (name.endsWith(".ifc")) return "application/x-step";
        return XLSX;
    }

}
