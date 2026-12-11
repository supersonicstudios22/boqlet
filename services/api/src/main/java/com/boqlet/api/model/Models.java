package com.boqlet.api.model;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.Jobs;
import com.boqlet.api.worker.WorkerClient;
import com.boqlet.contract.model.*;
import java.io.IOException;
import java.math.BigDecimal;
import java.net.URI;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.openapitools.jackson.nullable.JsonNullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Service
public class Models {
    private static final String VERSION_QUERY = """
            SELECT v.*, u.name AS uploader_name, m.project_id FROM model_versions v
            JOIN models m ON m.id = v.model_id LEFT JOIN users u ON u.id = v.uploaded_by
            WHERE v.deleted_at IS NULL
            """;
    private static final String MODEL_QUERY = """
            SELECT m.*, (SELECT count(*) FROM model_versions v WHERE v.model_id = m.id AND v.deleted_at IS NULL) AS version_count
            FROM models m WHERE true
            """;

    private final JdbcTemplate database;
    private final StoredJson json;
    private final ObjectMapper mapper;
    private final ProjectAccess projects;
    private final EntitlementService limits;
    private final ObjectStorage storage;
    private final Jobs jobs;
    private final WorkerClient worker;
    private final AuditWriter audit;
    private final ParseJob parses;
    private final long uploadLimit;

    Models(JdbcTemplate database, StoredJson json, ObjectMapper mapper, ProjectAccess projects, EntitlementService limits,
           ObjectStorage storage, Jobs jobs, WorkerClient worker, AuditWriter audit, ParseJob parses,
           @Value("${boqlet.worker.max-upload-mib}") long uploadMib) {
        this.parses = parses;
        this.database = database;
        this.json = json;
        this.mapper = mapper;
        this.projects = projects;
        this.limits = limits;
        this.storage = storage;
        this.jobs = jobs;
        this.worker = worker;
        this.audit = audit;
        this.uploadLimit = Math.multiplyExact(uploadMib, 1L << 20);
    }

    public List<Model> list(UUID project, UUID actor) {
        projects.require(project, actor);
        var rows = database.query(MODEL_QUERY + " AND m.project_id = ? AND NOT m.archived ORDER BY m.created_at, m.id",
                this::modelRow, project);
        // Review E-26 (N-66): each model's latest version and its newest one, for the whole list in one query
        // (it was two per model): the latest by its id, the newest by DISTINCT ON over the versions not deleted.
        var versions = new java.util.HashMap<UUID, List<VersionRow>>();
        database.query(VERSION_QUERY + """
                 AND m.project_id = ? AND NOT m.archived AND (v.id = m.latest_version_id OR v.id IN (
                    SELECT DISTINCT ON (n.model_id) n.id FROM model_versions n JOIN models nm ON nm.id = n.model_id
                    WHERE nm.project_id = ? AND n.deleted_at IS NULL ORDER BY n.model_id, n.number DESC))
                """, this::versionRow, project, project)
                .forEach(row -> versions.computeIfAbsent(row.tree().getModelId(), id -> new java.util.ArrayList<>()).add(row));
        return rows.stream().map(row -> withLatest(row, versions.getOrDefault(row.tree().getId(), List.of()))).toList();
    }

    public Model get(UUID id, UUID actor) {
        ModelRow row = model(id);
        projects.require(row.tree().getProjectId(), actor);
        return withLatest(row);
    }

    @Transactional
    public Model create(UUID project, UUID actor, ModelCreate request) {
        Project p = projects.lock(project, actor, "editModels");
        UUID id = Ids.newId();
        String discipline = request.getDiscipline() == null ? DETECT : discipline(p.getOrgId(), request.getDiscipline());
        database.update("""
                INSERT INTO models (id, project_id, name, discipline, scope) VALUES (?, ?, ?, ?, CAST(? AS jsonb))
                """, id, project, nonblank(request.getName()), discipline, scope(request.getScope()));
        event(p, actor, "model.created", "model", id);
        return model(id).tree();
    }

    @Transactional
    public Model update(UUID id, UUID actor, ModelUpdate request) {
        ModelRow row = model(id);
        Project project = projects.lock(row.tree().getProjectId(), actor, "editModels");
        checkModelActive(model(id));
        database.update("""
                UPDATE models SET name = coalesce(?, name), discipline = coalesce(?, discipline),
                    scope = coalesce(CAST(? AS jsonb), scope), updated_at = now() WHERE id = ?
                """, request.getName() == null ? null : nonblank(request.getName()),
                request.getDiscipline() == null ? null : discipline(project.getOrgId(), request.getDiscipline()),
                // Review D-34: the generated request defaults the scope to {}, so an empty object means "unchanged"
                // (a rename used to wipe the scope); `{"exclude": []}` clears it.
                request.getScope() == null || request.getScope().isEmpty() ? null : scope(request.getScope()), id);
        event(project, actor, "model.updated", "model", id);
        return withLatest(model(id));
    }

