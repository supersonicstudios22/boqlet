package com.boqlet.pricing;

import com.boqlet.api.extension.CoreModule;
import com.boqlet.api.org.OrgAccess;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Component;

/**
 * The module's registration with the core (`CoreModule`, the Java side of the extension points): its plan
 * entitlement, audit actions, its part of `GET /me` and the Rate column of the working workbook.
 */
@Component
class PricingModule implements CoreModule {
    static final Set<String> AUDIT_ACTIONS = Set.of("pricing.settings_changed", "pricing.rates_changed", "pricing.pricebook_created",
            "pricing.pricebook_changed", "pricing.pricebook_deleted", "pricing.pricebook_items_changed", "pricing.estimate_changed");

    // Looked up when used: the core's registry (CoreModules) is built from this bean, and the services below depend
    // on core services that depend on that registry (BoqExports, AuditWriter, the entitlement catalogue).
    private final ObjectProvider<OrgAccess> orgs;
    private final ObjectProvider<PricingAccess> access;
    private final ObjectProvider<Estimates> estimates;

    PricingModule(ObjectProvider<OrgAccess> orgs, ObjectProvider<PricingAccess> access, ObjectProvider<Estimates> estimates) {
        this.orgs = orgs;
        this.access = access;
        this.estimates = estimates;
    }

    @Override
    public String key() {
        return "pricing";
    }

    @Override
    public Map<String, EntitlementType> entitlementKeys() {
        return Map.of(PricingAccess.ENTITLEMENT, EntitlementType.BOOLEAN);
    }

    @Override
    public Set<String> auditActions() {
        return AUDIT_ACTIONS;
    }

    /** `GET /me` → `modules.pricing.orgs`: the person's orgs with the module on; the app shows the module only there. */
    @Override
    public Map<String, Object> profile(UUID user) {
        var gate = access.getObject();
        List<String> on = orgs.getObject().list(user).stream().map(member -> member.org().getId())
                .filter(gate::on).map(UUID::toString).toList();
        return on.isEmpty() ? Map.of() : Map.of("orgs", on);
    }

    @Override
    public Map<String, BigDecimal> workbookRates(UUID actor, UUID boq, UUID run) {
        return estimates.getObject().workbookRates(actor, boq, run);
    }
}
