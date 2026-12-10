package com.boqlet.api.worker;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import tools.jackson.databind.JsonNode;
import jakarta.annotation.PreDestroy;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.RecoverableDataAccessException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.CannotCreateTransactionException;

@Component
class JobDispatcher {
    private static final Logger LOG = LoggerFactory.getLogger(JobDispatcher.class);
    private final Jobs jobs;
    private final WorkerClient worker;
    private final StoredJson json;
    private final Duration timeout;
    private final Semaphore slots;
    private final UUID id = UUID.randomUUID();
    private final AtomicBoolean queueWakeScheduled = new AtomicBoolean();
    private final ExecutorService running = Executors.newVirtualThreadPerTaskExecutor();
    private final java.util.concurrent.ScheduledExecutorService poller = Executors.newSingleThreadScheduledExecutor();

    JobDispatcher(Jobs jobs, WorkerClient worker, StoredJson json, @Value("${boqlet.worker.concurrency}") int slots,
                  @Value("${boqlet.worker.job-timeout}") Duration timeout) {
        this.jobs = jobs;
        this.worker = worker;
        this.json = json;
        this.slots = new Semaphore(Math.max(0, slots));
        this.timeout = timeout;
    }

    // The handles are not kept: the poller stops with the bean, and each task catches and logs its own failures, so
    // none ends the schedule (a JDK scheduled task that throws is not run again; review E-43).
    @SuppressWarnings("FutureReturnValueIgnored")
    @EventListener(ApplicationReadyEvent.class)
    void poll() {
        poller.scheduleWithFixedDelay(this::dispatch, 0, 500, TimeUnit.MILLISECONDS);
        poller.scheduleWithFixedDelay(this::ingestQueue, 500, 1000, TimeUnit.MILLISECONDS);
        poller.scheduleWithFixedDelay(this::reclaim, 30, 30, TimeUnit.SECONDS);
        poller.scheduleWithFixedDelay(this::refreshGrants, 1, 5, TimeUnit.SECONDS);
    }

    /** Review D-50: queued jobs' signed storage URLs, signed again before they may no longer be handed out. */
    private void refreshGrants() {
        try {
            jobs.refreshQueueGrants();
        } catch (RuntimeException failure) {
            LOG.error("Could not sign the storage URLs of queued jobs again.", failure);
        }
    }

    private void reclaim() {
        try {
            jobs.reclaimLostJobs();
        } catch (RuntimeException failure) {
            LOG.error("Could not reclaim a lost worker job.", failure);
        }
    }

    @EventListener
    void queueWake(QueueWakeup signal) {
        if (!poller.isShutdown() && queueWakeScheduled.compareAndSet(false, true)) {
            try {
                poller.execute(() -> {
                    queueWakeScheduled.set(false);
                    ingestQueue();
                });
            } catch (java.util.concurrent.RejectedExecutionException shutdown) {
                queueWakeScheduled.set(false);
            }
        }
    }

    private void ingestQueue() {
        try {
            for (UUID job : jobs.pendingQueueJobs()) {
                try {
                    jobs.ingestQueueJob(job, null);
                } catch (RuntimeException failure) {
                    LOG.error("Could not ingest queue job {}.", job, failure);
                    jobs.ingestQueueJob(job, ingestionFailure(failure));
                }
            }
        } catch (RuntimeException failure) {
            LOG.error("Could not process queue results.", failure);
        }
    }

    private void dispatch() {
        while (slots.tryAcquire()) {
            try {
                Jobs.Attempt attempt = jobs.claim(id);
                if (attempt == null) {
                    slots.release();
                    return;
                }
                running.execute(() -> {
                    try {
                        execute(attempt);
                    } finally {
                        slots.release();
                    }
                });
            } catch (RuntimeException failure) {
                slots.release();
                LOG.error("Could not claim a worker job.", failure);
                return;
            }
        }
    }

    void execute(Jobs.Attempt attempt) {
        var subscriber = new java.util.function.Consumer<JsonNode>() {
            private String lastStage = "";
            private long updated;

            @Override
            public void accept(JsonNode event) {
                String stage = Lenient.text(event.path("stage"));
                long now = System.nanoTime();
                if (!lastStage.equals(stage) || now - updated >= TimeUnit.SECONDS.toNanos(1)) {
                    jobs.progress(attempt, event);
                    lastStage = stage;
                    updated = now;
                }
            }
        };
        Future<JsonNode> exchange = running.submit(() -> worker.run(attempt.type(), attempt.envelope(), subscriber));
        try {
            JsonNode result = await(attempt, exchange);
            if (unreachable(result)) {
                if (persist(() -> jobs.postpone(attempt, id))) return;
                result = failed("engine_unavailable", "The processing service was not available.", true);
            }
            JsonNode outcome = result;
            persist(() -> {
                jobs.finish(attempt, id, outcome);
                return true;
            });
        } catch (InterruptedException failure) {
            Thread.currentThread().interrupt();
        } catch (RuntimeException failure) {
            LOG.error("Could not ingest job {}.", attempt.id(), failure);
            try {
                jobs.finish(attempt, id, ingestionFailure(failure));
            } catch (RuntimeException retryFailure) {
                LOG.error("Could not record ingestion failure for job {}.", attempt.id(), retryFailure);
            }
        } finally {
            exchange.cancel(true);
        }
    }

