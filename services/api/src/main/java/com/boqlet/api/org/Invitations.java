package com.boqlet.api.org;

import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.db.Ids;
import com.boqlet.api.db.Lenient;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RateLimits;
import com.boqlet.api.identity.IdentityService;
import com.boqlet.contract.model.InvitationPreview;
import com.boqlet.contract.model.InvitationProject;
import com.boqlet.contract.model.InvitationState;
import com.boqlet.contract.model.InviteMemberRequest;
import com.boqlet.contract.model.Membership;
import com.boqlet.contract.model.OrgInvitation;
import com.boqlet.contract.model.OrgRole;
import com.boqlet.contract.model.ProjectRole;
import com.boqlet.contract.model.UserRef;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.Base64;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.JsonNode;

import static com.boqlet.contract.model.OrgRole.ADMIN;
import static com.boqlet.contract.model.OrgRole.OWNER;

@Service
public class Invitations {
    private static final String SELECT = """
            SELECT i.*, o.name AS org_name, o.status AS org_status, u.name AS inviter_name, CASE WHEN u.deleted_at IS NULL THEN u.email END AS inviter_email,
                   CASE WHEN i.status = 'pending' AND i.expires_at <= now() THEN 'expired'
                        ELSE i.status END AS effective_status,
                   (SELECT coalesce(jsonb_agg(jsonb_build_object('projectId', e.x->>'projectId', 'role', e.x->>'role', 'projectName', p.name)
                                              ORDER BY e.n), '[]')
                    FROM jsonb_array_elements(i.projects) WITH ORDINALITY AS e(x, n)
                    JOIN projects p ON p.id = CAST(e.x->>'projectId' AS uuid)) AS project_list
            FROM org_invitations i JOIN orgs o ON o.id = i.org_id
            JOIN users u ON u.id = i.invited_by WHERE o.status <> 'deleting'
            """;
    private final JdbcTemplate database;
    private final OrgAccess access;
    private final Orgs orgs;
    private final IdentityService identities;
    private final EntitlementService limits;
    private final byte[] deliverySecret;
    private final RateLimits rates;
    private final int mailsPerHour;

    Invitations(JdbcTemplate database, OrgAccess access, Orgs orgs, IdentityService identities, EntitlementService limits,
                @Value("${boqlet.auth.invitation-secret:}") String secret, RateLimits rates,
                @Value("${BOQLET_INVITATIONS_PER_HOUR:20}") int mailsPerHour) {
        this.database = database;
        this.access = access;
        this.orgs = orgs;
        this.identities = identities;
        this.limits = limits;
        this.deliverySecret = secret.getBytes(StandardCharsets.UTF_8);
        this.rates = rates;
        this.mailsPerHour = Math.max(1, mailsPerHour);
    }

    /**
     * Invitations and resends send mail through boqlet's SMTP to any address: at most 20 an hour per org
     * (security.md "Rate limits", TF-043). Called before the request's transaction, after the role check,
     * so a refused attempt counts and a member without the right can't use up the org's allowance.
     */
    public void throttle(UUID org, UUID actor) {
        OrgAccess.checkRole(access.require(org, actor).role(), OWNER, ADMIN);
        rates.take("invitations:" + org, mailsPerHour, java.time.Duration.ofHours(1));
    }

    public List<OrgInvitation> list(UUID org, UUID actor) {
        OrgAccess.checkRole(access.require(org, actor).role(), OWNER, ADMIN);
        return database.query(SELECT + " AND i.org_id = ? AND i.status <> 'revoked' ORDER BY i.created_at, i.id",
                Invitations::map, org).stream().map(Row::invitation).toList();
    }

