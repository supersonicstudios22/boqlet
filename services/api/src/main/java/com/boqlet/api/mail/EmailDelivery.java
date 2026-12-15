package com.boqlet.api.mail;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.extension.CoreModules;
import com.boqlet.api.identity.LinkTokens;
import com.boqlet.api.org.Invitations;
import jakarta.mail.internet.InternetAddress;
import java.net.URI;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.JsonNode;

@Component
class EmailDelivery {
    private static final Logger LOG = LoggerFactory.getLogger(EmailDelivery.class);
    private final JdbcTemplate database;
    private final StoredJson json;
    private final ObjectProvider<JavaMailSender> sender;
    private final Invitations invitations;
    private final LinkTokens links;
    private final CoreModules modules;
    private final TransactionTemplate transactions;
    private final Onboarding onboarding;
    private final EmailUnsubscribes unsubscribes;
    private final String app;
    private final String from;

    EmailDelivery(JdbcTemplate database, StoredJson json, ObjectProvider<JavaMailSender> sender, Invitations invitations, LinkTokens links,
                  CoreModules modules, TransactionTemplate transactions, Onboarding onboarding, EmailUnsubscribes unsubscribes,
                  @Value("${BOQLET_APP_URL:http://localhost:3000}") String app, @Value("${BOQLET_SMTP_FROM:}") String from) {
        this.database = database;
        this.json = json;
        this.sender = sender;
        this.invitations = invitations;
        this.links = links;
        this.modules = modules;
        this.transactions = transactions;
        this.onboarding = onboarding;
        this.unsubscribes = unsubscribes;
        this.app = app.replaceAll("/+$", "");
        this.from = from;
    }

    @Scheduled(fixedDelayString = "${BOQLET_SMTP_POLL_MS:3000}")
    void poll() {
        if (from.isBlank()) return;
        JavaMailSender mail = sender.getIfAvailable();
        if (mail == null) return;
        for (int count = 0; count < 10; count++) {
            if (!Boolean.TRUE.equals(transactions.execute(status -> sendNext(mail)))) break;
        }
    }

    private boolean sendNext(JavaMailSender mail) {
        var next = database.query("""
                SELECT id, org_id, kind, entity_id, recipient, payload::text, attempts
                FROM email_outbox WHERE sent_at IS NULL AND canceled_at IS NULL AND next_attempt_at <= now()
                ORDER BY next_attempt_at, id LIMIT 1 FOR NO KEY UPDATE SKIP LOCKED
                """, (row, index) -> new Item(row.getObject("id", UUID.class), row.getObject("org_id", UUID.class),
                    row.getString("kind"), row.getObject("entity_id", UUID.class), row.getString("recipient"),
                    json.read(row.getString("payload"), JsonNode.class), row.getInt("attempts")))
                .stream().findFirst();
        if (next.isEmpty()) return false;
        var item = next.get();
        try {
            var text = switch (item.kind()) {
                case "invitation" -> invitation(item);
                case "notification" -> notification(item);
                case "org_deleted" -> deletedOrganisation(item);
                case "account_link" -> accountLink(item);
                case "account_exists" -> accountExists(item);
                case "plan_request" -> planRequest(item);
                case "support_message" -> supportMessage(item);
                case "contact_message" -> ContactMessageEmail.text(database, app, item.entity());
                case "module" -> moduleMail(item);
                case "onboarding" -> onboardingMail(item);
                default -> null;
            };
            if (text == null) {
                database.update("UPDATE email_outbox SET canceled_at = now() WHERE id = ?", item.id());
                return true;
            }
            if (text.fromName() == null && text.headers().isEmpty()) {
                var message = new SimpleMailMessage();
                message.setFrom(from);
                message.setTo(item.email());
                message.setSubject(text.subject());
                message.setText(text.body());
                if (text.replyTo() != null) message.setReplyTo(text.replyTo());
                mail.send(message);
            } else {
                // A sender's name or extra headers (the onboarding emails' List-Unsubscribe): a MIME message, in UTF-8.
                mail.send(message -> {
                    var helper = new MimeMessageHelper(message, false, "UTF-8");
                    var address = new InternetAddress(from, true);
                    if (text.fromName() != null) address.setPersonal(text.fromName(), "UTF-8");
                    helper.setFrom(address);
                    helper.setTo(item.email());
                    helper.setSubject(text.subject());
                    helper.setText(text.body(), false);
                    if (text.replyTo() != null) helper.setReplyTo(text.replyTo());
                    for (var header : text.headers().entrySet()) message.setHeader(header.getKey(), header.getValue());
                });
            }
            database.update("UPDATE email_outbox SET sent_at = now(), attempts = attempts + 1 WHERE id = ?", item.id());
        } catch (MailException | IllegalArgumentException failure) {
            // Review D-57: refused for good (a 5xx reply, an address that can't be one): not retried, counted as a bounce.
            String bounce = bounce(failure);
            if (bounce != null) {
                database.update("""
                        UPDATE email_outbox SET attempts = attempts + 1, canceled_at = now(), bounced_at = now(), bounce = ? WHERE id = ?
                        """, bounce, item.id());
                LOG.warn("Email outbox item {} was refused for good and is not retried", item.id());
                return true;
            }
            int attempts = item.attempts() + 1;
            long delaySeconds = Math.min(3600, 30L << Math.min(attempts - 1, 7));
            database.update("""
                    UPDATE email_outbox SET attempts = ?, next_attempt_at = now() + (? * interval '1 second'),
                        canceled_at = CASE WHEN ? >= 8 THEN now() END WHERE id = ?
                    """, attempts, delaySeconds, attempts, item.id());
            LOG.warn("Email outbox item {} failed on attempt {} ({})", item.id(), attempts, failure.getClass().getSimpleName());
        }
        return true;
    }

