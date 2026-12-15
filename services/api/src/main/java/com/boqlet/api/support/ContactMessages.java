package com.boqlet.api.support;

import com.boqlet.api.db.Ids;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.identity.Attributions;
import com.boqlet.contract.model.ContactMessage;
import com.boqlet.contract.model.ContactTopic;
import com.boqlet.contract.model.SendContactMessageRequest;
import com.boqlet.contract.model.UserRef;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Messages from the public site's contact form (no account): kept for the platform admin (Admin › Support), emailed to
 * the operator with the sender as Reply-To, and deleted 12 months after they were sent. The operator is
 * `BOQLET_CONTACT_TO` when set, else the platform's support address, else each platform admin (as for the support inbox).
 */
@Service
public class ContactMessages {
    private static final Logger LOG = LoggerFactory.getLogger(ContactMessages.class);
    /** Messages a source address may send in an hour (`429 rate_limited` past it). */
    public static final int PER_SOURCE_PER_HOUR = 5;
    /** Messages one sender email may send in an hour. */
    public static final int PER_EMAIL_PER_HOUR = 3;
    /** How long a message is kept. */
    public static final String RETENTION = "12 months";
    private static final Pattern EMAIL = Pattern.compile("[^@\\s]+@[^@\\s]+\\.[^@\\s]+");
    private static final Pattern LOCALE = Pattern.compile("[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8}){0,4}");
    private static final String SELECT = """
            SELECT c.id, c.name, c.email, c.company, c.country, c.topic, c.message, c.locale, c.page, c.attribution::text,
                   c.human_check, c.created_at, c.handled_at, c.handled_by, h.name AS handler_name
            FROM contact_messages c LEFT JOIN users h ON h.id = c.handled_by
            """;

    private final JdbcTemplate database;
    private final String contactTo;

    ContactMessages(JdbcTemplate database, @Value("${BOQLET_CONTACT_TO:}") String contactTo) {
        this.database = database;
        String to = contactTo == null ? "" : contactTo.strip();
        if (!to.isEmpty() && (to.length() > 254 || !EMAIL.matcher(to).matches())) {
            LOG.warn("BOQLET_CONTACT_TO is not an email address; contact messages go to the support address instead");
            to = "";
        }
        this.contactTo = to;
    }

    /** A contact message's checked fields. */
    public record Fields(String name, String email, String company, String country, ContactTopic topic, String message,
                         String locale, String page, String attribution) {}

    /**
     * The request's fields, stripped and checked: `400 invalid_body` with `details.field` for the first one to correct
     * (`consent` when the sender didn't agree to be contacted). An unusable `locale` or `page` is dropped, not refused.
     */
    public static Fields validate(SendContactMessageRequest request) {
        String name = text(request.getName(), 120, "name", true);
        String email = text(request.getEmail(), 254, "email", true);
        if (!EMAIL.matcher(email).matches()) throw invalidField("email", "Enter a valid email.");
        String company = text(request.getCompany(), 200, "company", false);
        String country = text(request.getCountry(), 100, "country", false);
        if (request.getTopic() == null) throw invalidField("topic", "Choose a topic.");
        String message = request.getMessage() == null ? "" : request.getMessage().strip();
        if (message.isEmpty() || message.length() > 5000) throw invalidField("message", "Write a message of up to 5,000 characters.");
        if (!Boolean.TRUE.equals(request.getConsent())) throw invalidField("consent", "Agree to be contacted about your message.");
        String locale = request.getLocale() == null ? null : request.getLocale().strip();
        if (locale != null && (locale.length() > 35 || !LOCALE.matcher(locale).matches())) locale = null;
        String attribution = Attributions.json(request.getAttribution());
        return new Fields(name, email, company, country, request.getTopic(), message, locale,
                SupportMessages.page(request.getPage()), attribution);
    }

