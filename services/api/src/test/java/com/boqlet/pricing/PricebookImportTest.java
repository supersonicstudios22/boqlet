package com.boqlet.pricing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.pricing.EstimateMath.Line;
import com.boqlet.pricing.PricebookImport.Existing;
import com.boqlet.pricing.PricingApi.SectionRef;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.Test;

/** F20 section 1 "Excel" and F20-AC1: an upload is proposed changes against the pricebook, exactly the changed items. */
class PricebookImportTest {
    private static final LocalDate DATE = LocalDate.of(2026, 1, 15);

    private static List<List<String>> file(int items, int... changed) {
        var rows = new ArrayList<List<String>>();
        rows.add(List.of("Price list 2026"));
        rows.add(List.of("Ref", "Description", "Unit", "Rate", "Trade", "Price date", "Notes"));
        for (int i = 1; i <= items; i++) {
            boolean change = false;
            for (int c : changed) change |= c == i;
            rows.add(List.of("R-" + i, "Item " + i, i % 2 == 0 ? "m2" : "m3", change ? (i + 1) + ".75" : i + ".5", "Masonry", "", ""));
        }
        return rows;
    }

    private static List<Existing> pricebook(int items) {
        var existing = new ArrayList<Existing>();
        for (int i = 1; i <= items; i++) {
            existing.add(new Existing(UUID.nameUUIDFromBytes(("R-" + i).getBytes(java.nio.charset.StandardCharsets.UTF_8)), "R-" + i, "Item " + i, i % 2 == 0 ? "m2" : "m3",
                    new BigDecimal(i + ".5"), "Masonry", DATE, ""));
        }
        return existing;
    }

    @Test
    void aFirstUploadOf500ItemsProposesThemAllAsNew() {
        var result = PricebookImport.diff(file(500), List.of(), NumberMarks.DEFAULT);
        assertThat(result.upsert()).hasSize(500).allMatch(item -> item.id() == null);
        assertThat(result.summary().added()).isEqualTo(500);
        assertThat(result.delete()).isEmpty();
        assertThat(result.problems()).isEmpty();
        assertThat(result.upsert().getFirst()).satisfies(item -> {
            assertThat(item.ref()).isEqualTo("R-1");
            assertThat(item.rate()).isEqualTo("1.50");
            assertThat(item.unit()).isEqualTo("m3");
        });
    }

    @Test
    void aLaterUploadWithThreeChangedRatesShowsExactlyThoseThree() {
        var result = PricebookImport.diff(file(500, 7, 250, 499), pricebook(500), NumberMarks.DEFAULT);
        assertThat(result.summary().added()).isZero();
        assertThat(result.summary().changed()).isEqualTo(3);
        assertThat(result.summary().removed()).isZero();
        assertThat(result.upsert()).extracting(item -> item.ref() + "=" + item.rate()).containsExactly("R-7=8.75", "R-250=251.75", "R-499=500.75");
        assertThat(result.upsert()).allMatch(item -> item.id() != null);
    }

    @Test
    void itemsTheFileLacksAreProposedForRemovalAndUnreadableRowsAreProblemsThatRemoveNothing() {
        var rows = file(3);
        rows.set(3, List.of("R-2", "Item 2", "m2", "abc", "", "", ""));
        var result = PricebookImport.diff(rows, pricebook(4), NumberMarks.DEFAULT);
        assertThat(result.problems()).extracting(p -> p.row() + ":" + p.column()).containsExactly("4:Rate");
        assertThat(result.delete()).containsExactly(UUID.nameUUIDFromBytes("R-4".getBytes(java.nio.charset.StandardCharsets.UTF_8)));
        assertThat(result.upsert()).isEmpty();
    }

