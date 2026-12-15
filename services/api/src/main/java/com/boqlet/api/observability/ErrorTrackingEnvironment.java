package com.boqlet.api.observability;

import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.boot.EnvironmentPostProcessor;
import org.springframework.boot.SpringApplication;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

/**
 * Error tracking is off unless {@code BOQLET_SENTRY_DSN} is set (pilot.md "Observability"). Sentry's Spring Boot
 * starter configures itself only when {@code sentry.dsn} exists, so this maps the boqlet variables to {@code sentry.*}
 * only then: without a DSN no Sentry filter, resolver or log appender is registered at all.
 *
 * <p>What is sent is fixed here and in {@link ErrorTracking}: ERROR log lines and unhandled exceptions, no request
 * bodies, no default PII (cookies, user, IP), no performance tracing (traces go through OpenTelemetry).
 */
public class ErrorTrackingEnvironment implements EnvironmentPostProcessor, Ordered {
    static final String SOURCE = "boqletErrorTracking";

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        var properties = properties(environment::getProperty);
        if (!properties.isEmpty()) environment.getPropertySources().addLast(new MapPropertySource(SOURCE, properties));
    }

    /** The {@code sentry.*} properties for these variables; empty without a DSN. */
    static Map<String, Object> properties(java.util.function.Function<String, String> variables) {
        String dsn = trimmed(variables.apply("BOQLET_SENTRY_DSN"));
        Map<String, Object> properties = new LinkedHashMap<>();
        if (dsn.isEmpty()) return properties;
        properties.put("sentry.dsn", dsn);
        String environment = trimmed(variables.apply("BOQLET_SENTRY_ENVIRONMENT"));
        properties.put("sentry.environment", environment.isEmpty() ? "production" : environment);
        String release = trimmed(variables.apply("BOQLET_SENTRY_RELEASE"));
        if (release.isEmpty()) release = defaultRelease();
        if (!release.isEmpty()) properties.put("sentry.release", release);
        properties.put("sentry.sample-rate", String.valueOf(sampleRate(variables.apply("BOQLET_SENTRY_SAMPLE_RATE"))));
        properties.put("sentry.send-default-pii", "false");
        properties.put("sentry.max-request-body-size", "none");
        properties.put("sentry.logging.minimum-event-level", "error");
        properties.put("sentry.logging.minimum-breadcrumb-level", "warn");
        properties.put("sentry.in-app-includes", "com.boqlet");
        properties.put("sentry.context-tags", "requestId,orgId,jobId");
        properties.put("sentry.use-git-commit-id-as-release", "false");
        return properties;
    }

    /** The share of error events sent, 0 to 1; unset or unreadable is 1 (an optional setting never stops the API). */
    static double sampleRate(String value) {
        try {
            double rate = Double.parseDouble(trimmed(value));
            return Double.isNaN(rate) ? 1.0 : Math.min(1.0, Math.max(0.0, rate));
        } catch (NumberFormatException unset) {
            return 1.0;
        }
    }

    /** {@code boqlet-api@<version>} from the jar's manifest; empty when run from classes (tests, an IDE). */
    static String defaultRelease() {
        String version = ErrorTrackingEnvironment.class.getPackage().getImplementationVersion();
        return version == null || version.isBlank() ? "" : "boqlet-api@" + version;
    }

    private static String trimmed(String value) {
        return value == null ? "" : value.trim();
    }

    @Override
    public int getOrder() {
        return Ordered.LOWEST_PRECEDENCE;
    }
}