    @Transactional
    public void archive(UUID id, UUID actor) {
        Project project = projects.lock(model(id).tree().getProjectId(), actor, "editModels");
        if (database.update("UPDATE models SET archived = true, updated_at = now() WHERE id = ? AND NOT archived", id) != 0) {
            event(project, actor, "model.archived", "model", id);
        }
    }

    public List<ModelVersion> versions(UUID model, UUID actor) {
        projects.require(model(model).tree().getProjectId(), actor);
        return database.query(VERSION_QUERY + " AND v.model_id = ? ORDER BY v.number DESC", this::versionRow, model)
                .stream().map(this::withUsage).toList();
    }

    public ModelVersion getVersion(UUID id, UUID actor) {
        return withUsage(visible(id, actor));
    }

    public record WorkerModel(UUID project, UUID version, UUID model, String name, String fileName, String discipline,
                              Map<String, Object> scope, JsonNode artifacts) {
        public Map<String, Object> input() {
            return Map.of("id", version, "modelId", model, "name", name, "fileName", fileName, "discipline", discipline,
                    "scope", scope, "parsedKey", Lenient.text(artifacts.path("parsedKey")), "meshesKey", Lenient.text(artifacts.path("meshesKey")));
        }
    }

    public WorkerModel workerModel(UUID id, UUID actor) {
        var row = visible(id, actor);
        ready(row, "parsedKey");
        Model model = model(row.tree().getModelId()).tree();
        return new WorkerModel(row.project(), row.tree().getId(), model.getId(), model.getName(), row.tree().getFileName(),
                model.getDiscipline(), model.getScope() == null ? Map.of() : model.getScope(), row.artifacts());
    }

    @Transactional
    public CreateModelVersion201Response createVersion(UUID model, UUID actor, CreateModelVersionRequest request) {
        Project project = projects.lock(model(model).tree().getProjectId(), actor, "editModels");
        checkModelActive(model(model));
        String filename = nonblank(request.getFileName());
        if (filename.length() > 255 || filename.matches("(?s).*[\\\\/\\p{Cntrl}].*")) {
            throw failure(HttpStatus.BAD_REQUEST, "invalid_body", "Invalid model filename.");
        }
        boolean zipped = filename.toLowerCase(Locale.ROOT).endsWith(".ifczip");
        if (!zipped && !filename.toLowerCase(Locale.ROOT).endsWith(".ifc")) {
            throw failure(HttpStatus.BAD_REQUEST, "not_ifc", "Choose an IFC or IFCZIP file.");
        }
        long size = request.getSizeBytes();
        if (size <= 0) throw failure(HttpStatus.BAD_REQUEST, "invalid_body", "Model file must not be empty.");
        if (size > uploadLimit) throw failure(HttpStatus.PAYLOAD_TOO_LARGE, "model_too_large", "The file exceeds the worker upload limit.");
        UUID org = project.getOrgId();
        limits.checkSize(org, actor, "maxModelVersionMb", megabytes(size));
        // F03: refused before any bytes go to storage, not only when the parse is enqueued (TF-076).
        limits.checkConsumption(org, actor, "processingMinutesPerMonth",
                limits.processingMillis(org, java.time.YearMonth.now(java.time.ZoneOffset.UTC)), 60_000);
        UUID id = Ids.newId();
        String prefix = ObjectStorage.orgPrefix(org) + "uploads/" + id + "/";
        String incoming = prefix + "incoming";
        String source = prefix + (zipped ? "source.ifczip" : "source.ifc");
        int number = database.queryForObject("SELECT coalesce(max(number), 0) + 1 FROM model_versions WHERE model_id = ?",
                Integer.class, model);
        ObjectStorage.Upload grant = storage.upload(incoming, size);
        try {
            database.update("""
                    INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key,
                                                upload_key, multipart_id, uploaded_by, note)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """, id, model, org, number, filename, size, source, incoming, grant.multipartId(), actor, request.getNote());
            event(project, actor, "model_version.created", "modelVersion", id);
        } catch (RuntimeException error) {
            storage.abort(incoming, grant.multipartId());
            throw error;
        }
        return new CreateModelVersion201Response(version(id).tree(), grant.instructions());
    }

