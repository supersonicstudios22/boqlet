package com.boqlet.api.worker;

import com.boqlet.api.http.ApiException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.Consumer;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
public class WorkerClient {
    private final String base;
    private final String token;
    private final ObjectMapper json;
    private final StorageGrants grants;
    private final HttpClient client = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(10)).build();

    /**
     * {@code token}: the HTTP worker's shared secret (`BOQLET_WORKER_TOKEN`, review A-36), sent as a bearer token on
     * every job and rpc call; blank sends none (the worker then accepts calls only while it has no token either).
     */
    WorkerClient(ObjectMapper json, @Value("${boqlet.worker.url}") String url, @Value("${boqlet.worker.token:}") String token,
                 StorageGrants grants) {
        this.json = json;
        this.grants = grants;
        this.base = url.replaceAll("/+$", "");
        this.token = token == null ? "" : token.strip();
    }

    public JsonNode run(String type, Map<String, Object> envelope, Consumer<JsonNode> progress) throws IOException, InterruptedException {
        HttpResponse<java.io.InputStream> response = client.send(request("/jobs/" + type, signed(type, envelope), Duration.ofSeconds(45)),
                HttpResponse.BodyHandlers.ofInputStream());
        try (var reader = new BufferedReader(new InputStreamReader(response.body(), StandardCharsets.UTF_8))) {
            if (response.statusCode() != 200) throw new IOException("Worker HTTP " + response.statusCode());
            for (String line; (line = reader.readLine()) != null;) {
                JsonNode event = json.readTree(line);
                if (!envelope.get("jobId").toString().equals(event.path("jobId").asText())) {
                    throw new IOException("The worker returned an unexpected job ID.");
                }
                if (event.has("status")) return event;
                progress.accept(event);
                if (Thread.currentThread().isInterrupted()) throw new InterruptedException();
            }
        }
        throw new IOException("The worker closed without a result.");
    }

    /**
     * The envelope with the job's signed storage URLs (review D-50: the worker holds no storage credentials), signed
     * now for the job's time limit. Unchanged when it already has them or no bucket is configured.
     */
    Map<String, Object> signed(String type, Map<String, Object> envelope) {
        if (!grants.enabled() || envelope.containsKey("storage")) return envelope;
        var signed = new LinkedHashMap<String, Object>(envelope);
        signed.put("storage", grants.job(type, json.valueToTree(envelope.get("input")),
                String.valueOf(envelope.get("outputPrefix")), grants.httpTtl()));
        return signed;
    }

    /** An rpc's input with a signed URL for the stored object it reads (`names`, `codelist-read`, `lines-read`). */
    Map<String, ?> signedRpc(String op, Map<String, ?> input) {
        var grant = grants.enabled() ? grants.rpc(op, input) : null;
        if (grant == null) return input;
        var signed = new LinkedHashMap<String, Object>(input);
        signed.put("storage", grant);
        return signed;
    }

    public <T> T rpc(String op, Map<String, ?> input, Class<T> type) {
        try {
            HttpResponse<String> response = client.send(request("/rpc/" + op, signedRpc(op, input), Duration.ofSeconds(15)),
                    HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() == 200) return json.readValue(response.body(), type);
            if (response.statusCode() == 422) {
                // The engine's reason (FastAPI's `detail`), e.g. which file types it reads.
                String reason = null;
                try {
                    var detail = json.readTree(response.body()).path("detail");
                    if (detail.isTextual() && !detail.asText().isBlank()) reason = detail.asText();
                } catch (IOException unreadable) {
                    // keep the general message
                }
                throw new ApiException(HttpStatus.BAD_REQUEST, "engine_input",
                        reason == null ? "The engine rejected the input." : reason, Map.of());
            }
        } catch (IOException failure) {
            throw unavailable();
        } catch (InterruptedException failure) {
            Thread.currentThread().interrupt();
            throw unavailable();
        }
        throw unavailable();
    }

    private HttpRequest request(String path, Object payload, Duration timeout) throws IOException {
        var builder = HttpRequest.newBuilder(URI.create(base + path)).timeout(timeout).header("Content-Type", "application/json");
        if (!token.isEmpty()) builder.header("Authorization", "Bearer " + token);
        return builder.POST(HttpRequest.BodyPublishers.ofByteArray(json.writeValueAsBytes(payload))).build();
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "engine_unavailable", "The engine is unavailable.", Map.of());
    }
}
