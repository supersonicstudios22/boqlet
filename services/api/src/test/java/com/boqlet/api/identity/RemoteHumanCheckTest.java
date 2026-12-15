package com.boqlet.api.identity;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.api.db.Lenient;
import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

/**
 * The human check's server-side verification against a stand-in for each provider (an in-process HTTP server): what is
 * sent (Turnstile: a form with the secret, the answer and the address; Friendly Captcha: JSON with the answer and the
 * site key, the API key in `X-API-Key`), and how each answer maps to PASSED, FAILED or UNAVAILABLE: the provider's
 * refusal fails, an outage, a timeout or our own bad key is UNAVAILABLE. No database: runs without Docker.
 */
class RemoteHumanCheckTest {
    private HttpServer server;
    private final AtomicReference<Answer> answer = new AtomicReference<>(new Answer(200, "{}", 0));
    private final AtomicReference<Seen> seen = new AtomicReference<>();

    record Answer(int status, String body, long delayMillis) {}
    record Seen(String contentType, String apiKey, String body) {}

    @BeforeEach
    void start() throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/verify", exchange -> {
            byte[] received = exchange.getRequestBody().readAllBytes();
            seen.set(new Seen(exchange.getRequestHeaders().getFirst("Content-Type"), exchange.getRequestHeaders().getFirst("X-API-Key"),
                    new String(received, StandardCharsets.UTF_8)));
            var reply = answer.get();
            try {
                if (reply.delayMillis() > 0) Thread.sleep(reply.delayMillis());
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
            byte[] body = reply.body().getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().add("Content-Type", "application/json");
            exchange.sendResponseHeaders(reply.status(), body.length);
            exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private URI url() {
        return URI.create("http://127.0.0.1:" + server.getAddress().getPort() + "/verify");
    }

    private RemoteHumanCheck check(String provider) {
        return new RemoteHumanCheck(provider, "the-secret", "the-site-key", url(),
                HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build(), Duration.ofMillis(800));
    }

    private void reply(int status, String body) {
        answer.set(new Answer(status, body, 0));
    }

    private static Map<String, String> form(String body) {
        var values = new HashMap<String, String>();
        for (String pair : body.split("&", -1)) {
            String[] parts = pair.split("=", 2);
            values.put(URLDecoder.decode(parts[0], StandardCharsets.UTF_8), URLDecoder.decode(parts[1], StandardCharsets.UTF_8));
        }
        return values;
    }

    @Test
    void turnstilePostsTheSecretTheAnswerAndTheAddress() {
        var turnstile = check("turnstile");
        reply(200, "{\"success\":true,\"error-codes\":[],\"hostname\":\"booqlet.test\"}");
        assertThat(turnstile.verify("the answer&=", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.PASSED);
        assertThat(seen.get().contentType()).isEqualTo("application/x-www-form-urlencoded");
        assertThat(seen.get().apiKey()).isNull();
        assertThat(form(seen.get().body())).containsEntry("secret", "the-secret").containsEntry("response", "the answer&=")
                .containsEntry("remoteip", "203.0.113.9");
    }

    @Test
    void turnstileRefusalsFailAndItsOutagesAreUnavailable() {
        var turnstile = check("turnstile");
        reply(200, "{\"success\":false,\"error-codes\":[\"invalid-input-response\"]}");
        assertThat(turnstile.verify("x", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.FAILED);
        reply(200, "{\"success\":false,\"error-codes\":[\"timeout-or-duplicate\"]}");
        assertThat(turnstile.verify("x", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.FAILED);
        // The provider's own failure, or our secret refused: not the visitor's fault.
        reply(200, "{\"success\":false,\"error-codes\":[\"internal-error\"]}");
        assertThat(turnstile.verify("x", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
        reply(200, "{\"success\":false,\"error-codes\":[\"invalid-input-secret\"]}");
        assertThat(turnstile.verify("x", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
        reply(503, "{}");
        assertThat(turnstile.verify("x", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
        reply(200, "<html>not json</html>");
        assertThat(turnstile.verify("x", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
        // "success": "true" as a string is not a pass.
        reply(200, "{\"success\":\"true\"}");
        assertThat(turnstile.verify("x", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.FAILED);
    }

    @Test
    void aMissingAnswerFailsWithoutAskingTheProvider() {
        var turnstile = check("turnstile");
        reply(200, "{\"success\":true}");
        assertThat(turnstile.verify(null, "203.0.113.9")).isEqualTo(HumanCheck.Verdict.FAILED);
        assertThat(turnstile.verify("  ", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.FAILED);
        assertThat(turnstile.verify("x".repeat(4001), "203.0.113.9")).isEqualTo(HumanCheck.Verdict.FAILED);
        assertThat(seen.get()).isNull();
    }

    @Test
    void aSlowOrUnreachableProviderIsUnavailable() {
        answer.set(new Answer(200, "{\"success\":true}", 2000));
        assertThat(check("turnstile").verify("x", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
        server.stop(0);
        assertThat(check("friendly-captcha").verify("x", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
    }

    @Test
    void friendlyCaptchaPostsJsonWithTheApiKeyHeader() {
        var friendly = check("friendly-captcha");
        reply(200, "{\"success\":true,\"data\":{\"event_id\":\"e\",\"challenge\":{\"timestamp\":\"t\",\"origin\":\"o\"}}}");
        assertThat(friendly.verify("the answer", "203.0.113.9")).isEqualTo(HumanCheck.Verdict.PASSED);
        assertThat(seen.get().contentType()).isEqualTo("application/json");
        assertThat(seen.get().apiKey()).isEqualTo("the-secret");
        JsonNode body = Lenient.mapper().readTree(seen.get().body());
        assertThat(body.path("response").stringValue()).isEqualTo("the answer");
        assertThat(body.path("sitekey").stringValue()).isEqualTo("the-site-key");
        assertThat(seen.get().body()).doesNotContain("the-secret").doesNotContain("203.0.113.9");
    }

    @Test
    void friendlyCaptchaRefusalsFailAndConfigurationErrorsAreUnavailable() {
        var friendly = check("friendly-captcha");
        for (String code : new String[] {"response_invalid", "response_timeout", "response_duplicate"}) {
            reply(200, "{\"success\":false,\"error\":{\"error_code\":\"" + code + "\",\"detail\":\"\"}}");
            assertThat(friendly.verify("x", null)).as(code).isEqualTo(HumanCheck.Verdict.FAILED);
        }
        reply(400, "{\"success\":false,\"error\":{\"error_code\":\"response_missing\"}}");
        assertThat(friendly.verify("x", null)).isEqualTo(HumanCheck.Verdict.FAILED);
        reply(401, "{\"success\":false,\"error\":{\"error_code\":\"auth_invalid\"}}");
        assertThat(friendly.verify("x", null)).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
        reply(400, "{\"success\":false,\"error\":{\"error_code\":\"sitekey_invalid\"}}");
        assertThat(friendly.verify("x", null)).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
        reply(500, "{\"success\":false}");
        assertThat(friendly.verify("x", null)).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
        // A 200 isn't a pass by itself (the provider's own advice): `success` decides.
        reply(200, "{\"data\":{}}");
        assertThat(friendly.verify("x", null)).isEqualTo(HumanCheck.Verdict.UNAVAILABLE);
    }

    @Test
    void theEnvironmentChoosesTheProviderAndItsEndpoint() {
        assertThat(RemoteHumanCheck.of("off", "", "", "")).isSameAs(HumanCheck.OFF);
        assertThat(RemoteHumanCheck.of("", "", "", "")).isSameAs(HumanCheck.OFF);
        assertThat(HumanCheck.OFF.enabled()).isFalse();
        assertThat(HumanCheck.OFF.verify(null, null)).isEqualTo(HumanCheck.Verdict.PASSED);

        var turnstile = (RemoteHumanCheck) RemoteHumanCheck.of("Turnstile", "s", "", "");
        assertThat(turnstile.provider()).isEqualTo("turnstile");
        assertThat(turnstile.enabled()).isTrue();
        assertThat(turnstile.endpoint()).isEqualTo(RemoteHumanCheck.TURNSTILE);
        assertThat(((RemoteHumanCheck) RemoteHumanCheck.of("friendly-captcha", "s", "k", "")).endpoint())
                .isEqualTo(RemoteHumanCheck.FRIENDLY_CAPTCHA_GLOBAL);
        assertThat(((RemoteHumanCheck) RemoteHumanCheck.of("friendly-captcha", "s", "k", "EU")).endpoint())
                .isEqualTo(RemoteHumanCheck.FRIENDLY_CAPTCHA_EU);
        assertThat(((RemoteHumanCheck) RemoteHumanCheck.of("friendly-captcha", "s", "k", "https://captcha.example.com/verify")).endpoint())
                .isEqualTo(URI.create("https://captcha.example.com/verify"));

        // A check the operator asked for never starts silently off.
        assertThatThrownBy(() -> RemoteHumanCheck.of("recaptcha", "s", "", "")).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> RemoteHumanCheck.of("turnstile", " ", "", "")).isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("BOQLET_HUMAN_CHECK_SECRET");
        assertThatThrownBy(() -> RemoteHumanCheck.of("turnstile", "s", "", "eu")).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> RemoteHumanCheck.of("friendly-captcha", "s", "", "ftp://example.com")).isInstanceOf(IllegalStateException.class);
    }
}
