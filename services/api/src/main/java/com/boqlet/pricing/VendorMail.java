package com.boqlet.pricing;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.extension.CoreModule.EmailTemplate;
import com.boqlet.api.extension.CoreModule.EmailText;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;

/**
 * The module's emails (`notifications.kinds`, F13): to vendors through the core's outbox (`ModuleMail`), rendered when
 * due from the module's own tables (a revoked invitation or a request no longer open sends nothing; tokens are derived
 * again, never stored); to the firm's people as notifications in the module's category `offers`. English and Serbian,
 * as the core's emails.
 */
@Component
class VendorMail {
    static final String CATEGORY = "offers";
    static final String INVITED = "pricing.vendor_invited";
    static final String LINKED = "pricing.vendor_linked";
    static final String OFFER_REQUESTED = "pricing.offer_requested";
    static final String OFFER_UPDATED = "pricing.offer_updated";
    static final String OFFER_REMINDER = "pricing.offer_reminder";
    static final String OFFER_CLOSED = "pricing.offer_closed";
    static final String OFFER_SUBMITTED = "pricing.offer_submitted";
    static final String OFFER_DECLINED = "pricing.offer_declined";

    private final JdbcTemplate database;
    private final VendorTokens tokens;
    private final String app;
    private final boolean nativeAuth;

    VendorMail(JdbcTemplate database, VendorTokens tokens, @Value("${BOQLET_APP_URL:http://localhost:3000}") String app,
               @Value("${BOQLET_NATIVE_AUTH:false}") boolean nativeAuth) {
        this.database = database;
        this.tokens = tokens;
        this.app = app.replaceAll("/+$", "");
        this.nativeAuth = nativeAuth;
    }

    Map<String, EmailTemplate> templates() {
        var result = new LinkedHashMap<String, EmailTemplate>();
        result.put(INVITED, new EmailTemplate(CATEGORY, this::invited));
        result.put(LINKED, new EmailTemplate(CATEGORY, this::linked));
        result.put(OFFER_REQUESTED, new EmailTemplate(CATEGORY, (locale, params) -> request(locale, params, OFFER_REQUESTED)));
        result.put(OFFER_UPDATED, new EmailTemplate(CATEGORY, (locale, params) -> request(locale, params, OFFER_UPDATED)));
        result.put(OFFER_REMINDER, new EmailTemplate(CATEGORY, (locale, params) -> request(locale, params, OFFER_REMINDER)));
        result.put(OFFER_CLOSED, new EmailTemplate(CATEGORY, (locale, params) -> request(locale, params, OFFER_CLOSED)));
        result.put(OFFER_SUBMITTED, new EmailTemplate(CATEGORY, this::submitted));
        result.put(OFFER_DECLINED, new EmailTemplate(CATEGORY, this::declined));
        return Map.copyOf(result);
    }