    /**
     * An invitation (review C-31): who invited, to which org, in which role, and one line on what boqlet is,
     * so a new person knows what they are joining. In the invitee's UI language when they have an account,
     * else the inviter's (review D-08: emails follow the UI locale; the org's `defaultLanguage` was never settable).
     */
    private Text invitation(Item item) {
        UUID nonce = UUID.fromString(Lenient.text(item.payload().path("nonce")));
        return database.query("""
                SELECT o.name, i.expires_at, i.role, u.name AS inviter,
                    coalesce((SELECT v.locale FROM users v WHERE lower(v.email) = lower(i.email) AND v.deleted_at IS NULL LIMIT 1),
                             u.locale) AS locale
                FROM org_invitations i
                JOIN orgs o ON o.id = i.org_id AND o.status = 'active'
                JOIN users u ON u.id = i.invited_by
                WHERE i.id = ? AND i.org_id = ? AND i.delivery_nonce = ? AND i.email = ?
                  AND i.status = 'pending' AND i.expires_at > now()
                """, (row, index) -> {
                    String name = row.getString("name");
                    String inviter = row.getString("inviter");
                    String role = row.getString("role");
                    String expiry = row.getObject("expires_at", OffsetDateTime.class).format(DateTimeFormatter.ISO_LOCAL_DATE);
                    String link = app + "/invite/" + invitations.deliveryToken(item.entity(), nonce);
                    var t = MailTexts.of(row.getString("locale"));
                    return new Text(t.text("invitation.subject", "inviter", inviter, "org", name),
                            t.text("invitation.body", "inviter", inviter, "org", name, "role", role(t, role), "link", link, "expiry", expiry));
                }, item.entity(), item.org(), nonce, item.email()).stream().findFirst().orElse(null);
    }

    /** An org role in words ("an owner"); an unknown one reads as a member. */
    static String role(MailTexts t, String role) {
        return t.text(switch (role) {
            case "owner", "admin", "library_editor" -> "role." + role;
            default -> "role.member";
        });
    }

    /**
     * A sign-up or reset link (P57), while it is still the address's current link: a newer request,
     * a used link or an expired one sends nothing. The token is derived again from the nonce.
     */
    private Text accountLink(Item item) {
        var t = MailTexts.of(Lenient.text(item.payload().path("locale"), ""));
        return database.query("""
                SELECT purpose FROM native_setup_links WHERE email = ? AND nonce = ? AND expires_at > now()
                """, (row, index) -> {
                    boolean reset = row.getString(1).equals("reset");
                    String link = app + "/sign-up?token=" + links.token(item.entity()) + (reset ? "&reset=1" : "");
                    String kind = reset ? "reset" : "signup";
                    return new Text(t.text(kind + ".subject"), t.text(kind + ".body", "link", link));
                }, item.email(), item.entity()).stream().findFirst().orElse(null);
    }

