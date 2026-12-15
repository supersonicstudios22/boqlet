package com.boqlet.api.mail;

import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;

/**
 * The operator's copy of a public contact form message (`contact_message` in the outbox, `ContactMessages`): who
 * wrote, about what, their message and where they came from, with the sender as Reply-To so answering the email
 * answers them. In English: the operator's inbox, not a customer's. Sent while the message is open and still kept
 * (a message handled or deleted by retention first sends nothing).
 */
final class ContactMessageEmail {
    private ContactMessageEmail() {}

    static EmailDelivery.Text text(JdbcTemplate database, String app, UUID message) {
        return database.query("""
                SELECT name, email, company, country, topic, message, locale, page,
                       attribution->>'utmSource' AS source, attribution->>'utmMedium' AS medium,
                       attribution->>'utmCampaign' AS campaign, attribution->>'ref' AS ref
                FROM contact_messages WHERE id = ? AND handled_at IS NULL
                """, (row, index) -> {
                    var body = new StringBuilder();
                    body.append(row.getString("name")).append(" (").append(row.getString("email")).append(")");
                    if (row.getString("company") != null) body.append(", ").append(row.getString("company"));
                    if (row.getString("country") != null) body.append(", ").append(row.getString("country"));
                    body.append(" wrote about ").append(row.getString("topic")).append(":\n\n").append(row.getString("message"));
                    body.append("\n\n");
                    if (row.getString("page") != null) body.append("Page: ").append(app).append(row.getString("page")).append('\n');
                    if (row.getString("locale") != null) body.append("Language: ").append(row.getString("locale")).append('\n');
                    String source = join(row.getString("source"), row.getString("medium"), row.getString("campaign"), row.getString("ref"));
                    if (!source.isEmpty()) body.append("Came from: ").append(source).append('\n');
                    body.append("\nReply to this email to answer them. Contact messages: ").append(app).append("/admin/support");
                    return new EmailDelivery.Text("Contact (" + row.getString("topic") + "): " + row.getString("name") + " | boqlet",
                            body.toString(), row.getString("email"));
                }, message).stream().findFirst().orElse(null);
    }

    private static String join(String... values) {
        var parts = new StringBuilder();
        for (String value : values) {
            if (value == null || value.isBlank()) continue;
            if (!parts.isEmpty()) parts.append(" / ");
            parts.append(value);
        }
        return parts.toString();
    }
}
