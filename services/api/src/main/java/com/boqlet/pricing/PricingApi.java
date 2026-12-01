package com.boqlet.pricing;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * The module's HTTP shapes, written by hand after `packages/pricing-api/openapi-pricing.yaml` (the module's own
 * contract; the core's Java models are generated from `openapi.yaml` only, so the core build never reads the
 * module's file). A required field that may be null is always written (`ALWAYS`), the rest are left out when null.
 */
final class PricingApi {
    private PricingApi() {}

    record ModuleSettings(Boolean membersCanInviteVendors, Boolean membersCanEditPricebooks,
                          Boolean offersFromSavedVersionsOnly, Integer stalePriceMonths) {
        static final ModuleSettings DEFAULTS = new ModuleSettings(true, false, false, 12);

        ModuleSettings withDefaults() {
            return new ModuleSettings(
                    membersCanInviteVendors == null ? DEFAULTS.membersCanInviteVendors : membersCanInviteVendors,
                    membersCanEditPricebooks == null ? DEFAULTS.membersCanEditPricebooks : membersCanEditPricebooks,
                    offersFromSavedVersionsOnly == null ? DEFAULTS.offersFromSavedVersionsOnly : offersFromSavedVersionsOnly,
                    stalePriceMonths == null ? DEFAULTS.stalePriceMonths : stalePriceMonths);
        }
    }

    // ── rate list (D-60) ──
    record RateEntryInput(UUID id, String code, String description, String unit, String rate, String currency,
                          LocalDate validFrom) {}

    record RateEntry(UUID id, String code, String description, String unit, String rate, String currency,
                     LocalDate validFrom, OffsetDateTime updatedAt) {}

    record RateBatch(List<RateEntryInput> upsert, List<UUID> delete) {}

    // ── estimate (F20 §2) ──
    record PriceSource(String kind, UUID pricebookItemId, String pricebookName, String itemRef, Boolean remembered) {
        static PriceSource rateList() { return new PriceSource("rateList", null, null, null, null); }
        static PriceSource manual() { return new PriceSource("manual", null, null, null, null); }
    }

    record SectionRef(String code, String title) {}

    record EstimateLine(String lineKey, String positionNo, String itemCode, List<SectionRef> sectionPath,
                        String description, String unit,
                        @JsonInclude(JsonInclude.Include.ALWAYS) BigDecimal quantity,
                        @JsonInclude(JsonInclude.Include.ALWAYS) String rate,
                        @JsonInclude(JsonInclude.Include.ALWAYS) String amount,
                        PriceSource source, LocalDate priceDate, Boolean stale, Boolean unitMismatch,
                        Boolean otherCurrency, String note) {}

    record EstimateSection(String path, String code, String title, int depth, String net, int unpricedLines) {}

    record Totals(Map<String, String> bySection, String net,
                  @JsonInclude(JsonInclude.Include.ALWAYS) String tax,
                  @JsonInclude(JsonInclude.Include.ALWAYS) String gross, int unpricedLines) {}

    record Estimate(UUID boqId,
                    @JsonInclude(JsonInclude.Include.ALWAYS) UUID revisionId,
                    @JsonInclude(JsonInclude.Include.ALWAYS) UUID runId,
                    @JsonInclude(JsonInclude.Include.ALWAYS) String grouping,
                    LocalDate date, String currency,
                    @JsonInclude(JsonInclude.Include.ALWAYS) String taxPct,
                    Map<String, String> exchangeRates, boolean canEdit, List<EstimateLine> lines,
                    List<EstimateSection> sections, Totals totals) {}
}