    /**
     * A module's own email (`ModuleMail`): its template for the payload's kind renders it, in the recipient's language
     * when the address has an account; a template that answers null (no longer due) sends nothing.
     */
    private Text moduleMail(Item item) {
        var template = modules.emailTemplates().get(Lenient.text(item.payload().path("kind")));
        if (template == null) return null;
        String locale = database.query("""
                SELECT locale FROM users WHERE lower(email) = lower(?) AND deleted_at IS NULL ORDER BY created_at LIMIT 1
                """, (row, index) -> row.getString(1), item.email()).stream().findFirst().orElse("");
        var text = template.render().apply(locale == null ? "" : locale, item.payload().path("params"));
        return text == null ? null : new Text(text.subject() + " | boqlet", text.body());
    }

    /** Someone asked to sign up with an address that has an account (P57): say so, never with a token. */
    private Text accountExists(Item item) {
        var t = MailTexts.of(Lenient.text(item.payload().path("locale"), ""));
        return new Text(t.text("exists.subject"), t.text("exists.body", "app", app));
    }

    /**
     * Review D-19: an owner asked for a plan; the operator (the support address, or each platform admin)
     * is told who, which org and plan, and their message, with the org's admin page. Sent while the
     * request is open; in the recipient's language when the address is an account's.
     */
    private Text planRequest(Item item) {
        return database.query("""
                SELECT o.name AS org, p.name AS plan, c.name AS current_plan, u.name AS person, u.email, r.message,
                    (SELECT v.locale FROM users v WHERE lower(v.email) = lower(?) AND v.deleted_at IS NULL LIMIT 1) AS locale
                FROM plan_requests r JOIN orgs o ON o.id = r.org_id JOIN plans p ON p.id = r.plan_id
                JOIN subscriptions s ON s.org_id = r.org_id JOIN plans c ON c.id = s.plan_id
                LEFT JOIN users u ON u.id = r.user_id
                WHERE r.id = ? AND r.org_id = ? AND r.handled_at IS NULL
                """, (row, index) -> {
                    var t = MailTexts.of(row.getString("locale"));
                    String who = row.getString("person") == null ? t.text("planRequest.owner")
                            : row.getString("person") + " (" + row.getString("email") + ")";
                    String message = row.getString("message");
                    String link = app + "/admin/orgs/" + item.org();
                    return new Text(t.text("planRequest.subject", "org", row.getString("org"), "plan", row.getString("plan")),
                            t.text("planRequest.body", "who", who, "plan", row.getString("plan"), "org", row.getString("org"),
                                    "current", row.getString("current_plan"))
                            + (message == null ? "" : "\n\n" + t.text("planRequest.message", "message", message))
                            + "\n\n" + t.text("planRequest.link", "link", link));
                }, item.email(), item.entity(), item.org()).stream().findFirst().orElse(null);
    }

    /**
     * Review D-57: a message from the in-app support form, to the operator (the support address, or each platform admin),
     * with the sender as Reply-To so answering the email answers them. Sent while the message is open.
     */
    private Text supportMessage(Item item) {
        return database.query("""
                SELECT m.subject, m.body, m.page, u.name, u.email, o.name AS org, s.plan_id,
                    (SELECT v.locale FROM users v WHERE lower(v.email) = lower(?) AND v.deleted_at IS NULL LIMIT 1) AS locale
                FROM support_messages m JOIN users u ON u.id = m.user_id
                LEFT JOIN orgs o ON o.id = m.org_id LEFT JOIN subscriptions s ON s.org_id = m.org_id
                WHERE m.id = ? AND m.handled_at IS NULL
                """, (row, index) -> {
                    var t = MailTexts.of(row.getString("locale"));
                    String who = row.getString("name") + " (" + row.getString("email") + ")";
                    String org = row.getString("org");
                    String page = row.getString("page");
                    String inbox = app + "/admin/support";
                    return new Text(t.text("support.subject", "subject", row.getString("subject")),
                            (org == null ? t.text("support.from", "who", who)
                                    : t.text("support.fromOrg", "who", who, "org", org, "plan", row.getString("plan_id")))
                            + "\n\n" + row.getString("body") + (page == null ? "" : "\n\n" + t.text("support.page", "url", app + page))
                            + "\n\n" + t.text("support.reply", "inbox", inbox), row.getString("email"));
                }, item.email(), item.entity()).stream().findFirst().orElse(null);
    }

