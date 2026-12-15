package com.boqlet.api.worker;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.storage.ObjectStorage;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * Review D-50: the signed URLs an engine job or rpc gets instead of storage credentials. A grant is
 * {@code {"get": {key: url}, "put": {key: url}, "expiresAt": "…"}}: a GET URL for each object the job reads (its
 * input keys) and a PUT URL for each object it may write (the fixed names of its job type, under its own attempt's
 * output prefix). The engine refuses any other key ({@code SignedUrlStorage}, error {@code storage_denied}).
 *
 * <p>How long a URL lives: a signature is checked when a request starts, so a URL only has to outlast the last
 * request a job can make, and a job cannot run past its time limit ({@code boqlet.worker.job-timeout}; the queue
 * worker's {@code ENGINE_QUEUE_JOB_TIMEOUT_SECONDS}, set to the same value). An HTTP job is signed when it is sent,
 * for the limit plus {@link #SLACK}; a queued job is signed when it is queued, may be handed out for
 * {@link #QUEUE_WINDOW} and is signed again before that ends ({@code Jobs.refreshQueueGrants}). No job needs a
 * refresh while it runs.
 */
@Component
public class StorageGrants {
    /** The longest a SigV4 signed URL may live. */
    static final Duration MAX_TTL = Duration.ofDays(7);
    /** Beyond a job's time limit: clock differences between hosts, and the job's last upload starting at its limit. */
    static final Duration SLACK = Duration.ofMinutes(15);
    /** How long after signing a queued job's URLs may still be handed to a worker that claims it. */
    public static final Duration QUEUE_WINDOW = Duration.ofHours(1);
    /** An rpc answers within the API's 15 s rpc timeout. */
    static final Duration RPC_TTL = Duration.ofMinutes(5);

    /** The engine's export formats and the extension of the file each writes ({@code export.<ext>}, review D-40). */
    public static final Map<String, String> EXPORT_EXTENSIONS =
            Map.of("xlsx", "xlsx", "csv", "csv", "pdf", "pdf", "dimsheet", "xlsx", "ifc", "ifc");

    /** What each job type may write under its output prefix (engine/ifc_boq/worker.py). */
    static final Map<String, List<String>> OUTPUTS = Map.of(
            "parse", List.of("parsed.json.gz", "meshes.npz", "geometry.glb", "scene.json"),
            "run", List.of("result.json.gz", "boq.xlsx"),
            // A preview with a comparison also runs the baseline under `compare/` and writes the line diff.
            "preview", List.of("result.json.gz", "preview.json", "diff.json.gz", "compare/result.json.gz"),
            "diff", List.of("diff.json.gz"),
            "export_xlsx", List.of(),
            "import_boq_edits", List.of("edits.json.gz"),
            // The readiness check's report is the job's output: it writes nothing.
            "readiness", List.of());

    /** The rpcs that read a stored object, and the request field that names it. */
    static final Map<String, String> RPC_READS = Map.of("names", "parsedKey", "scope-preview", "parsedKey", "codelist-read", "fileKey",
            "lines-read", "fileKey");

    @FunctionalInterface
    interface Signer {
        String sign(String method, String key, Duration ttl);
    }

    private final Signer signer;
    private final Duration jobTimeout;

    @Autowired
    StorageGrants(ObjectStorage storage, @Value("${boqlet.worker.job-timeout}") Duration jobTimeout) {
        this(storage.available() ? storage::workerUrl : null, jobTimeout);
    }

    StorageGrants(Signer signer, Duration jobTimeout) {
        this.signer = signer;
        this.jobTimeout = jobTimeout;
    }

    /** False without a configured bucket: jobs then go out without URLs and the worker uses its own storage (tests). */
    public boolean enabled() {
        return signer != null;
    }

    /** An HTTP job's URLs: signed as it is sent, for its time limit. */
    Duration httpTtl() {
        return capped(jobTimeout.plus(SLACK));
    }

    /** A queued job's URLs: handed out for up to {@link #QUEUE_WINDOW} after signing, then the job's time limit. */
    Duration queueTtl() {
        return capped(QUEUE_WINDOW.plus(jobTimeout).plus(SLACK));
    }

    private static Duration capped(Duration ttl) {
        return ttl.compareTo(MAX_TTL) > 0 ? MAX_TTL : ttl;
    }

    /** The grant for one attempt of a job; {@code outputPrefix} is that attempt's own (…/attempt-N/). */
    Map<String, Object> job(String type, JsonNode input, String outputPrefix, Duration ttl) {
        String prefix = outputPrefix.replaceAll("/+$", "") + "/";
        var writes = new LinkedHashSet<String>();
        OUTPUTS.get(checked(type)).forEach(name -> writes.add(prefix + name));
        if (type.equals("export_xlsx")) {
            String format = Lenient.text(input.path("format"), "");
            String extension = EXPORT_EXTENSIONS.get(format.isEmpty() ? "xlsx" : format);
            if (extension != null) writes.add(prefix + "export." + extension);   // an unknown format fails before writing
        }
        return grant(reads(type, input), writes, ttl);
    }

    /** The grant an rpc needs, or null for an rpc that reads no stored object. */
    Map<String, Object> rpc(String op, Map<String, ?> request) {
        String field = RPC_READS.get(op);
        if (field == null || !(request.get(field) instanceof String key) || key.isBlank()) return null;
        return grant(Set.of(key), Set.of(), RPC_TTL);
    }

    /** The keys a job reads: its input keys, as the engine's job of that type reads them. */
    static Set<String> reads(String type, JsonNode input) {
        var keys = new LinkedHashSet<String>();
        switch (checked(type)) {
            case "parse", "readiness" -> add(keys, input, "sourceKey");
            case "run", "preview" -> input.path("models").forEach(model -> add(keys, model, "parsedKey", "meshesKey"));
            case "diff" -> {
                add(keys, input, "fromResultKey", "toResultKey");
                input.path("fromModels").forEach(model -> add(keys, model, "parsedKey"));
                input.path("toModels").forEach(model -> add(keys, model, "parsedKey"));
            }
            case "export_xlsx" -> add(keys, input, "diffKey", "resultKey");
            case "import_boq_edits" -> add(keys, input, "fileKey", "resultKey");
            default -> throw new IllegalStateException();
        }
        return keys;
    }

    private static String checked(String type) {
        if (!OUTPUTS.containsKey(type)) throw new IllegalArgumentException("No storage grant for job type " + type);
        return type;
    }

    private static void add(Set<String> keys, JsonNode node, String... fields) {
        for (String field : fields) {
            String key = Lenient.text(node.path(field), "");
            if (node.path(field).isString() && !key.isBlank()) keys.add(key);
        }
    }

    private Map<String, Object> grant(Set<String> reads, Set<String> writes, Duration ttl) {
        if (signer == null) throw new IllegalStateException("Object storage is not configured.");
        var get = new LinkedHashMap<String, String>();
        reads.forEach(key -> get.put(key, signer.sign("GET", key, ttl)));
        var put = new LinkedHashMap<String, String>();
        writes.forEach(key -> put.put(key, signer.sign("PUT", key, ttl)));
        var grant = new LinkedHashMap<String, Object>();
        grant.put("get", get);
        grant.put("put", put);
        grant.put("expiresAt", OffsetDateTime.now(ZoneOffset.UTC).plus(ttl).toString());
        return grant;
    }
}
