package com.boqlet.api.observability;

import static org.assertj.core.api.Assertions.assertThat;

import io.sentry.Breadcrumb;
import io.sentry.IScopes;
import io.sentry.Sentry;
import io.sentry.SentryEvent;
import io.sentry.SentryOptions;
import io.sentry.protocol.Message;
import io.sentry.protocol.Request;
import io.sentry.protocol.SentryException;
import io.sentry.protocol.User;
import io.sentry.spring.boot4.SentryAutoConfiguration;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.boot.EnvironmentPostProcessor;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;

/** Error tracking is off without a DSN, and with one sends nothing that identifies a person or opens an account. */
class ErrorTrackingTest {

    @Test
    void textsAreMasked() {
        assertThat(ErrorTracking.scrub("Duplicate key (email)=(Ana.Novak@example.org) already exists"))
                .isEqualTo("Duplicate key (email)=([email]) already exists");
        assertThat(ErrorTracking.scrub("Authorization: Bearer abc.def-123")).isEqualTo("Authorization: [redacted] [redacted]");
        assertThat(ErrorTracking.scrub("call with bearer abc123")).isEqualTo("call with bearer [redacted]");
        assertThat(ErrorTracking.scrub("id token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl here"))
                .isEqualTo("id token [jwt] here");
        assertThat(ErrorTracking.scrub("GET /x?X-Amz-Signature=deadbeef&X-Amz-Credential=AKIA/2026&ok=1"))
                .isEqualTo("GET /x?X-Amz-Signature=[redacted]&X-Amz-Credential=[redacted]&ok=1");
        assertThat(ErrorTracking.scrub("password=hunter2 secret: s3cr3t")).isEqualTo("password=[redacted] secret: [redacted]");
        assertThat(ErrorTracking.scrub("/sso/callback?code=abc&state=xyz")).isEqualTo("/sso/callback?code=[redacted]&state=[redacted]");
        assertThat(ErrorTracking.scrub("share /public/shares/q1W2e3R4t5Y6u7I8o9P0a1S2d3F4g5H6j7K8l9Z0x1C for"))
                .isEqualTo("share /public/shares/[token] for");
        // What helps to debug stays: ids, codes, class names, numbers.
        assertThat(ErrorTracking.scrub("Job 3f1c2a9e-5b6d-4e7f-8a9b-0c1d2e3f4a5b failed: code=invalid_body in com.boqlet.api.boq.Runs"))
                .isEqualTo("Job 3f1c2a9e-5b6d-4e7f-8a9b-0c1d2e3f4a5b failed: code=invalid_body in com.boqlet.api.boq.Runs");
        assertThat(ErrorTracking.scrub(null)).isNull();
    }

    @Test
    void anEventKeepsNoUserRequestDetailsOrSecrets() {
        var event = new SentryEvent();
        var user = new User();
        user.setEmail("ana@example.org");
        user.setIpAddress("203.0.113.7");
        event.setUser(user);
        var request = new Request();
        request.setMethod("POST");
        request.setUrl("https://booqlet.com/api/v1/public/shares/q1W2e3R4t5Y6u7I8o9P0a1S2d3F4g5H6j7K8l9Z0x1C?token=abc");
        request.setQueryString("token=abc");
        request.setHeaders(Map.of("Authorization", "Bearer x", "Cookie", "boqlet_session=y"));
        request.setCookies("boqlet_session=y");
        request.setData("{\"password\":\"p\"}");
        event.setRequest(request);
        var message = new Message();
        message.setMessage("Sign-in failed for {}");
        message.setFormatted("Sign-in failed for ana@example.org");
        message.setParams(List.of("ana@example.org"));
        event.setMessage(message);
        var exception = new SentryException();
        exception.setValue("No account for ana@example.org with token=abc");
        event.setExceptions(List.of(exception));
        event.setTag("requestId", "r-1");
        event.setExtra("thread_name", "worker ana@example.org");
        event.getContexts().put("MDC", Map.of("requestId", "r-1", "note", "mail ana@example.org"));
        var crumb = new Breadcrumb("Mail to ana@example.org");
        crumb.setData("url", "https://example.com/hook?sig=1");
        event.addBreadcrumb(crumb);
        event.setServerName("api-container-1");

        var sent = new ErrorTracking().errorTrackingScrubber().execute(event, new io.sentry.Hint());

        assertThat(sent).isNotNull();
        assertThat(sent.getUser()).isNull();
        assertThat(sent.getServerName()).isNull();
        assertThat(sent.getRequest().getMethod()).isEqualTo("POST");
        assertThat(sent.getRequest().getUrl()).isEqualTo("https://booqlet.com/api/v1/public/shares/[token]");
        assertThat(sent.getRequest().getQueryString()).isNull();
        assertThat(sent.getRequest().getHeaders()).isNull();
        assertThat(sent.getRequest().getCookies()).isNull();
        assertThat(sent.getRequest().getData()).isNull();
        assertThat(sent.getMessage().getMessage()).isEqualTo("Sign-in failed for {}");
        assertThat(sent.getMessage().getFormatted()).isEqualTo("Sign-in failed for [email]");
        assertThat(sent.getMessage().getParams()).containsExactly("[email]");
        assertThat(sent.getExceptions().get(0).getValue()).isEqualTo("No account for [email] with token=[redacted]");
        assertThat(sent.getTag("requestId")).isEqualTo("r-1");
        assertThat(sent.getExtra("thread_name")).isEqualTo("worker [email]");
        @SuppressWarnings("unchecked") var mdc = (Map<Object, Object>) sent.getContexts().get("MDC");
        assertThat(mdc).containsEntry("requestId", "r-1").containsEntry("note", "mail [email]");
        assertThat(sent.getBreadcrumbs().get(0).getMessage()).isEqualTo("Mail to [email]");
        assertThat(sent.getBreadcrumbs().get(0).getData("url")).isEqualTo("https://example.com/hook");
    }

