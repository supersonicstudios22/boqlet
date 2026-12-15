package com.boqlet.api.identity;

import com.boqlet.api.db.Lenient;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.JsonNode;

/**
 * The human check against a captcha provider's server-side verification (`HumanCheck`): Cloudflare Turnstile's
 * `siteverify` (form post with the secret, the answer and the address) or Friendly Captcha v2's (JSON with the
 * answer and the site key, the API key in `X-API-Key`; the global or the EU endpoint). Each call waits at most
 * 3 s to connect and 5 s for the answer. The provider's own refusal of an answer is FAILED; a timeout, a network
 * error, a 5xx, or an answer that says our own configuration is wrong (a bad secret or API key) is UNAVAILABLE,
 * logged, so `HumanVerification` can let people through under a stricter limit instead of locking everyone out.
 * Neither the answer nor the address is logged.
 */
final class RemoteHumanCheck implements HumanCheck {
    private static final Logger LOG = LoggerFactory.getLogger(RemoteHumanCheck.class);
    static final URI TURNSTILE = URI.create("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    static final URI FRIENDLY_CAPTCHA_GLOBAL = URI.create("https://global.frcapi.com/api/v2/captcha/siteverify");
    static final URI FRIENDLY_CAPTCHA_EU = URI.create("https://eu.frcapi.com/api/v2/captcha/siteverify");
    static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(3);
    static final Duration ANSWER_TIMEOUT = Duration.ofSeconds(5);
    /** Turnstile's error codes that mean the provider or our configuration failed, not the visitor. */
    private static final Set<String> TURNSTILE_OURS = Set.of("internal-error", "missing-input-secret", "invalid-input-secret", "bad-request");
    /** Friendly Captcha's error codes that are the visitor's answer (the rest are our configuration). */
    private static final Set<String> FRIENDLY_THEIRS = Set.of("response_invalid", "response_timeout", "response_duplicate", "response_missing");

    private final String provider;
    private final String secret;
    private final String siteKey;
    private final URI endpoint;
    private final HttpClient client;
    private final Duration answerTimeout;

    RemoteHumanCheck(String provider, String secret, String siteKey, URI endpoint, HttpClient client, Duration answerTimeout) {
        this.provider = provider;
        this.secret = secret;
        this.siteKey = siteKey;
        this.endpoint = endpoint;
        this.client = client;
        this.answerTimeout = answerTimeout;
    }

    /** The check `BOQLET_HUMAN_CHECK` names; `IllegalStateException` for an unknown provider or one without its secret. */
    static HumanCheck of(String provider, String secret, String siteKey, String endpoint) {
        String name = provider == null ? "" : provider.strip().toLowerCase(Locale.ROOT);
        if (name.isEmpty() || name.equals("off")) return HumanCheck.OFF;
        if (!name.equals("turnstile") && !name.equals("friendly-captcha")) {
            throw new IllegalStateException("BOQLET_HUMAN_CHECK must be off, turnstile or friendly-captcha.");
        }
        if (secret == null || secret.isBlank()) {
            throw new IllegalStateException("BOQLET_HUMAN_CHECK=" + name + " needs BOQLET_HUMAN_CHECK_SECRET.");
        }
        var client = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).followRedirects(HttpClient.Redirect.NEVER).build();
        return new RemoteHumanCheck(name, secret.strip(), siteKey == null ? "" : siteKey.strip(), endpoint(name, endpoint), client, ANSWER_TIMEOUT);
    }

