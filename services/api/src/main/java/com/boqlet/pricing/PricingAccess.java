package com.boqlet.pricing;

import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.boq.BoqAccess;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.api.project.ProjectAccess;
import com.boqlet.contract.model.Boq;
import com.boqlet.contract.model.OrgRole;
import com.boqlet.contract.model.Project;
import com.boqlet.contract.model.ProjectRole;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Who may do what in the module (F20 "Permissions"), on the core's own checks: org membership (`OrgAccess`), the
 * project role (`BoqAccess`), the plan (`EntitlementService`). The module off for an org answers 404, as a route that
 * isn't there (openapi-pricing.yaml).
 */
@Component
class PricingAccess {
    static final String ENTITLEMENT = "pricingModule";
    private static final Set<ProjectRole> SEE = Set.of(ProjectRole.LEAD, ProjectRole.ESTIMATOR, ProjectRole.APPROVER);
    private static final Set<ProjectRole> EDIT = Set.of(ProjectRole.LEAD, ProjectRole.ESTIMATOR);
    private static final Set<OrgRole> PRICE_EDITORS = Set.of(OrgRole.OWNER, OrgRole.ADMIN, OrgRole.LIBRARY_EDITOR);

    private final OrgAccess orgs;
    private final BoqAccess boqs;
    private final EntitlementService entitlements;
    private final PricingSettings settings;
    private final ProjectAccess projects;
    private final JdbcTemplate database;

    PricingAccess(OrgAccess orgs, BoqAccess boqs, EntitlementService entitlements, PricingSettings settings, ProjectAccess projects,
                  JdbcTemplate database) {
        this.projects = projects;
        this.database = database;
        this.orgs = orgs;
        this.boqs = boqs;
        this.entitlements = entitlements;
        this.settings = settings;
    }

    boolean on(UUID org) {
        return entitlements.enabled(org, ENTITLEMENT);
    }

    /** A member of an org with the module on; anyone else gets 404. */
    OrgAccess.MemberOrg member(UUID org, UUID actor) {
        var member = orgs.require(org, actor);
        if (!on(org)) throw notFound();
        return member;
    }