    /**
     * Review D-57: why the SMTP server refused an email for good, or null when trying again may work (a 4xx reply,
     * no connection). Permanent: a recipient the server rejected with a 5xx reply (JavaMail's invalid addresses), a 5xx
     * reply to the message itself, or an address that can't be parsed. Bounces reported later by the receiving server
     * arrive as emails to the sender address and are not read (known limitations).
     */
    static String bounce(Throwable failure) {
        var queue = new java.util.ArrayDeque<Throwable>();
        var seen = java.util.Collections.newSetFromMap(new java.util.IdentityHashMap<Throwable, Boolean>());
        queue.add(failure);
        String recipientRefused = null;
        while (!queue.isEmpty()) {
            Throwable next = queue.poll();
            if (!seen.add(next)) continue;
            if (next.getClass() == jakarta.mail.internet.AddressException.class) return "invalid address";
            if (next instanceof jakarta.mail.SendFailedException sent) {
                if (sent.getInvalidAddresses() != null && sent.getInvalidAddresses().length > 0 && recipientRefused == null) {
                    recipientRefused = "recipient refused";
                }
                // A 5xx reply to the message itself (MAIL FROM, DATA): SMTPSendFailedException's message is the reply.
                String reply = reply(sent.getMessage());
                if (reply != null) return reply;
            }
            if (recipientRefused != null && next instanceof jakarta.mail.internet.AddressException refused) {
                String reply = reply(refused.getMessage());
                if (reply != null) recipientRefused = reply;
            }
            if (next instanceof org.springframework.mail.MailSendException send) {
                send.getFailedMessages().values().stream().filter(java.util.Objects::nonNull).forEach(queue::add);
            }
            if (next instanceof jakarta.mail.MessagingException messaging && messaging.getNextException() != null) {
                queue.add(messaging.getNextException());
            }
            if (next.getCause() != null) queue.add(next.getCause());
        }
        return recipientRefused;
    }

    /** "550 5.1.1 User unknown" from a server reply that starts with a 5xx code, at most 200 characters; else null. */
    private static String reply(String message) {
        if (message == null) return null;
        String text = message.strip();
        if (!text.matches("(?s)5\\d\\d\\b.*")) return null;
        String line = text.lines().findFirst().orElse(text);
        return line.length() > 200 ? line.substring(0, 200) : line;
    }

    private Text notification(Item item) {
        String category = Lenient.text(item.payload().path("category"));
        String url = Lenient.text(item.payload().path("url"));
        if (!url.startsWith("/") || url.startsWith("//") || url.contains("\\") || URI.create(url).isAbsolute()) return null;
        return database.query("""
                SELECT u.locale FROM notifications n JOIN users u ON u.id = n.user_id
                JOIN orgs o ON o.id = n.org_id AND o.status = 'active'
                JOIN memberships m ON m.org_id = n.org_id AND m.user_id = n.user_id
                LEFT JOIN project_members p ON p.org_id = m.org_id AND p.user_id = m.user_id AND p.project_id = n.project_id
                WHERE n.id = ? AND n.org_id = ? AND u.deleted_at IS NULL AND u.email = ?
                  AND coalesce((u.notification_preferences->>?)::boolean, true)
                  AND (n.project_id IS NULL OR m.role IN ('owner','admin') OR p.user_id IS NOT NULL)
                """, (row, index) -> notificationText(item.payload(), url, row.getString(1)),
                item.entity(), item.org(), item.email(), category).stream().findFirst().orElse(null);
    }