    /** Turnstile: its siteverify unless a URL is given. Friendly Captcha: `global` (default), `eu`, or a URL. */
    static URI endpoint(String provider, String value) {
        String endpoint = value == null ? "" : value.strip();
        boolean friendly = provider.equals("friendly-captcha");
        if (endpoint.isEmpty() || (friendly && endpoint.equalsIgnoreCase("global"))) return friendly ? FRIENDLY_CAPTCHA_GLOBAL : TURNSTILE;
        if (friendly && endpoint.equalsIgnoreCase("eu")) return FRIENDLY_CAPTCHA_EU;
        URI uri;
        try {
            uri = URI.create(endpoint);
        } catch (IllegalArgumentException invalid) {
            throw new IllegalStateException("BOQLET_HUMAN_CHECK_ENDPOINT is not a URL.");
        }
        if (!("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) || uri.getHost() == null) {
            throw new IllegalStateException("BOQLET_HUMAN_CHECK_ENDPOINT must be " + (friendly ? "global, eu or " : "") + "an http(s) URL.");
        }
        return uri;
    }

    @Override
    public String provider() {
        return provider;
    }

    URI endpoint() {
        return endpoint;
    }

    @Override
    public Verdict verify(String response, String remoteAddress) {
        if (response == null || response.isBlank() || response.length() > 4000) return Verdict.FAILED;
        try {
            var answer = client.send(request(response.strip(), remoteAddress), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            return provider.equals("turnstile") ? turnstile(answer.statusCode(), answer.body()) : friendly(answer.statusCode(), answer.body());
        } catch (IOException failure) {
            LOG.warn("Human check {} unreachable ({})", provider, failure.getClass().getSimpleName());
            return Verdict.UNAVAILABLE;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return Verdict.UNAVAILABLE;
        }
    }

    private HttpRequest request(String response, String remoteAddress) {
        var builder = HttpRequest.newBuilder(endpoint).timeout(answerTimeout).header("Accept", "application/json");
        if (provider.equals("turnstile")) {
            var form = new LinkedHashMap<String, String>();
            form.put("secret", secret);
            form.put("response", response);
            if (remoteAddress != null && !remoteAddress.isBlank()) form.put("remoteip", remoteAddress);
            var body = new StringBuilder();
            form.forEach((key, value) -> body.append(body.isEmpty() ? "" : "&").append(key).append('=')
                    .append(URLEncoder.encode(value, StandardCharsets.UTF_8)));
            return builder.header("Content-Type", "application/x-www-form-urlencoded")
                    .POST(HttpRequest.BodyPublishers.ofString(body.toString())).build();
        }
        var body = Lenient.mapper().createObjectNode().put("response", response);
        if (!siteKey.isEmpty()) body.put("sitekey", siteKey);
        return builder.header("Content-Type", "application/json").header("X-API-Key", secret)
                .POST(HttpRequest.BodyPublishers.ofString(body.toString())).build();
    }

    /** Turnstile answers 200 with `success` and `error-codes`. */
    private Verdict turnstile(int status, String body) {
        JsonNode answer = parse(body);
        if (status / 100 != 2 || answer == null) {
            LOG.warn("Human check turnstile answered {}", status);
            return Verdict.UNAVAILABLE;
        }
        if (succeeded(answer)) return Verdict.PASSED;
        for (JsonNode code : answer.path("error-codes")) {
            if (TURNSTILE_OURS.contains(text(code))) {
                LOG.warn("Human check turnstile refused the call: {}", text(code));
                return Verdict.UNAVAILABLE;
            }
        }
        return Verdict.FAILED;
    }

    /** Friendly Captcha answers 200 with `success`, or 4xx with `error.error_code`; a 200 isn't a pass by itself. */
    private Verdict friendly(int status, String body) {
        JsonNode answer = parse(body);
        if (answer == null) {
            LOG.warn("Human check friendly-captcha answered {}", status);
            return Verdict.UNAVAILABLE;
        }
        if (status == 200 && succeeded(answer)) return Verdict.PASSED;
        String code = text(answer.path("error").path("error_code"));
        if ((status == 200 || status == 400) && FRIENDLY_THEIRS.contains(code)) return Verdict.FAILED;
        LOG.warn("Human check friendly-captcha refused the call: {} {}", status, code);
        return Verdict.UNAVAILABLE;
    }

    private static boolean succeeded(JsonNode answer) {
        return answer.path("success").isBoolean() && answer.path("success").booleanValue();
    }

    private static String text(JsonNode node) {
        return node.isString() ? node.stringValue() : "";
    }

    private static JsonNode parse(String body) {
        try {
            JsonNode node = Lenient.mapper().readTree(body == null ? "" : body);
            return node != null && node.isObject() ? node : null;
        } catch (RuntimeException invalid) {
            return null;
        }
    }
}