    /**
     * An invitation, while it is still the link's open one. A person without an account goes to set a password (the
     * invitation proves the address, `CoreModule.accountInvitation`) and on to accept; one with an account to accept.
     */
    EmailText invited(String locale, JsonNode params) {
        UUID link = uuid(params, "linkId");
        UUID nonce = uuid(params, "nonce");
        if (link == null || nonce == null) return null;
        return database.query("""
                SELECT l.email, l.company_name, o.name AS org, u.name AS inviter, l.expires_at,
                       EXISTS (SELECT 1 FROM public.users a WHERE lower(a.email) = l.email AND a.deleted_at IS NULL) AS account
                FROM pricing.vendor_links l JOIN public.orgs o ON o.id = l.org_id AND o.status = 'active'
                LEFT JOIN public.users u ON u.id = l.invited_by
                WHERE l.id = ? AND l.invite_nonce = ? AND l.status = 'invited' AND l.expires_at > now()
                """, (row, n) -> {
                    String token = tokens.token(link, nonce);
                    String accept = "/vendor/invite/" + token;
                    String url = row.getBoolean("account") || !nativeAuth ? app + accept
                            : app + "/sign-up?token=" + token + "&returnTo=" + URLEncoder.encode(accept, StandardCharsets.UTF_8);
                    String org = row.getString("org");
                    String inviter = row.getString("inviter") == null ? org : row.getString("inviter");
                    String until = row.getObject("expires_at", OffsetDateTime.class).withOffsetSameInstant(ZoneOffset.UTC).toLocalDate().toString();
                    return serbian(locale)
                            ? new EmailText(inviter + " vas poziva kao dobavljača firme " + org,
                                    inviter + " iz firme " + org + " poziva " + row.getString("company_name") + " da daje ponude na boqlet-u: "
                                    + "firma vam šalje predmere ili njihove delove, a vi ih cenite iz svojih cenovnika.\n\n"
                                    + "Prihvatite poziv: " + url + "\n\nPoziv važi do " + until + " (UTC). Nalog dobavljača je besplatan.")
                            : new EmailText(inviter + " invites you as a vendor of " + org,
                                    inviter + " at " + org + " invites " + row.getString("company_name") + " to send offers on boqlet: "
                                    + "the firm sends you bills of quantities, or parts of them, and you price them from your own price lists.\n\n"
                                    + "Accept the invitation: " + url + "\n\nThe invitation works until " + until + " (UTC). A vendor account is free.");
                }, link, nonce).stream().findFirst().orElse(null);
    }

    /** An address that already had a vendor account was linked to a firm at once. */
    EmailText linked(String locale, JsonNode params) {
        UUID link = uuid(params, "linkId");
        if (link == null) return null;
        return database.query("""
                SELECT o.name FROM pricing.vendor_links l JOIN public.orgs o ON o.id = l.org_id WHERE l.id = ? AND l.status = 'active'
                """, (row, n) -> serbian(locale)
                        ? new EmailText(row.getString(1) + " vas je dodala u svoje dobavljače",
                                row.getString(1) + " vas je dodala u svoje dobavljače na boqlet-u. Izaberite koji cenovnik firma vidi: "
                                + app + "/vendor/firms")
                        : new EmailText(row.getString(1) + " added you to its vendors",
                                row.getString(1) + " added you to its vendors on boqlet. Choose which price list the firm sees: "
                                + app + "/vendor/firms"), link).stream().findFirst().orElse(null);
    }