    @Transactional
    public UUID seedDuplex(Project project, UUID actor) {
        String filename = "Ifc2x3_Duplex_Architecture.ifc";
        byte[] data;
        try (var input = new org.springframework.core.io.ClassPathResource("samples/" + filename).getInputStream()) {
            data = input.readAllBytes();
        } catch (IOException failure) {
            throw new IllegalStateException("The bundled Duplex sample is unavailable.", failure);
        }
        return seed(project, actor, "Duplex architecture", "architecture", filename, data.length,
                key -> storage.put(key, "application/octet-stream", data));
    }

    /**
     * P70: a sample project's model from a file fetched from the catalogue's source (already checked against its
     * checksum): a model of its own discipline, version 1, parsed in the background like the Duplex.
     */
    @Transactional
    public UUID seedSample(Project project, UUID actor, String modelName, String discipline, String filename, java.nio.file.Path file) {
        long size;
        try {
            size = java.nio.file.Files.size(file);
        } catch (IOException failure) {
            throw new IllegalStateException("The fetched sample file could not be read.", failure);
        }
        return seed(project, actor, modelName, discipline, filename, size, key -> storage.putFile(key, "application/octet-stream", file));
    }

    private UUID seed(Project project, UUID actor, String modelName, String discipline, String filename, long size,
                      java.util.function.Consumer<String> put) {
        if (!Boolean.TRUE.equals(project.getSample())) throw new IllegalArgumentException("Expected a sample project.");
        UUID model = create(project.getId(), actor, new ModelCreate(modelName).discipline(discipline)).getId();
        UUID id = Ids.newId();
        UUID org = project.getOrgId();
        boolean zipped = filename.toLowerCase(Locale.ROOT).endsWith(".ifczip");
        String key = ObjectStorage.orgPrefix(org) + "uploads/" + id + (zipped ? "/source.ifczip" : "/source.ifc");
        put.accept(key);
        TransactionSynchronizationManager.registerSynchronization(
                new TransactionSynchronization() {
                    @Override
                    public void afterCompletion(int status) {
                        if (status == STATUS_ROLLED_BACK) storage.delete(key);
                    }
                });
        database.update("""
                INSERT INTO model_versions (id, model_id, org_id, number, file_name, size_bytes, source_key, upload_key, uploaded_by)
                VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)
                """, id, model, org, filename, size, key, key, actor);
        event(project, actor, "model_version.created", "modelVersion", id);
        // The platform's work, not the firm's: not billed (BR-62), and behind every job a person asked for (QA BUG-046).
        enqueue(project, version(id), actor, false, Jobs.BACKGROUND);
        return id;
    }

    @Transactional
    public ModelVersion complete(UUID id, UUID actor, CompleteModelUploadRequest request) {
        Project project = projects.lock(version(id).project(), actor, "editModels");
        VersionRow row = version(id);
        checkModelActive(model(row.tree().getModelId()));
        if (row.tree().getStatus() != ModelVersionStatus.AWAITING_UPLOAD) return row.tree();
        // An upload not completed within 24 h has failed (state-machines.md), also before the hourly sweep (TF-031):
        // nothing is queued; the answer is the failed version, as for a file that isn't IFC.
        if (Boolean.TRUE.equals(database.queryForObject(
                "SELECT created_at <= now() - interval '24 hours' FROM model_versions WHERE id = ?", Boolean.class, id))) {
            storage.abort(row.upload(), row.multipart());
            expireUpload(database, json, audit, jobs, project.getOrgId(), project.getId(), id);
            return version(id).tree();      // failed, as a not_ifc upload: nothing is queued
        }
        try {
            storage.seal(row.upload(), row.source(), row.multipart(), request == null ? null : request.getParts(),
                    row.tree().getSizeBytes(), row.source().endsWith(".ifczip"));
        } catch (ApiException failure) {
            if (!failure.body().code().equals("not_ifc")) throw failure;
            var error = json.object(Map.of("code", "not_ifc", "message", failure.getMessage(), "retryable", false));
            // QA BUG-063: the refusal is a failed parse job that never ran, so "Needs you" lists it and takes its dismissal.
            UUID job = jobs.refused("parse", project.getOrgId(), project.getId(), actor, "modelVersion", id,
                    ObjectStorage.orgPrefix(project.getOrgId()) + "models/" + id + "/" + Ids.newId() + "/",
                    Map.of("modelVersionId", id, "sourceKey", row.source(), "fileName", row.tree().getFileName()), error);
            database.update("UPDATE model_versions SET status = 'failed', parse_job_id = ?, error = CAST(? AS jsonb) WHERE id = ?",
                    job, error.toString(), id);
            event(project, actor, "model_version.failed", "modelVersion", id);
            return version(id).tree();
        }
        // BR-08: a file the org has parsed before is ready at once, with no parse job (F03-AC4).
        String sha = storage.sha256(row.source());
        var summary = parses.parsedBefore(project.getOrgId(), sha, id);
        if (summary != null && parses.ready(project.getOrgId(), project.getId(), actor, id, sha, summary, null, null)) {
            return version(id).tree();
        }
        return enqueue(project, row, actor);
    }

