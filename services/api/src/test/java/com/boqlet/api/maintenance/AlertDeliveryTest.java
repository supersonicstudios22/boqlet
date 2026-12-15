package com.boqlet.api.maintenance;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;

import com.boqlet.api.storage.ObjectStorage;
import com.sun.net.httpserver.HttpServer;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import java.io.IOException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Alerts reach a person: a webhook (and email), deduplicated, with a resolved notice, never breaking the checks. */
class AlertDeliveryTest {
    private static final JsonMapper JSON = JsonMapper.builder().build();

    /** A clock the test moves. */
    private static final class TestClock extends Clock {
        Instant now = Instant.parse("2026-12-15T10:00:00Z");

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    private final TestClock clock = new TestClock();
    private HttpServer server;
    private final List<String> received = new CopyOnWriteArrayList<>();

    @AfterEach
    void stop() {
        if (server != null) server.stop(0);
    }

    private String webhook(int status) throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/hook/secret-path", exchange -> {
            received.add(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8)
                    + "|" + exchange.getRequestHeaders().getFirst("Content-Type"));
            exchange.sendResponseHeaders(status, -1);
            exchange.close();
        });
        server.start();
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/hook/secret-path";
    }

    private AlertDelivery delivery(String webhook) {
        return new AlertDelivery(webhook, "", 60, "", "https://booqlet.com", null, clock);
    }

    private void awaitReceived(int count) throws InterruptedException {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (received.size() < count && System.nanoTime() < deadline) Thread.sleep(20);
    }

    @Test
    void nothingIsSentWithoutADestination() {
        var none = AlertDelivery.none();
        assertThat(none.enabled()).isFalse();
        assertThat(none.decideFiring(AlertMonitor.QUEUE_WAIT, 400, 300)).isEmpty();
        assertThat(none.decideResolved(AlertMonitor.QUEUE_WAIT, 10, 300)).isEmpty();
    }

    @Test
    void aFiringAlertIsSentOncePerRepeatWindowAndResolvedOnce() {
        var delivery = delivery("https://hooks.example.com/services/x");
        var first = delivery.decideFiring(AlertMonitor.QUEUE_WAIT, 400, 300);
        assertThat(first).isPresent();
        assertThat(first.get().title()).isEqualTo("[boqlet booqlet.com] Firing: queue_wait");
        assertThat(first.get().severity()).isEqualTo("warning");

        clock.now = clock.now.plus(Duration.ofMinutes(30));
        assertThat(delivery.decideFiring(AlertMonitor.QUEUE_WAIT, 420, 300)).isEmpty();         // within the window
        // Another alert has its own window.
        assertThat(delivery.decideFiring(AlertMonitor.STORAGE, 1, 0)).get()
                .extracting(AlertDelivery.Notice::severity).isEqualTo("critical");

        clock.now = clock.now.plus(Duration.ofMinutes(30));
        var reminder = delivery.decideFiring(AlertMonitor.QUEUE_WAIT, 500, 300);                // 60 minutes on
        assertThat(reminder).get().extracting(AlertDelivery.Notice::title)
                .isEqualTo("[boqlet booqlet.com] Still firing: queue_wait");

        var resolved = delivery.decideResolved(AlertMonitor.QUEUE_WAIT, 5, 300);
        assertThat(resolved).get().extracting(AlertDelivery.Notice::state).isEqualTo("resolved");
        assertThat(delivery.decideResolved(AlertMonitor.QUEUE_WAIT, 5, 300)).isEmpty();          // once
    }

    @Test
    void aFlappingAlertIsNotRepeatedWithinTheWindow() {
        var delivery = delivery("https://hooks.example.com/services/x");
        assertThat(delivery.decideFiring(AlertMonitor.API_ERRORS, 0.02, 0.01)).isPresent();
        clock.now = clock.now.plus(Duration.ofMinutes(2));
        assertThat(delivery.decideResolved(AlertMonitor.API_ERRORS, 0, 0.01)).isPresent();
        clock.now = clock.now.plus(Duration.ofMinutes(2));
        assertThat(delivery.decideFiring(AlertMonitor.API_ERRORS, 0.02, 0.01)).isEmpty();        // flaps back: quiet
        assertThat(delivery.decideResolved(AlertMonitor.API_ERRORS, 0, 0.01)).isEmpty();         // its end too
        clock.now = clock.now.plus(Duration.ofMinutes(60));
        assertThat(delivery.decideFiring(AlertMonitor.API_ERRORS, 0.02, 0.01)).isPresent();
    }

    @Test
    void theWebhookPayloadHasTheFieldsAndASlackText() {
        var notice = delivery("https://hooks.example.com/x").decideFiring(AlertMonitor.JOB_FAILURES, 0.075, 0.05).orElseThrow();
        JsonNode body = JSON.readTree(AlertDelivery.payload(notice));
        assertThat(body.path("title").asString()).isEqualTo("[boqlet booqlet.com] Firing: job_failure_rate");
        assertThat(body.path("severity").asString()).isEqualTo("warning");
        assertThat(body.path("details").asString())
                .isEqualTo("7.5 % of the jobs finished in the last hour failed (threshold 5.0 %).");
        assertThat(body.path("at").asString()).isEqualTo("2026-12-15T10:00:00Z");
        assertThat(body.path("text").asString()).isEqualTo(notice.title() + "\n" + notice.details());
        assertThat(body.path("alert").asString()).isEqualTo("job_failure_rate");
        assertThat(body.path("state").asString()).isEqualTo("firing");
        assertThat(body.path("value").asDouble()).isEqualTo(0.075);
    }

    @Test
    void theMonitorPostsFiringOnceAndResolvedToTheWebhook() throws Exception {
        var delivery = delivery(webhook(200));
        var monitor = new AlertMonitor(mock(JdbcTemplate.class), new SimpleMeterRegistry(), mock(ObjectStorage.class),
                "bucket", delivery);
        monitor.judge(AlertMonitor.DB_CONNECTIONS, new AlertMonitor.Reading(0.9, 0.8, true));
        monitor.judge(AlertMonitor.DB_CONNECTIONS, new AlertMonitor.Reading(0.95, 0.8, true));  // still firing: deduplicated
        monitor.judge(AlertMonitor.DB_CONNECTIONS, AlertMonitor.Reading.unknown(0.8));          // unknown: nothing
        monitor.judge(AlertMonitor.DB_CONNECTIONS, new AlertMonitor.Reading(0.1, 0.8, true));
        awaitReceived(2);
        Thread.sleep(200);
        assertThat(received).hasSize(2);
        assertThat(received.get(0)).contains("\"state\":\"firing\"").endsWith("|application/json");
        assertThat(received.get(1)).contains("\"state\":\"resolved\"").contains("Resolved: db_connections");
        delivery.stop();
    }

    @Test
    void aFailingWebhookNeverBreaksTheCheck() throws Exception {
        var refusing = delivery(webhook(500));
        assertThatCode(() -> refusing.deliver(refusing.decideFiring(AlertMonitor.STORAGE, 1, 0).orElseThrow()))
                .doesNotThrowAnyException();
        assertThat(received).hasSize(1);

        int closed;
        try (var socket = new ServerSocket(0)) {
            closed = socket.getLocalPort();
        }
        var unreachable = delivery("http://127.0.0.1:" + closed + "/hook");
        var monitor = new AlertMonitor(mock(JdbcTemplate.class), new SimpleMeterRegistry(), mock(ObjectStorage.class),
                "bucket", unreachable);
        assertThatCode(() -> assertThat(monitor.judge(AlertMonitor.QUEUE_WAIT, new AlertMonitor.Reading(400, 300, true))).isTrue())
                .doesNotThrowAnyException();
        assertThatCode(() -> unreachable.deliver(unreachable.decideFiring(AlertMonitor.API_ERRORS, 1, 0).orElseThrow()))
                .doesNotThrowAnyException();
        unreachable.stop();
    }

    @Test
    void onlyHttpWebhooksAreAccepted() {
        assertThatThrownBy(() -> delivery("ftp://example.com/hook")).isInstanceOf(IllegalArgumentException.class);
    }
}
