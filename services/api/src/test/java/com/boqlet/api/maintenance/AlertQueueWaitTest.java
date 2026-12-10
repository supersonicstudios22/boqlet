package com.boqlet.api.maintenance;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;
import static org.mockito.Mockito.mock;

import com.boqlet.api.storage.ObjectStorage;
import com.boqlet.api.worker.Jobs;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;

/**
 * QA BUG-137: the {@code queue_wait} alert is about work a person waits for. Background jobs (the sample project's
 * parse and run, queued last on purpose since BUG-046) don't count. The SQL runs on PostgreSQL over a table with the
 * columns it reads.
 */
@Testcontainers
class AlertQueueWaitTest {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:16-alpine");

    private JdbcTemplate database;
    private AlertMonitor monitor;

    @BeforeEach
    void table() {
        database = new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()));
        database.execute("DROP TABLE IF EXISTS jobs");
        database.execute("CREATE TABLE jobs (status text NOT NULL, priority int NOT NULL, available_at timestamptz NOT NULL)");
        monitor = new AlertMonitor(database, new SimpleMeterRegistry(), mock(ObjectStorage.class), "bucket");
    }

    private void queued(int priority, String ago) {
        database.update("INSERT INTO jobs VALUES ('queued', ?, now() - ?::interval)", priority, ago);
    }

    @Test
    void aBackgroundJobWaitingLongDoesNotFireTheAlert() {
        queued(Jobs.BACKGROUND, "10 minutes");
        queued(0, "5 seconds");
        var reading = monitor.queueWait();
        assertThat(reading.value()).isCloseTo(5, within(2.0));
        assertThat(reading.over()).isFalse();
    }

    @Test
    void onlyBackgroundWorkQueuedReadsNoWait() {
        queued(Jobs.BACKGROUND, "10 minutes");
        assertThat(monitor.queueWait().value()).isZero();
        assertThat(monitor.queueWait().over()).isFalse();
    }

    @Test
    void anInteractiveJobWaitingOverFiveMinutesStillFires() {
        queued(Jobs.UPLOAD, "6 minutes");
        queued(Jobs.BACKGROUND, "1 minute");
        assertThat(monitor.queueWait().over()).isTrue();
    }
}