    /**
     * New signed URLs for a version still waiting for its file (A-40): a browser resuming an upload after its
     * URLs expired. The storage upload stays the same, so parts already sent stay sent; a multipart upload also
     * lists the parts storage holds (review E-27), for a browser that reloaded.
     */
    @Transactional
    public UploadInstructions renewUpload(UUID id, UUID actor) {
        projects.lock(version(id).project(), actor, "editModels");
        VersionRow row = version(id);
        checkModelActive(model(row.tree().getModelId()));
        if (row.tree().getStatus() != ModelVersionStatus.AWAITING_UPLOAD) {
            throw failure(HttpStatus.CONFLICT, "upload_not_awaited", "This version is not waiting for its file.");
        }
        // Past 24 h the upload has failed; the hourly sweep (or `complete`) records it, a refusal here can't
        // (it rolls the transaction back).
        if (Boolean.TRUE.equals(database.queryForObject(
                "SELECT created_at <= now() - interval '24 hours' FROM model_versions WHERE id = ?", Boolean.class, id))) {
            throw failure(HttpStatus.CONFLICT, "upload_expired", "The upload was not completed within 24 hours.");
        }
        var instructions = storage.renew(row.upload(), row.tree().getSizeBytes(), row.multipart());
        // Review E-27: what storage already holds, for a browser resuming after a reload.
        if (row.multipart() != null) instructions.setUploadedParts(storage.uploadedParts(row.upload(), row.multipart()));
        return instructions;
    }

    @Transactional
    public ModelVersion retry(UUID id, UUID actor) {
        Project project = projects.lock(version(id).project(), actor, "editModels");
        VersionRow row = version(id);
        checkModelActive(model(row.tree().getModelId()));
        if (row.tree().getStatus() != ModelVersionStatus.FAILED || !row.retryable()) {
            throw transition("Only a failed version with a retryable error can be retried.", row.tree().getStatus());
        }
        return enqueue(project, row, actor);
    }

    /** Review D-32: a version's note is editable after the upload; blank removes it. */
    @Transactional
    public ModelVersion updateVersion(UUID id, UUID actor, UpdateModelVersionRequest request) {
        Project project = projects.lock(version(id).project(), actor, "editModels");
        var row = version(id);
        var model = model(row.tree().getModelId());
        checkModelActive(model);
        if (request.getNote() == null && request.getArchived() == null) {
            throw failure(HttpStatus.BAD_REQUEST, "invalid_body", "Change the note or whether the version is archived.");
        }
        if (request.getNote() != null) {
            String note = request.getNote().strip();
            database.update("UPDATE model_versions SET note = ? WHERE id = ?", note.isEmpty() ? null : note, id);
            event(project, actor, "model_version.updated", "modelVersion", id);
        }
        // Review E-26 (F03 §8): archived versions leave the pickers; BoQs that use one keep it.
        if (request.getArchived() != null && request.getArchived() != Boolean.TRUE.equals(row.tree().getArchived())) {
            if (request.getArchived()) {
                var status = row.tree().getStatus();
                if (status == ModelVersionStatus.QUEUED || status == ModelVersionStatus.PROCESSING) {
                    throw transition("Wait for parsing to finish before archiving the version.", status);
                }
                if (id.equals(model.latest())) {
                    throw new ApiException(HttpStatus.CONFLICT, "version_latest",
                            "The model's latest version can't be archived; upload a newer one first.", Map.of());
                }
            }
            database.update("UPDATE model_versions SET archived_at = " + (request.getArchived() ? "now()" : "NULL") + " WHERE id = ?", id);
            event(project, actor, request.getArchived() ? "model_version.archived" : "model_version.unarchived", "modelVersion", id);
        }
        return withUsage(version(id));
    }

