package com.boqlet.api.db;

import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.util.function.Consumer;
import org.postgresql.PGConnection;
import org.postgresql.copy.CopyIn;
import org.springframework.jdbc.core.ConnectionCallback;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
public class PostgresCopy {
    /** Rows are sent in chunks of about this many characters while the next ones are written (review G-059). */
    static final int CHUNK = 1 << 16;

    private final JdbcTemplate database;

    /** Public for the run tables' tests in other packages (review G-060's {@code RunLineStorageTest} indexes through RunIndex). */
    public PostgresCopy(JdbcTemplate database) {
        this.database = database;
    }

    /**
     * SQL is a static table and column list. Row data is always quoted as CSV. One COPY per call, streamed: the
     * database parses and stores the rows sent so far while the caller writes the next ones (review G-059: a COPY
     * per megabyte waited for the database after each one, so writing the rows and storing them took their sum).
     */
    public void copy(String tableAndColumns, Consumer<Rows> data) {
        database.execute((ConnectionCallback<Void>) connection -> {
            CopyIn in = connection.unwrap(PGConnection.class).getCopyAPI()
                    .copyIn("COPY " + tableAndColumns + " FROM STDIN WITH (FORMAT CSV)");
            try {
                var rows = new Rows(in);
                data.accept(rows);
                rows.flush();
                in.endCopy();
            } catch (SQLException failure) {
                throw cancelled(in, new IllegalStateException("Could not index worker output.", failure));
            } catch (RuntimeException failure) {
                throw cancelled(in, failure);
            }
            return null;
        });
    }

    /** Ends a COPY that failed half way, so the connection can be used (and rolled back) again. */
    private static RuntimeException cancelled(CopyIn in, RuntimeException failure) {
        if (in.isActive()) {
            try {
                in.cancelCopy();
            } catch (SQLException cancelling) {
                failure.addSuppressed(cancelling);
            }
        }
        return failure;
    }

    public static class Rows {
        private final CopyIn copy;
        private final StringBuilder buffer = new StringBuilder();

        Rows(CopyIn copy) {
            this.copy = copy;
        }

        public void add(Object... values) {
            for (int index = 0; index < values.length; index++) {
                if (index > 0) buffer.append(',');
                if (values[index] != null) {
                    buffer.append('"').append(values[index].toString().replace("\"", "\"\"")).append('"');
                }
            }
            buffer.append('\n');
            if (buffer.length() >= CHUNK) flush();
        }

        private void flush() {
            if (buffer.isEmpty()) return;
            byte[] bytes = buffer.toString().getBytes(StandardCharsets.UTF_8);
            try {
                copy.writeToCopy(bytes, 0, bytes.length);
                buffer.setLength(0);
            } catch (SQLException failure) {
                throw new IllegalStateException("Could not index worker output.", failure);
            }
        }
    }
}
