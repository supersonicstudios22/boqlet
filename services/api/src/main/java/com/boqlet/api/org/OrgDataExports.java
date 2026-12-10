package com.boqlet.api.org;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.contract.model.Error;
import com.boqlet.contract.model.OrgDataExport;
import com.boqlet.contract.model.OrgRole;
import com.boqlet.contract.model.UserRef;
import jakarta.annotation.PreDestroy;
import java.io.BufferedOutputStream;
import java.io.InputStream;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.function.Supplier;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

/**
 * Review D-48: an organisation's data export. Owners and admins start one (also while the organisation is
 * suspended: exit planning); the API writes the zip itself, in the background, and the app polls the row.
 *
 * <p>Not an engine job: the `jobs` queue is the engine worker's (claimed by transport and pool, metered, retried
 * through the worker's heartbeats). Here the row is the job: an instance claims a queued row (`SKIP LOCKED`), writes
 * the zip to a temporary file while a heartbeat keeps the row alive, stores it and marks it succeeded or failed.
 * A row whose heartbeat stops (the instance went away) is queued again, at most three attempts. One export at a time
 * per organisation and per instance; the file is kept 7 days (`Maintenance` removes it).
 */
@Service
public class OrgDataExports {
    private static final Logger LOG = LoggerFactory.getLogger(OrgDataExports.class);
    static final int MAX_ATTEMPTS = 3;
    static final int KEEP_DAYS = 7;
    private static final String SELECT = """
            SELECT e.*, u.name AS creator_name, CASE WHEN u.deleted_at IS NULL THEN u.email END AS creator_email
            FROM org_data_exports e LEFT JOIN users u ON u.id = e.created_by
            """;

    private final JdbcTemplate database;
    private final JdbcTemplate streaming;
    private final TransactionTemplate snapshot;
    private final OrgAccess access;
    private final AuditWriter audit;
    private final ObjectStorage storage;
    private final ObjectMapper json;
    private final OrgDataExportWriter writer;
    private final Semaphore slots = new Semaphore(1);
    private final ExecutorService running = Executors.newVirtualThreadPerTaskExecutor();
    private final ScheduledExecutorService heartbeats = Executors.newSingleThreadScheduledExecutor();

    OrgDataExports(JdbcTemplate database, DataSource dataSource, PlatformTransactionManager transactions, OrgAccess access,
                   AuditWriter audit, ObjectStorage storage, ObjectMapper json) {
        this.database = database;
        this.access = access;
        this.audit = audit;
        this.storage = storage;
        this.json = json;
        this.writer = new OrgDataExportWriter(json);
        // Rows are read with a cursor (a fetch size inside a transaction), so a large audit log isn't held in memory,
        // in one repeatable-read snapshot so the files agree with each other.
        this.streaming = new JdbcTemplate(dataSource);
        this.streaming.setFetchSize(500);
        this.snapshot = new TransactionTemplate(transactions);
        this.snapshot.setReadOnly(true);
        this.snapshot.setIsolationLevel(TransactionDefinition.ISOLATION_REPEATABLE_READ);
    }

    // ── the API ──