    private JsonNode await(Jobs.Attempt attempt, Future<JsonNode> exchange) throws InterruptedException {
        long until = System.nanoTime() + timeout.toNanos();
        while (true) {
            long remaining = until - System.nanoTime();
            // Not retried: the same input times out again, and each attempt holds a worker for the whole timeout (TF-037).
            if (remaining <= 0) return failed("engine_timeout", "The worker exceeded the job timeout.", false);
            try {
                return exchange.get(Math.min(TimeUnit.SECONDS.toNanos(1), remaining), TimeUnit.NANOSECONDS);
            } catch (TimeoutException ignored) {
                try {
                    if (!jobs.heartbeat(attempt, id)) return json.object(Map.of("status", "cancelled"));
                } catch (DataAccessException blip) {
                    // A database restart: the worker's exchange is healthy, so keep it; the next beat tries again
                    // (the job is re-queued only if the beats stay away for 30 s, TF-184).
                    LOG.warn("Could not record the heartbeat of job {}; retrying.", attempt.id(), blip);
                }
            } catch (ExecutionException failure) {
                if (unreachable(failure.getCause())) {
                    LOG.warn("The worker was unreachable for job {}; the job waits for it.", attempt.id());
                    return UNREACHABLE;
                }
                LOG.warn("Worker exchange failed for job {}.", attempt.id(), failure.getCause());
                return failed("engine_unavailable", "The worker could not finish this job.", true);
            }
        }
    }

    /** The sentinel itself, not an equal node: an empty object is also a valid worker result (review E-43). */
    @SuppressWarnings("ReferenceEquality")
    private static boolean unreachable(JsonNode result) { return result == UNREACHABLE; }

    /** Marks an exchange that never reached the worker. */
    private static final JsonNode UNREACHABLE = tools.jackson.databind.node.JsonNodeFactory.instance.objectNode();

    /** The connection itself failed: nothing ran on the worker, so the attempt isn't used up (TF-184). */
    static boolean unreachable(Throwable cause) {
        return cause instanceof java.net.ConnectException || cause instanceof java.net.http.HttpConnectTimeoutException;
    }

    /** A write that a database restart may refuse for a moment: tried for up to 15 s (TF-184). */
    private boolean persist(java.util.function.BooleanSupplier write) throws InterruptedException {
        for (int attempt = 1; ; attempt++) {
            try {
                return write.getAsBoolean();
            } catch (TransientDataAccessException | DataAccessResourceFailureException | RecoverableDataAccessException
                     | CannotCreateTransactionException blip) {
                if (attempt >= 15) throw blip;
                LOG.warn("Database unavailable while recording a job; retrying.", blip);
                Thread.sleep(1000);
            }
        }
    }

    /**
     * Why a worker result could not be stored. A result the database refuses for its content (an integrity
     * constraint: two questions with one id, ENG-003) fails the same way on every attempt, so it is not retryable
     * (`result_invalid`, review A-25); anything else may be a passing problem (`ingestion_failed`, retryable).
     */
    JsonNode ingestionFailure(Throwable failure) {
        return invalidResult(failure)
                ? failed("result_invalid", "The engine's result could not be stored: it breaks a rule of the data (for example two questions with one id). Running it again gives the same result.", false)
                : failed("ingestion_failed", "The server could not ingest the worker result.", true);
    }

    // A cause that is itself (identity, not equality) ends the walk (review E-43).
    @SuppressWarnings("ReferenceEquality")
    static boolean invalidResult(Throwable failure) {
        for (Throwable cause = failure; cause != null; cause = cause.getCause()) {
            if (cause instanceof org.springframework.dao.DataIntegrityViolationException) return true;
            if (cause instanceof java.sql.SQLException sql && sql.getSQLState() != null && sql.getSQLState().startsWith("23")) return true;
            if (cause.getCause() == cause) break;
        }
        return false;
    }

    private JsonNode failed(String code, String message, boolean retryable) {
        return json.object(Map.of("status", "failed", "error", Map.of("code", code, "message", message, "retryable", retryable)));
    }

    @PreDestroy
    void stop() {
        poller.shutdownNow();
        running.shutdownNow();
    }
}
