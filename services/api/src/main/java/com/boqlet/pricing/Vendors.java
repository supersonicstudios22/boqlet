package com.boqlet.pricing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.db.Ids;
import com.boqlet.api.extension.ModuleMail;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RateLimits;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.identity.IdentityService;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.model.OrgRole;
import com.boqlet.pricing.PricingApi.AdminVendor;
import com.boqlet.pricing.PricingApi.InvitationPreview;
import com.boqlet.pricing.PricingApi.Pricebook;
import com.boqlet.pricing.PricingApi.PricingMe;
import com.boqlet.pricing.PricingApi.UserRef;
import com.boqlet.pricing.PricingApi.VendorFirm;
import com.boqlet.pricing.PricingApi.VendorInvite;
import com.boqlet.pricing.PricingApi.VendorLink;
import com.boqlet.pricing.PricingApi.VendorLinkPatch;
import com.boqlet.pricing.PricingApi.VendorProfile;
import com.boqlet.pricing.PricingApi.VendorStats;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * F17: vendors. A firm's directory of vendor links (invite, edit, remove, resend), the invitation a vendor accepts
 * (signed in with the core's native auth; a new person creates the account from the invitation, which proves the
 * address: `CoreModule.accountInvitation`), and the vendor's own side: profile, linked firms, the one price list each
 * firm sees, leaving. A vendor is never an org member (P28): every vendor read is keyed on the vendor's own user id,
 * and a firm sees of a vendor only its link and the list the vendor shares with it (BR-46, BR-55).
 */
@Service
class Vendors {
    static final Duration INVITATION_DAYS = Duration.ofDays(30);
    static final int INVITATIONS_PER_HOUR = 20;
    private static final Pattern EMAIL = Pattern.compile("[^@\\s]+@[^@\\s]+\\.[^@\\s]+");
    private final JdbcTemplate database;
    private final PricingAccess access;
    private final IdentityService identities;
    private final Pricebooks pricebooks;
    private final AuditWriter audit;
    private final ModuleMail mail;
    private final VendorTokens tokens;
    private final RateLimits rates;
    private final com.boqlet.api.identity.Mfa mfa;
    private final String app;

    Vendors(JdbcTemplate database, PricingAccess access, IdentityService identities, Pricebooks pricebooks,
            AuditWriter audit, ModuleMail mail, VendorTokens tokens, RateLimits rates, com.boqlet.api.identity.Mfa mfa,
            @Value("${BOQLET_APP_URL:http://localhost:3000}") String app) {
        this.mfa = mfa;
        this.database = database;
        this.access = access;
        this.identities = identities;
        this.pricebooks = pricebooks;
        this.audit = audit;
        this.mail = mail;
        this.tokens = tokens;
        this.rates = rates;
        this.app = app.replaceAll("/+$", "");
    }

    /** A stored link. */
    record Link(UUID id, UUID org, String email, String company, String contact, List<String> trades, String status,
                UUID vendor, UUID shared, OffsetDateTime expires, OffsetDateTime invitedAt, OffsetDateTime acceptedAt,
                UUID invitedBy, OffsetDateTime sharedSince, OffsetDateTime lastActivity) {
        boolean expired() {
            return "invited".equals(status) && expires != null && expires.isBefore(OffsetDateTime.now(java.time.ZoneOffset.UTC));
        }
    }

    // ───────────────────────────── the firm's directory ─────────────────────────────