    @Transactional
    public OrgInvitation invite(UUID org, UUID actor, InviteMemberRequest request) {
        var scope = access.lock(org, actor, OWNER, ADMIN);
        if (request.getRole() == OWNER) OrgAccess.checkRole(scope.role(), OWNER);
        String email = request.getEmail().strip().toLowerCase(Locale.ROOT);
        if (exists("""
                SELECT EXISTS (SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
                WHERE m.org_id = ? AND lower(u.email) = ?)
                """, org, email)) {
            throw Orgs.failure(HttpStatus.CONFLICT, "already_member", "This address already belongs to a member.");
        }
        if (exists("""
                SELECT EXISTS (SELECT 1 FROM org_invitations WHERE org_id = ? AND lower(email) = ?
                AND status = 'pending' AND expires_at > now())
                """, org, email)) {
            throw Orgs.failure(HttpStatus.CONFLICT, "already_invited", "This address already has a pending invitation.");
        }
        if (needsSeat(org, request.getRole())) limits.checkCapacity(org, actor, "seats", limits.seats(org));
        String projects = projects(org, request.getProjects());
        UUID id = Ids.newId();
        UUID nonce = UUID.randomUUID();
        database.update("""
                INSERT INTO org_invitations (id, org_id, email, role, token_hash, expires_at, invited_by, delivery_nonce, projects)
                VALUES (?, ?, ?, ?, ?, now() + interval '14 days', ?, ?, CAST(? AS jsonb))
                """, id, org, email, request.getRole().getValue(), hash(deliveryToken(id, nonce)), actor, nonce, projects);
        orgs.enqueueEmail(org, "invitation", id, email, Map.of("nonce", nonce));
        orgs.record(org, actor, "member.invited", "invitation", id, Map.of("email", email, "role", request.getRole().getValue()));
        return get(org, id).invitation();
    }

    @Transactional
    public OrgInvitation resend(UUID org, UUID actor, UUID id) {
        var scope = access.lock(org, actor, OWNER, ADMIN);
        Row row = get(org, id);
        if (row.invitation().getRole() == OWNER) OrgAccess.checkRole(scope.role(), OWNER);
        if (!Set.of("pending", "expired").contains(row.storedStatus())) throw invalidStatus(row.storedStatus());
        // TF-076: a resend or an acceptance needs a seat under the plan. A pending invitation already holds
        // one (seats() counts it), so it is refused only when the org is over its seats, e.g. after a downgrade.
        boolean seat = needsSeat(org, row.invitation().getRole());
        if (seat && row.invitation().getStatus() == OrgInvitation.StatusEnum.PENDING) {
            limits.checkCapacity(org, actor, "seats", limits.seats(org) - 1);
        }
        if (row.invitation().getStatus() == OrgInvitation.StatusEnum.EXPIRED) {
            if (seat) limits.checkCapacity(org, actor, "seats", limits.seats(org));
            if (exists("""
                    SELECT EXISTS (SELECT 1 FROM org_invitations WHERE org_id = ? AND lower(email) = ?
                    AND status = 'pending' AND expires_at > now())
                    """, org, row.invitation().getEmail())) {
                throw Orgs.failure(HttpStatus.CONFLICT, "already_invited", "This address already has a pending invitation.");
            }
        }
        UUID nonce = UUID.randomUUID();
        database.update("""
                UPDATE org_invitations SET token_hash = ?, delivery_nonce = ?, expires_at = now() + interval '14 days', status = 'pending',
                                           updated_at = now()
                WHERE id = ?
                """, hash(deliveryToken(id, nonce)), nonce, id);
        cancelDelivery(org, id);
        orgs.enqueueEmail(org, "invitation", id, row.invitation().getEmail(), Map.of("nonce", nonce));
        orgs.record(org, actor, "member.invitation_resent", "invitation", id, Map.of("email", row.invitation().getEmail()));
        return get(org, id).invitation();
    }

    @Transactional
    public void revoke(UUID org, UUID actor, UUID id) {
        var scope = access.lock(org, actor, OWNER, ADMIN);
        Row row = get(org, id);
        if (row.invitation().getRole() == OWNER) OrgAccess.checkRole(scope.role(), OWNER);
        if (row.storedStatus().equals("pending")) {
            database.update("UPDATE org_invitations SET status = 'revoked', updated_at = now() WHERE id = ?", id);
            cancelDelivery(org, id);
            orgs.record(org, actor, "member.invitation_revoked", "invitation", id, Map.of("email", row.invitation().getEmail()));
        }
    }

    /**
     * QA BUG-132: the preview as an answer either way, for the app's invitation page (a browser logs the `404` of a
     * link that is no invitation as a failed request). `found: false` exactly where {@link #preview} answers `404`,
     * by the same lookup, and nothing else: it tells a caller no more than the status did.
     */
    public InvitationState state(String token) {
        try {
            return new InvitationState(true).invitation(preview(token));
        } catch (ApiException missing) {
            if (missing.status() != HttpStatus.NOT_FOUND) throw missing;
            return new InvitationState(false);
        }
    }

