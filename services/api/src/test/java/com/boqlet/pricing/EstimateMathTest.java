package com.boqlet.pricing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.pricing.EstimateMath.Line;
import com.boqlet.pricing.EstimateMath.Price;
import com.boqlet.pricing.PricingApi.PriceSource;
import com.boqlet.pricing.PricingApi.SectionRef;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;

/** D-60 / F20 §2: the estimate's arithmetic, without a database. */
class EstimateMathTest {
    private static final LocalDate TODAY = LocalDate.of(2026, 12, 1);
    private static final SectionRef WALLS = new SectionRef("2", "Walls");
    private static final SectionRef BRICK = new SectionRef("2.1", "Brick");
    private static final SectionRef FLOORS = new SectionRef("3", "Floors");

    private static Line line(String key, List<SectionRef> path, String unit, String quantity) {
        return new Line(key, key, path.isEmpty() ? null : path.getLast().code(), path, "Line " + key, unit,
                quantity == null ? null : new BigDecimal(quantity));
    }

    private static Price rate(String rate, LocalDate date) {
        return new Price(EstimateMath.parseRate(rate), PriceSource.rateList(), date, false, null);
    }

    @Test
    void amountsAreRateTimesTheRunsQuantityRoundedHalfUpPerLineAndSumUpEveryLevel() {
        var lines = List.of(line("a", List.of(WALLS, BRICK), "m2", "10.005"), line("b", List.of(WALLS), "m", "3"),
                line("c", List.of(FLOORS), "m2", "2"), line("d", List.of(), "pcs", "1"));
        var priced = EstimateMath.price(lines, Map.of("a", rate("10", TODAY), "b", rate("2.5", TODAY), "c", rate("1.25", TODAY)),
                Set.of(), null, TODAY, 12);
        assertThat(priced.lines()).extracting(l -> l.amount()).containsExactly("100.05", "7.50", "2.50", null);
        assertThat(priced.sections()).extracting(s -> s.path() + "=" + s.net() + "/" + s.unpricedLines())
                .containsExactly("2=107.55/0", "2/2.1=100.05/0", "3=2.50/0", "~=0.00/1");
        assertThat(priced.totals().net()).isEqualTo("110.05");
        assertThat(priced.totals().unpricedLines()).isEqualTo(1);
        assertThat(priced.totals().tax()).isNull();
        assertThat(priced.totals().gross()).isNull();
    }

    @Test
    void aLineToConfirmHasARateButNoAmount() {
        var priced = EstimateMath.price(List.of(line("a", List.of(WALLS), "m2", null)), Map.of("a", rate("10", TODAY)),
                Set.of(), null, TODAY, 12);
        assertThat(priced.lines().getFirst().rate()).isEqualTo("10.00");
        assertThat(priced.lines().getFirst().amount()).isNull();
        assertThat(priced.totals().net()).isEqualTo("0.00");
        assertThat(priced.totals().unpricedLines()).isZero();
    }

    @Test
    void taxIsAPercentageOfTheNetTotal() {
        var priced = EstimateMath.price(List.of(line("a", List.of(), "m2", "3")), Map.of("a", rate("33.33", TODAY)),
                Set.of(), new BigDecimal("20"), TODAY, 12);
        assertThat(priced.totals().net()).isEqualTo("99.99");
        assertThat(priced.totals().tax()).isEqualTo("20.00");
        assertThat(priced.totals().gross()).isEqualTo("119.99");
    }

    @Test
    void aPriceOlderThanTheOrgsAgeIsStaleAndAnotherCurrencyIsFlaggedUnpriced() {
        var priced = EstimateMath.price(List.of(line("a", List.of(), "m2", "1"), line("b", List.of(), "m2", "1")),
                Map.of("a", rate("5", TODAY.minusMonths(13))), Set.of("b"), null, TODAY, 12);
        assertThat(priced.lines().get(0).stale()).isTrue();
        assertThat(priced.lines().get(0).otherCurrency()).isNull();
        assertThat(priced.lines().get(1).otherCurrency()).isTrue();
        assertThat(priced.lines().get(1).rate()).isNull();
    }

    @Test
    void ratesAreDecimalNumbersOfZeroOrMoreWithAtMostFourDecimals() {
        assertThat(EstimateMath.parseRate("12.5")).isEqualByComparingTo("12.5");
        assertThat(EstimateMath.parseRate(" 0 ")).isEqualByComparingTo("0");
        assertThat(EstimateMath.text(EstimateMath.parseRate("3.125"))).isEqualTo("3.125");
        // QA BUG-110: the API takes a plain number; a comma is refused, never read as a decimal mark ("1,250" was 1.25).
        for (String wrong : new String[] {"-1", "1e3", "1.23456", "", "abc", "1,234.5", "1,250", "12,5", ".5", "5."}) {
            assertThatThrownBy(() -> EstimateMath.parseRate(wrong)).isInstanceOf(IllegalArgumentException.class);
        }
        assertThatThrownBy(() -> EstimateMath.parsePercent("100.5")).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void unitsMatchWhateverTheirSpelling() {
        assertThat(EstimateMath.unitKey(" M² ")).isEqualTo(EstimateMath.unitKey("m2")).isEqualTo(EstimateMath.unitKey("m^2"));
        assertThat(EstimateMath.unitKey("m³")).isEqualTo("m3");
        assertThat(EstimateMath.unitKey("m2")).isNotEqualTo(EstimateMath.unitKey("m3"));
    }
}