    public List<VendorLink> list(UUID org, UUID actor, String trade, String status, String q) {
        access.member(org, actor);
        var sql = new StringBuilder("SELECT * FROM pricing.vendor_links WHERE org_id = ?");
        var params = new ArrayList<Object>(List.of(org));
        if (status == null || status.isBlank()) sql.append(" AND status <> 'removed'");
        else {
            if (!List.of("invited", "active", "removed").contains(status)) {
                throw PricingAccess.invalid("invalid_parameter", "Unknown status.", Map.of("parameter", "status"));
            }
            sql.append(" AND status = ?");
            params.add(status);
        }
        if (trade != null && !trade.isBlank()) {
            sql.append(" AND EXISTS (SELECT 1 FROM unnest(trades) t WHERE lower(t) = ?)");
            params.add(trade.strip().toLowerCase(Locale.ROOT));
        }
        if (q != null && !q.isBlank()) {
            String lower = q.strip().toLowerCase(Locale.ROOT);
            sql.append(" AND (strpos(lower(company_name), ?) > 0 OR strpos(email, ?) > 0 OR strpos(lower(contact_name), ?) > 0)");
            params.addAll(List.of(lower, lower, lower));
        }
        sql.append(" ORDER BY lower(company_name), id");
        return database.query(sql.toString(), Vendors::link, params.toArray()).stream().map(this::view).toList();
    }

    public VendorLink get(UUID id, UUID actor) {
        var link = link(id);
        access.member(link.org(), actor);
        return view(link);
    }

    /**
     * Invite a vendor (F17 §1): an address that already has a vendor account is linked at once (and told); any other
     * gets an invitation for 30 days. One live link per address and org (`409 vendor_exists`).
     */
    @Transactional
    public VendorLink invite(UUID org, UUID actor, VendorInvite input) {
        access.vendorEditor(org, actor);
        rates.take("pricing-vendor-invitations:" + org, INVITATIONS_PER_HOUR, Duration.ofHours(1));
        return create(org, actor, input);
    }