    /**
     * What the invitation is, for the holder of its link: the inviter's name (no email), and whether the
     * invited address has an account, so the page offers to create one or to sign in (review C-31).
     */
    public InvitationPreview preview(String token) {
        Row row = byToken(token);
        var invite = row.invitation();
        boolean account = Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM users WHERE lower(email) = lower(?) AND deleted_at IS NULL)", Boolean.class,
                invite.getEmail()));
        return new InvitationPreview(row.orgName(), invite.getEmail(), invite.getRole(),
                InvitationPreview.StatusEnum.fromValue(invite.getStatus().getValue()))
                .invitedBy(invite.getInvitedBy().getName()).hasAccount(account);
    }

    @Transactional
    public Membership accept(String token, UUID actor) {
        access.lockOrg(byToken(token).org());
        Row row = byToken(token);
        OrgInvitation invite = row.invitation();
        if (row.orgStatus().equals("suspended")) {
            throw Orgs.failure(HttpStatus.CONFLICT, "org_suspended", "The organisation is suspended.");
        }
        if (invite.getStatus() != OrgInvitation.StatusEnum.PENDING) throw invalidStatus(invite.getStatus().getValue());
        if (!invite.getEmail().equalsIgnoreCase(identities.user(actor).getEmail())) {
            throw new ApiException(HttpStatus.CONFLICT, "email_mismatch",
                    "The invitation was sent to another email address.", Map.of("invitedEmail", invite.getEmail()));
        }
        if (needsSeat(row.org(), invite.getRole())) limits.checkCapacity(row.org(), actor, "seats", limits.seats(row.org()) - 1);
        // Review D-14: joining as an owner counts against the person's `ownedOrgsPerUser` on the org's plan.
        if (invite.getRole() == OWNER) limits.checkOwnedOrgs(actor, orgs.plan(row.org()));
        int joined = database.update("""
                INSERT INTO memberships (org_id, user_id, role) VALUES (?, ?, ?) ON CONFLICT DO NOTHING
                """, row.org(), actor, invite.getRole().getValue());
        if (joined == 0) throw Orgs.failure(HttpStatus.CONFLICT, "already_member", "You already belong to this organisation.");
        database.update("UPDATE org_invitations SET status = 'accepted', updated_at = now() WHERE id = ?", invite.getId());
        joinProjects(row.org(), actor, invite);
        cancelDelivery(row.org(), invite.getId());
        orgs.record(row.org(), actor, "member.joined", "user", actor,
                Map.of("role", invite.getRole().getValue(), "invitationId", invite.getId()));
        return orgs.member(row.org(), actor);
    }

    /**
     * Review D-31: the projects an invitation names, as stored JSON `[{projectId, role}]`: active projects of the org,
     * each once (`400 invalid_body` for another).
     */
    private String projects(UUID org, List<InvitationProject> wanted) {
        var out = READER.createArrayNode();
        var seen = new HashSet<UUID>();
        for (var project : wanted == null ? List.<InvitationProject>of() : wanted) {
            if (!seen.add(project.getProjectId())) continue;
            if (!Boolean.TRUE.equals(database.queryForObject("SELECT EXISTS (SELECT 1 FROM projects WHERE id = ? AND org_id = ? AND status = 'active')",
                    Boolean.class, project.getProjectId(), org))) {
                throw Orgs.failure(HttpStatus.BAD_REQUEST, "invalid_body", "Choose active projects of this organisation.");
            }
            out.addObject().put("projectId", project.getProjectId().toString()).put("role", project.getRole().getValue());
        }
        return out.toString();
    }

    /**
     * Review D-31: on accepting, the person joins the projects the invitation names that are still active, with the role
     * named, added by the inviter; told in each project's activity. The plan's seats are checked once for them (D-20).
     */
    private void joinProjects(UUID org, UUID actor, OrgInvitation invite) {
        if (invite.getProjects() == null || invite.getProjects().isEmpty()) return;
        long seats = limits.seats(org);
        for (var project : invite.getProjects()) {
            int joined = database.update("""
                    INSERT INTO project_members (org_id, project_id, user_id, role, added_by)
                    SELECT p.org_id, p.id, ?, ?, ? FROM projects p WHERE p.id = ? AND p.org_id = ? AND p.status = 'active'
                    ON CONFLICT DO NOTHING
                    """, actor, project.getRole().getValue(), invite.getInvitedBy().getId(), project.getProjectId(), org);
            if (joined > 0) {
                orgs.recordInProject(org, project.getProjectId(), actor, "project.member_added", "user", actor,
                        Map.of("role", project.getRole().getValue(), "via", "invitation", "invitationId", invite.getId()));
            }
        }
        limits.checkSeatsAdded(org, actor, seats);
    }

    /**
     * Review D-20: on a plan where viewers or approvers use no seat, a new `member` holds no project role yet, so
     * their invitation and joining need no seat; the project role that needs one is checked when it is given.
     */
    private boolean needsSeat(UUID org, OrgRole role) {
        return role != OrgRole.MEMBER || !limits.freeSeatRoles(org);
    }

    public String deliveryToken(UUID invitation, UUID nonce) {
        if (deliverySecret.length < 32) throw Orgs.failure(HttpStatus.SERVICE_UNAVAILABLE, "invitation_unavailable",
                "Invitation delivery is not configured.");
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(deliverySecret, "HmacSHA256"));
            byte[] bytes = mac.doFinal((invitation + ":" + nonce).getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("Cannot sign invitation.", failure);
        }
    }

    private static String hash(String token) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(token.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException failure) {
            throw new IllegalStateException("Cannot hash invitation.", failure);
        }
    }

    private boolean exists(String query, UUID org, String email) {
        return Boolean.TRUE.equals(database.queryForObject(query, Boolean.class, org, email));
    }

    private Row byToken(String token) {
        if (!token.matches("[A-Za-z0-9_-]{43}")) throw OrgAccess.missing("invitation");
        return database.query(SELECT + " AND i.token_hash = ?", Invitations::map, hash(token))
                .stream().findFirst().orElseThrow(() -> OrgAccess.missing("invitation"));
    }

    private Row get(UUID org, UUID id) {
        return database.query(SELECT + " AND i.org_id = ? AND i.id = ?", Invitations::map, org, id)
                .stream().findFirst().orElseThrow(() -> OrgAccess.missing("invitation"));
    }

    private void cancelDelivery(UUID org, UUID invitation) {
        database.update("""
                UPDATE email_outbox SET canceled_at = now() WHERE org_id = ? AND entity_id = ?
                AND kind = 'invitation' AND sent_at IS NULL AND canceled_at IS NULL
                """, org, invitation);
    }

    private static ApiException invalidStatus(String status) {
        return new ApiException(HttpStatus.CONFLICT, "invalid_transition",
                "The invitation is " + status + ".", Map.of("status", status));
    }

    private static final tools.jackson.databind.ObjectMapper READER = Lenient.mapper();

    private static Row map(ResultSet row, int ignored) throws SQLException {
        var invite = new OrgInvitation(row.getObject("id", UUID.class), row.getString("email"),
                OrgRole.fromValue(row.getString("role")), OrgInvitation.StatusEnum.fromValue(row.getString("effective_status")),
                row.getObject("expires_at", OffsetDateTime.class))
                .invitedBy(new UserRef(row.getObject("invited_by", UUID.class), row.getString("inviter_name"))
                        .email(row.getString("inviter_email")));
        try {
            for (JsonNode project : READER.readTree(row.getString("project_list"))) {
                invite.addProjectsItem(new InvitationProject(UUID.fromString(Lenient.text(project.path("projectId"))),
                        ProjectRole.fromValue(Lenient.text(project.path("role")))).projectName(Lenient.text(project.path("projectName"))));
            }
        } catch (tools.jackson.core.JacksonException unreadable) {
            throw new IllegalStateException("An invitation's projects could not be read.", unreadable);
        }
        return new Row(row.getObject("org_id", UUID.class), row.getString("org_name"), row.getString("org_status"),
                row.getString("status"), invite);
    }

    private record Row(UUID org, String orgName, String orgStatus, String storedStatus, OrgInvitation invitation) {}
}
