package com.boqlet.api.readiness;

import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RateLimits;
import com.boqlet.api.identity.HumanVerification;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.Jobs;
import com.boqlet.contract.model.Error;
import com.boqlet.contract.model.ReadinessCheck;
import com.boqlet.contract.model.ReadinessCheckProgress;
import com.boqlet.contract.model.ReadinessCheckStarted;
import com.boqlet.contract.model.ReadinessReport;
import com.boqlet.contract.model.StartReadinessCheckRequest;
import io.micrometer.core.instrument.MeterRegistry;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Base64;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

/**
 * The free, public IFC quantity readiness check (docs/product/readiness-check.md): a visitor without an account
 * uploads one IFC file and gets a report on how ready the model is for quantity takeoff, computed by the engine
 * (job type {@code readiness}). Off unless {@code BOQLET_READINESS_CHECK=true}: every route then answers 404.
 *
 * <p>Abuse and privacy: a human check ({@link HumanVerification}; a provider outage lets the request through under this throttle) and throttling per address ({@code BOQLET_READINESS_PER_HOUR})
 * and in all ({@code BOQLET_READINESS_GLOBAL_PER_HOUR}) on start; at most {@code BOQLET_READINESS_MAX_WAITING}
 * uploaded checks wait; at most {@code BOQLET_READINESS_MAX_CONCURRENT} engine jobs at a time, queued at the lowest
 * priority ({@link Jobs#READINESS}) so every firm's work goes first; a file of at most {@code BOQLET_READINESS_MAX_MB}
 * MB (the signed upload URL carries the size). A check belongs to no organisation or user; the handle is a random
 * token whose hash alone is stored; the file is deleted when the check ends, and the check, its job and its report
 * one hour later ({@code BOQLET_READINESS_RETENTION}); anything older than a day goes whatever its state.
 */
