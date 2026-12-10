package com.boqlet.api.support;

import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.contract.model.Announcement;
import com.boqlet.contract.model.AnnouncementInput;
import com.boqlet.contract.model.AnnouncementLevel;
import java.net.URI;
import java.net.URISyntaxException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Platform announcements (review D-57): a text, an optional link, a level and a time window, written by the
 * platform admin. Every signed-in person sees the running ones in the app shell until they dismiss one; a
 * dismissal is per account, so it holds on every device.
 */
@Service
public class Announcements {
    private static final String COLUMNS = "a.id, a.text, a.link, a.level, a.starts_at, a.ends_at, a.created_at";
    private static final String ADMIN = "SELECT " + COLUMNS
            + ", (SELECT count(*) FROM announcement_dismissals d WHERE d.announcement_id = a.id) AS dismissals FROM announcements a";
    private final JdbcTemplate database;

    Announcements(JdbcTemplate database) {
        this.database = database;
    }

    /** What `user` sees now: running, not dismissed, the most urgent first (at most five). */
    public List<Announcement> running(UUID user) {
        return database.query("SELECT " + COLUMNS + """
                 FROM announcements a
                WHERE a.starts_at <= now() AND a.ends_at > now()
                  AND NOT EXISTS (SELECT 1 FROM announcement_dismissals d WHERE d.announcement_id = a.id AND d.user_id = ?)
                ORDER BY CASE a.level WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, a.starts_at DESC, a.id
                LIMIT 5
                """, (row, index) -> map(row), user);
    }

    public void dismiss(UUID user, UUID id) {
        int inserted = database.update("""
                INSERT INTO announcement_dismissals (announcement_id, user_id) SELECT id, ? FROM announcements WHERE id = ?
                ON CONFLICT DO NOTHING
                """, user, id);
        if (inserted == 0 && database.queryForObject("SELECT count(*) FROM announcements WHERE id = ?", Integer.class, id) == 0) {
            throw missing();
        }
    }

    /** For the admin console: every announcement, the latest to end first, with its dismissals. */
    public List<Announcement> list() {
        return database.query(ADMIN + " ORDER BY a.ends_at DESC, a.id DESC LIMIT 100", (row, index) -> admin(row));
    }

    @Transactional
    public Announcement create(UUID actor, AnnouncementInput input) {
        var value = Value.of(input);
        if (!value.endsAt().isAfter(OffsetDateTime.now(java.time.ZoneOffset.UTC))) throw invalid("Choose an end time in the future.");
        UUID id = Ids.newId();
        database.update("""
                INSERT INTO announcements (id, text, link, level, starts_at, ends_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)
                """, id, value.text(), value.link(), value.level(), value.startsAt(), value.endsAt(), actor);
        return find(id);
    }

    @Transactional
    public Announcement update(UUID id, AnnouncementInput input) {
        var value = Value.of(input);
        int changed = database.update("""
                UPDATE announcements SET text = ?, link = ?, level = ?, starts_at = ?, ends_at = ?, updated_at = now() WHERE id = ?
                """, value.text(), value.link(), value.level(), value.startsAt(), value.endsAt(), id);
        if (changed == 0) throw missing();
        return find(id);
    }

    public void delete(UUID id) {
        if (database.update("DELETE FROM announcements WHERE id = ?", id) == 0) throw missing();
    }

    private Announcement find(UUID id) {
        return database.queryForObject(ADMIN + " WHERE a.id = ?", (row, index) -> admin(row), id);
    }

    private static Announcement admin(ResultSet row) throws SQLException {
        return map(row).dismissals(row.getInt("dismissals")).createdAt(row.getObject("created_at", OffsetDateTime.class));
    }

    /** An announcement's link: an app path ("/help") or an absolute http(s) address; blank is none. */
    static String link(String value) {
        if (value == null || value.isBlank()) return null;
        String link = value.strip();
        if (link.length() > 2000 || link.contains("\\") || link.chars().anyMatch(Character::isWhitespace)) throw invalidLink();
        if (link.startsWith("/")) {
            if (link.startsWith("//")) throw invalidLink();
            return link;
        }
        try {
            var uri = new URI(link);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(java.util.Locale.ROOT);
            if ((scheme.equals("http") || scheme.equals("https")) && uri.getHost() != null) return link;
        } catch (URISyntaxException ignored) {
            // Reported below.
        }
        throw invalidLink();
    }

    private static Announcement map(ResultSet row) throws SQLException {
        return new Announcement(row.getObject("id", UUID.class), row.getString("text"), AnnouncementLevel.fromValue(row.getString("level")),
                row.getObject("starts_at", OffsetDateTime.class), row.getObject("ends_at", OffsetDateTime.class))
                .link(row.getString("link"));
    }

    private static ApiException invalidLink() { return invalid("Use an app path such as /help, or an http or https address."); }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", message, Map.of());
    }

    private static ApiException missing() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", "The announcement was not found.", Map.of());
    }

    record Value(String text, String link, String level, OffsetDateTime startsAt, OffsetDateTime endsAt) {
        static Value of(AnnouncementInput input) {
            String text = SupportMessages.text(input.getText(), 500, "a text");
            if (input.getLevel() == null || input.getStartsAt() == null || input.getEndsAt() == null) {
                throw invalid("Choose a level, a start and an end.");
            }
            if (!input.getEndsAt().isAfter(input.getStartsAt())) throw invalid("The end must be after the start.");
            String link = Announcements.link(input.getLink() == null ? null : input.getLink().orElse(null));
            return new Value(text, link, input.getLevel().getValue(), input.getStartsAt(), input.getEndsAt());
        }
    }
}
