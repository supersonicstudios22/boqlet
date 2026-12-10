package com.boqlet.api.org;

import com.boqlet.api.audit.AuditReader;
import com.boqlet.api.identity.Login;
import com.boqlet.api.http.Idempotency;
import com.boqlet.contract.api.OrgsApi;
import com.boqlet.contract.model.*;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.RestController;

@RestController
class OrgController implements OrgsApi {
    private final OrgAccess access;
    private final Orgs orgs;
    private final Invitations invitations;
    private final AuditReader audit;
    private final Attention attention;
    private final TeamView team;
    private final Idempotency idempotency;
    private final com.boqlet.api.project.OrgSearch search;
    private final com.boqlet.api.project.Projects projects;
    private final Teams teams;
    private final OrgDataExports dataExports;
    private static final org.slf4j.Logger LOG = org.slf4j.LoggerFactory.getLogger(OrgController.class);
    /** The sample project's name, as the app names the one "Try with a sample project" makes. */
    static final String SAMPLE_NAME = "Duplex (sample)";

    OrgController(OrgAccess access, Orgs orgs, Invitations invitations, AuditReader audit, Attention attention, TeamView team,
                  Idempotency idempotency, com.boqlet.api.project.OrgSearch search, com.boqlet.api.project.Projects projects,
                  Teams teams, OrgDataExports dataExports) {
        this.dataExports = dataExports;
        this.teams = teams;
        this.team = team;
        this.search = search;
        this.projects = projects;
        this.access = access;
        this.orgs = orgs;
        this.invitations = invitations;
        this.audit = audit;
        this.attention = attention;
        this.idempotency = idempotency;
    }

    @Override
    public ResponseEntity<List<Org>> listOrgs() {
        return ResponseEntity.ok(access.list(actor()).stream().map(OrgAccess.MemberOrg::org).toList());
    }

    @Override
    public ResponseEntity<Org> createOrg(OrgCreate request) {
        Org created = orgs.create(actor(), request);
        // Review C-34 (DEC-39): the sample Duplex exists from the start (outside the project limit, its parse not
        // billed), so the setup wizard can preview on it. After the org's own transaction: a sample that can't be
        // made never fails the org; "Try with a sample project" makes one later.
        try {
            projects.create(created.getId(), actor(), new ProjectCreate(SAMPLE_NAME).sample(ProjectCreate.SampleEnum.DUPLEX));
        } catch (RuntimeException failure) {
            LOG.warn("Could not create the sample project for org {} ({})", created.getId(), failure.getClass().getSimpleName());
        }
        return ResponseEntity.status(HttpStatus.CREATED).body(created);
    }

    /** The command palette's search (review C-09): only names the caller can open. */
    @Override
    public ResponseEntity<SearchResults> searchOrg(String q, UUID org, Integer limit) {
        return ResponseEntity.ok(search.search(org, actor(), q, limit));
    }

    @Override
    public ResponseEntity<Org> getOrg(UUID org) {
        return ResponseEntity.ok(access.require(org, actor()).org());
    }

    @Override
    public ResponseEntity<Org> updateOrg(UUID org, OrgUpdate request) {
        return ResponseEntity.ok(orgs.update(org, actor(), request));
    }

    @Override
    public ResponseEntity<Void> deleteOrg(UUID org, DeleteOrgRequest request) {
        orgs.delete(org, actor(), request.getConfirmName());
        return ResponseEntity.accepted().build();
    }

    @Override
    public ResponseEntity<OrgSetup> getOrgSetup(UUID org) {
        OrgSetup setup = access.require(org, actor()).org().getSetup();
        return setup == null ? ResponseEntity.noContent().build() : ResponseEntity.ok(setup);
    }

    @Override
    public ResponseEntity<OrgSetup> putOrgSetup(UUID org, OrgSetupUpdate request) {
        return ResponseEntity.ok(orgs.setup(org, actor(), request));
    }

    @Override
    public ResponseEntity<List<Membership>> listMembers(UUID org) {
        return ResponseEntity.ok(orgs.members(org, actor()));
    }

    @Override
    public ResponseEntity<Membership> updateMember(UUID org, UUID user, UpdateMemberRequest request) {
        return ResponseEntity.ok(orgs.changeRole(org, actor(), user, request.getRole()));
    }

    @Override
    public ResponseEntity<Void> removeMember(UUID org, UUID user) {
        orgs.removeMember(org, actor(), user);
        return ResponseEntity.noContent().build();
    }

    @Override
    public ResponseEntity<List<OrgInvitation>> listOrgInvitations(UUID org) {
        return ResponseEntity.ok(invitations.list(org, actor()));
    }