    /** May change the org's rate list and pricebooks: owner, admin, library editor; members too when the org allows it. */
    OrgAccess.MemberOrg priceEditor(UUID org, UUID actor) {
        var member = member(org, actor);
        OrgAccess.checkActive(member.org());
        if (!PRICE_EDITORS.contains(member.role()) && !Boolean.TRUE.equals(settings.get(org).membersCanEditPricebooks())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "Your role does not allow changing prices.",
                    Map.of("required", OrgRole.LIBRARY_EDITOR.getValue()));
        }
        return member;
    }

    /** Owner or admin: the module's settings. */
    OrgAccess.MemberOrg settingsEditor(UUID org, UUID actor) {
        var member = member(org, actor);
        OrgAccess.checkActive(member.org());
        OrgAccess.checkRole(member.role(), OrgRole.OWNER, OrgRole.ADMIN);
        return member;
    }

    /** A BoQ whose estimate the actor may see: lead, estimator, approver (F20); a viewer gets 403. */
    BoqAccess.Scope estimate(UUID boq, UUID actor) {
        var scope = boqs.bill(boq, actor);
        if (!on(scope.project().getOrgId())) throw notFound();
        if (!SEE.contains(scope.project().getMyRole())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "Your project role does not allow this.",
                    Map.of("required", ProjectRole.ESTIMATOR.getValue()));
        }
        return scope;
    }

    /** Whether the actor may see the estimate, without an error (the workbook's Rate column). */
    boolean seesEstimate(BoqAccess.Scope scope) {
        return on(scope.project().getOrgId()) && SEE.contains(scope.project().getMyRole());
    }

    BoqAccess.Scope bill(UUID boq, UUID actor) {
        return boqs.bill(boq, actor);
    }

    BoqAccess.Scope revision(UUID revision, UUID actor) {
        return boqs.revision(revision, actor);
    }

    /**
     * May edit the working estimate: lead or estimator, on an active project of an active org, the BoQ neither
     * confirmed nor archived (F20 "A BoQ is confirmed: its estimate becomes read-only with it").
     */
    boolean canEdit(BoqAccess.Scope scope, UUID actor) {
        if (!EDIT.contains(scope.project().getMyRole())) return false;
        if (scope.project().getStatus() != Project.StatusEnum.ACTIVE) return false;
        if (scope.bill().archived() || scope.bill().status() == Boq.StatusEnum.CONFIRMED) return false;
        return orgs.require(scope.project().getOrgId(), actor).org().getStatus() != com.boqlet.contract.model.Org.StatusEnum.SUSPENDED;
    }

    void requireEdit(BoqAccess.Scope scope, UUID actor) {
        if (!EDIT.contains(scope.project().getMyRole())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "Your project role does not allow this.",
                    Map.of("required", ProjectRole.ESTIMATOR.getValue()));
        }
        if (scope.bill().status() == Boq.StatusEnum.CONFIRMED) {
            throw new ApiException(HttpStatus.CONFLICT, "boq_confirmed", "Reopen the confirmed BoQ before changing its estimate.", Map.of());
        }
        if (scope.bill().archived()) throw new ApiException(HttpStatus.CONFLICT, "boq_archived", "The BoQ is archived.", Map.of());
        if (scope.project().getStatus() != Project.StatusEnum.ACTIVE) {
            throw new ApiException(HttpStatus.CONFLICT, "project_archived", "The project is archived and read-only.", Map.of());
        }
        OrgAccess.checkActive(orgs.require(scope.project().getOrgId(), actor).org());
    }

    /** May invite and edit vendors (F17 "Permissions"): owner and admin; every role while `membersCanInviteVendors` is on. */
    OrgAccess.MemberOrg vendorEditor(UUID org, UUID actor) {
        var member = member(org, actor);
        OrgAccess.checkActive(member.org());
        if (member.role() != OrgRole.OWNER && member.role() != OrgRole.ADMIN
                && !Boolean.TRUE.equals(settings.get(org).membersCanInviteVendors())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "Your role does not allow inviting vendors.",
                    Map.of("required", OrgRole.ADMIN.getValue()));
        }
        return member;
    }

    /**
     * The person as a vendor (P28: the third kind of access, F17): a signed-in account with a vendor profile. Anyone
     * else gets 404, as if the vendor area weren't there; nothing here makes the person an org member.
     */
    void vendor(UUID actor) {
        if (!isVendor(actor)) {
            throw new ApiException(HttpStatus.NOT_FOUND, "not_found", "There is no vendor account for you.", Map.of());
        }
    }

    boolean isVendor(UUID actor) {
        return actor != null && Boolean.TRUE.equals(database.queryForObject(
                "SELECT EXISTS (SELECT 1 FROM pricing.vendor_profiles WHERE user_id = ?)", Boolean.class, actor));
    }

    /**
     * A BoQ's offer requests (F11 "Permissions"): lead, estimator and approver see, send, update and close them; a viewer
     * gets 403; a project the actor isn't on 404; the module off for the org 404.
     */
    BoqAccess.Scope offers(UUID boq, UUID actor) {
        var scope = estimate(boq, actor);
        return scope;
    }

    /** The project's offer requests: the same roles, from the project. */
    Project offersOfProject(UUID project, UUID actor) {
        var found = projects.require(project, actor);
        if (!on(found.getOrgId())) throw notFound();
        if (!SEE.contains(found.getMyRole())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "forbidden", "Your project role does not allow this.",
                    Map.of("required", ProjectRole.ESTIMATOR.getValue()));
        }
        return found;
    }

    /** Sending, updating and closing need an active project of an active org (a confirmed BoQ may still be priced). */
    void requireOffersOpen(BoqAccess.Scope scope, UUID actor) {
        if (scope.bill().archived()) throw new ApiException(HttpStatus.CONFLICT, "boq_archived", "The BoQ is archived.", Map.of());
        if (scope.project().getStatus() != Project.StatusEnum.ACTIVE) {
            throw new ApiException(HttpStatus.CONFLICT, "project_archived", "The project is archived and read-only.", Map.of());
        }
        OrgAccess.checkActive(orgs.require(scope.project().getOrgId(), actor).org());
    }

    static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", "The pricing module is off for this organisation.", Map.of());
    }

    static ApiException invalid(String code, String message, Map<String, Object> details) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message, details);
    }
}