    /** The invitation itself, for `invite` and for vendors invited inline with an offer request (F11 §1). */
    VendorLink create(UUID org, UUID actor, VendorInvite input) {
        if (input == null) throw PricingAccess.invalid("invalid_body", "Give the vendor's email and company.", Map.of());
        String email = email(input.email());
        String company = required(input.companyName(), 200, "companyName");
        String contact = optional(input.contactName(), 200, "contactName");
        var trades = trades(input.trades());
        if (Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM pricing.vendor_links WHERE org_id = ? AND email = ? AND status <> 'removed')",
                Boolean.class, org, email))) {
            throw new ApiException(HttpStatus.CONFLICT, "vendor_exists", "This address is already in your vendors.", Map.of("email", email));
        }
        UUID existing = database.query("""
                SELECT u.id FROM public.users u JOIN pricing.vendor_profiles v ON v.user_id = u.id
                WHERE lower(u.email) = ? AND u.deleted_at IS NULL LIMIT 1
                """, (row, n) -> row.getObject(1, UUID.class), email).stream().findFirst().orElse(null);
        UUID id = Ids.newId();
        if (existing != null && !Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM pricing.vendor_links WHERE org_id = ? AND vendor_user_id = ? AND status <> 'removed')",
                Boolean.class, org, existing))) {
            database.update("""
                    INSERT INTO pricing.vendor_links (id, org_id, email, company_name, contact_name, trades, status, vendor_user_id,
                        invited_by, accepted_at)
                    VALUES (?, ?, ?, ?, ?, string_to_array(?, chr(31)), 'active', ?, ?, now())
                    """, id, org, email, company, contact, joined(trades), existing, actor);
            mail.send(org, VendorMail.LINKED, email, Map.of("linkId", id.toString()));
            record(org, actor, "pricing.vendor_invited", id, Map.of("email", email, "linked", true));
            return view(link(id));
        }
        UUID nonce = UUID.randomUUID();
        database.update("""
                INSERT INTO pricing.vendor_links (id, org_id, email, company_name, contact_name, trades, status, token_hash, invite_nonce,
                    expires_at, invited_by)
                VALUES (?, ?, ?, ?, ?, string_to_array(?, chr(31)), 'invited', ?, ?, now() + interval '30 days', ?)
                """, id, org, email, company, contact, joined(trades), VendorTokens.hash(tokens.token(id, nonce)), nonce, actor);
        mail.send(org, VendorMail.INVITED, email, Map.of("linkId", id.toString(), "nonce", nonce.toString()));
        record(org, actor, "pricing.vendor_invited", id, Map.of("email", email, "linked", false));
        return view(link(id));
    }

    @Transactional
    public VendorLink update(UUID id, UUID actor, VendorLinkPatch patch) {
        var link = link(id);
        access.vendorEditor(link.org(), actor);
        if (patch.companyName() != null) {
            database.update("UPDATE pricing.vendor_links SET company_name = ?, updated_at = now() WHERE id = ?",
                    required(patch.companyName(), 200, "companyName"), id);
        }
        if (patch.contactName() != null) {
            database.update("UPDATE pricing.vendor_links SET contact_name = ?, updated_at = now() WHERE id = ?",
                    optional(patch.contactName(), 200, "contactName"), id);
        }
        if (patch.trades() != null) {
            database.update("UPDATE pricing.vendor_links SET trades = string_to_array(?, chr(31)), updated_at = now() WHERE id = ?",
                    joined(trades(patch.trades())), id);
        }
        record(link.org(), actor, "pricing.vendor_changed", id, Map.of());
        return view(link(id));
    }

    /** Remove the link (owner, admin): past requests and offers stay; the vendor's shared list is no longer visible. */
    @Transactional
    public void remove(UUID id, UUID actor) {
        var link = link(id);
        var member = access.member(link.org(), actor);
        OrgAccess.checkActive(member.org());
        OrgAccess.checkRole(member.role(), OrgRole.OWNER, OrgRole.ADMIN);
        if ("removed".equals(link.status())) return;
        database.update("""
                UPDATE pricing.vendor_links SET status = 'removed', removed_at = now(), removed_by = 'org', token_hash = NULL,
                    invite_nonce = NULL, updated_at = now() WHERE id = ?
                """, id);
        record(link.org(), actor, "pricing.vendor_removed", id, Map.of());
    }

    /** A new invitation email (the old link stops working); only while the vendor hasn't joined. */
    @Transactional
    public VendorLink resend(UUID id, UUID actor) {
        var link = link(id);
        access.vendorEditor(link.org(), actor);
        if (!"invited".equals(link.status())) {
            throw new ApiException(HttpStatus.CONFLICT, "invalid_status", "Only a pending invitation can be sent again.", Map.of("status", link.status()));
        }
        rates.take("pricing-vendor-invitations:" + link.org(), INVITATIONS_PER_HOUR, Duration.ofHours(1));
        UUID nonce = UUID.randomUUID();
        database.update("""
                UPDATE pricing.vendor_links SET token_hash = ?, invite_nonce = ?, expires_at = now() + interval '30 days', updated_at = now()
                WHERE id = ?
                """, VendorTokens.hash(tokens.token(id, nonce)), nonce, id);
        mail.send(link.org(), VendorMail.INVITED, link.email(), Map.of("linkId", id.toString(), "nonce", nonce.toString()));
        record(link.org(), actor, "pricing.vendor_invitation_resent", id, Map.of());
        return view(link(id));
    }

    // ───────────────────────────── the invitation ─────────────────────────────

    /** What the invitation is, for the signed-in holder of its link (F17 §2). */
    public InvitationPreview preview(String token) {
        var link = byToken(token);
        String org = database.queryForObject("SELECT name FROM public.orgs WHERE id = ?", String.class, link.org());
        return new InvitationPreview(org, link.email(), link.company(), link.status(), link.expired() ? Boolean.TRUE : null);
    }

    /**
     * Accept (F17 §2): the signed-in account's email must be the invited one (`409 email_mismatch`, as the core's
     * invitations); the link becomes active and the account gets its vendor profile (company from the invitation when it
     * has none). The token stops working.
     */
    @Transactional
    public VendorLink accept(String token, UUID actor) {
        var link = byToken(token);
        database.queryForObject("SELECT id FROM pricing.vendor_links WHERE id = ? FOR UPDATE", UUID.class, link.id());
        link = link(link.id());
        if (!"invited".equals(link.status()) || link.expired()) {
            throw new ApiException(HttpStatus.CONFLICT, "invitation_unavailable", "This invitation is no longer open; ask the firm for a new one.",
                    Map.of("status", link.expired() ? "expired" : link.status()));
        }
        if (!access.on(link.org())) throw PricingAccess.notFound();
        var user = identities.user(actor);
        if (user.getEmail() == null || !user.getEmail().equalsIgnoreCase(link.email())) {
            throw new ApiException(HttpStatus.CONFLICT, "email_mismatch", "The invitation was sent to another email address.",
                    Map.of("invitedEmail", link.email()));
        }
        if (Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM pricing.vendor_links WHERE org_id = ? AND vendor_user_id = ? AND status = 'active')",
                Boolean.class, link.org(), actor))) {
            throw new ApiException(HttpStatus.CONFLICT, "vendor_exists", "You are already linked to this organisation.", Map.of());
        }
        database.update("""
                INSERT INTO pricing.vendor_profiles (user_id, company, trades) VALUES (?, ?, string_to_array(?, chr(31)))
                ON CONFLICT (user_id) DO NOTHING
                """, actor, link.company(), joined(link.trades()));
        database.update("""
                UPDATE pricing.vendor_links SET status = 'active', vendor_user_id = ?, accepted_at = now(), token_hash = NULL,
                    invite_nonce = NULL, last_activity_at = now(), updated_at = now() WHERE id = ?
                """, actor, link.id());
        audit.recordModule(new RequestContext(actor, null, link.org(), null), AuditWriter.ActorKind.USER, null, "pricing.vendor_joined",
                "vendor_link", link.id(), JsonNodeFactory.instance.objectNode());
        return view(link(link.id()));
    }

    /** `CoreModule.accountInvitation`: the address of an open invitation by its token's hash, for the core's set-password. */
    String accountInvitation(String tokenHash) {
        record Invited(String email, UUID org) {}
        // Whether the firm's module is on is read after the row, not inside the row mapper (QA BUG-004).
        return database.query("""
                SELECT l.email, l.org_id FROM pricing.vendor_links l JOIN public.orgs o ON o.id = l.org_id AND o.status = 'active'
                WHERE l.token_hash = ? AND l.status = 'invited' AND l.expires_at > now()
                FOR SHARE OF l
                """, (row, n) -> new Invited(row.getString(1), row.getObject(2, UUID.class)), tokenHash)
                .stream().filter(invited -> access.on(invited.org())).map(Invited::email).findFirst().orElse(null);
    }

    private Link byToken(String token) {
        if (!VendorTokens.wellFormed(token)) throw missing();
        return database.query("SELECT * FROM pricing.vendor_links WHERE token_hash = ?", Vendors::link, VendorTokens.hash(token))
                .stream().findFirst().orElseThrow(Vendors::missing);
    }

    // ───────────────────────────── the vendor's side ─────────────────────────────

    public VendorProfile profile(UUID actor) {
        access.vendor(actor);
        return database.query("SELECT company, trades, phone FROM pricing.vendor_profiles WHERE user_id = ?",
                (row, n) -> new VendorProfile(row.getString(1), strings(row, 2), row.getString(3)), actor).getFirst();
    }

    @Transactional
    public VendorProfile updateProfile(UUID actor, VendorProfile input) {
        access.vendor(actor);
        if (input.company() != null) {
            database.update("UPDATE pricing.vendor_profiles SET company = ?, updated_at = now() WHERE user_id = ?",
                    required(input.company(), 200, "company"), actor);
        }
        if (input.trades() != null) {
            database.update("UPDATE pricing.vendor_profiles SET trades = string_to_array(?, chr(31)), updated_at = now() WHERE user_id = ?",
                    joined(trades(input.trades())), actor);
        }
        if (input.phone() != null) {
            database.update("UPDATE pricing.vendor_profiles SET phone = ?, updated_at = now() WHERE user_id = ?",
                    optional(input.phone(), 64, "phone"), actor);
        }
        return profile(actor);
    }

    /** The vendor's firms: active links (a firm with the module off shows as paused, F17 §3). */
    public List<VendorFirm> firms(UUID actor) {
        access.vendor(actor);
        record Firm(Link link, String name, int received) {}
        // Whether each firm's module is on is read after the rows, not inside the row mapper (QA BUG-004).
        return database.query("""
                SELECT l.*, o.name AS org_name,
                       (SELECT count(*) FROM pricing.offer_invitations i WHERE i.vendor_link_id = l.id AND i.revoked_at IS NULL) AS received
                FROM pricing.vendor_links l JOIN public.orgs o ON o.id = l.org_id
                WHERE l.vendor_user_id = ? AND l.status = 'active' ORDER BY lower(o.name), l.id
                """, (row, n) -> new Firm(link(row, n), row.getString("org_name"), row.getInt("received")), actor)
                .stream().map(firm -> new VendorFirm(firm.link().id(), firm.name(), access.on(firm.link().org()) ? "active" : "paused",
                        firm.link().shared(), firm.link().acceptedAt(), firm.received())).toList();
    }

    /** Which of the vendor's pricebooks this firm sees, or none (F17 §2); one per firm. */
    @Transactional
    public VendorFirm share(UUID linkId, UUID actor, UUID pricebook) {
        var link = ownLink(linkId, actor);
        if (pricebook != null) {
            var book = pricebooks.book(pricebook);
            if (!actor.equals(book.vendor())) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The pricebook was not found.", Map.of());
        }
        database.update("""
                UPDATE pricing.vendor_links SET shared_pricebook_id = ?, shared_since = CASE WHEN ? IS NULL THEN NULL ELSE now() END,
                    last_activity_at = now(), updated_at = now() WHERE id = ?
                """, pricebook, pricebook, linkId);
        audit.recordModule(new RequestContext(actor, null, link.org(), null), AuditWriter.ActorKind.USER, null, "pricing.vendor_shared",
                "vendor_link", linkId, JsonNodeFactory.instance.objectNode().put("shared", pricebook != null));
        return firms(actor).stream().filter(f -> f.vendorLinkId().equals(linkId)).findFirst().orElseThrow(Vendors::missing);
    }

    /** "Leave": the vendor ends the link; the firm keeps its past requests and offers. */
    @Transactional
    public void leave(UUID linkId, UUID actor) {
        var link = ownLink(linkId, actor);
        database.update("""
                UPDATE pricing.vendor_links SET status = 'removed', removed_at = now(), removed_by = 'vendor', updated_at = now() WHERE id = ?
                """, linkId);
        audit.recordModule(new RequestContext(actor, null, link.org(), null), AuditWriter.ActorKind.USER, null, "pricing.vendor_left",
                "vendor_link", linkId, JsonNodeFactory.instance.objectNode());
    }

    /** `GET /pricing/me`: whether the person is a vendor, with their firms and open requests. */
    public PricingMe me(UUID actor) {
        if (!access.isVendor(actor)) return new PricingMe(false, 0, 0);
        int firms = database.queryForObject(
                "SELECT count(*) FROM pricing.vendor_links WHERE vendor_user_id = ? AND status = 'active'", Integer.class, actor);
        int open = database.queryForObject("""
                SELECT count(*) FROM pricing.offer_invitations i JOIN pricing.vendor_links l ON l.id = i.vendor_link_id
                JOIN pricing.offer_requests r ON r.id = i.request_id
                WHERE l.vendor_user_id = ? AND i.revoked_at IS NULL AND r.status = 'open' AND i.status IN ('invited', 'viewed')
                """, Integer.class, actor);
        return new PricingMe(true, firms, open);
    }

    /** A link of the vendor's own, active. Anyone else's: 404 (a vendor never learns of another vendor's link). */
    Link ownLink(UUID linkId, UUID actor) {
        access.vendor(actor);
        var link = database.query("SELECT * FROM pricing.vendor_links WHERE id = ? AND vendor_user_id = ? AND status = 'active'",
                Vendors::link, linkId, actor).stream().findFirst().orElseThrow(Vendors::missing);
        return link;
    }

    // ───────────────────────────── the admin console (F19, BR-57: metadata only) ─────────────────────────────

    public List<AdminVendor> adminList(UUID actor, String cursor, Integer limit) {
        if (!identities.platformAdmin(actor)) throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "The resource was not found.", Map.of());
        // As the core's console (PlatformAdminGate, review D-47): a second factor on the admin's account.
        if (mfa.adminRequired() && !mfa.enabled(actor)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "mfa_enrollment_required", "Turn on two-step sign-in on your account to use the admin console.", Map.of());
        }
        int size = limit == null ? 100 : Math.max(1, Math.min(limit, 500));
        int offset;
        try {
            offset = cursor == null || cursor.isBlank() ? 0 : Math.max(0, Integer.parseInt(cursor));
        } catch (NumberFormatException wrong) {
            throw PricingAccess.invalid("invalid_parameter", "The cursor is not one this list gave.", Map.of("parameter", "cursor"));
        }
        return database.query("""
                SELECT v.user_id, u.name, u.email, v.company,
                       (SELECT count(*) FROM pricing.vendor_links l WHERE l.vendor_user_id = v.user_id AND l.status = 'active') AS orgs,
                       (SELECT count(*) FROM pricing.pricebooks p WHERE p.vendor_user_id = v.user_id) AS books,
                       (SELECT count(*) FROM pricing.offer_invitations i JOIN pricing.vendor_links l ON l.id = i.vendor_link_id
                        WHERE l.vendor_user_id = v.user_id) AS received,
                       (SELECT count(*) FROM pricing.offers f JOIN pricing.offer_invitations i ON i.id = f.invitation_id
                        JOIN pricing.vendor_links l ON l.id = i.vendor_link_id
                        WHERE l.vendor_user_id = v.user_id AND f.submitted_at IS NOT NULL) AS submitted,
                       (SELECT max(l.last_activity_at) FROM pricing.vendor_links l WHERE l.vendor_user_id = v.user_id) AS active_at
                FROM pricing.vendor_profiles v JOIN public.users u ON u.id = v.user_id
                WHERE u.deleted_at IS NULL ORDER BY v.created_at, v.user_id LIMIT ? OFFSET ?
                """, (row, n) -> new AdminVendor(row.getObject(1, UUID.class), row.getString(2), row.getString(3), row.getString(4),
                        row.getInt(5), row.getInt(6), row.getInt(7), row.getInt(8), row.getObject(9, OffsetDateTime.class)), size, offset);
    }

    // ───────────────────────────── helpers ─────────────────────────────

    Link link(UUID id) {
        return database.query("SELECT * FROM pricing.vendor_links WHERE id = ?", Vendors::link, id).stream().findFirst()
                .orElseThrow(Vendors::missing);
    }

    /** The link as the firm sees it: the vendor's shared list only while the link is active (BR-46). */
    VendorLink view(Link link) {
        Pricebook shared = null;
        if ("active".equals(link.status()) && link.shared() != null) shared = pricebooks.view(link.shared(), link.company(), true);
        var stats = database.queryForObject("""
                SELECT (SELECT count(*) FROM pricing.offer_invitations i WHERE i.vendor_link_id = ?) AS sent,
                       (SELECT count(*) FROM pricing.offers f JOIN pricing.offer_invitations i ON i.id = f.invitation_id
                        WHERE i.vendor_link_id = ? AND f.submitted_at IS NOT NULL) AS received
                """, (row, n) -> new VendorStats(row.getInt(1), row.getInt(2), link.lastActivity()), link.id(), link.id());
        UserRef vendor = link.vendor() == null ? null : userRef(link.vendor());
        UserRef inviter = link.invitedBy() == null ? null : userRef(link.invitedBy());
        return new VendorLink(link.id(), link.email(), link.company(), link.contact(), link.trades(), link.status(),
                link.expired() ? Boolean.TRUE : null, vendor, shared, inviter, link.invitedAt(), link.acceptedAt(), stats);
    }

    private UserRef userRef(UUID user) {
        return database.query("SELECT id, name, email FROM public.users WHERE id = ?",
                (row, n) -> new UserRef(row.getObject(1, UUID.class), row.getString(2), row.getString(3)), user)
                .stream().findFirst().orElse(null);
    }

    static Link link(ResultSet row, int index) throws SQLException {
        return new Link(row.getObject("id", UUID.class), row.getObject("org_id", UUID.class), row.getString("email"),
                row.getString("company_name"), row.getString("contact_name"), strings(row, "trades"), row.getString("status"),
                row.getObject("vendor_user_id", UUID.class), row.getObject("shared_pricebook_id", UUID.class),
                row.getObject("expires_at", OffsetDateTime.class), row.getObject("invited_at", OffsetDateTime.class),
                row.getObject("accepted_at", OffsetDateTime.class), row.getObject("invited_by", UUID.class),
                row.getObject("shared_since", OffsetDateTime.class), row.getObject("last_activity_at", OffsetDateTime.class));
    }

    private static List<String> strings(ResultSet row, String column) throws SQLException {
        var array = row.getArray(column);
        return array == null ? List.of() : List.of((String[]) array.getArray());
    }

    private static List<String> strings(ResultSet row, int column) throws SQLException {
        var array = row.getArray(column);
        return array == null ? List.of() : List.of((String[]) array.getArray());
    }

    private void record(UUID org, UUID actor, String action, UUID link, Map<String, Object> data) {
        var node = JsonNodeFactory.instance.objectNode();
        data.forEach((key, value) -> node.put(key, String.valueOf(value)));
        audit.recordModule(new RequestContext(actor, null, org, null), AuditWriter.ActorKind.USER, null, action, "vendor_link", link, node);
    }

    static String email(String raw) {
        String email = raw == null ? "" : raw.strip().toLowerCase(Locale.ROOT);
        if (email.length() > 254 || !EMAIL.matcher(email).matches()) {
            throw PricingAccess.invalid("invalid_body", "Enter a valid email.", Map.of("field", "email"));
        }
        return email;
    }

    static String required(String value, int max, String field) {
        String plain = value == null ? "" : value.strip();
        if (plain.isEmpty() || plain.length() > max) {
            throw PricingAccess.invalid("invalid_body", "Fill in " + field + " (" + max + " characters at most).", Map.of("field", field));
        }
        return plain;
    }

    static String optional(String value, int max, String field) {
        String plain = value == null ? "" : value.strip();
        if (plain.length() > max) throw PricingAccess.invalid("invalid_body", "The text is too long.", Map.of("field", field));
        return plain;
    }

    /** Trades as tags: trimmed, no control characters, no duplicates (case aside), at most 30 of 100 characters. */
    static List<String> trades(List<String> raw) {
        if (raw == null) return List.of();
        var seen = new java.util.LinkedHashMap<String, String>();
        for (String trade : raw) {
            if (trade == null) continue;
            String plain = trade.replaceAll("\\p{Cntrl}", "").strip();
            if (plain.isEmpty()) continue;
            if (plain.length() > 100) throw PricingAccess.invalid("invalid_body", "A trade is 100 characters at most.", Map.of("field", "trades"));
            seen.putIfAbsent(plain.toLowerCase(Locale.ROOT), plain);
        }
        if (seen.size() > 30) throw PricingAccess.invalid("invalid_body", "At most 30 trades.", Map.of("field", "trades"));
        return List.copyOf(seen.values());
    }

    static String joined(List<String> values) {
        return String.join("\u001f", values);
    }

    static ApiException missing() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", "The vendor link was not found.", Map.of());
    }

    String appUrl() {
        return app;
    }
}