    private Text deletedOrganisation(Item item) {
        return database.query("""
                SELECT o.name, u.locale FROM orgs o JOIN memberships m ON m.org_id = o.id
                JOIN users u ON u.id = m.user_id WHERE o.id = ? AND o.status = 'deleting' AND u.email = ? AND u.deleted_at IS NULL
                """, (row, index) -> {
                    var t = MailTexts.of(row.getString("locale"));
                    return new Text(t.text("orgDeleted.subject"), t.text("orgDeleted.body", "org", row.getString("name")));
                },
                item.org(), item.email()).stream().findFirst().orElse(null);
    }

    private Text notificationText(JsonNode data, String url, String locale) {
        String kind = Lenient.text(data.path("kind"));
        var t = MailTexts.of(locale);
        var template = modules.emailTemplates().get(kind);
        if (template != null) {
            var rendered = template.render().apply(locale, data.path("params"));
            return withLinks(rendered.subject(), rendered.body(), url, t);
        }
        var text = wording(kind, data.path("params"), t.language());
        return withLinks(text.subject(), text.body(), url, t);
    }

    /** A core notification's subject and body, before the links, in an email language (review C-49; G-009 for the BoQ and review emails). */
    static Text wording(String kind, JsonNode params, String language) {
        var t = MailTexts.of(language);
        String subject = t.text(switch (kind) {
            case "job.failed", "model_version.ready", "boq.confirmed", "boq.reopened", "revision.review_requested",
                 "revision.changes_requested", "revision.approved", "project_member.added", "limit.near", "limit.reached",
                 "plan.ending", "plan.ended" -> "subject." + kind;
            default -> "subject.default";
        });
        // Review C-49: the subject names what it is about and the project; the body says what happened to it.
        String about = about(params);
        String project = Lenient.text(params.path("project"), "");
        String fullSubject = subject + (about.isEmpty() ? "" : ": " + about) + (project.isEmpty() ? "" : " · " + project);
        String body = switch (kind) {
            case "job.failed" -> {
                if (about.isEmpty()) yield subject + ".";
                String reason = reason(Lenient.text(params.path("code"), ""), language);
                yield t.text("body.job.failed", "about", about) + (reason.isEmpty() ? "." : ": " + reason + ".");
            }
            case "model_version.ready" -> about.isEmpty() ? subject + "." : t.text("body.model_version.ready", "about", about);
            // Review D-16: which plan, when, and what the org drops to.
            case "plan.ending" -> {
                long days = Lenient.asLong(params.path("days"));
                yield t.text("body.plan.ending." + term(params) + (days == 1 ? ".one" : ".other"), "plan", Lenient.text(params.path("plan")),
                        "days", days, "date", Lenient.text(params.path("endsAt")).substring(0, 10), "fallback", Lenient.text(params.path("fallback")));
            }
            case "plan.ended" -> t.text("body.plan.ended." + term(params), "plan", Lenient.text(params.path("plan")),
                    "fallback", Lenient.text(params.path("fallback")));
            default -> reviewed(kind, Lenient.text(params.path("by"), ""), t, subject) + fullSubject.substring(subject.length()) + ".";
        };
        // G-009: a review request says how many questions are open (an older notice has no count and says nothing).
        JsonNode open = params.path("openQuestions");
        if (open.isNumber()) {
            long count = Lenient.asLong(open);
            body += "\n\n" + t.text(count == 0 ? "questions.none" : count == 1 ? "questions.one" : "questions.other", "count", count);
        }
        String message = Lenient.text(params.path("message"), "");
        if (!message.isBlank()) body += "\n\n" + t.text("notification.message", "message", message);
        // QA BUG-079: what the reviewer wrote when asking for changes (or approving), so the email says what to change.
        String comment = Lenient.text(params.path("comment"), "");
        if (!comment.isBlank()) body += "\n\n" + t.text("notification.comment", "comment", comment);
        return new Text(fullSubject, body);
    }

    /** A plan notice is about a trial or a plan (review D-16). */
    private static String term(JsonNode params) {
        return Lenient.text(params.path("kind")).equals("trial") ? "trial" : "plan";
    }