    @Transactional
    public void delete(UUID id, UUID actor) {
        Project project = projects.lock(version(id).project(), actor, "editModels");
        var row = version(id);
        var status = row.tree().getStatus();
        if (status == ModelVersionStatus.QUEUED || status == ModelVersionStatus.PROCESSING) {
            throw transition("Wait for parsing to finish before deleting the version.", status);
        }
        // A version a BoQ uses (its inputs or a run) stays: deleting it left the BoQ unable to regenerate (TF-032).
        var usedBy = withUsage(row).getUsedBy();
        if (!usedBy.isEmpty()) {
            throw new ApiException(HttpStatus.CONFLICT, "version_in_use", "A BoQ uses this model version.",
                    Map.of("usedBy", usedBy.stream().map(ref -> Map.of("boqId", ref.getBoqId().toString(), "boqName", ref.getBoqName(),
                            "revisionId", ref.getRevisionId().toString(), "label", ref.getLabel())).toList()));
        }
        if (status == ModelVersionStatus.AWAITING_UPLOAD) storage.abort(row.upload(), row.multipart());
        database.update("UPDATE model_versions SET deleted_at = now() WHERE id = ?", id);
        database.update("""
                UPDATE models SET latest_version_id = (
                    SELECT id FROM model_versions WHERE model_id = models.id AND deleted_at IS NULL AND status = 'ready'
                    ORDER BY archived_at IS NULL DESC, number DESC LIMIT 1)
                WHERE id = ? AND latest_version_id = ?
                """, row.tree().getModelId(), id);
        event(project, actor, "model_version.deleted", "modelVersion", id);
    }

    public URI geometry(UUID version, UUID actor) {
        return storage.download(ready(visibleArtifactVersion(version, actor), "geometryKey"), "private, max-age=31536000, immutable",
                "model/gltf-binary");
    }

    public SceneIndex scene(UUID version, UUID actor) {
        return readScene(visibleArtifactVersion(version, actor));
    }

    private SceneIndex readScene(VersionRow row) {
        try (var stream = storage.open(ready(row, "sceneKey"))) {
            return mapper.readValue(stream, SceneIndex.class);
        } catch (IOException | tools.jackson.core.JacksonException error) {
            throw failure(HttpStatus.SERVICE_UNAVAILABLE, "artifact_unavailable", "Could not read the scene index.");
        }
    }

    public NamesResponse names(UUID version, UUID actor, NamesInModelRequest request) {
        var row = visible(version, actor);
        String parsed = ready(row, "parsedKey");
        Project project = projects.require(row.project(), actor);
        // Unsaved dictionaries are the Library editor's preview: their patterns are the caller's own text, run on
        // the shared engine, so they need the right to edit presets; viewers see the saved dictionaries only (review
        // A-35). A library editor keeps P54 Q43's preview on any project they can see.
        var drafts = request.getDraftDictionaries();
        if (drafts != null && !drafts.isEmpty()) projects.presetEditor(project, actor);
        var docs = dictionaries(project, request.getDictionaryVersionIds());
        if (request.getDraftDictionaries() != null) request.getDraftDictionaries().forEach(doc -> docs.add(json.object(doc)));
        return worker.rpc("names", Map.of("parsedKey", parsed, "dictionaries", docs), NamesResponse.class);
    }

    /**
     * The scope dialog's preview (review E-32): what each selector of a draft scope selects in this version, by IFC
     * class, from the engine (rule 4: the engine evaluates the selectors, as a run does). Anyone who can see the model;
     * the selectors are the caller's draft and need not be valid (each refused one comes back with its problem).
     */
    public ScopePreview scopePreview(UUID version, UUID actor, ScopePreviewRequest request) {
        var row = visible(version, actor);
        String parsed = ready(row, "parsedKey");
        Project project = projects.require(row.project(), actor);
        var docs = dictionaries(project, request.getDictionaryVersionIds());
        Map<String, Object> scope = request.getScope() == null ? Map.of() : request.getScope();
        return worker.rpc("scope-preview", Map.of("parsedKey", parsed, "dictionaries", docs, "scope", scope), ScopePreview.class);
    }

    /**
     * Published dictionaries the project can use, by version id; left out or null: the project's defaults and its
     * project dictionary. An empty list is none (QA BUG-018: the field is nullable in the contract so that "left out"
     * does not arrive as an empty list).
     */
    private List<JsonNode> dictionaries(Project project, JsonNullable<List<UUID>> requested) {
        var docs = new ArrayList<JsonNode>();
        List<UUID> ids = requested == null ? null : requested.orElse(null);
        if (ids == null) {
            ids = new ArrayList<>(project.getDefaults().getDictionaryVersionIds() == null
                    ? List.of() : project.getDefaults().getDictionaryVersionIds());
            ids.addAll(database.queryForList("SELECT latest_published_version_id FROM presets WHERE id = ?",
                    UUID.class, project.getProjectDictionaryId()));
        }
        for (UUID id : ids) {
            var doc = database.query("""
                    SELECT v.doc::text FROM preset_versions v JOIN presets p ON p.id = v.preset_id
                    WHERE v.id = ? AND v.status = 'published' AND p.kind = 'dictionary'
                      AND (p.layer = 'system' OR (p.org_id = ? AND (p.project_id IS NULL OR p.project_id = ?)))
                    """, (record, index) -> json.read(record.getString("doc"), JsonNode.class),
                    id, project.getOrgId(), project.getId()).stream().findFirst().orElseThrow(() ->
                    failure(HttpStatus.BAD_REQUEST, "invalid_preset", "The dictionary is unavailable for this project."));
            docs.add(doc);
        }
        return docs;
    }

