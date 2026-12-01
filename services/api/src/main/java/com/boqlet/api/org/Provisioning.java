package com.boqlet.api.org;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.http.RequestContext;
import com.boqlet.contract.model.OrgRole;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Review D-51: memberships an identity provider gives and takes, without an inviting person: an SSO sign-in that adds
 * someone to the org (just-in-time provisioning, the person is the actor) and SCIM (the system is). The same rules as
 * an invitation (Invitations.accept): the org row is locked, a suspended org adds nobody, the plan's seats are checked
 * (D-20); the same rule as leaving (Orgs.removeMember): the last owner stays. Leaving the org removes the person from its
 * projects and teams (the memberships' cascade, F01), never their account or its audit history.
 */
@Service
public class Provisioning {
    private final JdbcTemplate database;
    private final OrgAccess access;
    private final EntitlementService limits;
    private final AuditWriter audit;
    private final ObjectMapper json;

    Provisioning(JdbcTemplate database, OrgAccess access, EntitlementService limits, AuditWriter audit, ObjectMapper json) {
        this.database = database;
        this.access = access;
        this.limits = limits;
        this.audit = audit;
        this.json = json;
    }

    /**
     * Adds the person with the role (never owner); false when they are a member already. `402 limit_reached` when the
     * org has no seat for them, `409 org_suspended` for a suspended org.
     */
    @Transactional
    public boolean addMember(UUID org, UUID user, OrgRole role, UUID actor, AuditWriter.ActorKind kind, String via) {
        if (role == OrgRole.OWNER) throw new IllegalArgumentException("An identity provider never makes an owner.");
        access.lockOrg(org);
        String status = database.queryForObject("SELECT status FROM orgs WHERE id = ?", String.class, org);
        if ("suspended".equals(status)) {
            throw new ApiException(HttpStatus.CONFLICT, "org_suspended", "The organisation is suspended.", Map.of());
        }
        if (Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS(SELECT 1 FROM memberships WHERE org_id = ? AND user_id = ?)", Boolean.class, org, user))) {
            return false;
        }
        // A pending invitation to the address holds a seat already (org_seats): it is the seat this person takes.
        String email = database.queryForObject("SELECT lower(email) FROM users WHERE id = ?", String.class, user);
        boolean invited = Boolean.TRUE.equals(database.queryForObject("""
                SELECT EXISTS(SELECT 1 FROM org_invitations WHERE org_id = ? AND lower(email) = ? AND status = 'pending'
                    AND expires_at > now())
                """, Boolean.class, org, email));
        if (role != OrgRole.MEMBER || !limits.freeSeatRoles(org)) {
            limits.checkCapacity(org, actor, "seats", limits.seats(org) - (invited ? 1 : 0));
        }
        database.update("INSERT INTO memberships (org_id, user_id, role) VALUES (?, ?, ?)", org, user, role.getValue());
        database.update("""
                UPDATE org_invitations SET status = 'accepted', updated_at = now()
                WHERE org_id = ? AND lower(email) = ? AND status = 'pending'
                """, org, email);
        record(org, actor, kind, "member.joined", user, Map.of("role", role.getValue(), "via", via));
        return true;
    }

    /**
     * Removes the person from the org and ends their session (they are signed out everywhere: the session is the
     * account's, P22); false when they weren't a member. `409 last_owner` for the org's last owner.
     */
    @Transactional
    public boolean removeMember(UUID org, UUID user, UUID actor, AuditWriter.ActorKind kind, String via) {
        access.lockOrg(org);
        String role = database.queryForList("SELECT role FROM memberships WHERE org_id = ? AND user_id = ?", String.class, org, user)
                .stream().findFirst().orElse(null);
        if (role == null) return false;
        if (role.equals("owner") && database.queryForObject(
                "SELECT count(*) FROM memberships WHERE org_id = ? AND role = 'owner'", Long.class, org) <= 1) {
            throw new ApiException(HttpStatus.CONFLICT, "last_owner", "An organisation needs at least one owner.", Map.of());
        }
        database.update("DELETE FROM memberships WHERE org_id = ? AND user_id = ?", org, user);
        record(org, actor, kind, "member.removed", user, Map.of("role", role, "via", via));
        // Ending the session publishes `session.revoked` to it (V8's trigger): an open tab signs out at once.
        var ended = database.queryForList("""
                UPDATE sessions SET status = 'ended', ended_at = now() WHERE user_id = ? AND status = 'active' RETURNING id
                """, UUID.class, user);
        for (UUID session : ended) {
            audit.record(new RequestContext(actor, null, org, null), kind, null, "session.ended", "session", session,
                    json.valueToTree(Map.of("reason", "deprovisioned", "userId", user.toString(), "via", via)));
        }
        return true;
    }

    private void record(UUID org, UUID actor, AuditWriter.ActorKind kind, String action, UUID user, Map<String, ?> data) {
        audit.record(new RequestContext(actor, null, org, null), kind, null, action, "user", user, json.valueToTree(data));
    }
}
