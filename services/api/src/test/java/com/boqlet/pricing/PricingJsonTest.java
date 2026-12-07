package com.boqlet.pricing;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.api.db.Lenient;
import com.boqlet.api.db.StoredJson;
import com.boqlet.pricing.PriceMatches.Remembered;
import com.boqlet.pricing.PricingApi.Estimate;
import com.boqlet.pricing.PricingApi.EstimateLine;
import com.boqlet.pricing.PricingApi.EstimateLinesBatch;
import com.boqlet.pricing.PricingApi.ModuleSettings;
import com.boqlet.pricing.PricingApi.RateEntry;
import com.boqlet.pricing.PricingApi.Totals;
import com.fasterxml.jackson.annotation.JsonInclude;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.cfg.DateTimeFeature;

/**
 * The module's hand-written shapes (PricingApi) as the API's ObjectMapper writes and reads them (application.yml:
 * nulls left out, unknown properties refused): the contract's required nullable fields are written as null, a frozen
 * estimate's snapshot and the settings read back as written.
 */
class PricingJsonTest {
    private final ObjectMapper mapper = Lenient.builder()
            .disable(DateTimeFeature.WRITE_DATES_AS_TIMESTAMPS)
            .enable(DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
            .changeDefaultPropertyInclusion(inclusion -> inclusion.withValueInclusion(JsonInclude.Include.NON_NULL)
                    .withContentInclusion(JsonInclude.Include.NON_NULL))
            .build();
    private final StoredJson json = new StoredJson(mapper);

    @Test
    void anUnpricedLineWritesItsRateAndAmountAsNullAndLeavesTheRestOut() throws Exception {
        var line = new EstimateLine("k", "1", null, List.of(), "Wall", "m2", null, null, null, null, null, null, null, null, null);
        var tree = mapper.readTree(mapper.writeValueAsString(line));
        assertThat(tree.has("rate")).isTrue();
        assertThat(tree.get("rate").isNull()).isTrue();
        assertThat(tree.get("amount").isNull()).isTrue();
        assertThat(tree.get("quantity").isNull()).isTrue();
        assertThat(tree.has("source")).isFalse();
        assertThat(tree.has("itemCode")).isFalse();
        var estimate = new Estimate(UUID.randomUUID(), null, null, null, LocalDate.of(2026, 12, 1), "EUR", null, Map.of(), true, List.of(line),
                List.of(), new Totals(Map.of(), "0.00", null, null, 1), List.of());
        var written = mapper.readTree(mapper.writeValueAsString(estimate));
        assertThat(written.get("revisionId").isNull()).isTrue();
        assertThat(Lenient.text(written.get("date"))).isEqualTo("2026-12-01");
        assertThat(written.get("totals").get("gross").isNull()).isTrue();
    }

    @Test
    void aFrozenSnapshotReadsBackAsWritten() {
        var snapshot = new Estimates.Snapshot(
                List.of(new RateEntry(UUID.randomUUID(), "330.10", "Brick", "m2", "12.50", "EUR", LocalDate.of(2026, 1, 1), OffsetDateTime.parse("2026-01-02T10:00:00Z"))),
                List.of(new Remembered("acme", "330.10", "", "m2", UUID.randomUUID(), "P-1", "m2", "10.00", LocalDate.of(2026, 1, 15), "2026 general", "EUR")));
        var read = json.read(json.tree(snapshot).toString(), Estimates.Snapshot.class);
        assertThat(read).isEqualTo(snapshot);
    }

    @Test
    void settingsAndRequestsReadAsTheContractWritesThem() throws Exception {
        assertThat(json.read("{\"stalePriceMonths\":6}", ModuleSettings.class).withDefaults())
                .isEqualTo(new ModuleSettings(true, false, false, 6));
        var batch = mapper.readValue("{\"lines\":[{\"lineKey\":\"a\",\"rate\":null},{\"lineKey\":\"b\",\"pricebookItemId\":\"" + UUID.randomUUID()
                + "\",\"confirmUnitMismatch\":true}]}", EstimateLinesBatch.class);
        assertThat(batch.lines()).hasSize(2);
        assertThat(batch.lines().get(0).rate()).isNull();
        assertThat(batch.lines().get(1).confirmUnitMismatch()).isTrue();
        assertThat(EstimateMath.amount(new BigDecimal("2.5"), new BigDecimal("4"))).isEqualByComparingTo("10.00");
    }
}
