package com.boqlet.pricing;

import com.boqlet.api.billing.EntitlementService;
import com.boqlet.api.boq.BoqAccess;
import com.boqlet.api.http.ApiException;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.model.Boq;
import com.boqlet.contract.model.OrgRole;
import com.boqlet.contract.model.Project;
import com.boqlet.contract.model.ProjectRole;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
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

    PricingAccess(OrgAccess orgs, BoqAccess boqs, EntitlementService entitlements, PricingSettings settings) {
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

    static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "not_found", "The pricing module is off for this organisation.", Map.of());
    }

    static ApiException invalid(String code, String message, Map<String, Object> details) {
        return new ApiException(HttpStatus.BAD_REQUEST, code, message, details);
    }
}
