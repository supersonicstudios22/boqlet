package com.boqlet.pricing;

import com.boqlet.api.audit.AuditWriter;
import com.boqlet.api.http.RequestContext;
import com.boqlet.api.identity.Login;
import com.boqlet.pricing.PricingApi.Estimate;
import com.boqlet.pricing.PricingApi.ModuleSettings;
import com.boqlet.pricing.PricingApi.RateBatch;
import com.boqlet.pricing.PricingApi.RateEntry;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import java.util.List;
import java.util.UUID;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** The module's settings, rate list (D-60) and the estimate's read (openapi-pricing.yaml). */
@RestController
@RequestMapping("/api/v1/pricing")
class PricingController {
    private final PricingAccess access;
    private final PricingSettings settings;
    private final RateList rates;
    private final Estimates estimates;
    private final AuditWriter audit;

    PricingController(PricingAccess access, PricingSettings settings, RateList rates, Estimates estimates, AuditWriter audit) {
        this.access = access;
        this.settings = settings;
        this.rates = rates;
        this.estimates = estimates;
        this.audit = audit;
    }

    @GetMapping("/orgs/{orgId}/settings")
    ModuleSettings getSettings(@PathVariable UUID orgId) {
        access.member(orgId, actor());
        return settings.get(orgId);
    }

    @PutMapping("/orgs/{orgId}/settings")
    @Transactional
    public ModuleSettings putSettings(@PathVariable UUID orgId, @RequestBody ModuleSettings changes) {
        UUID actor = actor();
        access.settingsEditor(orgId, actor);
        var saved = settings.put(orgId, changes);
        audit.recordModule(new RequestContext(actor, null, orgId, null), AuditWriter.ActorKind.USER, null,
                "pricing.settings_changed", "org", orgId, JsonNodeFactory.instance.objectNode());
        return saved;
    }

    @GetMapping("/orgs/{orgId}/rates")
    List<RateEntry> listRates(@PathVariable UUID orgId, @RequestParam(required = false) String q) {
        return rates.list(orgId, actor(), q);
    }

    @PostMapping("/orgs/{orgId}/rates/batch")
    List<RateEntry> batchRates(@PathVariable UUID orgId, @RequestBody RateBatch batch) {
        return rates.batch(orgId, actor(), batch);
    }

    @GetMapping("/boqs/{boqId}/estimate")
    Estimate getEstimate(@PathVariable UUID boqId) {
        return estimates.working(boqId, actor());
    }

    static UUID actor() {
        return Login.current().userId();
    }
}
