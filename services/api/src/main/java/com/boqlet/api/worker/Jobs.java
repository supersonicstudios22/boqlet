package com.boqlet.api.worker;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.api.realtime.Notifications;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.contract.model.Job;
import com.boqlet.contract.model.JobError;
import com.boqlet.contract.model.JobProgress;
import com.boqlet.contract.model.JobStatus;
import tools.jackson.databind.JsonNode;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.time.YearMonth;
import java.time.ZoneOffset;
import java.math.BigDecimal;
import java.util.List;
import java.util.Objects;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.http.HttpStatus;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class Jobs {
    private static final Set<String> METERED = Set.of("parse", "run", "preview");
    /**
     * The priority of work nobody is waiting for (the sample project's parse and first run, QA BUG-046): claimed
     * after every job a person asked for (runs 0, previews 1, comparisons 2, exports and imports 3, parses 5, the
     * Excel written when a version is saved 7).
     */
    public static final int BACKGROUND = 9;
    /** An upload's parse: after the runs, previews, exports and imports people wait for at their desk. */
    public static final int UPLOAD = 5;
    /**
     * An export a person asked for: they watch it being written and the app gives up on it after two minutes, so it
     * goes before a queued parse (which takes from seconds to minutes) and after every run and preview.
     */
    public static final int EXPORT = 3;
    /**
     * The Excel written when a version is saved (QA BUG-047): nobody pressed Export, so it is claimed after every run
     * and every parse that is waiting (it queued as an export a person asked for, ahead of an upload's parse). A slot
     * that is already writing a workbook is not taken back.
     */
    public static final int SAVED_VERSION_EXPORT = 7;
    /**
     * The free public readiness check (no account, `readiness/ReadinessChecks`): claimed after every job of every
     * firm, sample projects' included, so paying customers' work always goes first. Not an outage when it waits
     * (the queue-wait alert counts only priorities below {@link #BACKGROUND}).
     */
    public static final int READINESS = 10;
    private static final org.slf4j.Logger log = org.slf4j.LoggerFactory.getLogger(Jobs.class);
    private final io.micrometer.core.instrument.MeterRegistry meters;
    private final JdbcTemplate database;
    private final StoredJson json;
    private final EntitlementService limits;
    private final ProjectAccess projects;
    private final OrgAccess orgs;
    private final ObjectStorage storage;
    private final Notifications notifications;
    private final AuditWriter audit;
    private final StorageGrants grants;
    private final Map<String, JobHandler> handlers;
    private final String transport;
    private final String modelPool;
    private final String generalPool;

    Jobs(JdbcTemplate database, StoredJson json, EntitlementService limits, ProjectAccess projects, OrgAccess orgs, ObjectStorage storage,
         List<JobHandler> handlers, Notifications notifications, AuditWriter audit, io.micrometer.core.instrument.MeterRegistry meters,
         StorageGrants grants,
         @Value("${BOQLET_ENGINE_TRANSPORT:http}") String transport,
         @Value("${BOQLET_ENGINE_MODEL_POOL:default}") String modelPool,
         @Value("${BOQLET_ENGINE_GENERAL_POOL:default}") String generalPool) {
        this.database = database;
        this.json = json;
        this.limits = limits;
        this.projects = projects;
        this.orgs = orgs;
        this.storage = storage;
        this.notifications = notifications;
        this.audit = audit;
        this.meters = meters;
        this.grants = grants;
        if (!Set.of("http", "postgres").contains(transport)) throw new IllegalArgumentException("Invalid BOQLET_ENGINE_TRANSPORT.");
        this.transport = transport;
        this.modelPool = modelPool;
        this.generalPool = generalPool;
        this.handlers = handlers.stream().collect(Collectors.toUnmodifiableMap(JobHandler::type, Function.identity()));
    }

    /** Jobs that read a model go to the model pool (a readiness check parses one), the rest to the general pool. */
    private String pool(String type) {
        return METERED.contains(type) || type.equals("diff") || type.equals("readiness") ? modelPool : generalPool;
    }

    public record Attempt(UUID id, String type, UUID org, UUID project, UUID subject, UUID actor, String prefix,
                          JsonNode input, int number, int maxAttempts, String contract, OffsetDateTime startedAt, boolean metered) {
        public String attemptPrefix() {
            return attemptPrefix(prefix, number);
        }

        static String attemptPrefix(String prefix, int number) {
            return prefix.replaceAll("/+$", "") + "/attempt-" + number + "/";
        }

        Map<String, Object> envelope() {
            // A readiness check belongs to no organisation: its envelope has no `orgId`.
            var envelope = new java.util.LinkedHashMap<String, Object>();
            envelope.put("jobId", id);
            envelope.put("type", type);
            if (org != null) envelope.put("orgId", org);
            envelope.put("input", input);
            envelope.put("outputPrefix", attemptPrefix());
            envelope.put("attempt", number);
            envelope.put("contract", contract);
            return envelope;
        }
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public UUID enqueue(String type, UUID org, UUID project, UUID actor, String subjectType, UUID subject,
                        String prefix, Map<String, ?> input, int priority) {
        return enqueue(type, org, project, actor, subjectType, subject, prefix, input, priority, true);
    }

    @Transactional(propagation = Propagation.MANDATORY)
    public UUID enqueue(String type, UUID org, UUID project, UUID actor, String subjectType, UUID subject,
                        String prefix, Map<String, ?> input, int priority, boolean metered) {
        if (!handlers.containsKey(type)) throw new IllegalArgumentException("Unregistered job type " + type);
        if (metered && METERED.contains(type)) {
            BigDecimal used = limits.processingMillis(org, YearMonth.now(ZoneOffset.UTC));
            limits.checkConsumption(org, actor, "processingMinutesPerMonth", used, 60_000);
        }
        UUID id = Ids.newId();
        database.update("""
                INSERT INTO jobs (id, type, org_id, project_id, created_by, subject_type, subject_id, output_prefix,
                                  input, priority, metered, transport, pool)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), ?, ?, ?, ?)
                """, id, type, org, project, actor, subjectType, subject, prefix, json.object(input).toString(), priority,
                metered, transport, pool(type));
        if (transport.equals("postgres")) grantQueued(id);
        return id;
    }

    /**
     * QA BUG-063: work that was refused before it could be queued (an upload that is not an IFC file, found when
     * the upload is completed; an upload not completed within 24 hours), recorded as a failed job so the refusal is listed and dismissed in "Needs you" like
     * every other failure (review C-39). It never ran: no attempt, not metered, no usage event.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public UUID refused(String type, UUID org, UUID project, UUID actor, String subjectType, UUID subject,
                        String prefix, Map<String, ?> input, JsonNode error) {
        if (!handlers.containsKey(type)) throw new IllegalArgumentException("Unregistered job type " + type);
        UUID id = Ids.newId();
        database.update("""
                INSERT INTO jobs (id, type, org_id, project_id, created_by, subject_type, subject_id, output_prefix,
                                  input, metered, transport, pool, status, error, finished_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), false, ?, ?, 'failed', CAST(? AS jsonb), now())
                """, id, type, org, project, actor, subjectType, subject, prefix, json.object(input).toString(),
                transport, pool(type), error.toString());
        return id;
    }

    /**
     * Review D-50: a queued job of the PostgreSQL transport carries the signed storage URLs of its next attempt
     * ({@code worker_grant}), which {@code queue_claim} hands to the worker with the envelope: the queue worker
     * reaches storage through them only. They are signed when the job is queued (here and on a retry) and may be
     * handed out until {@code worker_grant_until}; {@link #refreshQueueGrants} signs them again before then.
     */
    private void grantQueued(UUID id) {
        if (grants.enabled()) queued("id = ?", id).forEach(this::grant);
    }

    /** Signs again the URLs of queued jobs whose grant ends within 10 minutes (or is missing: queued before D-50). */
    @Transactional
    public int refreshQueueGrants() {
        if (!grants.enabled()) return 0;
        var due = queued("""
                (worker_grant_until IS NULL OR worker_grant_until < ?
                 OR (worker_grant->>'attempt')::int IS DISTINCT FROM attempts + 1)
                ORDER BY priority, available_at, id LIMIT 100 FOR UPDATE SKIP LOCKED
                """, OffsetDateTime.now(ZoneOffset.UTC).plus(GRANT_REFRESH_BEFORE));
        due.forEach(this::grant);
        return due.size();
    }

    static final java.time.Duration GRANT_REFRESH_BEFORE = java.time.Duration.ofMinutes(10);

    private record Queued(UUID id, String type, JsonNode input, String prefix, int next) {}

    private List<Queued> queued(String condition, Object... args) {
        return database.query("SELECT id, type, input, output_prefix, attempts FROM jobs WHERE status = 'queued' AND transport = 'postgres' AND "
                + condition, (row, index) -> new Queued(row.getObject("id", UUID.class), row.getString("type"),
                json.read(row.getString("input"), JsonNode.class), row.getString("output_prefix"), row.getInt("attempts") + 1), args);
    }

    private void grant(Queued job) {
        // Java's clock, not the database's: the URLs' own expiry is Java's, and queue_claim compares with the real time.
        var until = OffsetDateTime.now(ZoneOffset.UTC).plus(StorageGrants.QUEUE_WINDOW);
        var grant = grants.job(job.type(), job.input(), Attempt.attemptPrefix(job.prefix(), job.next()), grants.queueTtl());
        grant.put("attempt", job.next());
        database.update("UPDATE jobs SET worker_grant = CAST(? AS jsonb), worker_grant_until = ? WHERE id = ?",
                json.object(grant).toString(), until, job.id());
    }

    public Job get(UUID id, UUID actor) {
        var row = record(id);
        readable(row, actor);
        var output = row.job().getOutput();
        if (output != null && output.remove("previewObjectKey") instanceof String key) {
            output.put("previewResultUrl", storage.download(key, "private, no-store", "application/json").toString());
        }
        return row.job();
    }

    @Transactional
    public Job cancel(UUID id, UUID actor) {
        var row = record(id);
        readable(row, actor);
        if (row.project() != null) {
            projects.lock(row.project(), actor, switch (row.job().getType()) {
                case "parse" -> "editModels";
                case "preview" -> "editPresets";
                default -> "editBoqs";
            });
        } else {
            orgs.lock(row.org(), actor, com.boqlet.contract.model.OrgRole.OWNER, com.boqlet.contract.model.OrgRole.ADMIN);
        }
        var attempts = database.query("SELECT * FROM jobs WHERE id = ? FOR UPDATE", this::attempt, id);
        var current = record(id).job().getStatus();
        if (current == JobStatus.QUEUED) {
            finishTerminal(attempts.getFirst(), "cancelled", json.object(Map.of()), OffsetDateTime.now(ZoneOffset.UTC));
        } else if (current == JobStatus.RUNNING) {
            database.update("UPDATE jobs SET cancel_requested = true WHERE id = ?", id);
        } else {
            // TF-030: the refusal names the job's current state (state-machines.md).
            throw new ApiException(HttpStatus.CONFLICT, "invalid_transition", "This job has already finished.",
                    Map.of("state", current.getValue()));
        }
        // BR-51: who cancelled what, and when (TF-034). The job's own end (cancelled, or finished first) follows.
        audit.record(new RequestContext(actor, null, row.org(), null), AuditWriter.ActorKind.USER, row.project(),
                "job.cancelled", "job", id, json.object(Map.of("type", row.job().getType(),
                        "subjectType", String.valueOf(row.job().getSubjectType()), "subjectId", String.valueOf(row.job().getSubjectId()),
                        "status", current.getValue())));
        return record(id).job();
    }

    /**
     * Takes a failed job off its starter's "Needs you" list (review C-39, DEC-51). Only the starter's list shows it,
     * so anyone else gets 404, as for a job they can't see; a job that hasn't failed is 409 with its state.
     */
    @Transactional
    public void dismiss(UUID id, UUID actor) {
        var row = record(id);
        readable(row, actor);
        if (!actor.equals(database.queryForObject("SELECT created_by FROM jobs WHERE id = ?", UUID.class, id))) {
            throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The job was not found.", Map.of());
        }
        if (row.job().getStatus() != JobStatus.FAILED) {
            throw new ApiException(HttpStatus.CONFLICT, "invalid_transition", "Only a failed job can be dismissed.",
                    Map.of("state", row.job().getStatus().getValue()));
        }
        database.update("UPDATE jobs SET dismissed_at = coalesce(dismissed_at, now()) WHERE id = ?", id);
    }

    @Transactional
    public Attempt claim(UUID dispatcher) {
        var available = database.query("""
                UPDATE jobs SET status = 'running', attempts = attempts + 1, worker_id = ?,
                                heartbeat_at = now(), started_at = now(), error = NULL, progress = NULL
                WHERE id = (
                    SELECT id FROM jobs WHERE status = 'queued' AND transport = 'http' AND available_at <= now()
                    ORDER BY priority, created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
                ) RETURNING *
                """, this::attempt, dispatcher);
        if (available.isEmpty()) return null;
        Attempt claimed = available.getFirst();
        handlers.get(claimed.type()).running(claimed);
        return claimed;
    }

    public boolean heartbeat(Attempt attempt, UUID dispatcher) {
        return database.update("""
                UPDATE jobs SET heartbeat_at = now()
                WHERE id = ? AND status = 'running' AND attempts = ? AND worker_id = ? AND NOT cancel_requested
                """, attempt.id(), attempt.number(), dispatcher) == 1;
    }

    public void progress(Attempt attempt, JsonNode progress) {
        var publicProgress = json.object(progress);
        publicProgress.remove("jobId");
        database.update("""
                UPDATE jobs SET progress = CAST(? AS jsonb)
                WHERE id = ? AND attempts = ? AND status = 'running' AND NOT cancel_requested
                """, publicProgress.toString(), attempt.id(), attempt.number());
    }

    @Transactional
    public void reclaimLostJobs() {
        var stale = database.query("""
                SELECT * FROM jobs WHERE status = 'running' AND worker_result IS NULL
                    AND heartbeat_at < now() - interval '30 seconds'
                ORDER BY heartbeat_at LIMIT 20 FOR UPDATE SKIP LOCKED
                """, (row, index) -> new Lost(attempt(row, index), row.getBoolean("cancel_requested")));
        for (Lost lost : stale) {
            Attempt attempt = lost.attempt();
            if (!lost.cancelled() && attempt.number() < attempt.maxAttempts()) {
                requeue(attempt);
            } else {
                finishTerminal(attempt, lost.cancelled() ? "cancelled" : "failed",
                        json.object(Map.of("error", Map.of("code", "worker_lost",
                                "message", "The worker stopped before completing the job.", "retryable", true))),
                        OffsetDateTime.now(ZoneOffset.UTC));
            }
        }
    }

    /**
     * The worker could not be reached before the job started (connection refused or timed out): the job waits
     * for it without using up an attempt, for at most the first 30 minutes of the job's life; answers false
     * when it may not wait any longer (TF-184).
     */
    @Transactional
    public boolean postpone(Attempt attempt, UUID dispatcher) {
        return database.update("""
                UPDATE jobs SET status = 'queued', attempts = attempts - 1, available_at = now() + interval '10 seconds',
                                started_at = NULL, worker_id = NULL, heartbeat_at = NULL, worker_result = NULL,
                                worker_announced = false, progress = CAST(? AS jsonb)
                WHERE id = ? AND attempts = ? AND worker_id = ? AND status = 'running' AND NOT cancel_requested
                    AND created_at > now() - interval '30 minutes'
                """, json.object(Map.of("stage", "waiting_for_worker", "pct", 0,
                        "message", "Waiting for the processing service.")).toString(),
                attempt.id(), attempt.number(), dispatcher) == 1;
    }

    @Transactional
    public void finish(Attempt attempt, UUID dispatcher, JsonNode result) {
        var rows = database.queryForList("""
                SELECT cancel_requested FROM jobs WHERE id = ? AND attempts = ? AND worker_id = ? AND status = 'running'
                FOR UPDATE
                """, Boolean.class, attempt.id(), attempt.number(), dispatcher);
        if (rows.isEmpty()) return;
        complete(attempt, rows.getFirst(), result);
    }

    List<UUID> pendingQueueJobs() {
        return database.queryForList("""
                SELECT id FROM jobs WHERE status = 'running' AND transport = 'postgres'
                    AND (worker_result IS NOT NULL OR NOT worker_announced)
                ORDER BY created_at, id LIMIT 20
                """, UUID.class);
    }

    @Transactional
    public void ingestQueueJob(UUID id, JsonNode failure) {
        database.query("""
                SELECT * FROM jobs WHERE id = ? AND status = 'running' AND transport = 'postgres'
                    AND (worker_result IS NOT NULL OR NOT worker_announced) FOR NO KEY UPDATE SKIP LOCKED
                """, (row, index) -> new Delivery(attempt(row, index), row.getBoolean("worker_announced"),
                row.getBoolean("cancel_requested"), json.read(row.getString("worker_result"), JsonNode.class)), id)
                .stream().findFirst().ifPresent(delivery -> {
            var attempt = delivery.attempt();
            if (failure != null) {                         // the result could not be stored (`ingestion_failed` / `result_invalid`)
                complete(attempt, delivery.cancelled(), failure);
                return;
            }
            if (!delivery.announced()) {
                handlers.get(attempt.type()).running(attempt);
                database.update("UPDATE jobs SET worker_announced = true WHERE id = ?", id);
            }
            if (delivery.result() != null) complete(attempt, delivery.cancelled(), delivery.result());
        });
    }

    private record Delivery(Attempt attempt, boolean announced, boolean cancelled, JsonNode result) {}

    private void complete(Attempt attempt, boolean cancelled, JsonNode result) {
        String status = cancelled ? "cancelled" : Lenient.text(result.path("status"), "failed");
        if (!Set.of("succeeded", "failed", "cancelled").contains(status)) {
            throw new IllegalStateException("Invalid terminal job status.");
        }
        if ("failed".equals(status) && Lenient.asBoolean(result.path("error").path("retryable"), false)
                && attempt.number() < attempt.maxAttempts()) {
            requeue(attempt);
            return;
        }
        finishTerminal(attempt, status, result, OffsetDateTime.now(ZoneOffset.UTC));
    }

    private void requeue(Attempt attempt) {
        // The failed attempt's processing time counts (BR-62, TF-036); the wait for the retry doesn't: started_at
        // is cleared until the next claim sets it again.
        database.update("""
                UPDATE jobs SET status = 'queued', available_at = now() + (? * interval '10 seconds'),
                                processing_ms = processing_ms + coalesce(greatest(0, (extract(epoch FROM now() - started_at) * 1000)::bigint), 0),
                                started_at = NULL,
                                worker_id = NULL, heartbeat_at = NULL, progress = NULL, worker_result = NULL, worker_announced = false
                WHERE id = ?
                """, attempt.number(), attempt.id());
        grantQueued(attempt.id());
    }

    private void finishTerminal(Attempt attempt, String status, JsonNode result, OffsetDateTime finished) {
        try (var scope = com.boqlet.api.http.LogContext.job(attempt.id(), attempt.org())) {
            finishTerminalLogged(attempt, status, result, finished);
        }
    }

    /**
     * Size class of a job by its model (overview.md "Model processing"): small < 20 MB, medium up to
     * 300 MB, large above; runs and other jobs without a model size are "none".
     */
    static String sizeClass(JsonNode metrics) {
        long bytes = Lenient.asLong(metrics.path("modelBytes"), -1);
        if (bytes < 0) return "none";
        return bytes < 20L << 20 ? "small" : bytes <= 300L << 20 ? "medium" : "large";
    }

    private void finishTerminalLogged(Attempt attempt, String status, JsonNode result, OffsetDateTime finished) {
        if (attempt.startedAt() != null) {
            var took = java.time.Duration.between(attempt.startedAt(), finished);
            meters.timer("boqlet.jobs.duration", "type", attempt.type(), "status", status, "size", sizeClass(result.path("metrics")))
                    .record(took);
            log.atInfo().addKeyValue("jobType", attempt.type()).addKeyValue("jobStatus", status)
                    .addKeyValue("attempt", attempt.number()).addKeyValue("durationMs", took.toMillis())
                    .log("Job {} {} after {} ms", attempt.type(), status, took.toMillis());
        }
        Map<String, Object> output = handlers.get(attempt.type()).finished(attempt, status, result);
        JsonNode error = "failed".equals(status) ? result.get("error") : null;
        database.update("""
                UPDATE jobs SET status = ?, finished_at = ?, output = CAST(? AS jsonb), error = CAST(? AS jsonb),
                                worker_id = NULL, heartbeat_at = NULL, worker_result = NULL, worker_grant = NULL,
                                worker_grant_until = NULL WHERE id = ?
                """, status, finished, output == null ? null : json.object(output).toString(),
                error == null ? null : error.toString(), attempt.id());
        // A usage event for every parse, run and preview that ends, cancelled ones too (BR-62, TF-036): the
        // earlier attempts' processing time plus this attempt's (none for a job cancelled while it waited).
        // An unmetered job (the sample project's) writes one with zero minutes: shown, not billed (P54, Q62).
        if (METERED.contains(attempt.type())) {
            var metrics = result.path("metrics");
            long earlier = Objects.requireNonNullElse(database.queryForObject("SELECT processing_ms FROM jobs WHERE id = ?",
                    Long.class, attempt.id()), 0L);
            long current = attempt.startedAt() == null ? 0
                    : Lenient.asLong(result.path("durationMs"), java.time.Duration.between(attempt.startedAt(), finished).toMillis());
            limits.recordUsage(attempt.org(), attempt.project(), attempt.id(), attempt.type(),
                    attempt.startedAt() == null ? finished : attempt.startedAt(),
                    attempt.metered() ? Math.max(0, earlier) + Math.max(0, current) : 0, metric(metrics, "modelBytes"), metric(metrics, "elementCount"), status);
        }
        notifyFinished(attempt, status, result);
    }

    /** A parse that took longer than this sends its "ready" email too (review C-49, F13): one waits for it then. */
    static final long READY_EMAIL_AFTER_MS = 120_000;

    /** The email category of a finished job's notification (review C-49): failures always, a ready model after a long parse. */
    static String category(String kind, long durationMs) {
        if (kind.equals("job.failed")) return "jobs";
        if (kind.equals("model_version.ready")) return durationMs > READY_EMAIL_AFTER_MS ? "jobs" : null;
        return null;
    }

    private void notifyFinished(Attempt attempt, String status, JsonNode result) {
        if (attempt.project() == null || status.equals("cancelled")) return;
        String link = notifications.projectUrl(attempt.org(), attempt.project());
        String type = attempt.type();
        var params = new java.util.LinkedHashMap<String, Object>(Map.of("jobId", attempt.id(), "type", type));
        // Review C-49: every message names its project, and what it is about (the BoQ, the model and file).
        database.query("SELECT name FROM projects WHERE id = ?", (row, index) -> row.getString("name"), attempt.project())
                .stream().findFirst().ifPresent(name -> params.put("project", name));
        if (type.equals("run") || type.equals("export_xlsx")) {
            // A run's BoQ, or an export's (through its revision), with its file name.
            var bills = database.query(type.equals("run") ? """
                    SELECT b.id, b.name, NULL AS file FROM runs n JOIN boq_revisions r ON r.id = n.revision_id
                    JOIN boqs b ON b.id = r.boq_id WHERE n.id = ?
                    """ : """
                    SELECT b.id, b.name, e.file_name AS file FROM exports e JOIN boq_revisions r ON r.id = e.revision_id
                    JOIN boqs b ON b.id = r.boq_id WHERE e.id = ?
                    """, (row, index) -> new String[]{row.getString("id"), row.getString("name"), row.getString("file")}, attempt.subject());
            if (!bills.isEmpty()) {
                params.put("boq", bills.getFirst()[1]);
                if (bills.getFirst()[2] != null) params.put("file", bills.getFirst()[2]);
                link += "/boqs/" + bills.getFirst()[0];
            }
        }
        if (type.equals("parse")) {
            params.put("fileName", Lenient.text(attempt.input().path("fileName")));
            // "{model} v{version} is ready" / "could not be processed"; the link opens the version.
            var versions = database.query("""
                    SELECT m.id, m.name, v.number FROM model_versions v JOIN models m ON m.id = v.model_id WHERE v.id = ?
                    """, (row, index) -> new Object[]{row.getString("id"), row.getString("name"), row.getInt("number")}, attempt.subject());
            if (!versions.isEmpty()) {
                params.put("model", versions.getFirst()[1]);
                params.put("version", versions.getFirst()[2]);
                link += "/models/" + versions.getFirst()[0] + "/versions/" + attempt.subject();
            }
        }
        String kind;
        if (status.equals("failed")) {
            kind = "job.failed";
            // The version's own code for a parse (state-machines.md; its handler has stored it), else the job's.
            String code = type.equals("parse")
                    ? database.query("SELECT error->>'code' FROM model_versions WHERE id = ?", (row, index) -> row.getString(1), attempt.subject())
                            .stream().filter(java.util.Objects::nonNull).findFirst().orElse("")
                    : Lenient.text(result.path("error").path("code"), "");
            if (!code.isBlank()) params.put("code", code);
        } else if (type.equals("parse")) {
            kind = "model_version.ready";
        } else if (type.equals("run") && Lenient.asInt(result.path("output").path("counts").path("blockingQuestions")) > 0) {
            kind = "run.needs_input";
            params.put("count", Lenient.asInt(result.path("output").path("counts").path("blockingQuestions")));
            link += "?tab=questions";
        } else {
            kind = "job.succeeded";
        }
        long took = attempt.startedAt() == null ? 0 : java.time.Duration.between(attempt.startedAt(), OffsetDateTime.now(ZoneOffset.UTC)).toMillis();
        notifications.send(attempt.actor(), attempt.org(), attempt.project(), kind, category(kind, took), params, link, type, attempt.subject());
    }

    private static Long metric(JsonNode metrics, String key) {
        return Lenient.canConvertToLong(metrics.path(key)) ? Lenient.asLong(metrics.path(key)) : null;
    }

    private JobRow record(UUID id) {
        return database.query("SELECT * FROM jobs WHERE id = ?", (row, index) -> {
            var result = new Job(row.getObject("id", UUID.class), row.getString("type"),
                    JobStatus.fromValue(row.getString("status")), row.getObject("created_at", OffsetDateTime.class))
                    .subjectId(row.getString("subject_id")).subjectType(row.getString("subject_type"))
                    .progress(json.read(row.getString("progress"), JobProgress.class))
                    .error(json.read(row.getString("error"), JobError.class))
                    .startedAt(row.getObject("started_at", OffsetDateTime.class))
                    .finishedAt(row.getObject("finished_at", OffsetDateTime.class));
            if (row.getString("output") != null) result.setOutput(json.read(row.getString("output"), Map.class));
            return new JobRow(result, row.getObject("org_id", UUID.class), row.getObject("project_id", UUID.class));
        }, id).stream().findFirst().orElseThrow(() ->
                new ApiException(HttpStatus.NOT_FOUND, "not_found", "The job was not found.", Map.of()));
    }

    private void readable(JobRow row, UUID actor) {
        // A readiness check's job (no organisation) is nobody's to read through /jobs: its token is the only handle.
        if (row.org() == null) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The job was not found.", Map.of());
        if (row.project() == null) orgs.require(row.org(), actor);
        else projects.require(row.project(), actor);
    }

    private Attempt attempt(ResultSet row, int ignored) throws SQLException {
        return new Attempt(row.getObject("id", UUID.class), row.getString("type"), row.getObject("org_id", UUID.class),
                row.getObject("project_id", UUID.class), row.getObject("subject_id", UUID.class),
                row.getObject("created_by", UUID.class), row.getString("output_prefix"),
                json.read(row.getString("input"), JsonNode.class), row.getInt("attempts"), row.getInt("max_attempts"),
                row.getString("contract_version"), row.getObject("started_at", OffsetDateTime.class), row.getBoolean("metered"));
    }

    private record JobRow(Job job, UUID org, UUID project) {}
    private record Lost(Attempt attempt, boolean cancelled) {}
}
