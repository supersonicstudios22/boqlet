package com.boqlet.api.db;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Review G-059: {@link PostgresCopy} writes a table's rows as one streamed COPY, so the database stores the rows
 * already sent while the caller writes the next ones. It used to send a separate COPY per megabyte and wait for each:
 * a 50,000-line run's 480 MB took the time to write its rows plus the time to store them.
 */
@Testcontainers
class PostgresCopyTest {
    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    private static JdbcTemplate sql;
    private static PostgresCopy copy;

    @BeforeAll
    static void table() {
        sql = new JdbcTemplate(new SingleConnectionDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword(), true));
        copy = new PostgresCopy(sql);
        // A statement-level trigger runs once per COPY, whatever its row count: it counts the statements.
        sql.execute("""
                CREATE TABLE copied (n integer PRIMARY KEY, payload text);
                CREATE TABLE statements (n integer NOT NULL);
                INSERT INTO statements VALUES (0);
                CREATE FUNCTION count_statement() RETURNS trigger LANGUAGE plpgsql AS $$
                BEGIN UPDATE statements SET n = n + 1; RETURN NULL; END $$;
                CREATE TRIGGER copied_statements AFTER INSERT ON copied FOR EACH STATEMENT EXECUTE FUNCTION count_statement();
                """);
    }

    @Test
    void aTablesRowsGoAsOneCopyHoweverManyChunksTheyTake() {
        sql.update("TRUNCATE copied");
        sql.update("UPDATE statements SET n = 0");
        String payload = "a \"quoted\" text, with a comma,\na line break and ünïcödé ".repeat(80);
        int rows = 5_000;   // about 25 MB of CSV: hundreds of chunks, 25 of the old megabyte COPYs
        copy.copy("copied (n, payload)", out -> {
            for (int n = 0; n < rows; n++) out.add(n, payload + n);
        });
        assertThat(sql.queryForObject("SELECT n FROM statements", Integer.class)).as("COPY statements").isEqualTo(1);
        assertThat(sql.queryForObject("SELECT count(*) FROM copied", Integer.class)).isEqualTo(rows);
        assertThat(sql.queryForObject("SELECT payload FROM copied WHERE n = 4321", String.class)).isEqualTo(payload + 4321);
        assertThat(sql.queryForObject("SELECT count(*) FROM copied WHERE payload IS NULL", Integer.class)).isZero();
    }

    @Test
    void aNullIsWrittenAsNull() {
        sql.update("TRUNCATE copied");
        copy.copy("copied (n, payload)", out -> out.add(1, null));
        assertThat(sql.queryForObject("SELECT payload IS NULL FROM copied WHERE n = 1", Boolean.class)).isTrue();
    }

    @Test
    void aCopyThatFailsHalfWayLeavesTheConnectionUsable() {
        sql.update("TRUNCATE copied");
        String payload = "x".repeat(1_000);
        // The duplicate key fails on the server while rows are still being sent. Its SQLSTATE (23505) stays in the
        // causes: a result the database refuses for its content is not retried (D91, JobDispatcher.invalidResult).
        assertThatThrownBy(() -> copy.copy("copied (n, payload)", out -> {
            for (int n = 0; n < 2_000; n++) out.add(n == 1_500 ? 7 : n, payload);
        })).isInstanceOf(IllegalStateException.class).satisfies(failure -> assertThat(sqlStates(failure)).contains("23505"));
        assertThatThrownBy(() -> copy.copy("copied (n, payload)", out -> {
            out.add(1, payload);
            throw new IllegalArgumentException("the caller's own failure");
        })).isInstanceOf(IllegalArgumentException.class);
        assertThat(sql.queryForObject("SELECT count(*) FROM copied", Integer.class)).isZero();
        copy.copy("copied (n, payload)", out -> out.add(1, "after"));
        assertThat(sql.queryForObject("SELECT payload FROM copied WHERE n = 1", String.class)).isEqualTo("after");
    }

    private static java.util.List<String> sqlStates(Throwable failure) {
        var states = new java.util.ArrayList<String>();
        for (Throwable cause = failure; cause != null && states.size() < 20; cause = cause.getCause()) {
            if (cause instanceof java.sql.SQLException sql) states.add(sql.getSQLState());
        }
        return states;
    }
}