    private ModelVersion enqueue(Project project, VersionRow row, UUID actor) {
        return enqueue(project, row, actor, true, Jobs.UPLOAD);
    }

    private ModelVersion enqueue(Project project, VersionRow row, UUID actor, boolean metered, int priority) {
        UUID id = row.tree().getId();
        String prefix = ObjectStorage.orgPrefix(project.getOrgId()) + "models/" + id + "/" + Ids.newId() + "/";
        UUID job = jobs.enqueue("parse", project.getOrgId(), project.getId(), actor, "modelVersion", id, prefix,
                Map.of("modelVersionId", id, "sourceKey", row.source(), "fileName", row.tree().getFileName()), priority, metered);
        database.update("UPDATE model_versions SET status = 'queued', parse_job_id = ?, error = NULL WHERE id = ?", job, id);
        event(project, actor, "model_version.queued", "modelVersion", id);
        return version(id).tree();
    }

    private VersionRow visible(UUID id, UUID actor) {
        var row = version(id);
        projects.require(row.project(), actor);
        return row;
    }

    private String ready(VersionRow row, String artifact) {
        if (row.tree().getStatus() != ModelVersionStatus.READY) {
            throw failure(HttpStatus.CONFLICT, "model_not_ready", "The model version is not ready.");
        }
        return Lenient.text(row.artifacts().path(artifact));
    }