    /**
     * The first sentence of a body that is the subject unless the notice says who did it (QA BUG-079): a review
     * email names who asks and who decided, as the bell does; any other notice keeps its subject.
     * Serbian and Croatian keep to forms that don't depend on the person's gender.
     */
    private static String reviewed(String kind, String by, MailTexts t, String subject) {
        if (by.isBlank()) return subject;
        return switch (kind) {
            case "revision.review_requested", "revision.changes_requested", "revision.approved" -> t.text("by." + kind, "by", by);
            default -> subject;
        };
    }

    /** What a notification is about, in words: "Garage v2 (garage.ifc)", or the BoQ (review C-49). */
    static String about(JsonNode params) {
        String model = Lenient.text(params.path("model"), "");
        if (!model.isEmpty()) {
            String version = Lenient.text(params.path("version"), "");
            String file = Lenient.text(params.path("fileName"), "");
            return model + (version.isEmpty() ? "" : " v" + version) + (file.isEmpty() ? "" : " (" + file + ")");
        }
        String boq = Lenient.text(params.path("boq"), "");
        String revision = Lenient.text(params.path("revision"), "");
        return boq + (boq.isEmpty() || revision.isEmpty() ? "" : " " + revision);
    }

    /** A failed version's reason in a few words (the app's `models.status.short`), in an email language; "" for another code. */
    static String reason(String code, String language) {
        var t = MailTexts.of(language);
        return code.matches("[a-z_]+") && t.has("reason." + code) ? t.text("reason." + code) : "";
    }

    private Text withLinks(String subject, String body, String url, MailTexts t) {
        return new Text(subject + " | boqlet", body + "\n\n" + t.text("links.open", "url", app + url)
                + "\n\n" + t.text("links.preferences", "url", app + "/account"));
    }

    /**
     * A getting-started email (`Onboarding`), rendered when it sends: only while the emails are on, the org is active,
     * the person still owns it and hasn't opted out; from the sender's name, replies to the onboarding reply-to, with
     * the one-click unsubscribe link in the body and in `List-Unsubscribe` (RFC 8058).
     */
    private Text onboardingMail(Item item) {
        if (!onboarding.enabled() || !unsubscribes.available()) return null;
        int step = Lenient.asInt(item.payload().path("step"));
        String variant = Lenient.text(item.payload().path("variant"), "");
        UUID user;
        try {
            user = UUID.fromString(Lenient.text(item.payload().path("userId")));
        } catch (IllegalArgumentException malformed) {
            return null;
        }
        String replyTo = onboarding.replyTo();
        String sender = onboarding.senderName();
        return database.query("""
                SELECT u.name, u.locale, o.name AS org, o.slug
                FROM users u JOIN orgs o ON o.id = ? AND o.status = 'active'
                JOIN memberships m ON m.org_id = o.id AND m.user_id = u.id AND m.role = 'owner'
                WHERE u.id = ? AND u.deleted_at IS NULL AND lower(u.email) = lower(?)
                  AND coalesce((u.notification_preferences->>'onboarding')::boolean, true)
                """, (row, index) -> {
                    String token = unsubscribes.token(user, "onboarding");
                    var text = OnboardingMail.render(MailTexts.of(row.getString("locale")), step, variant, row.getString("name"),
                            row.getString("org"), app, row.getString("slug"), sender, app + "/unsubscribe/" + token);
                    return new Text(text.subject(), text.body(), replyTo, sender.isEmpty() ? null : sender, Map.of(
                            "List-Unsubscribe", "<" + app + "/api/v1/public/email-unsubscribe/" + token + ">",
                            "List-Unsubscribe-Post", "List-Unsubscribe=One-Click"));
                }, item.org(), user, item.email()).stream().findFirst().orElse(null);
    }

    private record Item(UUID id, UUID org, String kind, UUID entity, String email, JsonNode payload, int attempts) {}
    /** An email's words; `fromName` (the sender's display name) and `headers` only where an email needs them. */
    record Text(String subject, String body, String replyTo, String fromName, Map<String, String> headers) {
        Text(String subject, String body, String replyTo) { this(subject, body, replyTo, null, Map.of()); }
        Text(String subject, String body) { this(subject, body, null); }
    }
}
