package com.boqlet.api.maintenance;

import jakarta.annotation.PreDestroy;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/**
 * Where {@link AlertMonitor}'s alerts reach a person (pilot.md "Observability"): a webhook
 * ({@code BOQLET_ALERT_WEBHOOK_URL}, JSON with {@code title, severity, details, at} and a {@code text} for Slack-style
 * incoming webhooks) and/or email ({@code BOQLET_ALERT_EMAIL}, comma-separated, straight through SMTP: an alert
 * about the database must not wait in the database's outbox). Both off when unset; the log lines stay either way.
 *
 * <p>Deduplicated per alert: a firing notice at most once per {@code BOQLET_ALERT_REPEAT_MINUTES} (60), repeated
 * after that while the alert still fires; a resolved notice only for an episode whose firing notice went out.
 * Sending runs on its own thread with timeouts, so a slow or failing destination never holds up the checks, and a
 * failure is logged without the webhook's URL (its path is often the secret).
 */
@Component
public class AlertDelivery {
    private static final Logger log = LoggerFactory.getLogger(AlertDelivery.class);
    private static final JsonMapper JSON = JsonMapper.builder().build();
    static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5), REQUEST_TIMEOUT = Duration.ofSeconds(10);

    /** One message: {@code state} is {@code firing} or {@code resolved}. */
    record Notice(String alert, String state, String severity, double value, double threshold, Instant at,
                  String title, String details) {
        String text() {
            return title + "\n" + details;
        }
    }

    /** Per alert: when its last firing notice went out, and whether the current episode had one. */
    private static final class Episode {
        Instant lastFiringNotice;
        boolean notified;
    }

    private final URI webhook;
    private final List<String> emails;
    private final Duration repeat;
    private final String from;
    private final String site;
    private final ObjectProvider<JavaMailSender> mail;
    private final HttpClient http;
    private final Clock clock;
    private final ExecutorService sender;
    private final Map<String, Episode> episodes = new ConcurrentHashMap<>();

    @Autowired
    AlertDelivery(@Value("${BOQLET_ALERT_WEBHOOK_URL:}") String webhook, @Value("${BOQLET_ALERT_EMAIL:}") String emails,
                  @Value("${BOQLET_ALERT_REPEAT_MINUTES:60}") long repeatMinutes, @Value("${BOQLET_SMTP_FROM:}") String from,
                  @Value("${BOQLET_APP_URL:}") String app, ObjectProvider<JavaMailSender> mail) {
        this(webhook, emails, repeatMinutes, from, app, mail, Clock.systemUTC());
    }

    AlertDelivery(String webhook, String emails, long repeatMinutes, String from, String app,
                  ObjectProvider<JavaMailSender> mail, Clock clock) {
        this.webhook = webhook == null || webhook.isBlank() ? null : URI.create(webhook.trim());
        if (this.webhook != null && !List.of("http", "https").contains(String.valueOf(this.webhook.getScheme()).toLowerCase(Locale.ROOT))) {
            throw new IllegalArgumentException("BOQLET_ALERT_WEBHOOK_URL must be an http(s) URL");
        }
        this.emails = emails == null ? List.of()
                : Arrays.stream(emails.split(",")).map(String::trim).filter(address -> !address.isEmpty()).toList();
        this.repeat = Duration.ofMinutes(Math.max(1, repeatMinutes));
        this.from = from == null ? "" : from.trim();
        this.site = siteName(app);
        this.mail = mail;
        this.clock = clock;
        this.http = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).followRedirects(HttpClient.Redirect.NEVER).build();
        // One daemon thread keeps the notices in order; a backlog past 100 (a destination hanging) drops the newest.
        this.sender = new ThreadPoolExecutor(1, 1, 0, TimeUnit.MILLISECONDS, new LinkedBlockingQueue<>(100), runnable -> {
            Thread thread = new Thread(runnable, "alert-delivery");
            thread.setDaemon(true);
            return thread;
        });
        if (enabled()) {
            log.info("Alerts are delivered to{}{}", this.webhook == null ? "" : " a webhook at " + this.webhook.getHost(),
                    this.emails.isEmpty() ? "" : " " + this.emails.size() + " email address(es)");
        }
        if (!this.emails.isEmpty() && this.from.isEmpty()) {
            log.warn("BOQLET_ALERT_EMAIL is set but BOQLET_SMTP_FROM is not: alert emails are not sent");
        }
    }

    @PreDestroy
    void stop() {
        sender.shutdown();
    }

    /** A delivery that sends nothing (tests, and the monitor's own default). */
    static AlertDelivery none() {
        return new AlertDelivery("", "", 60, "", "", null, Clock.systemUTC());
    }

    boolean enabled() {
        return webhook != null || !emails.isEmpty();
    }

    /** The alert fires (called on every check while it does): a notice when none went out within the repeat window. */
    void firing(String alert, double value, double threshold) {
        decideFiring(alert, value, threshold).ifPresent(this::send);
    }

    /** The alert stopped firing: a notice when this episode's firing notice went out. */
    void resolved(String alert, double value, double threshold) {
        decideResolved(alert, value, threshold).ifPresent(this::send);
    }

    Optional<Notice> decideFiring(String alert, double value, double threshold) {
        if (!enabled()) return Optional.empty();
        Instant now = clock.instant();
        var episode = episodes.computeIfAbsent(alert, key -> new Episode());
        synchronized (episode) {
            if (episode.lastFiringNotice != null && Duration.between(episode.lastFiringNotice, now).compareTo(repeat) < 0) {
                return Optional.empty();
            }
            boolean again = episode.notified;
            episode.lastFiringNotice = now;
            episode.notified = true;
            String title = "[boqlet" + site + "] " + (again ? "Still firing: " : "Firing: ") + alert;
            return Optional.of(new Notice(alert, "firing", severity(alert), value, threshold, now, title,
                    describe(alert, value, threshold, true)));
        }
    }

    Optional<Notice> decideResolved(String alert, double value, double threshold) {
        if (!enabled()) return Optional.empty();
        var episode = episodes.get(alert);
        if (episode == null) return Optional.empty();
        synchronized (episode) {
            if (!episode.notified) return Optional.empty();
            episode.notified = false;
            Instant now = clock.instant();
            return Optional.of(new Notice(alert, "resolved", "info", value, threshold, now,
                    "[boqlet" + site + "] Resolved: " + alert, describe(alert, value, threshold, false)));
        }
    }

    /** The webhook's JSON: the fields asked for, plus {@code text} for Slack, Mattermost and similar incoming webhooks. */
    static String payload(Notice notice) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("title", notice.title());
        body.put("severity", notice.severity());
        body.put("details", notice.details());
        body.put("at", notice.at().toString());
        body.put("text", notice.text());
        body.put("alert", notice.alert());
        body.put("state", notice.state());
        body.put("value", notice.value());
        body.put("threshold", notice.threshold());
        return JSON.writeValueAsString(body);
    }

    private void send(Notice notice) {
        try {
            sender.execute(() -> deliver(notice));
        } catch (RejectedExecutionException full) {
            log.atWarn().addKeyValue("alert", notice.alert()).log("Alert notice dropped: the delivery queue is full");
        }
    }

    /** Sends one notice to every destination; never throws. */
    void deliver(Notice notice) {
        if (webhook != null) {
            try {
                var request = HttpRequest.newBuilder(webhook).timeout(REQUEST_TIMEOUT)
                        .header("Content-Type", "application/json")
                        .POST(HttpRequest.BodyPublishers.ofString(payload(notice))).build();
                int status = http.send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
                if (status >= 300) {
                    log.atWarn().addKeyValue("alert", notice.alert()).addKeyValue("status", status)
                            .log("Alert webhook answered {}", status);
                }
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                return;
            } catch (Exception failure) {
                log.atWarn().addKeyValue("alert", notice.alert())
                        .log("Alert webhook failed ({})", failure.getClass().getSimpleName());
            }
        }
        if (!emails.isEmpty() && !from.isEmpty()) {
            JavaMailSender smtp = mail == null ? null : mail.getIfAvailable();
            if (smtp == null) return;
            try {
                var message = new SimpleMailMessage();
                message.setFrom(from);
                message.setTo(emails.toArray(String[]::new));
                message.setSubject(notice.title());
                message.setText(notice.text() + "\n\nAt: " + notice.at()
                        + "\nRunbook: docs/operations/pilot.md, \"Observability\".");
                smtp.send(message);
            } catch (RuntimeException failure) {
                log.atWarn().addKeyValue("alert", notice.alert())
                        .log("Alert email failed ({})", failure.getClass().getSimpleName());
            }
        }
    }

    static String severity(String alert) {
        return AlertMonitor.API_ERRORS.equals(alert) || AlertMonitor.STORAGE.equals(alert) ? "critical" : "warning";
    }

    /** One plain sentence on what was measured, in the alert's own unit. */
    static String describe(String alert, double value, double threshold, boolean firing) {
        return switch (alert) {
            case AlertMonitor.QUEUE_WAIT -> String.format(Locale.ROOT,
                    "The oldest job a person waits for has waited %.0f s (threshold %.0f s).", value, threshold);
            case AlertMonitor.JOB_FAILURES -> String.format(Locale.ROOT,
                    "%.1f %% of the jobs finished in the last hour failed (threshold %.1f %%).", value * 100, threshold * 100);
            case AlertMonitor.API_ERRORS -> String.format(Locale.ROOT,
                    "%.1f %% of API responses in the last 5 minutes were 5xx (threshold %.1f %%).", value * 100, threshold * 100);
            case AlertMonitor.DB_CONNECTIONS -> String.format(Locale.ROOT,
                    "%.0f %% of the database connection pool is in use (threshold %.0f %%).", value * 100, threshold * 100);
            case AlertMonitor.STORAGE -> firing ? "Object storage cannot be reached (the probe failed)."
                    : "Object storage answers again.";
            default -> String.format(Locale.ROOT, "Value %s (threshold %s).", value, threshold);
        };
    }

    private static String siteName(String app) {
        if (app == null || app.isBlank()) return "";
        try {
            String host = URI.create(app.trim()).getHost();
            return host == null ? "" : " " + host;
        } catch (IllegalArgumentException bad) {
            return "";
        }
    }
}