    @Test
    void withoutADsnNothingIsConfigured() throws java.io.IOException {
        assertThat(ErrorTrackingEnvironment.properties(Map.<String, String>of()::get)).isEmpty();
        assertThat(ErrorTrackingEnvironment.properties(Map.of("BOQLET_SENTRY_DSN", "  ")::get)).isEmpty();
        new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(SentryAutoConfiguration.class))
                .withUserConfiguration(ErrorTracking.class)
                .run(context -> {
                    assertThat(context).hasNotFailed();
                    assertThat(context).doesNotHaveBean(IScopes.class);
                });
        // The mapping runs in every start: it is registered for Spring Boot's EnvironmentPostProcessor.
        var registered = new java.util.ArrayList<String>();
        var files = ErrorTrackingTest.class.getClassLoader().getResources("META-INF/spring.factories");
        while (files.hasMoreElements()) {
            try (var in = files.nextElement().openStream()) {
                var factories = new java.util.Properties();
                factories.load(in);
                registered.add(factories.getProperty(EnvironmentPostProcessor.class.getName(), ""));
            }
        }
        assertThat(registered).anyMatch(names -> names.contains(ErrorTrackingEnvironment.class.getName()));
    }

    @Test
    void theVariablesMapToPrivateSettings() {
        var properties = ErrorTrackingEnvironment.properties(Map.of(
                "BOQLET_SENTRY_DSN", "https://key@o1.ingest.de.sentry.io/2",
                "BOQLET_SENTRY_ENVIRONMENT", "pilot", "BOQLET_SENTRY_RELEASE", "abc123",
                "BOQLET_SENTRY_SAMPLE_RATE", "0.5")::get);
        assertThat(properties).containsEntry("sentry.dsn", "https://key@o1.ingest.de.sentry.io/2")
                .containsEntry("sentry.environment", "pilot").containsEntry("sentry.release", "abc123")
                .containsEntry("sentry.sample-rate", "0.5").containsEntry("sentry.send-default-pii", "false")
                .containsEntry("sentry.max-request-body-size", "none")
                .containsEntry("sentry.logging.minimum-event-level", "error")
                .doesNotContainKey("sentry.traces-sample-rate");
        assertThat(ErrorTrackingEnvironment.sampleRate("not a number")).isEqualTo(1.0);
        assertThat(ErrorTrackingEnvironment.sampleRate("7")).isEqualTo(1.0);
        assertThat(ErrorTrackingEnvironment.sampleRate("-1")).isEqualTo(0.0);
        assertThat(ErrorTrackingEnvironment.properties(Map.of("BOQLET_SENTRY_DSN", "https://k@o1.ingest.de.sentry.io/2")::get))
                .containsEntry("sentry.environment", "production").containsEntry("sentry.sample-rate", "1.0");
    }

    @Test
    void withADsnTheStarterRunsWithTheScrubberAndPinnedPrivacy() {
        var properties = ErrorTrackingEnvironment.properties(Map.of(
                "BOQLET_SENTRY_DSN", "https://key@o1.ingest.de.sentry.io/2", "BOQLET_SENTRY_RELEASE", "test")::get);
        String[] values = properties.entrySet().stream().map(entry -> entry.getKey() + "=" + entry.getValue())
                .toArray(String[]::new);
        try {
            new ApplicationContextRunner()
                    .withConfiguration(AutoConfigurations.of(SentryAutoConfiguration.class))
                    .withUserConfiguration(ErrorTracking.class)
                    // A stray setting cannot turn these on again.
                    .withPropertyValues("sentry.send-default-pii=true", "sentry.max-request-body-size=always",
                            "sentry.traces-sample-rate=1.0")
                    .withPropertyValues(values)
                    .run(context -> {
                        assertThat(context).hasNotFailed();
                        assertThat(context).hasSingleBean(IScopes.class);
                        SentryOptions options = Sentry.getCurrentScopes().getOptions();
                        assertThat(options.getDsn()).isEqualTo("https://key@o1.ingest.de.sentry.io/2");
                        assertThat(options.getBeforeSend()).isNotNull();
                        assertThat(options.getBeforeBreadcrumb()).isNotNull();
                        assertThat(options.isSendDefaultPii()).isFalse();
                        assertThat(options.getMaxRequestBodySize()).isEqualTo(SentryOptions.RequestSize.NONE);
                        assertThat(options.isTracingEnabled()).isFalse();
                        assertThat(options.getRelease()).isEqualTo("test");
                    });
        } finally {
            Sentry.close();
        }
    }
}