    @Override
    public ResponseEntity<OrgInvitation> inviteMember(UUID org, InviteMemberRequest request, UUID idempotencyKey) {
        UUID actor = actor();
        invitations.throttle(org, actor);
        return ResponseEntity.status(HttpStatus.CREATED).body(idempotency.once(actor, idempotencyKey, 201, OrgInvitation.class,
                () -> access.lock(org, actor, OrgRole.OWNER, OrgRole.ADMIN), () -> invitations.invite(org, actor, request)));
    }

    @Override
    public ResponseEntity<OrgInvitation> resendOrgInvitation(UUID org, UUID id, UUID idempotencyKey) {
        UUID actor = actor();
        invitations.throttle(org, actor);
        return ResponseEntity.ok(idempotency.once(actor, idempotencyKey, 200, OrgInvitation.class,
                () -> access.lock(org, actor, OrgRole.OWNER, OrgRole.ADMIN), () -> invitations.resend(org, actor, id)));
    }

    @Override
    public ResponseEntity<Void> revokeOrgInvitation(UUID org, UUID id) {
        invitations.revoke(org, actor(), id);
        return ResponseEntity.noContent().build();
    }

    @Override
    public ResponseEntity<InvitationPreview> previewOrgInvitation(String token) {
        return ResponseEntity.ok(invitations.preview(token));
    }

    @Override
    public ResponseEntity<InvitationState> getOrgInvitationState(String token) {
        return ResponseEntity.ok().header(org.springframework.http.HttpHeaders.CACHE_CONTROL, "no-store").body(invitations.state(token));
    }

    @Override
    public ResponseEntity<Membership> acceptOrgInvitation(String token) {
        return ResponseEntity.ok(invitations.accept(token, actor()));
    }

    @Override
    public ResponseEntity<AuditPage> listOrgAudit(UUID org, String cursor, Integer limit, String actorId, String action,
                                                 String entityType, OffsetDateTime from, OffsetDateTime to) {
        // review D-26 (LEAD-018): a library editor reads the Library's part of it
        var role = access.require(org, actor()).role();
        OrgAccess.checkRole(role, OrgRole.OWNER, OrgRole.ADMIN, OrgRole.LIBRARY_EDITOR);
        return ResponseEntity.ok(audit.page(org, null, cursor, limit, actorId, action, entityType, from, to, role == OrgRole.LIBRARY_EDITOR));
    }

    @Override
    public ResponseEntity<List<AttentionItem>> getAttention(UUID org) {
        return ResponseEntity.ok(attention.list(org, actor()));
    }

    @Override
    public ResponseEntity<TeamOverview> getTeamOverview(UUID org) {
        return ResponseEntity.ok(team.overview(org, actor()));
    }

    @Override
    public ResponseEntity<List<Team>> listTeams(UUID org) {
        return ResponseEntity.ok(teams.list(org, actor()));
    }

    @Override
    public ResponseEntity<Team> createTeam(UUID org, TeamCreate request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(teams.create(org, actor(), request));
    }

    @Override
    public ResponseEntity<Team> updateTeam(UUID id, TeamUpdate request) {
        return ResponseEntity.ok(teams.update(id, actor(), request));
    }

    @Override
    public ResponseEntity<Void> deleteTeam(UUID id) {
        teams.delete(id, actor());
        return ResponseEntity.noContent().build();
    }

    /** Review D-48: the org's data export, written in the background; the app polls it. */
    @Override
    public ResponseEntity<OrgDataExport> startOrgDataExport(UUID org, UUID idempotencyKey) {
        UUID actor = actor();
        return ResponseEntity.status(HttpStatus.ACCEPTED).body(idempotency.once(actor, idempotencyKey, 202, OrgDataExport.class,
                () -> dataExports.allowed(org, actor), () -> dataExports.start(org, actor)));
    }

    @Override
    public ResponseEntity<List<OrgDataExport>> listOrgDataExports(UUID org) {
        return ResponseEntity.ok(dataExports.list(org, actor()));
    }

    @Override
    public ResponseEntity<OrgDataExport> getOrgDataExport(UUID org, UUID id) {
        return ResponseEntity.ok(dataExports.get(org, id, actor()));
    }

    @Override
    public ResponseEntity<RedirectUrl> downloadOrgDataExport(UUID orgId, UUID id) {
        return ResponseEntity.ok().cacheControl(org.springframework.http.CacheControl.noStore())
                .body(new RedirectUrl(dataExports.download(orgId, id, actor()).toString()));
    }

    private static UUID actor() {
        return Login.current().userId();
    }
}
