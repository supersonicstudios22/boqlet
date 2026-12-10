package com.boqlet.pricing;

import com.boqlet.api.db.StoredJson;
import com.boqlet.pricing.PricingApi.ModuleSettings;
import java.util.Map;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/** The module's settings per org (`ModuleSettings`), in `pricing.settings`; no row = the defaults. */
@Component
class PricingSettings {
    private final JdbcTemplate database;
    private final StoredJson json;

    PricingSettings(JdbcTemplate database, StoredJson json) {
        this.database = database;
        this.json = json;
    }

    ModuleSettings get(UUID org) {
        return database.query("SELECT settings::text FROM pricing.settings WHERE org_id = ?",
                        (row, index) -> json.read(row.getString(1), ModuleSettings.class), org)
                .stream().findFirst().orElse(ModuleSettings.DEFAULTS).withDefaults();
    }

    ModuleSettings put(UUID org, ModuleSettings changes) {
        var current = get(org);
        var merged = new ModuleSettings(
                changes.membersCanInviteVendors() == null ? current.membersCanInviteVendors() : changes.membersCanInviteVendors(),
                changes.membersCanEditPricebooks() == null ? current.membersCanEditPricebooks() : changes.membersCanEditPricebooks(),
                changes.offersFromSavedVersionsOnly() == null ? current.offersFromSavedVersionsOnly() : changes.offersFromSavedVersionsOnly(),
                changes.stalePriceMonths() == null ? current.stalePriceMonths() : changes.stalePriceMonths());
        if (merged.stalePriceMonths() < 1 || merged.stalePriceMonths() > 120) {
            throw PricingAccess.invalid("invalid_body", "Stale prices are 1 to 120 months old.", Map.of("field", "stalePriceMonths"));
        }
        database.update("""
                INSERT INTO pricing.settings (org_id, settings) VALUES (?, CAST(? AS jsonb))
                ON CONFLICT (org_id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = now()
                """, org, json.tree(merged).toString());
        return merged;
    }
}