@Service
public class ReadinessChecks {
    static final String TYPE = "readiness";
    static final String SUBJECT = "readiness_check";
    /** An upload not completed within this is deleted (the signed URL lives as long). */
    static final Duration UPLOAD_WINDOW = Duration.ofHours(1);
    /** Whatever its state, nothing of a check outlives this. */
    static final Duration HARD_LIMIT = Duration.ofHours(24);
    static final int READS_PER_MINUTE = 120;
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_-]{43}");
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Logger LOG = LoggerFactory.getLogger(ReadinessChecks.class);

    private final JdbcTemplate database;
    private final TransactionTemplate transactions;
    private final StoredJson json;
    private final ObjectStorage storage;
    private final Jobs jobs;
    private final RateLimits limits;
    private final HumanVerification humans;
    private final MeterRegistry meters;
    private final Settings settings;

    /** The check's settings, read at start (all environment variables; see docs/development/local-setup.md). */
    public record Settings(boolean enabled, int maxMb, int perHour, int globalPerHour, int maxConcurrent, int maxWaiting,
                           Duration retention) {
        public long maxBytes() {
            return maxMb * 1_000_000L;            // decimal MB, as the plans' model limits (C-40)
        }
    }

    ReadinessChecks(JdbcTemplate database, TransactionTemplate transactions, StoredJson json, ObjectStorage storage, Jobs jobs,
                    RateLimits limits, HumanVerification humans, MeterRegistry meters,
                    @Value("${BOQLET_READINESS_CHECK:false}") boolean enabled,
                    @Value("${BOQLET_READINESS_MAX_MB:50}") int maxMb,
                    @Value("${BOQLET_READINESS_PER_HOUR:3}") int perHour,
                    @Value("${BOQLET_READINESS_GLOBAL_PER_HOUR:200}") int globalPerHour,
                    @Value("${BOQLET_READINESS_MAX_CONCURRENT:2}") int maxConcurrent,
                    @Value("${BOQLET_READINESS_MAX_WAITING:50}") int maxWaiting,
                    @Value("${BOQLET_READINESS_RETENTION:PT1H}") Duration retention) {
        this.database = database;
        this.transactions = transactions;
        this.json = json;
        this.storage = storage;
        this.jobs = jobs;
        this.limits = limits;
        this.humans = humans;
        this.meters = meters;
        // One signed PUT carries the whole file (storage takes up to 100 MiB in one; complete() seals no multipart upload).
        if (maxMb <= 0 || maxMb > 100 || perHour <= 0 || globalPerHour <= 0 || maxConcurrent <= 0 || maxWaiting <= 0
                || retention.isNegative() || retention.isZero() || retention.compareTo(HARD_LIMIT) > 0) {
            throw new IllegalArgumentException("Invalid BOQLET_READINESS_* settings: limits must be positive, the file at most 100 MB and the retention at most a day.");
        }
        this.settings = new Settings(enabled, maxMb, perHour, globalPerHour, maxConcurrent, maxWaiting, retention);
    }

    public Settings settings() {
        return settings;
    }

    // ---------------------------------------------------------------------------------------------- the routes

    /** Starts a check: the checks in the order the class comment gives, then a signed PUT for the file. */
    public ReadinessCheckStarted start(StartReadinessCheckRequest body, String address) {
        requireEnabled();
        String name = body == null || body.getFileName() == null ? "" : body.getFileName().strip();
        Long size = body == null ? null : body.getSizeBytes();
        if (name.isEmpty() || name.length() > 200 || size == null || size <= 0
                || (body.getChallengeResponse() != null && body.getChallengeResponse().length() > 4000)) {
            throw bad("invalid_body", "Choose an IFC file.", Map.of());
        }
        if (!name.toLowerCase(Locale.ROOT).endsWith(".ifc")) {
            throw bad("not_ifc", "Only .ifc files can be checked.", Map.of());
        }
        if (size > settings.maxBytes()) {
            throw bad("file_too_large", "The file is larger than the check accepts.", Map.of("maxMb", settings.maxMb()));
        }
        if (humans.verify("readiness", body.getChallengeResponse(), address) == HumanVerification.Outcome.FAILED) {
            count("refused_human_check");
            throw new ApiException(HttpStatus.FORBIDDEN, "human_check_failed", "The human check did not pass. Try again.", Map.of());
        }
        // Counted outside any transaction, so a refused start still counts (RateLimits).
        try {
            limits.take("readiness:" + sha256(address == null ? "" : address), settings.perHour(), Duration.ofHours(1));
            limits.take("readiness:all", settings.globalPerHour(), Duration.ofHours(1));
        } catch (ApiException throttled) {
            count("throttled");
            throw throttled;
        }
        Integer waiting = database.queryForObject("SELECT count(*) FROM readiness_checks WHERE status IN ('queued', 'processing')",
                Integer.class);
        if (waiting != null && waiting >= settings.maxWaiting()) {
            count("busy");
            throw busy();
        }
        UUID id = Ids.newId();
        String token = newToken();
        var upload = storage.upload(incomingKey(id), size);
        database.update("INSERT INTO readiness_checks (id, token_hash, file_name, size_bytes) VALUES (?, ?, ?, ?)",
                id, sha256(token), name, size);
        count("started");
        return new ReadinessCheckStarted(token, upload.instructions(), settings.maxMb(),
                OffsetDateTime.now(ZoneOffset.UTC).plus(UPLOAD_WINDOW));
    }

    /** The file is uploaded: its size and first bytes are checked (as a model's) and the check waits for a slot. */
    public ReadinessCheck complete(String token, String address) {
        requireEnabled();
        read(address);
        Row row = find(token);
        if (!row.status().equals("awaiting_upload")) {
            if (row.status().equals("failed")) {
                throw new ApiException(HttpStatus.CONFLICT, "invalid_transition", "This check has already ended.",
                        Map.of("state", row.status()));
            }
            return view(row);                       // completed twice (a retried request): the same answer
        }
        try {
            storage.seal(incomingKey(row.id()), sourceKey(row.id()), null, null, row.sizeBytes(), false);
        } catch (ApiException refused) {
            String code = refused.body().code();
            if (code.equals("not_ifc") || code.equals("upload_size_mismatch")) {
                fail(row.id(), code, refused.getMessage());
                deleteFiles(row.id());
                count("refused_upload");
            }
            throw refused;
        }
        try {
            storage.delete(incomingKey(row.id()));
        } catch (RuntimeException failure) {
            LOG.warn("Could not delete a readiness check's upload; the purge will.", failure);
        }
        database.update("UPDATE readiness_checks SET status = 'queued', uploaded_at = now() WHERE id = ? AND status = 'awaiting_upload'",
                row.id());
        dispatch();
        return view(find(token));
    }

    public ReadinessCheck get(String token, String address) {
        requireEnabled();
        read(address);
        return view(find(token));
    }

    // ---------------------------------------------------------------------------------------------- scheduling

    /**
     * Gives waiting checks an engine slot: at most {@code maxConcurrent} readiness jobs are queued or running at a time
     * (once across instances), oldest upload first. The engine claims them after every other job (priority
     * {@link Jobs#READINESS}).
     */
    @Scheduled(fixedDelayString = "${BOQLET_READINESS_POLL_MS:2000}", initialDelay = 5000)
    public void dispatch() {
        if (!settings.enabled()) return;
        transactions.executeWithoutResult(status -> {
            if (!Boolean.TRUE.equals(database.queryForObject("SELECT pg_try_advisory_xact_lock(hashtextextended('readiness-dispatch', 0))",
                    Boolean.class))) return;
            Integer busy = database.queryForObject("SELECT count(*) FROM jobs WHERE type = ? AND status IN ('queued', 'running')",
                    Integer.class, TYPE);
            int free = settings.maxConcurrent() - (busy == null ? 0 : busy);
            if (free <= 0) return;
            var waiting = database.queryForList("""
                    SELECT id FROM readiness_checks WHERE status = 'queued' AND job_id IS NULL
                    ORDER BY uploaded_at, id LIMIT ? FOR UPDATE SKIP LOCKED
                    """, UUID.class, free);
            for (UUID id : waiting) {
                // The worker sees neither the visitor's file name nor anything but the check's own key.
                UUID job = jobs.enqueue(TYPE, null, null, null, SUBJECT, id, ObjectStorage.readinessPrefix(id),
                        Map.of("sourceKey", sourceKey(id), "fileName", "model.ifc", "maxBytes", settings.maxBytes()),
                        Jobs.READINESS, false);
                // One retry for a worker that went away; a model that times out is not parsed three times.
                database.update("UPDATE jobs SET max_attempts = 2 WHERE id = ?", job);
                database.update("UPDATE readiness_checks SET job_id = ? WHERE id = ?", job, id);
            }
        });
    }

    /**
     * Deletes checks whose report has been kept for {@code retention}, uploads never completed within
     * {@link #UPLOAD_WINDOW}, and anything older than {@link #HARD_LIMIT}: the files, the check, its job.
     */
    @Scheduled(fixedDelayString = "${BOQLET_READINESS_PURGE_POLL_MS:60000}", initialDelay = 15000)
    public void purge() {
        purgeOnce();
    }

    /** One purge round; answers how many checks it deleted (tests). */
    public int purgeOnce() {
        Integer deleted = transactions.execute(status -> {
            if (!Boolean.TRUE.equals(database.queryForObject("SELECT pg_try_advisory_xact_lock(hashtextextended('readiness-purge', 0))",
                    Boolean.class))) return 0;
            var due = database.query("""
                    SELECT c.id, c.job_id, j.status AS job_status FROM readiness_checks c LEFT JOIN jobs j ON j.id = c.job_id
                    WHERE (c.finished_at IS NOT NULL AND c.finished_at <= now() - CAST(? AS interval))
                       OR (c.status = 'awaiting_upload' AND c.created_at <= now() - CAST(? AS interval))
                       OR c.created_at <= now() - CAST(? AS interval)
                    ORDER BY c.created_at LIMIT 100 FOR UPDATE OF c SKIP LOCKED
                    """, (row, index) -> new Due(row.getObject("id", UUID.class), row.getObject("job_id", UUID.class),
                    row.getString("job_status")), interval(settings.retention()), interval(UPLOAD_WINDOW), interval(HARD_LIMIT));
            int done = 0;
            for (Due check : due) {
                if ("running".equals(check.jobStatus())) {
                    // Past the hard limit while the engine still works on it: stop it; the check goes next round.
                    database.update("UPDATE jobs SET cancel_requested = true WHERE id = ?", check.job());
                    continue;
                }
                deleteFiles(check.id());
                database.update("DELETE FROM readiness_checks WHERE id = ?", check.id());
                if (check.job() != null) database.update("DELETE FROM jobs WHERE id = ?", check.job());
                done++;
            }
            return done;
        });
        // A file left behind by a check that is gone (a crash between storage and the database): swept after a day.
        if (storage.available()) {
            try {
                storage.deleteOlderThan(ObjectStorage.READINESS_PREFIX, Instant.now().minus(HARD_LIMIT).minus(Duration.ofHours(1)));
            } catch (RuntimeException failure) {
                LOG.warn("Could not sweep old readiness check files.", failure);
            }
        }
        return deleted == null ? 0 : deleted;
    }

    private record Due(UUID id, UUID job, String jobStatus) {}

    // ---------------------------------------------------------------------------------------------- the job

    /** The engine started the check's job (ReadinessJob). */
    void running(UUID check) {
        database.update("UPDATE readiness_checks SET status = 'processing' WHERE id = ? AND status = 'queued'", check);
    }

    /** The check's job ended: the report, or the error; the file is deleted at once (the report stays for an hour). */
    void finished(UUID check, String status, JsonNode result) {
        if ("succeeded".equals(status) && result.path("output").path("report").isObject()) {
            database.update("""
                    UPDATE readiness_checks SET status = 'succeeded', report = CAST(? AS jsonb), finished_at = now() WHERE id = ?
                    """, result.path("output").path("report").toString(), check);
            count("succeeded");
        } else {
            String code = "succeeded".equals(status) ? "result_invalid" : Lenient.text(result.path("error").path("code"), "cancelled".equals(status) ? "cancelled" : "engine_error");
            String message = Lenient.text(result.path("error").path("message"), "The check could not be completed.");
            fail(check, code, message);
            count("failed");
        }
        deleteFiles(check);
    }

    // ---------------------------------------------------------------------------------------------- helpers

    private record Row(UUID id, String status, String fileName, long sizeBytes, UUID job, String report, String error,
                       OffsetDateTime createdAt, OffsetDateTime uploadedAt, OffsetDateTime finishedAt) {}

    private Row find(String token) {
        if (token == null || !TOKEN.matcher(token).matches()) throw notFound();
        return database.query("SELECT * FROM readiness_checks WHERE token_hash = ?", (row, index) -> new Row(
                row.getObject("id", UUID.class), row.getString("status"), row.getString("file_name"), row.getLong("size_bytes"),
                row.getObject("job_id", UUID.class), row.getString("report"), row.getString("error"),
                row.getObject("created_at", OffsetDateTime.class), row.getObject("uploaded_at", OffsetDateTime.class),
                row.getObject("finished_at", OffsetDateTime.class)), sha256(token)).stream().findFirst().orElseThrow(ReadinessChecks::notFound);
    }

    private ReadinessCheck view(Row row) {
        var status = ReadinessCheck.StatusEnum.fromValue(row.status());
        var view = new ReadinessCheck(status, expiresAt(row)).fileName(row.fileName());
        switch (row.status()) {
            case "queued" -> view.position(database.queryForObject("""
                    SELECT count(*) FROM readiness_checks WHERE status = 'queued' AND (uploaded_at, id) < (?, ?)
                    """, Integer.class, row.uploadedAt(), row.id()));
            case "processing" -> {
                if (row.job() != null) {
                    database.query("SELECT progress FROM jobs WHERE id = ?", (result, index) -> result.getString("progress"), row.job())
                            .stream().filter(java.util.Objects::nonNull).findFirst().ifPresent(progress -> {
                                JsonNode node = json.read(progress, JsonNode.class);
                                view.progress(new ReadinessCheckProgress().stage(Lenient.text(node.path("stage"), null))
                                        .pct(node.path("pct").isNumber() ? BigDecimal.valueOf(node.path("pct").asDouble()) : null));
                            });
                }
            }
            case "succeeded" -> view.report(json.read(row.report(), ReadinessReport.class));
            case "failed" -> {
                JsonNode error = row.error() == null ? null : json.read(row.error(), JsonNode.class);
                view.error(new Error(Lenient.text(error == null ? null : error.path("code"), "engine_error"),
                        Lenient.text(error == null ? null : error.path("message"), "The check could not be completed.")));
            }
            default -> { }
        }
        return view;
    }

    /** When the check and everything of it is deleted. */
    OffsetDateTime expiresAt(Row row) {
        if (row.finishedAt() != null) return min(row.finishedAt().plus(settings.retention()), row.createdAt().plus(HARD_LIMIT));
        if (row.status().equals("awaiting_upload")) return row.createdAt().plus(UPLOAD_WINDOW);
        return row.createdAt().plus(HARD_LIMIT);
    }

    private static OffsetDateTime min(OffsetDateTime a, OffsetDateTime b) {
        return a.isBefore(b) ? a : b;
    }

    private void fail(UUID check, String code, String message) {
        database.update("""
                UPDATE readiness_checks SET status = 'failed', error = CAST(? AS jsonb), finished_at = coalesce(finished_at, now())
                WHERE id = ?
                """, json.object(Map.of("code", code, "message", message)).toString(), check);
    }

    private void deleteFiles(UUID check) {
        if (!storage.available()) return;
        try {
            storage.deletePrefix(ObjectStorage.readinessPrefix(check));
        } catch (RuntimeException failure) {
            LOG.warn("Could not delete a readiness check's file; the purge tries again.", failure);
        }
    }

    private void read(String address) {
        limits.take("readiness-read:" + sha256(address == null ? "" : address), READS_PER_MINUTE, Duration.ofMinutes(1));
    }

    private void requireEnabled() {
        if (!settings.enabled()) throw notFound();
    }

    private void count(String outcome) {
        meters.counter("boqlet.readiness.checks", "outcome", outcome).increment();
    }

    static String incomingKey(UUID check) {
        return ObjectStorage.readinessPrefix(check) + "incoming";
    }

    static String sourceKey(UUID check) {
        return ObjectStorage.readinessPrefix(check) + "source.ifc";
    }

    static String newToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    static String sha256(String value) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException failure) {
            throw new IllegalStateException(failure);
        }
    }

    private static String interval(Duration duration) {
        return duration.toSeconds() + " seconds";
    }

    private static ApiException bad(String code, String message, Map<String, Object> details) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message, details);
    }

    /** `503 readiness_busy` with `Retry-After`, as every refusal to wait the API answers (api-conventions). */
    private static ApiException busy() {
        long seconds = 300;
        if (org.springframework.web.context.request.RequestContextHolder.getRequestAttributes()
                instanceof org.springframework.web.context.request.ServletRequestAttributes attributes && attributes.getResponse() != null) {
            attributes.getResponse().setHeader(org.springframework.http.HttpHeaders.RETRY_AFTER, Long.toString(seconds));
        }
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "readiness_busy", "Many checks are waiting. Try again in a few minutes.",
                Map.of("retryAfterSeconds", seconds));
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", ApiException.NOT_FOUND_MESSAGE, Map.of());
    }
}
