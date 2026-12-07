package com.boqlet.api.mail;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.api.extension.CoreModules;
import com.boqlet.api.identity.LinkTokens;
import com.boqlet.api.org.Invitations;
import java.net.URI;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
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
    private final String app;
    private final String from;

    EmailDelivery(JdbcTemplate database, StoredJson json, ObjectProvider<JavaMailSender> sender, Invitations invitations, LinkTokens links,
                  CoreModules modules, TransactionTemplate transactions, @Value("${BOQLET_APP_URL:http://localhost:3000}") String app,
                  @Value("${BOQLET_SMTP_FROM:}") String from) {
        this.database = database;
        this.json = json;
        this.sender = sender;
        this.invitations = invitations;
        this.links = links;
        this.modules = modules;
        this.transactions = transactions;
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
                case "module" -> moduleMail(item);
                default -> null;
            };
            if (text == null) {
                database.update("UPDATE email_outbox SET canceled_at = now() WHERE id = ?", item.id());
                return true;
            }
            var message = new SimpleMailMessage();
            message.setFrom(from);
            message.setTo(item.email());
            message.setSubject(text.subject());
            message.setText(text.body());
            if (text.replyTo() != null) message.setReplyTo(text.replyTo());
            mail.send(message);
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
                    if (serbian(row.getString("locale"))) return new Text(inviter + " vas poziva u " + name + " na boqlet-u",
                            inviter + " vas poziva da se pridružite organizaciji " + name + " na boqlet-u, kao " + roleSr(role) + ".\n\n"
                            + "boqlet pravi predmer iz modela zgrade (IFC), sa količinama koje tim može da proveri.\n\n"
                            + "Prihvatite poziv: " + link + "\n\nPoziv važi do " + expiry + ".");
                    return new Text(inviter + " invited you to " + name + " on boqlet",
                            inviter + " invited you to join " + name + " on boqlet as " + roleEn(role) + ".\n\n"
                            + "boqlet turns building models (IFC) into bills of quantities your team can check.\n\n"
                            + "Accept the invitation: " + link + "\n\nThe invitation expires on " + expiry + ".");
                }, item.entity(), item.org(), nonce, item.email()).stream().findFirst().orElse(null);
    }

    private static String roleEn(String role) {
        return switch (role) {
            case "owner" -> "an owner";
            case "admin" -> "an admin";
            case "library_editor" -> "a library editor";
            default -> "a member";
        };
    }

    private static String roleSr(String role) {
        return switch (role) {
            case "owner" -> "vlasnik";
            case "admin" -> "administrator";
            case "library_editor" -> "urednik biblioteke";
            default -> "član";
        };
    }

    /**
     * A sign-up or reset link (P57), while it is still the address's current link: a newer request,
     * a used link or an expired one sends nothing. The token is derived again from the nonce.
     */
    private Text accountLink(Item item) {
        boolean sr = serbian(Lenient.text(item.payload().path("locale"), ""));
        return database.query("""
                SELECT purpose FROM native_setup_links WHERE email = ? AND nonce = ? AND expires_at > now()
                """, (row, index) -> {
                    boolean reset = row.getString(1).equals("reset");
                    String link = app + "/sign-up?token=" + links.token(item.entity()) + (reset ? "&reset=1" : "");
                    if (reset) return sr
                            ? new Text("Nova lozinka | boqlet", "Izaberite novu lozinku: " + link + "\n\nLink važi jedan sat. "
                                    + "Nova lozinka vas odjavljuje sa uređaja na kome ste prijavljeni.\n\n"
                                    + "Ako niste vi tražili promenu, zanemarite ovu poruku: lozinka ostaje ista.")
                            : new Text("Reset your password | boqlet", "Choose a new password: " + link + "\n\nThe link works for one hour. "
                                    + "Setting a new password signs your account out where it is signed in.\n\n"
                                    + "If you didn't ask for this, ignore this email: your password stays as it is.");
                    return sr
                            ? new Text("Napravite nalog | boqlet", "Postavite lozinku i napravite nalog na boqlet-u: " + link
                                    + "\n\nLink važi jedan sat. Ako niste tražili nalog, zanemarite ovu poruku.")
                            : new Text("Create your account | boqlet", "Set a password to create your boqlet account: " + link
                                    + "\n\nThe link works for one hour. If you didn't ask for an account, ignore this email.");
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
        if (serbian(Lenient.text(item.payload().path("locale"), ""))) return new Text("Već imate nalog | boqlet",
                "Neko je zatražio novi nalog na boqlet-u sa ovom adresom, a ona već ima nalog.\n\nPrijava: " + app + "/sign-in"
                + "\nZaboravljena lozinka: " + app + "/reset-password\n\nAko to niste bili vi, zanemarite ovu poruku.");
        return new Text("You already have an account | boqlet",
                "Someone asked to create a boqlet account with this address, and it already has one.\n\nSign in: " + app + "/sign-in"
                + "\nForgot your password? " + app + "/reset-password\n\nIf this wasn't you, ignore this email.");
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
                    boolean sr = serbian(row.getString("locale"));
                    String who = row.getString("person") == null ? (sr ? "Vlasnik" : "An owner")
                            : row.getString("person") + " (" + row.getString("email") + ")";
                    String message = row.getString("message");
                    String link = app + "/admin/orgs/" + item.org();
                    if (sr) return new Text("Zahtev za plan: " + row.getString("org") + " traži " + row.getString("plan") + " | boqlet",
                            who + " traži plan " + row.getString("plan") + " za organizaciju " + row.getString("org")
                            + " (sada: " + row.getString("current_plan") + ")."
                            + (message == null ? "" : "\n\nPoruka: " + message)
                            + "\n\nPostavite plan u administraciji: " + link);
                    return new Text("Plan request: " + row.getString("org") + " asks for " + row.getString("plan") + " | boqlet",
                            who + " asked for the " + row.getString("plan") + " plan for " + row.getString("org")
                            + " (now on " + row.getString("current_plan") + ")."
                            + (message == null ? "" : "\n\nMessage: " + message)
                            + "\n\nSet the plan in the admin console: " + link);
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
                    boolean sr = serbian(row.getString("locale"));
                    String who = row.getString("name") + " (" + row.getString("email") + ")";
                    String org = row.getString("org");
                    String page = row.getString("page");
                    String inbox = app + "/admin/support";
                    if (sr) return new Text("Podrška: " + row.getString("subject") + " | boqlet",
                            who + (org == null ? "" : ", organizacija " + org + " (plan " + row.getString("plan_id") + ")") + ", piše:\n\n"
                            + row.getString("body") + (page == null ? "" : "\n\nStranica: " + app + page)
                            + "\n\nOdgovorite na ovu poruku i odgovor stiže pošiljaocu. Sanduče podrške: " + inbox, row.getString("email"));
                    return new Text("Support: " + row.getString("subject") + " | boqlet",
                            who + (org == null ? "" : " of " + org + " (plan " + row.getString("plan_id") + ")") + " wrote:\n\n"
                            + row.getString("body") + (page == null ? "" : "\n\nPage: " + app + page)
                            + "\n\nReply to this email to answer them. The support inbox: " + inbox, row.getString("email"));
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
                """, (row, index) -> serbian(row.getString("locale"))
                    ? new Text("Organizacija se briše | boqlet", "Zatraženo je brisanje organizacije " + row.getString("name") + ".")
                    : new Text("Organisation being deleted | boqlet", "Deletion was requested for " + row.getString("name") + "."),
                item.org(), item.email()).stream().findFirst().orElse(null);
    }

    private Text notificationText(JsonNode data, String url, String locale) {
        String kind = Lenient.text(data.path("kind"));
        boolean sr = serbian(locale);
        var template = modules.emailTemplates().get(kind);
        if (template != null) {
            var rendered = template.render().apply(locale, data.path("params"));
            return withLinks(rendered.subject(), rendered.body(), url, sr);
        }
        var text = wording(kind, data.path("params"), sr);
        return withLinks(text.subject(), text.body(), url, sr);
    }

    /** A core notification's subject and body, before the links (review C-49; G-009 for the BoQ and review emails). */
    static Text wording(String kind, JsonNode params, boolean sr) {
        String subject = switch (kind) {
            case "job.failed" -> sr ? "Obrada nije uspela" : "Processing failed";
            case "model_version.ready" -> sr ? "Model je spreman" : "Your model is ready";
            case "boq.confirmed" -> sr ? "Predmer je potvrđen" : "A BoQ was confirmed";
            case "boq.reopened" -> sr ? "Predmer je ponovo otvoren" : "A BoQ was reopened";
            case "revision.review_requested" -> sr ? "Predmer čeka vaš pregled" : "A BoQ is ready for your review";
            case "revision.changes_requested" -> sr ? "Zatražene su izmene predmera" : "Changes were requested on a BoQ";
            case "revision.approved" -> sr ? "Predmer je odobren" : "A BoQ was approved";
            case "project_member.added" -> sr ? "Dodati ste na projekat" : "You were added to a project";
            case "limit.near" -> sr ? "Približavate se ograničenju plana" : "You're approaching a plan limit";
            case "limit.reached" -> sr ? "Dostignuto je ograničenje plana" : "A plan limit was reached";
            case "plan.ending" -> sr ? "Vaš plan uskoro ističe" : "Your plan ends soon";
            case "plan.ended" -> sr ? "Vaš plan je istekao" : "Your plan has ended";
            default -> sr ? "Imate novo obaveštenje" : "You have a new notification";
        };
        // Review C-49: the subject names what it is about and the project; the body says what happened to it.
        String about = about(params);
        String project = Lenient.text(params.path("project"), "");
        String fullSubject = subject + (about.isEmpty() ? "" : ": " + about) + (project.isEmpty() ? "" : " · " + project);
        String body = switch (kind) {
            case "job.failed" -> about.isEmpty() ? subject + "."
                    : (sr ? about + " nije obrađen" : about + " could not be processed")
                      + (reason(Lenient.text(params.path("code"), ""), sr).isEmpty() ? "." : ": " + reason(Lenient.text(params.path("code"), ""), sr) + ".");
            case "model_version.ready" -> about.isEmpty() ? subject + "." : (sr ? about + " je spreman za predmer." : about + " is ready for a BoQ.");
            // Review D-16: which plan, when, and what the org drops to.
            case "plan.ending" -> sr
                    ? (Lenient.text(params.path("kind")).equals("trial") ? "Probni period plana " : "Plan ") + Lenient.text(params.path("plan"))
                      + " ističe za " + Lenient.asLong(params.path("days")) + " d. (" + Lenient.text(params.path("endsAt")).substring(0, 10)
                      + ", UTC); zatim prelazite na " + Lenient.text(params.path("fallback")) + "."
                    : "Your " + Lenient.text(params.path("plan")) + (Lenient.text(params.path("kind")).equals("trial") ? " trial" : " plan")
                      + " ends in " + Lenient.asLong(params.path("days")) + (Lenient.asLong(params.path("days")) == 1 ? " day" : " days")
                      + " (" + Lenient.text(params.path("endsAt")).substring(0, 10) + ", UTC); then you are on "
                      + Lenient.text(params.path("fallback")) + ". To keep it, ask for the plan on the billing page.";
            case "plan.ended" -> sr
                    ? (Lenient.text(params.path("kind")).equals("trial") ? "Probni period plana " : "Plan ") + Lenient.text(params.path("plan"))
                      + " je istekao: sada koristite " + Lenient.text(params.path("fallback")) + ". Ništa nije obrisano."
                    : "Your " + Lenient.text(params.path("plan")) + (Lenient.text(params.path("kind")).equals("trial") ? " trial" : " plan")
                      + " has ended: you are now on " + Lenient.text(params.path("fallback")) + ". Nothing was deleted.";
            default -> reviewed(kind, Lenient.text(params.path("by"), ""), sr, subject) + fullSubject.substring(subject.length()) + ".";
        };
        // G-009: a review request says how many questions are open (an older notice has no count and says nothing).
        JsonNode open = params.path("openQuestions");
        if (open.isNumber()) {
            long count = Lenient.asLong(open);
            body += "\n\n" + (sr ? (count == 0 ? "Nema otvorenih pitanja." : "Otvorenih pitanja: " + count + ".")
                    : (count == 0 ? "No questions open." : count + (count == 1 ? " question open." : " questions open.")));
        }
        String message = Lenient.text(params.path("message"), "");
        if (!message.isBlank()) body += "\n\n" + (sr ? "Poruka: " : "Message: ") + message;
        // QA BUG-079: what the reviewer wrote when asking for changes (or approving), so the email says what to change.
        String comment = Lenient.text(params.path("comment"), "");
        if (!comment.isBlank()) body += "\n\n" + (sr ? "Komentar: " : "Comment: ") + comment;
        return new Text(fullSubject, body);
    }

    /**
     * The first sentence of a body that is the subject unless the notice says who did it (QA BUG-079): a review
     * email names who asks and who decided, as the bell does; any other notice keeps its subject.
     * Serbian keeps to forms that don't depend on the person's gender.
     */
    private static String reviewed(String kind, String by, boolean sr, String subject) {
        if (by.isBlank()) return subject;
        return sr ? switch (kind) {
            case "revision.review_requested" -> by + " traži vaš pregled predmera";
            case "revision.changes_requested" -> by + " traži izmene predmera";
            case "revision.approved" -> "Predmer je odobren (" + by + ")";
            default -> subject;
        } : switch (kind) {
            case "revision.review_requested" -> by + " asks you to review a BoQ";
            case "revision.changes_requested" -> by + " requested changes on a BoQ";
            case "revision.approved" -> by + " approved a BoQ";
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

    /** A failed version's reason in a few words (the app's `models.status.short`). */
    static String reason(String code, boolean sr) {
        return switch (code) {
            case "not_ifc" -> sr ? "nije IFC datoteka" : "not an IFC file";
            case "archive_entries" -> sr ? "arhiva nema tačno jedan IFC" : "archive without exactly one IFC";
            case "unsupported_schema" -> sr ? "IFC verzija nije podržana" : "IFC version not supported";
            case "corrupt_file" -> sr ? "datoteka je oštećena" : "file damaged";
            case "truncated_file" -> sr ? "datoteka je prekinuta" : "file cut short";
            case "no_project" -> sr ? "nije ceo model" : "not a whole model";
            case "too_complex" -> sr ? "prevelik za obradu" : "too large to process";
            case "too_large" -> sr ? "datoteka je prevelika" : "file too large";
            case "parse_timeout" -> sr ? "obrada je trajala predugo" : "took too long";
            default -> "";
        };
    }

    private Text withLinks(String subject, String body, String url, boolean sr) {
        return new Text(subject + " | boqlet", body + "\n\n" + (sr ? "Otvori u boqlet-u: " : "Open in boqlet: ")
                + app + url + "\n\n" + (sr ? "Podešavanja e-pošte: " : "Email preferences: ") + app + "/account");
    }

    private static boolean serbian(String locale) {
        return locale != null && Locale.forLanguageTag(locale).getLanguage().equals("sr");
    }

    private record Item(UUID id, UUID org, String kind, UUID entity, String email, JsonNode payload, int attempts) {}
    record Text(String subject, String body, String replyTo) {
        Text(String subject, String body) { this(subject, body, null); }
    }
}