    /** Keeps the message and queues its copy to the operator; `humanCheck` is `off`, `passed` or `unavailable`. */
    @Transactional
    public UUID store(Fields fields, String humanCheck) {
        UUID id = Ids.newId();
        database.update("""
                INSERT INTO contact_messages (id, name, email, company, country, topic, message, locale, page, attribution,
                    consented_at, human_check)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS jsonb), now(), ?)
                """, id, fields.name(), fields.email(), fields.company(), fields.country(), fields.topic().getValue(),
                fields.message(), fields.locale(), fields.page(), fields.attribution(), humanCheck);
        database.update("""
                INSERT INTO email_outbox (id, org_id, kind, entity_id, recipient, payload)
                SELECT gen_random_uuid(), NULL, 'contact_message', ?, recipient, '{}'::jsonb FROM (
                    SELECT CAST(? AS text) AS recipient WHERE CAST(? AS text) <> ''
                    UNION
                    SELECT support_email FROM platform_settings WHERE support_email IS NOT NULL AND CAST(? AS text) = ''
                    UNION
                    SELECT u.email FROM users u WHERE u.platform_role = 'admin' AND u.deleted_at IS NULL AND CAST(? AS text) = ''
                      AND NOT EXISTS (SELECT 1 FROM platform_settings WHERE support_email IS NOT NULL)
                ) operators
                """, id, contactTo, contactTo, contactTo, contactTo);
        return id;
    }

    /** The messages, newest first: `open`, `handled` or `all`, at most 200. */
    public List<ContactMessage> list(String status) {
        String filter = switch (status == null ? "open" : status) {
            case "open" -> "WHERE c.handled_at IS NULL";
            case "handled" -> "WHERE c.handled_at IS NOT NULL";
            case "all" -> "";
            default -> throw new ApiException(HttpStatus.BAD_REQUEST, "invalid_parameter", "Use open, handled or all.", Map.of());
        };
        return database.query(SELECT + filter + " ORDER BY c.created_at DESC, c.id DESC LIMIT 200", ContactMessages::map);
    }

    /** Marks the message handled by `actor` (kept from the first time), or open again. */
    @Transactional
    public ContactMessage handle(UUID actor, UUID id, boolean handled) {
        int changed = database.update("""
                UPDATE contact_messages SET handled_at = CASE WHEN ? THEN coalesce(handled_at, now()) END,
                    handled_by = CASE WHEN ? THEN coalesce(handled_by, ?) END
                WHERE id = ?
                """, handled, handled, actor, id);
        if (changed == 0) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The message was not found.", Map.of());
        return database.queryForObject(SELECT + "WHERE c.id = ?", ContactMessages::map, id);
    }

    /** Retention: a message is deleted 12 months after it was sent (hourly), with its unsent email. */
    @Scheduled(fixedDelayString = "${BOQLET_RETENTION_POLL_MS:3600000}", initialDelay = 90000)
    void forgetOld() {
        database.update("""
                UPDATE email_outbox SET canceled_at = now() WHERE kind = 'contact_message' AND sent_at IS NULL AND canceled_at IS NULL
                  AND entity_id IN (SELECT id FROM contact_messages WHERE created_at < now() - CAST(? AS interval))
                """, RETENTION);
        int deleted = database.update("DELETE FROM contact_messages WHERE created_at < now() - CAST(? AS interval)", RETENTION);
        if (deleted > 0) LOG.info("Deleted {} contact messages older than {}", deleted, RETENTION);
    }

    private static String text(String value, int max, String field, boolean required) {
        String text = value == null ? "" : value.strip();
        if (text.isEmpty()) {
            if (required) throw invalidField(field, "Fill in the " + field + ".");
            return null;
        }
        if (text.length() > max || text.chars().anyMatch(Character::isISOControl)) {
            throw invalidField(field, "The " + field + " is at most " + max + " characters, on one line.");
        }
        return field.equals("email") ? text.toLowerCase(Locale.ROOT) : text;
    }

    private static ApiException invalidField(String field, String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, "invalid_body", message, Map.of("field", field));
    }

    private static ContactMessage map(ResultSet row, int index) throws SQLException {
        var message = new ContactMessage(row.getObject("id", UUID.class), row.getString("name"), row.getString("email"),
                ContactTopic.fromValue(row.getString("topic")), row.getString("message"), row.getObject("created_at", OffsetDateTime.class),
                row.getObject("handled_at", OffsetDateTime.class))
                .company(row.getString("company")).country(row.getString("country")).locale(row.getString("locale"))
                .page(row.getString("page")).attribution(Attributions.read(row.getString("attribution")))
                .humanCheck(ContactMessage.HumanCheckEnum.fromValue(row.getString("human_check")));
        UUID handler = row.getObject("handled_by", UUID.class);
        if (handler != null) message.handledBy(new UserRef(handler, row.getString("handler_name")));
        return message;
    }
}