    private ModelRow model(UUID id) {
        return database.query(MODEL_QUERY + " AND m.id = ?", this::modelRow, id).stream().findFirst()
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "not_found", "The model was not found."));
    }

    private VersionRow version(UUID id) {
        return database.query(VERSION_QUERY + " AND v.id = ?", this::versionRow, id).stream().findFirst()
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "not_found", "The model version was not found."));
    }

    private VersionRow historicalVersion(UUID id) {
        return database.query(VERSION_QUERY.replace("WHERE v.deleted_at IS NULL", "WHERE true") + " AND v.id = ?",
                this::versionRow, id).stream().findFirst()
                .orElseThrow(() -> failure(HttpStatus.NOT_FOUND, "not_found", "The model version was not found."));
    }

    private VersionRow visibleArtifactVersion(UUID version, UUID actor) {
        var row = historicalVersion(version);
        projects.require(row.project(), actor);
        if (row.deleted() && withUsage(row).getUsedBy().isEmpty()) {
            throw failure(HttpStatus.NOT_FOUND, "not_found", "The model version was not found.");
        }
        return row;
    }

    private ModelVersion withUsage(VersionRow row) {
        UUID id = row.tree().getId();
        var revisions = database.query("""
                SELECT b.id, b.name, r.id AS revision, r.label, r.status FROM boqs b
                JOIN boq_revisions r ON r.boq_id = b.id
                WHERE b.project_id = ? AND (
                    r.inputs->'models' @> jsonb_build_array(jsonb_build_object('modelVersionId', CAST(? AS text)))
                    OR EXISTS (SELECT 1 FROM runs n WHERE n.revision_id = r.id
                       AND n.snapshot_versions->'models' @> jsonb_build_array(jsonb_build_object('modelVersionId', CAST(? AS text)))))
                ORDER BY b.name, r.number
                """, (data, index) -> new RevisionRef(data.getObject("id", UUID.class), data.getString("name"),
                    data.getObject("revision", UUID.class), data.getString("label"), RevisionStatus.fromValue(data.getString("status"))),
                row.project(), id, id);
        row.tree().setUsedBy(revisions);
        return row.tree();
    }

    /** {@link #withLatest(ModelRow)} from rows already read: the model's latest version and its newest one. */
    private Model withLatest(ModelRow row, List<VersionRow> candidates) {
        Integer latestNumber = null;
        if (row.latest() != null) {
            var latest = candidates.stream().filter(v -> v.tree().getId().equals(row.latest())).findFirst();
            if (latest.isEmpty()) return withLatest(row);       // not expected: the latest was deleted under the read
            row.tree().setLatestVersion(latest.get().tree());
            latestNumber = latest.get().tree().getNumber();
        }
        int above = latestNumber == null ? 0 : latestNumber;
        candidates.stream().filter(v -> v.tree().getNumber() > above).max(java.util.Comparator.comparingInt(v -> v.tree().getNumber()))
                .ifPresent(attempt -> row.tree().setLatestAttempt(attempt.tree()));
        return row.tree();
    }

    private Model withLatest(ModelRow row) {
        Integer latestNumber = null;
        if (row.latest() != null) {
            var latest = version(row.latest()).tree();
            row.tree().setLatestVersion(latest);
            latestNumber = latest.getNumber();
        }
        // Review C-39: the newest version when it is newer than the ready one and not ready (waiting, processing,
        // failed). The latest version is the newest ready one, so nothing above it is ready; a failure before it is
        // history, not news.
        database.query(VERSION_QUERY + " AND v.model_id = ? AND v.number > ? ORDER BY v.number DESC LIMIT 1", this::versionRow,
                row.tree().getId(), latestNumber == null ? 0 : latestNumber).stream().findFirst()
                .ifPresent(attempt -> row.tree().setLatestAttempt(attempt.tree()));
        return row.tree();
    }

    private ModelRow modelRow(ResultSet result, int ignored) throws SQLException {
        var model = new Model(result.getObject("id", UUID.class), result.getObject("project_id", UUID.class),
                result.getString("name"), result.getString("discipline"), result.getBoolean("archived"))
                .versionCount(result.getInt("version_count"));
        if (result.getString("scope") != null) model.setScope(json.read(result.getString("scope"), Map.class));
        return new ModelRow(model, result.getObject("latest_version_id", UUID.class));
    }

    private VersionRow versionRow(ResultSet result, int ignored) throws SQLException {
        ModelVersion version = new ModelVersion(result.getObject("id", UUID.class), result.getObject("model_id", UUID.class),
                result.getInt("number"), result.getString("file_name"), result.getInt("size_bytes"),
                ModelVersionStatus.fromValue(result.getString("status")), result.getObject("uploaded_at", OffsetDateTime.class))
                .sha256(result.getString("sha256")).note(result.getString("note"))
                .parseJobId(result.getObject("parse_job_id", UUID.class))
                .identicalToVersion(result.getObject("identical_to_number", Integer.class))
                .summary(json.read(result.getString("summary"), ModelSummary.class)).usedBy(List.of())
                .archived(result.getObject("archived_at") != null);
        if (result.getString("uploader_name") != null) {
            version.setUploadedBy(new UserRef(result.getObject("uploaded_by", UUID.class), result.getString("uploader_name")));
        }
        JsonNode error = json.read(result.getString("error"), JsonNode.class);
        if (error != null) {
            var failure = new com.boqlet.contract.model.Error(Lenient.text(error.path("code")), Lenient.text(error.path("message")));
            failure.setDetails(errorDetails(error));
            version.setError(failure);
        }
        return new VersionRow(version, result.getObject("project_id", UUID.class), result.getString("source_key"),
                result.getString("upload_key"), result.getString("multipart_id"),
                json.read(result.getString("artifacts"), JsonNode.class), error != null && Lenient.asBoolean(error.path("retryable")),
                result.getObject("deleted_at") != null);
    }

    static final String DETECT = "detect";

    /**
     * A file's size as the plan limit counts it (review C-40): decimal MB, as the plan table's "50 MB", rounded
     * up to one decimal, so the refusal and its message agree (a file of 50,000,001 bytes is 50.1 MB, over 50).
     */
    static BigDecimal megabytes(long bytes) {
        return BigDecimal.valueOf(bytes).movePointLeft(6).setScale(1, java.math.RoundingMode.CEILING);
    }

    /**
     * The disciplines a model may have (F03 §1): the keys of the federation settings the org can use (the
     * system default and the org's own), besides "detect", which leaves it to the first version (TF-128).
     */
    static java.util.Set<String> disciplines(JdbcTemplate database, UUID org) {
        return new java.util.HashSet<>(database.queryForList("""
                SELECT DISTINCT jsonb_object_keys(v.doc->'disciplines') FROM presets p
                JOIN preset_versions v ON v.id = p.latest_published_version_id
                WHERE p.kind = 'federation' AND NOT p.archived AND (p.layer = 'system' OR p.org_id = ?)
                    AND jsonb_typeof(v.doc->'disciplines') = 'object'
                """, String.class, org));
    }

    private String discipline(UUID org, String value) {
        String discipline = nonblank(value);
        if (discipline.equals(DETECT)) return discipline;
        var allowed = disciplines(database, org);
        if (!allowed.contains(discipline)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_discipline", "Choose one of the disciplines of the federation settings.",
                    Map.of("allowed", allowed.stream().sorted().toList()));
        }
        return discipline;
    }

    /** A model's scope, checked against its schema by the engine (`ModelScope`): a typo is refused, not ignored (TF-074). */
    private String scope(Map<String, Object> scope) {
        if (scope == null) return null;
        // The generated request defaults the scope to {}: nothing to check, and creating a model mustn't need the engine.
        if (scope.isEmpty()) return json.object(scope).toString();
        var checked = worker.rpc("check", Map.of("kind", "model-scope", "doc", scope), CheckResponse.class);
        if (!Boolean.TRUE.equals(checked.getOk())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_scope", "The model's scope is not valid.",
                    Map.of("problems", checked.getProblems()));
        }
        return json.object(scope).toString();
    }

    /**
     * An upload not completed within 24 h: the version fails with `upload_expired`, audited (TF-031). QA BUG-063:
     * as a file refused at `complete`, the failure is recorded as a failed parse job of the uploader that never ran,
     * so their "Needs you" lists it and takes its dismissal. Inside the caller's transaction.
     */
    public static void expireUpload(JdbcTemplate database, StoredJson json, AuditWriter audit, Jobs jobs, UUID org, UUID project, UUID version) {
        var error = json.object(Map.of("code", "upload_expired", "message", "The upload was not completed within 24 hours.",
                "retryable", false));
        record Expired(UUID uploader, String source, String file) {}
        var expired = database.query("""
                UPDATE model_versions SET status = 'failed', error = CAST(? AS jsonb), multipart_id = NULL
                WHERE id = ? AND status = 'awaiting_upload' RETURNING uploaded_by, source_key, file_name
                """, (row, index) -> new Expired(row.getObject(1, UUID.class), row.getString(2), row.getString(3)),
                error.toString(), version);
        if (expired.isEmpty()) return;
        var upload = expired.getFirst();
        UUID job = jobs.refused("parse", org, project, upload.uploader(), "modelVersion", version,
                ObjectStorage.orgPrefix(org) + "models/" + version + "/" + Ids.newId() + "/",
                Map.of("modelVersionId", version, "sourceKey", upload.source(), "fileName", upload.file()), error);
        database.update("UPDATE model_versions SET parse_job_id = ? WHERE id = ?", job, version);
        audit.record(new RequestContext(null, null, org, null), AuditWriter.ActorKind.SYSTEM, project,
                "model_version.failed", "modelVersion", version, json.object(Map.of("code", "upload_expired")));
    }

    private void event(Project project, UUID actor, String action, String type, UUID subject) {
        audit.record(new RequestContext(actor, null, project.getOrgId(), null), AuditWriter.ActorKind.USER,
                project.getId(), action, type, subject, json.object(Map.of()));
    }

    private static void checkModelActive(ModelRow row) {
        if (Boolean.TRUE.equals(row.tree().getArchived())) {
            throw failure(HttpStatus.CONFLICT, "model_archived", "The model is archived.");
        }
    }

    private static String nonblank(String value) {
        if (value.isBlank()) throw failure(HttpStatus.BAD_REQUEST, "invalid_body", "Provide a non-empty value.");
        return value.strip();
    }

    /** `409 invalid_transition` naming the version's current state (state-machines.md, TF-030). */
    private static ApiException transition(String message, ModelVersionStatus state) {
        return new ApiException(HttpStatus.CONFLICT, "invalid_transition", message, Map.of("state", state.getValue()));
    }

    private static ApiException failure(HttpStatus status, String code, String message) {
        return new ApiException(status, code, message, Map.of());
    }

    private record ModelRow(Model tree, UUID latest) {}
    /**
     * A failed version's `error.details`. TF-020: whether a retry can help; TF-037: the job's own code when it
     * isn't one of the version's; BUG-020: the values the engine's message holds (`line` and `byte` of a file cut
     * short or damaged, `files` and `ifcFiles` of an archive), so the app says them in its own language.
     */
    static Map<String, Object> errorDetails(JsonNode error) {
        var details = new java.util.LinkedHashMap<String, Object>();
        details.put("retryable", Lenient.asBoolean(error.path("retryable"), false));
        if (error.hasNonNull("cause")) details.put("cause", Lenient.text(error.path("cause")));
        error.path("details").properties().forEach(field -> {
            JsonNode value = field.getValue();
            if (value.isValueNode() && !value.isNull()) {
                details.putIfAbsent(field.getKey(), value.isNumber() ? value.numberValue()
                        : value.isBoolean() ? (Object) value.booleanValue() : Lenient.text(value));
            }
        });
        return details;
    }

    private record VersionRow(ModelVersion tree, UUID project, String source, String upload, String multipart,
                              JsonNode artifacts, boolean retryable, boolean deleted) {}
}
