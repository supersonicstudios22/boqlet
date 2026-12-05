package com.boqlet.api.boq;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * Review G-059: what the database does per row when a run is indexed (V60). A 50,000-line run of Duplex-shaped lines
 * has 385,164 element links; their foreign key checked each one with a query on {@code runs} (9 of the links' 12 s of
 * CPU), and each line's JSON and view (4.5-4.8 KB each) were compressed with pglz. The run tables as V7, V18, V53, V58,
 * V59, V60 and V61 (G-060: the summary, lz4 too) make them, under a run table with the parent a run is deleted through.
 */
@Testcontainers
class RunTablesWriteCostTest {
    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    private static JdbcTemplate sql;

    @BeforeAll
    static void tables() {
        sql = new JdbcTemplate(new DriverManagerDataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword()));
        sql.execute("""
                CREATE TABLE boq_revisions (id uuid PRIMARY KEY);
                CREATE TABLE runs (id uuid PRIMARY KEY, revision_id uuid NOT NULL REFERENCES boq_revisions(id) ON DELETE CASCADE);
                CREATE TABLE run_lines (run_id uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE, sort_index integer NOT NULL,
                    line_key text NOT NULL, line jsonb NOT NULL, PRIMARY KEY(run_id, line_key), UNIQUE(run_id, sort_index));
                CREATE TABLE run_line_elements (run_id uuid NOT NULL, line_key text NOT NULL, guid text NOT NULL, model_version_id uuid,
                    FOREIGN KEY(run_id, line_key) REFERENCES run_lines(run_id, line_key) ON DELETE CASCADE);
                CREATE INDEX run_line_elements_by_guid ON run_line_elements(run_id, guid);
                CREATE INDEX run_line_elements_by_model ON run_line_elements(run_id, model_version_id, line_key);
                CREATE INDEX run_line_elements_by_line ON run_line_elements(run_id, line_key);
                """);
        for (String migration : List.of("V18__run_line_views.sql", "V53__run_line_search.sql", "V58__run_line_elements_by_run.sql",
                "V59__run_line_heads.sql", "V60__run_index_write_cost.sql", "V61__run_line_summaries.sql")) {
            sql.execute(RunLinesTable.migration(migration));
        }
    }

    @Test
    void writingALinkChecksNothingPerRow() {
        // A foreign key is checked by system triggers on the referencing table, one call per written row.
        assertThat(sql.queryForObject("""
                SELECT count(*) FROM pg_constraint WHERE conrelid = 'run_line_elements'::regclass AND contype = 'f'
                """, Integer.class)).as("foreign keys on run_line_elements").isZero();
        assertThat(sql.queryForObject("SELECT count(*) FROM pg_trigger WHERE tgrelid = 'run_line_elements'::regclass", Integer.class))
                .as("triggers on run_line_elements").isZero();
    }

    @Test
    void aRunsLinksGoWithTheRunHoweverItIsDeleted() {
        UUID revision = UUID.randomUUID();
        sql.update("INSERT INTO boq_revisions VALUES (?)", revision);
        UUID direct = run(revision);
        UUID cascaded = run(revision);
        UUID kept = run(UUID.randomUUID());

        sql.update("DELETE FROM runs WHERE id = ?", direct);
        assertThat(links(direct)).isZero();
        assertThat(links(cascaded)).isEqualTo(3);
        // As a project or an org purge deletes runs: through the rows they belong to.
        sql.update("DELETE FROM boq_revisions WHERE id = ?", revision);
        assertThat(links(cascaded)).isZero();
        assertThat(links(kept)).as("another run's links").isEqualTo(3);
        assertThat(sql.queryForObject("SELECT count(*) FROM run_lines WHERE run_id = ?", Integer.class, kept)).isEqualTo(1);
    }

    @Test
    void aLinesJsonViewAndSummaryAreCompressedWithLz4() {
        UUID run = run(UUID.randomUUID());
        assertThat(sql.queryForList("""
                SELECT pg_column_compression(line) || ' ' || pg_column_compression(view) || ' ' || pg_column_compression(summary)
                FROM run_lines WHERE run_id = ?
                """, String.class, run)).containsExactly("lz4 lz4 lz4");
    }

    /** A run with one long line (stored compressed, as a Duplex line's 4.8 KB is) and three links. */
    private static UUID run(UUID revision) {
        sql.update("INSERT INTO boq_revisions VALUES (?) ON CONFLICT DO NOTHING", revision);
        UUID run = UUID.randomUUID();
        sql.update("INSERT INTO runs VALUES (?, ?)", run, revision);
        String steps = "{\"kind\":\"add\",\"code\":\"trace.add\",\"value\":1.5,\"unit\":\"m2\"},".repeat(120);
        String line = "{\"key\":\"walls\",\"description\":\"Walls\",\"codes\":{},\"trace\":{\"steps\":[" + steps + "{}]}}";
        sql.update("INSERT INTO run_lines (run_id, sort_index, line_key, line, view, summary) VALUES (?, 0, 'walls', ?::jsonb, ?, ?)",
                run, line, line, line);
        for (String guid : List.of("g1", "g2", "g3")) sql.update("INSERT INTO run_line_elements VALUES (?, 'walls', ?, NULL)", run, guid);
        return run;
    }

    private static int links(UUID run) {
        return sql.queryForObject("SELECT count(*) FROM run_line_elements WHERE run_id = ?", Integer.class, run);
    }
}
