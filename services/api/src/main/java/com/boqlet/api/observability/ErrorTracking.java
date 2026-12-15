package com.boqlet.api.observability;

import io.sentry.Breadcrumb;
import io.sentry.Sentry;
import io.sentry.SentryEvent;
import io.sentry.SentryOptions;
import io.sentry.protocol.Message;
import io.sentry.protocol.Request;
import io.sentry.protocol.SentryException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * What error tracking may send (pilot.md "Observability"). Sentry's starter picks these beans up when
 * {@link ErrorTrackingEnvironment} turned it on; without a DSN they are never called.
 *
 * <p>Every event and breadcrumb goes through {@link #scrubEvent(SentryEvent)}: no user, no request headers, cookies,
 * query string or body (method and path only), and emails, bearer tokens, JWTs, long tokens (32 characters or
 * more, UUIDs kept: share and setup links, signatures) and {@code key=secret} pairs masked in every message,
 * exception text, tag, extra and context value. The options are pinned too, so a stray {@code sentry.*} setting
 * cannot turn on PII, request bodies or performance tracing.
 */
@Configuration(proxyBeanMethods = false)
public class ErrorTracking {
    private static final Pattern EMAIL = Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");
    private static final Pattern BEARER = Pattern.compile("(?i)\\b(bearer|basic)\\s+[A-Za-z0-9._~+/=-]+");
    private static final Pattern JWT = Pattern.compile("\\beyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]*");
    private static final Pattern SECRET_PAIR = Pattern.compile(
            "(?i)\\b(token|access_token|refresh_token|id_token|secret|client_secret|password|passwd|api[_-]?key|session|"
                    + "cookie|authorization|signature|x-amz-signature|x-amz-credential|x-amz-security-token|nonce)"
                    + "(\"?\\s*[=:]\\s*\"?)([^&\\s\"',;]+)");
    private static final Pattern URL_AUTH_PAIR = Pattern.compile("(?i)([?&](?:code|state)=)([^&\\s\"']+)");
    private static final Pattern UUID = Pattern.compile("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");
    private static final Pattern LONG_TOKEN = Pattern.compile("(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{32,}(?![A-Za-z0-9_-])");

    /** Masks what may identify a person or open an account in one text; null stays null. */
    public static String scrub(String text) {
        if (text == null || text.isEmpty()) return text;
        String result = JWT.matcher(text).replaceAll("[jwt]");
        result = BEARER.matcher(result).replaceAll("$1 [redacted]");
        result = SECRET_PAIR.matcher(result).replaceAll("$1$2[redacted]");
        result = URL_AUTH_PAIR.matcher(result).replaceAll("$1[redacted]");
        result = EMAIL.matcher(result).replaceAll("[email]");
        result = LONG_TOKEN.matcher(result).replaceAll(found -> UUID.matcher(found.group()).matches() ? found.group() : "[token]");
        return result;
    }

    /** A URL without its query and fragment (they carry tokens and signed-URL credentials). */
    static String withoutQuery(String url) {
        if (url == null) return null;
        int cut = url.length();
        int query = url.indexOf('?'), fragment = url.indexOf('#');
        if (query >= 0) cut = query;
        if (fragment >= 0) cut = Math.min(cut, fragment);
        return scrub(url.substring(0, cut));
    }

    /** The event as it may leave the API. */
    public static SentryEvent scrubEvent(SentryEvent event) {
        event.setUser(null);
        event.setServerName(null);
        Request request = event.getRequest();
        if (request != null) {
            var kept = new Request();
            kept.setMethod(request.getMethod());
            kept.setUrl(withoutQuery(request.getUrl()));
            event.setRequest(kept);
        }
        Message message = event.getMessage();
        if (message != null) {
            message.setMessage(scrub(message.getMessage()));
            message.setFormatted(scrub(message.getFormatted()));
            if (message.getParams() != null) message.setParams(message.getParams().stream().map(ErrorTracking::scrub).toList());
        }
        List<SentryException> exceptions = event.getExceptions();
        if (exceptions != null) {
            for (SentryException exception : exceptions) exception.setValue(scrub(exception.getValue()));
        }
        Map<String, String> tags = event.getTags();
        if (tags != null) {
            var scrubbed = new LinkedHashMap<String, String>();
            tags.forEach((key, value) -> scrubbed.put(key, scrub(value)));
            event.setTags(scrubbed);
        }
        Map<String, Object> extras = event.getExtras();
        if (extras != null) {
            var scrubbed = new LinkedHashMap<String, Object>();
            extras.forEach((key, value) -> scrubbed.put(key, scrubValue(value)));
            event.setExtras(scrubbed);
        }
        var contexts = event.getContexts();
        for (String key : Collections.list(contexts.keys())) {
            Object value = contexts.get(key);
            if (value instanceof Map<?, ?> || value instanceof String) contexts.put(key, scrubValue(value));
        }
        List<Breadcrumb> breadcrumbs = event.getBreadcrumbs();
        if (breadcrumbs != null) breadcrumbs.forEach(ErrorTracking::scrubBreadcrumb);
        return event;
    }

    /** A breadcrumb as it may leave the API: its message and string data masked, URLs without their query. */
    public static Breadcrumb scrubBreadcrumb(Breadcrumb breadcrumb) {
        breadcrumb.setMessage(scrub(breadcrumb.getMessage()));
        for (String key : new ArrayList<>(breadcrumb.getData().keySet())) {
            Object value = breadcrumb.getData(key);
            if (value instanceof String text) {
                breadcrumb.setData(key, "url".equals(key) ? withoutQuery(text) : scrub(text));
            } else if (value instanceof Map<?, ?>) {
                breadcrumb.setData(key, scrubValue(value));
            }
        }
        return breadcrumb;
    }

    private static Object scrubValue(Object value) {
        if (value instanceof String text) return scrub(text);
        if (value instanceof Map<?, ?> map) {
            var scrubbed = new LinkedHashMap<Object, Object>();
            map.forEach((key, inner) -> scrubbed.put(key, inner instanceof String text ? scrub(text) : inner));
            return scrubbed;
        }
        return value;
    }

    @Bean
    SentryOptions.BeforeSendCallback errorTrackingScrubber() {
        return (event, hint) -> scrubEvent(event);
    }

    @Bean
    SentryOptions.BeforeBreadcrumbCallback errorTrackingBreadcrumbScrubber() {
        return (breadcrumb, hint) -> scrubBreadcrumb(breadcrumb);
    }

    /** Applied after the starter's own options: whatever {@code sentry.*} says, these stay off. */
    @Bean
    Sentry.OptionsConfiguration<SentryOptions> errorTrackingPrivacy() {
        return options -> pin(options);
    }

    static void pin(SentryOptions options) {
        options.setSendDefaultPii(false);
        options.setMaxRequestBodySize(SentryOptions.RequestSize.NONE);
        options.setTracesSampleRate(null);
        options.setTracesSampler(null);
        options.setAttachServerName(false);
        options.getLogs().setEnabled(false);
    }
}
