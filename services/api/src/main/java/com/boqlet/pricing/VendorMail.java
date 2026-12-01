package com.boqlet.pricing;

import com.boqlet.api.extension.CoreModule.EmailTemplate;
import com.boqlet.api.extension.CoreModule.EmailText;
import com.fasterxml.jackson.databind.JsonNode;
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

/**
 * The module's emails (`notifications.kinds`, F13): to vendors through the core's outbox (`ModuleMail`), rendered when
 * due from the module's own tables (a revoked invitation or a request no longer open sends nothing; tokens are derived
 * again, never stored); to the firm's people (offer requests come with D-63). English and Serbian,
 * as the core's emails.
 */
@Component
class VendorMail {
    static final String CATEGORY = "offers";
    static final String INVITED = "pricing.vendor_invited";
    static final String LINKED = "pricing.vendor_linked";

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

    private static UUID uuid(JsonNode params, String field) {
        try {
            return params == null || !params.hasNonNull(field) ? null : UUID.fromString(params.path(field).asText());
        } catch (IllegalArgumentException wrong) {
            return null;
        }
    }

    static boolean serbian(String locale) {
        return locale != null && !locale.isBlank() && Locale.forLanguageTag(locale).getLanguage().equals("sr");
    }
}
