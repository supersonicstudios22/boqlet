package com.boqlet.api.boq;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * A {@code run_lines} table for the tests that run the line reads' SQL on PostgreSQL: the columns those reads use, with
 * the stored columns V59 adds made by the migration itself (G-052), so the tests read what the migration writes, and
 * V61's {@code summary} (G-060).
 */
final class RunLinesTable {
    private RunLinesTable() {}

    static void create(JdbcTemplate sql) {
        sql.execute("CREATE TABLE IF NOT EXISTS run_lines (run_id uuid NOT NULL, sort_index integer, line_key text, line jsonb NOT NULL, view text)");
        if (!has(sql, "head")) sql.execute(migration("V59__run_line_heads.sql"));
        if (!has(sql, "summary")) sql.execute(migration("V61__run_line_summaries.sql"));
    }

    private static boolean has(JdbcTemplate sql, String column) {
        Integer found = sql.queryForObject("""
                SELECT count(*) FROM information_schema.columns WHERE table_name = 'run_lines' AND column_name = ?
                """, Integer.class, column);
        return found != null && found > 0;
    }

    static String migration(String name) {
        try (InputStream in = RunLinesTable.class.getResourceAsStream("/db/migration/" + name)) {
            if (in == null) throw new IllegalStateException("No migration " + name);
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