    @Transactional
    public OrgDataExport start(UUID org, UUID actor) {
        allowed(org, actor);
        access.lockOrg(org);
        var active = database.queryForList("SELECT id FROM org_data_exports WHERE org_id = ? AND status IN ('queued','running')",
                UUID.class, org);
        if (!active.isEmpty()) {
            throw new ApiException(HttpStatus.CONFLICT, "export_running", "An export of this organisation is already being written.",
                    Map.of("exportId", active.getFirst().toString()));
        }
        UUID id = Ids.newId();
        database.update("INSERT INTO org_data_exports (id, org_id, created_by) VALUES (?, ?, ?)", id, org, actor);
        audit.record(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, null,
                "org.data_export_started", "org_data_export", id, json.createObjectNode());
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    wake();
                }
            });
        }
        return require(org, id);
    }

    public List<OrgDataExport> list(UUID org, UUID actor) {
        allowed(org, actor);
        return database.query(SELECT + " WHERE e.org_id = ? ORDER BY e.created_at DESC, e.id DESC LIMIT 20", this::view, org);
    }

    public OrgDataExport get(UUID org, UUID id, UUID actor) {
        allowed(org, actor);
        return require(org, id);
    }

    @Transactional
    public URI download(UUID org, UUID id, UUID actor) {
        allowed(org, actor);
        record Ready(String status, String key, String fileName, boolean current) {}
        var ready = database.query("""
                SELECT status, storage_key, file_name, expires_at > now() AS current FROM org_data_exports WHERE id = ? AND org_id = ?
                """, (row, index) -> new Ready(row.getString("status"), row.getString("storage_key"), row.getString("file_name"),
                row.getBoolean("current")), id, org).stream().findFirst().orElseThrow(() -> OrgAccess.missing("export"));
        if (!"succeeded".equals(ready.status()) || ready.key() == null || !ready.current()) {
            throw new ApiException(HttpStatus.CONFLICT, "export_not_ready", "The export's file isn't available.",
                    Map.of("status", "succeeded".equals(ready.status()) ? "expired" : ready.status()));
        }
        audit.record(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, null,
                "org.data_export_downloaded", "org_data_export", id, json.createObjectNode());
        return storage.downloadAttachment(ready.key(), "application/zip", ready.fileName());
    }

    /** Owners and admins, also of a suspended organisation (no `checkActive`): taking the data out is exit planning. */
    void allowed(UUID org, UUID actor) {
        OrgAccess.checkRole(access.require(org, actor).role(), OrgRole.OWNER, OrgRole.ADMIN);
    }

    private OrgDataExport require(UUID org, UUID id) {
        return database.query(SELECT + " WHERE e.id = ? AND e.org_id = ?", this::view, id, org).stream().findFirst()
                .orElseThrow(() -> OrgAccess.missing("export"));
    }

    private OrgDataExport view(ResultSet row, int index) throws SQLException {
        var export = new OrgDataExport(row.getObject("id", UUID.class), row.getObject("org_id", UUID.class),
                OrgDataExport.StatusEnum.fromValue(row.getString("status")), row.getObject("created_at", OffsetDateTime.class))
                .startedAt(row.getObject("started_at", OffsetDateTime.class))
                .finishedAt(row.getObject("finished_at", OffsetDateTime.class));
        if (row.getString("creator_name") != null) {
            export.setCreatedBy(new UserRef(row.getObject("created_by", UUID.class), row.getString("creator_name"))
                    .email(row.getString("creator_email")));
        }
        if ("succeeded".equals(row.getString("status"))) {
            export.expiresAt(row.getObject("expires_at", OffsetDateTime.class)).fileName(row.getString("file_name"))
                    .sizeBytes(row.getObject("size_bytes") == null ? null : row.getLong("size_bytes"))
                    .files(row.getObject("files") == null ? null : row.getInt("files"));
        }
        if (row.getString("error") != null) {
            try {
                var error = json.readTree(row.getString("error"));
                export.setError(new Error(Lenient.text(error.path("code")), Lenient.text(error.path("message"))));
            } catch (tools.jackson.core.JacksonException unreadable) {
                export.setError(new Error("export_failed", "The export could not be written."));
            }
        }
        return export;
    }

    // ── the background writer ──

    record Claimed(UUID id, UUID org, UUID actor, int attempt) {}

    /** Picks up queued exports (a missed wake-up, another instance's) and puts back those whose writer went away. */
    @Scheduled(fixedDelayString = "${BOQLET_ORG_EXPORT_POLL_MS:15000}", initialDelay = 15000)
    void sweep() {
        try {
            requeueStale();
        } catch (RuntimeException failure) {
            LOG.error("Could not check the organisation exports in progress.", failure);
        }
        wake();
    }

    void requeueStale() {
        database.update("""
                UPDATE org_data_exports SET heartbeat_at = NULL,
                    status = CASE WHEN attempts >= ? THEN 'failed' ELSE 'queued' END,
                    finished_at = CASE WHEN attempts >= ? THEN now() END,
                    error = CASE WHEN attempts >= ? THEN CAST(? AS jsonb) END
                WHERE status = 'running' AND heartbeat_at < now() - interval '2 minutes'
                """, MAX_ATTEMPTS, MAX_ATTEMPTS, MAX_ATTEMPTS,
                json.createObjectNode().put("code", "export_interrupted")
                        .put("message", "The export stopped before it was written. Start it again.").toString());
    }

    /** Runs queued exports on this instance, one at a time. */
    void wake() {
        if (running.isShutdown() || !slots.tryAcquire()) return;
        try {
            running.execute(() -> {
                try {
                    for (Claimed claimed = claim(); claimed != null; claimed = claim()) run(claimed);
                } catch (RuntimeException failure) {
                    LOG.error("Could not claim an organisation export.", failure);
                } finally {
                    slots.release();
                }
            });
        } catch (java.util.concurrent.RejectedExecutionException shutdown) {
            slots.release();
        }
    }

    Claimed claim() {
        return database.query("""
                UPDATE org_data_exports SET status = 'running', attempts = attempts + 1, started_at = now(), heartbeat_at = now()
                WHERE id = (
                    SELECT e.id FROM org_data_exports e JOIN orgs o ON o.id = e.org_id
                    WHERE e.status = 'queued' AND o.status <> 'deleting'
                    ORDER BY e.created_at, e.id LIMIT 1 FOR UPDATE OF e SKIP LOCKED
                ) RETURNING id, org_id, created_by, attempts
                """, (row, index) -> new Claimed(row.getObject("id", UUID.class), row.getObject("org_id", UUID.class),
                row.getObject("created_by", UUID.class), row.getInt("attempts"))).stream().findFirst().orElse(null);
    }

    void run(Claimed claimed) {
        var beat = heartbeats.scheduleWithFixedDelay(() -> {
            try {
                database.update("UPDATE org_data_exports SET heartbeat_at = now() WHERE id = ? AND status = 'running' AND attempts = ?",
                        claimed.id(), claimed.attempt());
            } catch (RuntimeException blip) {
                LOG.warn("Could not record the heartbeat of organisation export {}.", claimed.id(), blip);
            }
        }, 20, 20, TimeUnit.SECONDS);
        Path file = null;
        try {
            var org = database.queryForMap("SELECT name, slug FROM orgs WHERE id = ?", claimed.org());
            var manifest = json.createObjectNode();
            manifest.putObject("org").put("id", claimed.org().toString()).put("name", (String) org.get("name"))
                    .put("slug", (String) org.get("slug"));
            manifest.put("generatedAt", OffsetDateTime.now(ZoneOffset.UTC).toString());
            String by = database.queryForList("SELECT name FROM users WHERE id = ?", String.class, claimed.actor()).stream()
                    .findFirst().orElse("");
            manifest.putObject("generatedBy").put("id", claimed.actor().toString()).put("name", by);
            file = Files.createTempFile("boqlet-org-export-", ".zip");
            OrgDataExportWriter.Result result;
            try (var out = new BufferedOutputStream(Files.newOutputStream(file), 1 << 16)) {
                result = writer.write(source(), claimed.org(), manifest, out);
            }
            String fileName = "boqlet-" + org.get("slug") + "-" + LocalDate.now(ZoneOffset.UTC) + ".zip";
            String key = ObjectStorage.orgPrefix(claimed.org()) + "data-exports/" + claimed.id() + "/" + fileName;
            storage.putFile(key, "application/zip", file);
            int done = database.update("""
                    UPDATE org_data_exports SET status = 'succeeded', finished_at = now(), heartbeat_at = NULL,
                        expires_at = now() + (? * interval '1 day'), storage_key = ?, file_name = ?, size_bytes = ?, files = ?
                    WHERE id = ? AND status = 'running' AND attempts = ?
                    """, KEEP_DAYS, key, fileName, Files.size(file), result.files(), claimed.id(), claimed.attempt());
            if (done == 0) storage.delete(key);
            if (!result.missing().isEmpty()) {
                LOG.warn("Organisation export {} left out {} stored files that could not be read.", claimed.id(), result.missing().size());
            }
        } catch (Exception failure) {
            LOG.error("Organisation export {} failed.", claimed.id(), failure);
            try {
                database.update("""
                        UPDATE org_data_exports SET status = 'failed', finished_at = now(), heartbeat_at = NULL, error = CAST(? AS jsonb)
                        WHERE id = ? AND status = 'running' AND attempts = ?
                        """, json.createObjectNode().put("code", "export_failed")
                                .put("message", "The export could not be written. Start it again.").toString(),
                        claimed.id(), claimed.attempt());
            } catch (RuntimeException recordFailure) {
                LOG.error("Could not record the failure of organisation export {}.", claimed.id(), recordFailure);
            }
        } finally {
            beat.cancel(false);
            if (file != null) {
                try {
                    Files.deleteIfExists(file);
                } catch (java.io.IOException ignored) {
                    LOG.warn("Could not remove the temporary file of organisation export {}.", claimed.id());
                }
            }
        }
    }

    private OrgDataExportWriter.Source source() {
        return new OrgDataExportWriter.Source() {
            @Override
            public void rows(String sql, Object[] args, Consumer<String> row) {
                streaming.query(sql, (ResultSet result) -> {
                    row.accept(result.getString(1));
                }, args);
            }

            @Override
            public InputStream open(String key) {
                return storage.openIfExists(key);
            }

            @Override
            public <T> T snapshot(Supplier<T> reads) {
                return snapshot.execute(status -> reads.get());
            }
        };
    }

    @PreDestroy
    void stop() {
        heartbeats.shutdownNow();
        running.shutdownNow();
    }
}
