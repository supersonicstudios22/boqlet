package com.boqlet.pricing;

import com.boqlet.api.extension.CoreModule;
import com.boqlet.api.org.OrgAccess;
import com.boqlet.contract.model.AdminOverviewTilesValue;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * The module's registration with the core (`CoreModule`, the Java side of the extension points): its plan
 * entitlement, audit actions, its part of `GET /me` (the person's orgs with the module on, and whether they are a
 * vendor: the vendor account kind, P28), its emails, the admin console's counters, the vendor invitation the core's
 * set-password accepts, the URL segments of its areas, the task that closes requests at their deadline, and the Rate
 * column of the working workbook.
 */
@Component
class PricingModule implements CoreModule {
    static final Set<String> AUDIT_ACTIONS = Set.of("pricing.settings_changed", "pricing.rates_changed", "pricing.pricebook_created",
            "pricing.pricebook_changed", "pricing.pricebook_deleted", "pricing.pricebook_items_changed", "pricing.estimate_changed",
            // D-62 (F17)
            "pricing.vendor_invited", "pricing.vendor_invitation_resent", "pricing.vendor_changed", "pricing.vendor_removed",
            "pricing.vendor_joined", "pricing.vendor_left", "pricing.vendor_shared",
            // D-63 (F11)
            "pricing.offer_request_sent", "pricing.offer_request_changed", "pricing.offer_request_updated", "pricing.offer_request_closed",
            "pricing.offer_request_extended", "pricing.offer_request_cancelled", "pricing.offer_submitted", "pricing.offer_withdrawn",
            "pricing.offer_declined");
    /** The vendor area (`/vendor`, `area.routes`); no org may take it as its address. */
    static final Set<String> AREAS = Set.of("vendor");

    // Looked up when used: the core's registry (CoreModules) is built from this bean, and the services below depend
    // on core services that depend on that registry (BoqExports, AuditWriter, the entitlement catalogue).
    private final ObjectProvider<OrgAccess> orgs;
    private final ObjectProvider<PricingAccess> access;
    private final ObjectProvider<Estimates> estimates;
    private final ObjectProvider<Vendors> vendors;
    private final ObjectProvider<VendorMail> mail;
    private final ObjectProvider<OfferRequests> requests;
    private final ObjectProvider<JdbcTemplate> database;

    PricingModule(ObjectProvider<OrgAccess> orgs, ObjectProvider<PricingAccess> access, ObjectProvider<Estimates> estimates,
                  ObjectProvider<Vendors> vendors, ObjectProvider<VendorMail> mail, ObjectProvider<OfferRequests> requests,
                  ObjectProvider<JdbcTemplate> database) {
        this.orgs = orgs;
        this.access = access;
        this.estimates = estimates;
        this.vendors = vendors;
        this.mail = mail;
        this.requests = requests;
        this.database = database;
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

    /**
     * `GET /me` → `modules.pricing`: `orgs`, the person's orgs with the module on (the app shows the module only there),
     * and `vendor: true` for a vendor (the app offers the vendor area). Empty for anyone else.
     */
    @Override
    public Map<String, Object> profile(UUID user) {
        var gate = access.getObject();
        List<String> on = orgs.getObject().list(user).stream().map(member -> member.org().getId())
                .filter(gate::on).map(UUID::toString).toList();
        var result = new LinkedHashMap<String, Object>();
        if (!on.isEmpty()) result.put("orgs", on);
        if (gate.isVendor(user)) result.put("vendor", true);
        return result;
    }

    /** `account.kinds`: a vendor's home after sign-in is the vendor area, when they belong to no org. */
    @Override
    public String accountKind(UUID user) {
        return access.getObject().isVendor(user) ? "vendor" : null;
    }

    @Override
    public Map<String, EmailTemplate> notificationTemplates() {
        return mail.getObject().templates();
    }

    @Override
    public String accountInvitation(String tokenHash) {
        return vendors.getObject().accountInvitation(tokenHash);
    }

    @Override
    public Set<String> reservedSlugs() {
        return AREAS;
    }

    /** `admin.metrics` (F19, BR-57: counts only): vendors, vendor links, pricebooks, offer requests sent and offers submitted. */
    @Override
    public Map<String, AdminOverviewTilesValue> metrics(LocalDate from, LocalDate to) {
        var db = database.getObject();
        var start = from.atStartOfDay().atOffset(ZoneOffset.UTC);
        var end = to.plusDays(1).atStartOfDay().atOffset(ZoneOffset.UTC);
        var result = new LinkedHashMap<String, AdminOverviewTilesValue>();
        result.put("vendors", tile(db.queryForObject("SELECT count(*) FROM pricing.vendor_profiles", Long.class)));
        result.put("vendorLinks", tile(db.queryForObject("SELECT count(*) FROM pricing.vendor_links WHERE status = 'active'", Long.class)));
        result.put("pricebooks", tile(db.queryForObject("SELECT count(*) FROM pricing.pricebooks", Long.class)));
        result.put("offerRequests", tile(db.queryForObject(
                "SELECT count(*) FROM pricing.offer_requests WHERE created_at >= ? AND created_at < ?", Long.class, start, end)));
        result.put("offersSubmitted", tile(db.queryForObject(
                "SELECT count(*) FROM pricing.offers WHERE submitted_at >= ? AND submitted_at < ?", Long.class, start, end)));
        return result;
    }

    private static AdminOverviewTilesValue tile(Long value) {
        return new AdminOverviewTilesValue().value(BigDecimal.valueOf(value == null ? 0 : value)).previous(null).series(List.of());
    }

    /** Requests close at their deadline (the system actor, permissions.md "System actions"). */
    @Override
    public List<ScheduledTask> scheduledTasks() {
        return List.of(new ScheduledTask("close-due-offer-requests", Duration.ofMinutes(5), () -> requests.getObject().closeDue()));
    }

    @Override
    public Map<String, BigDecimal> workbookRates(UUID actor, UUID boq, UUID run) {
        return estimates.getObject().workbookRates(actor, boq, run);
    }
}
