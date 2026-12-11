package com.boqlet.api.project;

import com.boqlet.api.model.Models;
import com.boqlet.api.storage.ObjectStorage;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * P70: fetches a catalogue sample's files from their source and makes the project's models from them. Runs in the
 * background: a project made from the catalogue exists at once and its `sampleSource` says `fetching`. Each file
 * is downloaded once for the whole platform (`system/samples/<sha256>`), accepted only when its SHA-256 matches the
 * catalogue's, and copied into the org's storage like an upload. A failed fetch is retried later, five times at
 * most; then the project's `sampleSource` is `failed` with the reason.
 */
@Component
class SampleFetcher {
    private static final Logger LOG = LoggerFactory.getLogger(SampleFetcher.class);
    static final int MAX_ATTEMPTS = 5;
    /** How long a claimed fetch is held before another instance may take it over (a crash mid-download). */
    private static final Duration LEASE = Duration.ofMinutes(15);

    private final JdbcTemplate database;
    private final TransactionTemplate transactions;
    private final SampleCatalogue catalogue;
    private final ObjectStorage storage;
    private final Models models;
    private final ProjectAccess access;
    private final HttpClient http = HttpClient.newBuilder()
            .followRedirects(HttpClient.Redirect.NORMAL)
            .connectTimeout(Duration.ofSeconds(20))
            .build();

    SampleFetcher(JdbcTemplate database, TransactionTemplate transactions, SampleCatalogue catalogue, ObjectStorage storage,
                  Models models, ProjectAccess access) {
        this.database = database;
        this.transactions = transactions;
        this.catalogue = catalogue;
        this.storage = storage;
        this.models = models;
        this.access = access;
    }

    @Scheduled(fixedDelayString = "${BOQLET_SAMPLE_POLL_MS:2000}")
    void fetchPending() {
        if (!storage.available()) return;
        var claimed = database.queryForList("""
                UPDATE sample_projects s SET available_at = now() + CAST(? AS interval)
                WHERE s.project_id IN (
                    SELECT s2.project_id FROM sample_projects s2 JOIN projects p ON p.id = s2.project_id JOIN orgs o ON o.id = p.org_id
                    WHERE NOT s2.fetched AND s2.fetch_attempts < ? AND s2.available_at <= now()
                      AND p.status = 'active' AND o.status = 'active'
                    ORDER BY s2.available_at LIMIT 2 FOR UPDATE OF s2 SKIP LOCKED)
                RETURNING s.project_id
                """, UUID.class, LEASE.toSeconds() + " seconds", MAX_ATTEMPTS);
        for (UUID project : claimed) fetch(project);
    }

    private void fetch(UUID project) {
        var row = database.queryForMap("SELECT catalogue_id, created_by FROM sample_projects WHERE project_id = ?", project);
        SampleCatalogue.Entry entry = catalogue.entry((String) row.get("catalogue_id"));
        UUID actor = (UUID) row.get("created_by");
        var local = new ArrayList<Path>();
        try {
            if (entry == null) throw new IllegalStateException("The sample is no longer in the catalogue.");
            for (SampleCatalogue.File file : entry.files()) local.add(cached(file));
            transactions.executeWithoutResult(status -> seed(project, actor, entry, local));
        } catch (Exception failure) {
            String reason = failure.getMessage() == null ? failure.getClass().getSimpleName() : failure.getMessage();
            database.update("""
                    UPDATE sample_projects SET fetch_attempts = fetch_attempts + 1, fetch_error = ?,
                        available_at = now() + ((fetch_attempts + 1) * interval '1 minute')
                    WHERE project_id = ? AND NOT fetched
                    """, reason, project);
            LOG.warn("Could not fetch the sample {} for project {}: {}", entry == null ? "?" : entry.id(), project, reason);
        } finally {
            for (Path path : local) {
                try {
                    Files.deleteIfExists(path);
                } catch (IOException ignored) {
                    // A temporary file; the OS cleans it up.
                }
            }
        }
    }

    private void seed(UUID project, UUID actor, SampleCatalogue.Entry entry, List<Path> local) {
        // Taken again under the lock, so two instances never seed one project twice.
        Boolean fetched = database.queryForObject("SELECT fetched FROM sample_projects WHERE project_id = ? FOR UPDATE", Boolean.class, project);
        if (Boolean.TRUE.equals(fetched)) return;
        var created = access.require(project, actor);
        UUID first = null;
        for (int i = 0; i < entry.files().size(); i++) {
            SampleCatalogue.File file = entry.files().get(i);
            UUID version = models.seedSample(created, actor, file.model(), file.discipline(), file.name(), local.get(i));
            if (first == null) first = version;
        }
        database.update("UPDATE sample_projects SET fetched = true, fetch_error = NULL, model_version_id = ?, available_at = now() WHERE project_id = ?",
                first, project);
    }

    /** The file from the platform's cache, fetched into it first when it isn't there; a local copy to store from. */
    private Path cached(SampleCatalogue.File file) throws IOException, InterruptedException {
        String key = "system/samples/" + file.sha256();
        Path local = Files.createTempFile("boqlet-sample-", ".part");
        if (storage.exists(key)) {
            try (InputStream in = storage.open(key)) {
                Files.copy(in, local, StandardCopyOption.REPLACE_EXISTING);
            }
            if (!sha256(local).equals(file.sha256())) throw new IllegalStateException("The cached sample file does not match its checksum.");
            return local;
        }
        var request = HttpRequest.newBuilder(URI.create(file.url())).timeout(Duration.ofMinutes(5)).GET().build();
        HttpResponse<Path> response = http.send(request, HttpResponse.BodyHandlers.ofFile(local));
        if (response.statusCode() != 200) throw new IllegalStateException("The source answered " + response.statusCode() + ".");
        if (Files.size(local) != file.sizeBytes() || !sha256(local).equals(file.sha256())) {
            throw new IllegalStateException("The file at the source has changed: it no longer matches the catalogue's checksum.");
        }
        storage.putFile(key, "application/octet-stream", local);
        return local;
    }

    static String sha256(Path file) throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
        try (var in = new DigestInputStream(Files.newInputStream(file), digest)) {
            in.transferTo(java.io.OutputStream.nullOutputStream());
        }
        return HexFormat.of().formatHex(digest.digest());
    }
}
