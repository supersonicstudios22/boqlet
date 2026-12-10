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
    record PriceSource(String kind, UUID pricebookItemId, String pricebookName, String itemRef, UUID offerId, String vendorName,
                       Boolean remembered) {
        static PriceSource rateList() { return new PriceSource("rateList", null, null, null, null, null, null); }
        static PriceSource manual() { return new PriceSource("manual", null, null, null, null, null, null); }
        static PriceSource pricebook(UUID item, String book, String ref, Boolean remembered) {
            return new PriceSource("pricebook", item, book, ref, null, null, remembered);
        }
        /** "Use these rates" (F11 §3): a vendor's submitted offer. */
        static PriceSource offer(UUID offer, String vendor) { return new PriceSource("offer", null, null, null, offer, vendor, null); }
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

    record SavedEstimate(UUID revisionId, String label, OffsetDateTime frozenAt) {}

    record Estimate(UUID boqId,
                    @JsonInclude(JsonInclude.Include.ALWAYS) UUID revisionId,
                    @JsonInclude(JsonInclude.Include.ALWAYS) UUID runId,
                    @JsonInclude(JsonInclude.Include.ALWAYS) String grouping,
                    LocalDate date, String currency,
                    @JsonInclude(JsonInclude.Include.ALWAYS) String taxPct,
                    Map<String, String> exchangeRates, boolean canEdit, List<EstimateLine> lines,
                    List<EstimateSection> sections, Totals totals, List<SavedEstimate> versions) {}

    record EstimateLineInput(String lineKey, String rate, UUID pricebookItemId, UUID offerId, Boolean confirmUnitMismatch,
                             String note) {}

    record EstimateLinesBatch(List<EstimateLineInput> lines) {}

    record EstimateSettings(String taxPct, Map<String, String> exchangeRates) {}

    record FillResult(int filled, Estimate estimate) {}

    // ── pricebooks (F20 §1) ──
    record Pricebook(UUID id, String ownerKind, String ownerName, String name, String description, String currency,
                     int itemCount, OffsetDateTime updatedAt, Boolean readOnly) {}

    record PricebookCreate(String name, String currency, String description) {}

    record PricebookPatch(String name, String description) {}

    record PricebookCopy(String name) {}

    record PricebookItemInput(UUID id, String ref, String description, String unit, String rate, String trade,
                              List<String> tags, LocalDate priceDate, String notes) {}

    record HistoryEntry(String rate, LocalDate priceDate, OffsetDateTime changedAt) {}

    record PricebookItem(UUID id, String ref, String description, String unit, String rate, String trade, List<String> tags,
                         LocalDate priceDate, String notes, List<HistoryEntry> history) {}

    record ItemsPage(List<PricebookItem> items, @JsonInclude(JsonInclude.Include.ALWAYS) String nextCursor) {}

    record ItemsBatch(List<PricebookItemInput> upsert, List<UUID> delete) {}

    record ImportProblem(int row, String column, String message) {}

    record ImportSummary(int added, int changed, int removed) {}

    record ImportResult(List<PricebookItemInput> upsert, List<UUID> delete, ImportSummary summary, List<ImportProblem> problems) {}

    record PriceSearchResult(UUID pricebookId, String pricebookName, String ownerKind, String ownerName, String currency,
                             PricebookItem item, Boolean stale) {}

    record MatchKey(String itemCode, String classificationId, String text, String unit) {}

    record PriceMatch(UUID id, MatchKey key, @JsonInclude(JsonInclude.Include.ALWAYS) UUID pricebookItemId,
                      String pricebookName, String itemRef, String itemDescription, Boolean pointsNowhere,
                      OffsetDateTime updatedAt, UUID forOrgId) {}

    // ── vendors (F17, D-62) ──
    record UserRef(UUID id, String name, String email) {}

    record VendorProfile(String company, List<String> trades, String phone) {}

    record VendorInvite(String email, String companyName, String contactName, List<String> trades) {}

    record VendorLinkPatch(String companyName, String contactName, List<String> trades) {}

    record VendorStats(int requestsSent, int offersReceived, @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime lastActivityAt) {}

    record VendorLink(UUID id, String email, String companyName, String contactName, List<String> trades, String status,
                      Boolean expired, UserRef vendor, @JsonInclude(JsonInclude.Include.ALWAYS) Pricebook sharedPricebook,
                      UserRef invitedBy, OffsetDateTime invitedAt, @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime acceptedAt,
                      VendorStats stats) {}

    record VendorFirm(UUID vendorLinkId, String orgName, String status,
                      @JsonInclude(JsonInclude.Include.ALWAYS) UUID sharedPricebookId, OffsetDateTime since, int requestsReceived) {}

    record SharedChoice(UUID sharedPricebookId) {}

    record InvitationPreview(String orgName, String email, String companyName, String status, Boolean expired) {}

    record PricingMe(boolean vendor, int linkedFirms, int openRequests) {}

    record AdminVendor(UUID userId, String name, String email, String company, int orgsLinked, int pricebooks,
                       int requestsReceived, int offersSubmitted,
                       @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime lastActiveAt) {}

    // ── offer requests (F11, D-63) ──
    record CodeSelection(String system, List<String> codes) {}

    record Selection(Boolean wholeBoq, List<CodeSelection> byCode, List<String> lineKeys, List<String> elementGuids,
                     List<String> excludeLineKeys) {}

    record VendorChoice(UUID vendorLinkId, VendorInvite invite) {}

    record OfferRequestCreate(String name, String message, Selection selection, List<VendorChoice> vendors,
                              OffsetDateTime deadline, String timezone, String textSystem, String currency, Boolean allowPartial,
                              UUID revisionId) {}

    record OfferRequestPatch(String name, String message, BigDecimal deviationThresholdPct) {}

    record Counts(int lines, int invited, int submitted, int declined) {}

    record Permissions(boolean manage) {}

    record OfferRequest(UUID id, UUID projectId, UUID boqId, UUID revisionId, UUID runId, Boolean boqChangedSinceSent,
                        String name, String message, @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime deadline,
                        String timezone, String currency, String textSystem, boolean allowPartial, BigDecimal deviationThresholdPct,
                        Selection selection, int currentUpdate, String status, Counts counts, UserRef createdBy,
                        OffsetDateTime createdAt, Permissions permissions) {}

    record GroupRef(String code, String title) {}

    record OfferRequestLine(String lineKey, String positionNo, String code, List<GroupRef> groupPath, String description,
                            String unit, @JsonInclude(JsonInclude.Include.ALWAYS) BigDecimal quantity, String changedInUpdate) {}

    record UpdateInput(String note, Boolean dryRun) {}

    record LineChanges(List<String> added, List<String> removed, List<String> changed) {}

    record UpdateResult(int update, LineChanges changes) {}

    record Deadline(OffsetDateTime deadline, String timezone) {}

    record InvitationsAdd(List<VendorChoice> vendors) {}

    record OfferInvitation(UUID id, UUID vendorLinkId, String companyName, String status, String declineReason,
                           @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime submittedAt,
                           @JsonInclude(JsonInclude.Include.ALWAYS) String total,
                           @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime lastActivityAt, Boolean linkActive) {}

    record OfferLine(String lineKey, @JsonInclude(JsonInclude.Include.ALWAYS) String rate,
                     @JsonInclude(JsonInclude.Include.ALWAYS) String amount, String note,
                     @JsonInclude(JsonInclude.Include.ALWAYS) UUID pricebookItemId, Boolean remembered, Boolean carried) {}

    record ImportInvalid(int row, String column, String value) {}

    record ImportReport(int matched, int rows, List<Integer> unknownRows, List<ImportInvalid> invalid) {}

    record Offer(UUID id, int update, String status, List<OfferLine> lines,
                 @JsonInclude(JsonInclude.Include.ALWAYS) String total, int missingRates, String notes, String qualifications,
                 @JsonInclude(JsonInclude.Include.ALWAYS) LocalDate validUntil,
                 @JsonInclude(JsonInclude.Include.ALWAYS) String exchangeRate, String source,
                 @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime submittedAt, Boolean changedSinceSubmit,
                 ImportReport lastImportReport) {}

    record OfferLineInput(String lineKey, String rate, UUID pricebookItemId, String note) {}

    record OfferSave(List<OfferLineInput> lines, String notes, String qualifications, LocalDate validUntil, String exchangeRate) {}

    record OfferFill(int filled, Offer offer) {}

    record DeclineInput(String reason) {}

    record ComparisonVendor(UUID invitationId, String companyName, @JsonInclude(JsonInclude.Include.ALWAYS) UUID offerId,
                            @JsonInclude(JsonInclude.Include.ALWAYS) String total,
                            @JsonInclude(JsonInclude.Include.ALWAYS) Integer rank, boolean complete,
                            @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime submittedAt,
                            @JsonInclude(JsonInclude.Include.ALWAYS) LocalDate validUntil, String qualifications, String notes) {}

    record ComparisonRate(UUID invitationId, @JsonInclude(JsonInclude.Include.ALWAYS) String rate,
                          @JsonInclude(JsonInclude.Include.ALWAYS) String amount, List<String> flags, String note, Boolean filled) {}

    record ComparisonLine(OfferRequestLine line, List<ComparisonRate> rates, @JsonInclude(JsonInclude.Include.ALWAYS) String lowest,
                          @JsonInclude(JsonInclude.Include.ALWAYS) String median,
                          @JsonInclude(JsonInclude.Include.ALWAYS) String estimate) {}

    record Comparison(UUID requestId, int update, String currency, BigDecimal deviationThresholdPct, List<ComparisonVendor> vendors,
                      List<ComparisonLine> lines, @JsonInclude(JsonInclude.Include.ALWAYS) String estimateTotal) {}

    record VendorRequestSummary(UUID invitationId, String firmName, String requestName,
                                @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime deadline, String timezone,
                                String requestStatus, String status, Boolean needsResubmit, Boolean paused) {}

    record UpdateSummary(int added, int removed, int changed) {}

    record VendorRequestDetail(UUID invitationId, String firmName, String requestName,
                               @JsonInclude(JsonInclude.Include.ALWAYS) OffsetDateTime deadline, String timezone,
                               String requestStatus, String status, Boolean needsResubmit, Boolean paused, String message,
                               String currency, boolean allowPartial, int currentUpdate, UpdateSummary updateSummary,
                               String declineReason, boolean canEdit) {}
}

