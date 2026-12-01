package com.boqlet.pricing;

import static org.assertj.core.api.Assertions.assertThat;

import com.boqlet.pricing.OfferMath.Frozen;
import com.boqlet.pricing.OfferMath.Submitted;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/**
 * F11's arithmetic (D-63): an update's line changes, rates carried over by line key and unit (BR-43), totals of rounded
 * amounts (BR-47), and the comparison: lowest and median per line, deviation from the median, missing rates, ranking.
 */
class OfferMathTest {
    private static Frozen line(String key, String unit, String quantity) {
        return new Frozen(key, key.toUpperCase(java.util.Locale.ROOT), "C-" + key, List.of(), "Item " + key, unit, quantity == null ? null : new BigDecimal(quantity), "unchanged");
    }

    private static Map<String, BigDecimal> rates(Object... pairs) {
        var result = new java.util.HashMap<String, BigDecimal>();
        for (int i = 0; i < pairs.length; i += 2) result.put((String) pairs[i], new BigDecimal((String) pairs[i + 1]));
        return result;
    }

    @Test
    void anUpdateIsAddedRemovedAndChangedLinesByKey() {
        var before = List.of(line("a", "m2", "10"), line("b", "m3", "2"), line("c", "pcs", "4"));
        var after = List.of(line("a", "m2", "10"), line("b", "m3", "2.5"), line("d", "m", "7"));
        var diff = OfferMath.diff(before, after);
        assertThat(diff.added()).containsExactly("d");
        assertThat(diff.removed()).containsExactly("c");
        assertThat(diff.changed()).containsExactly("b");
        assertThat(OfferMath.marked(before, after)).extracting(Frozen::change).containsExactly("unchanged", "changed", "added");
        // 10 and 10.000 are the same quantity; m² is m2.
        assertThat(OfferMath.diff(List.of(line("a", "m²", "10")), List.of(line("a", "m2", "10.000"))).changed()).isEmpty();
    }

    @Test
    void ratesCarryOverByLineKeyAndUnitOnly() {
        var before = List.of(line("a", "m2", "10"), line("b", "m3", "2"), line("c", "pcs", "4"));
        var after = List.of(line("a", "m²", "12"), line("b", "m2", "2"), line("d", "m", "7"));
        var carried = OfferMath.carry(before, rates("a", "5.5", "b", "80", "c", "3"), after);
        // a: same key and unit (m² = m2), quantity changed: carried; b: unit changed: dropped; c: gone; d: new.
        assertThat(carried).containsOnlyKeys("a");
        assertThat(carried.get("a")).isEqualByComparingTo("5.5");
    }

    @Test
    void totalsAreSumsOfRoundedAmountsAndCountMissingRates() {
        var lines = List.of(line("a", "m2", "3.333"), line("b", "m3", "1.005"), line("c", "pcs", null));
        var r = rates("a", "1.0000", "b", "1.0000");
        // 3.333 → 3.33, 1.005 → 1.01 (half-up), each rounded before the sum.
        assertThat(OfferMath.total(lines, r)).isEqualByComparingTo("4.34");
        assertThat(OfferMath.missing(lines, rates("a", "1"))).isEqualTo(1);
        assertThat(OfferMath.total(lines, Map.of())).isNull();
    }

    @Test
    void theMedianOfAnEvenCountIsTheMeanOfTheMiddleTwo() {
        assertThat(OfferMath.median(List.of(new BigDecimal("4"), new BigDecimal("1"), new BigDecimal("3")))).isEqualByComparingTo("3");
        assertThat(OfferMath.median(List.of(new BigDecimal("4"), new BigDecimal("1"), new BigDecimal("3"), new BigDecimal("2"))))
                .isEqualByComparingTo("2.5");
        assertThat(OfferMath.median(List.of())).isNull();
    }

    @Test
    void theComparisonShowsEveryVendorsRatesLowestMedianTheEstimateAndRanksByTotal() {
        var lines = List.of(line("a", "m2", "10"), line("b", "m3", "2"), line("c", "pcs", "4"));
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        UUID third = UUID.randomUUID();
        var now = OffsetDateTime.now(java.time.ZoneOffset.UTC);
        var vendors = List.of(
                new Submitted(first, "Alpha", UUID.randomUUID(), rates("a", "10", "b", "100", "c", "5"), Map.of("b", "incl. pump"), now, null, "", ""),
                new Submitted(second, "Beta", UUID.randomUUID(), rates("a", "12", "b", "90", "c", "6"), Map.of(), now, null, "", ""),
                // Gamma leaves c out (a partial offer) and is far above the median on a.
                new Submitted(third, "Gamma", UUID.randomUUID(), rates("a", "30", "b", "95"), Map.of(), now, null, "", ""));
        var comparison = OfferMath.compare(UUID.randomUUID(), 0, "EUR", new BigDecimal("30"), lines, vendors, rates("a", "11", "b", "92"), false);

        var a = comparison.lines().get(0);
        assertThat(a.lowest()).isEqualTo("10.00");
        assertThat(a.median()).isEqualTo("12.00");
        assertThat(a.estimate()).isEqualTo("11.00");
        assertThat(a.rates()).extracting(r -> r.amount()).containsExactly("100.00", "120.00", "300.00");
        assertThat(a.rates().get(0).flags()).containsExactly("lowest");
        assertThat(a.rates().get(2).flags()).containsExactly("deviates");
        assertThat(comparison.lines().get(1).rates().get(0).flags()).contains("note");
        var c = comparison.lines().get(2);
        assertThat(c.rates().get(2).rate()).isNull();
        assertThat(c.rates().get(2).flags()).containsExactly("missing");
        assertThat(c.median()).isEqualTo("5.50");

        // Totals: Alpha 100 + 200 + 20 = 320; Beta 120 + 180 + 24 = 324; Gamma 300 + 190 = 490, incomplete: ranked last.
        assertThat(comparison.vendors()).extracting(v -> v.total()).containsExactly("320.00", "324.00", "490.00");
        assertThat(comparison.vendors()).extracting(v -> v.rank()).containsExactly(1, 2, 3);
        assertThat(comparison.vendors()).extracting(v -> v.complete()).containsExactly(true, true, false);
        assertThat(comparison.estimateTotal()).isEqualTo("294.00");
    }

    @Test
    void fillingMissingRatesWithTheMedianIsAViewMarkedFilled() {
        var lines = List.of(line("a", "m2", "10"), line("c", "pcs", "4"));
        UUID first = UUID.randomUUID();
        UUID second = UUID.randomUUID();
        var vendors = List.of(
                new Submitted(first, "Alpha", UUID.randomUUID(), rates("a", "10", "c", "5"), Map.of(), null, null, "", ""),
                new Submitted(second, "Beta", UUID.randomUUID(), rates("a", "12"), Map.of(), null, null, "", ""));
        var filled = OfferMath.compare(UUID.randomUUID(), 1, "EUR", new BigDecimal("30"), lines, vendors, Map.of(), true);
        var c = filled.lines().get(1).rates().get(1);
        assertThat(c.rate()).isEqualTo("5.00");
        assertThat(c.filled()).isTrue();
        assertThat(c.flags()).containsExactly("missing");
        // Beta's total counts the median (120 + 20) for the view, but the offer stays incomplete.
        assertThat(filled.vendors().get(1).total()).isEqualTo("140.00");
        assertThat(filled.vendors().get(1).complete()).isFalse();
        assertThat(filled.estimateTotal()).isNull();
    }
}