    /** A request sent, an update, a reminder or a close: about one invitation, while it is still the vendor's. */
    EmailText request(String locale, JsonNode params, String kind) {
        UUID invitation = uuid(params, "invitationId");
        if (invitation == null) return null;
        boolean sr = serbian(locale);
        return database.query("""
                SELECT r.name, o.name AS org, r.deadline, r.status, r.current_update
                FROM pricing.offer_invitations i JOIN pricing.offer_requests r ON r.id = i.request_id
                JOIN pricing.vendor_links l ON l.id = i.vendor_link_id AND l.status = 'active'
                JOIN public.orgs o ON o.id = r.org_id
                WHERE i.id = ? AND i.revoked_at IS NULL
                """, (row, n) -> {
                    String name = row.getString(1);
                    String org = row.getString(2);
                    var deadline = row.getObject(3, OffsetDateTime.class);
                    String open = row.getString(4);
                    if (!OFFER_CLOSED.equals(kind) && !"open".equals(open)) return null;
                    String url = app + "/vendor/requests/" + invitation;
                    String due = deadline == null ? "" : (sr ? "\nRok: " : "\nDeadline: ")
                            + deadline.withOffsetSameInstant(ZoneOffset.UTC).toString().replace('T', ' ').replace("Z", " UTC");
                    return switch (kind) {
                        case OFFER_UPDATED -> sr
                                ? new EmailText(org + " je poslala izmenu: " + name, org + " je izmenila zahtev „" + name + "”: "
                                        + Lenient.asInt(params.path("added")) + " dodato, " + Lenient.asInt(params.path("changed")) + " izmenjeno, "
                                        + Lenient.asInt(params.path("removed")) + " uklonjeno. Cene su prenete gde je stavka ista; pošaljite ponudu ponovo.\n"
                                        + note(params) + "\n" + url + due)
                                : new EmailText(org + " sent an update: " + name, org + " updated \"" + name + "\": "
                                        + Lenient.asInt(params.path("added")) + " added, " + Lenient.asInt(params.path("changed")) + " changed, "
                                        + Lenient.asInt(params.path("removed")) + " removed. Your rates are carried over where the line is the same; "
                                        + "submit your offer again.\n" + note(params) + "\n" + url + due);
                        case OFFER_REMINDER -> sr
                                ? new EmailText("Podsetnik: " + name, org + " čeka vašu ponudu za „" + name + "”.\n\n" + url + due)
                                : new EmailText("Reminder: " + name, org + " is waiting for your offer on \"" + name + "\".\n\n" + url + due);
                        case OFFER_CLOSED -> sr
                                ? new EmailText("Zahtev je zatvoren: " + name, org + " je zatvorila zahtev „" + name + "”; ponude se više ne menjaju.\n\n" + url)
                                : new EmailText("Request closed: " + name, org + " closed \"" + name + "\"; offers can no longer change.\n\n" + url);
                        default -> sr
                                ? new EmailText(org + " traži ponudu: " + name, org + " vam šalje zahtev za ponudu „" + name
                                        + "”. Otvorite ga, cenite stavke iz svog cenovnika ili ih upišite, i pošaljite ponudu.\n\n" + url + due)
                                : new EmailText(org + " asks for an offer: " + name, org + " sent you an offer request, \"" + name
                                        + "\". Open it, price the lines from your price list or type the rates, and submit your offer.\n\n" + url + due);
                    };
                }, invitation).stream().filter(java.util.Objects::nonNull).findFirst().orElse(null);
    }

    /** To the firm (a notification; the core adds the link): a vendor submitted. */
    EmailText submitted(String locale, JsonNode params) {
        String vendor = Lenient.text(params.path("vendor"));
        String request = Lenient.text(params.path("request"));
        String total = Lenient.text(params.path("total"), "");
        String currency = Lenient.text(params.path("currency"), "");
        return serbian(locale)
                ? new EmailText("Nova ponuda: " + vendor + " · " + request,
                        vendor + " je poslao ponudu za „" + request + "”" + (total.isEmpty() ? "." : ", ukupno " + total + " " + currency + "."))
                : new EmailText("New offer: " + vendor + " · " + request,
                        vendor + " submitted an offer on \"" + request + "\"" + (total.isEmpty() ? "." : ", total " + total + " " + currency + "."));
    }

    EmailText declined(String locale, JsonNode params) {
        String vendor = Lenient.text(params.path("vendor"));
        String request = Lenient.text(params.path("request"));
        String reason = Lenient.text(params.path("reason"), "");
        return serbian(locale)
                ? new EmailText(vendor + " ne daje ponudu · " + request,
                        vendor + " je odbio zahtev „" + request + "”" + (reason.isEmpty() ? "." : ": " + reason))
                : new EmailText(vendor + " declined · " + request,
                        vendor + " declined \"" + request + "\"" + (reason.isEmpty() ? "." : ": " + reason));
    }

    private static String note(JsonNode params) {
        String note = Lenient.text(params.path("note"), "");
        return note.isEmpty() ? "" : "\n" + note + "\n";
    }

    private static UUID uuid(JsonNode params, String field) {
        try {
            return params == null || !params.hasNonNull(field) ? null : UUID.fromString(Lenient.text(params.path(field)));
        } catch (IllegalArgumentException wrong) {
            return null;
        }
    }

    static boolean serbian(String locale) {
        return locale != null && !locale.isBlank() && Locale.forLanguageTag(locale).getLanguage().equals("sr");
    }
}