    @Test
    void withoutARefAnItemIsItsDescriptionAndUnitAndHeadersMayBeInOtherWords() {
        var rows = List.of(List.of("Opis", "Jedinica", "Cena", "Datum"), List.of("Brick wall ", "M²", "12,5", "31.3.2026"),
                List.of("brick wall", "m2", "1", ""));
        var existing = List.of(new Existing(UUID.randomUUID(), "", "Brick wall", "m2", new BigDecimal("12.5"), "", DATE, ""));
        var result = PricebookImport.diff(rows, existing, NumberMarks.of(",", "."));
        // The first row is the item (the date changes it), the second the same item again: a problem, not a second item.
        assertThat(result.summary().changed()).isEqualTo(1);
        assertThat(result.upsert().getFirst().priceDate()).isEqualTo(LocalDate.of(2026, 3, 31));
        assertThat(result.problems()).extracting(p -> p.row()).containsExactly(3);
    }

    @Test
    void ratesAreReadInTheFirmsNumberFormatAndOneThatReadsTwoWaysIsAProblem() {
        // QA BUG-110: "1,250" was read as 1.25 whatever the firm's format.
        var point = NumberMarks.of(".", ",");
        var comma = NumberMarks.of(",", ".");
        assertThat(EstimateMath.parseFileRate("1,250", point)).isEqualByComparingTo("1250");
        assertThat(EstimateMath.parseFileRate("1,250.5", point)).isEqualByComparingTo("1250.5");
        assertThat(EstimateMath.parseFileRate("1.250,5", comma)).isEqualByComparingTo("1250.5");
        assertThat(EstimateMath.parseFileRate("12,5", comma)).isEqualByComparingTo("12.5");
        // A number cell, or the pricebook's own CSV (4 decimals), reads one way in any format.
        assertThat(EstimateMath.parseFileRate("1250.5", comma)).isEqualByComparingTo("1250.5");
        assertThat(EstimateMath.parseFileRate("1.2500", comma)).isEqualByComparingTo("1.25");
        assertThat(EstimateMath.parseFileRate("1 250,5", comma)).isEqualByComparingTo("1250.5");
        for (String wrong : new String[] {"12,5", "1,25", "0,250"}) {
            assertThatThrownBy(() -> EstimateMath.parseFileRate(wrong, point)).as(wrong).isInstanceOf(IllegalArgumentException.class);
        }
        // 1250 as the firm writes it, 1.25 as a program does: refused, never guessed.
        assertThatThrownBy(() -> EstimateMath.parseFileRate("1.250", comma)).isInstanceOf(IllegalArgumentException.class);
        var rows = List.of(List.of("Description", "Unit", "Rate"), List.of("Brick wall", "m2", "1,250"));
        assertThat(PricebookImport.diff(rows, List.of(), point).upsert().getFirst().rate()).isEqualTo("1250.00");
    }

    @Test
    void aFileWithoutDescriptionUnitAndRateColumnsIsRefused() {
        assertThatThrownBy(() -> PricebookImport.diff(List.of(List.of("Code", "Name")), List.of(), NumberMarks.DEFAULT))
                .isInstanceOf(IllegalArgumentException.class).hasMessage(PricebookImport.COLUMNS_NEEDED);
    }

    @Test
    void aLineIsRememberedByItsItemNumberAndUnitOrWithoutOneByItsTextAndUnit() {
        var coded = new Line("k1", "2.1", "330.10", List.of(new SectionRef("330", "Walls")), "Brick wall", "m²", BigDecimal.ONE);
        var plain = new Line("k2", "1", null, List.of(), "  Brick   WALL ", "m2", BigDecimal.ONE);
        assertThat(PriceMatches.key(coded, "acme")).isEqualTo(new PriceMatches.Key("acme", "330.10", "", "m2"));
        assertThat(PriceMatches.key(plain, "acme")).isEqualTo(new PriceMatches.Key("", "", "brick wall", "m2"));
        // Another project, the same item number: the same key.
        var elsewhere = new Line("other", "7.4", "330.10", List.of(), "Wall, brick", "m2", BigDecimal.TEN);
        assertThat(PriceMatches.key(elsewhere, "acme")).isEqualTo(PriceMatches.key(coded, "acme"));
    }
}
