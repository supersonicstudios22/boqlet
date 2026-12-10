package com.boqlet.pricing;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.boqlet.pricing.OfferMath.Frozen;
import java.io.ByteArrayInputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.zip.ZipInputStream;
import org.junit.jupiter.api.Test;

/**
 * F11's acceptance criterion "An offer Excel filled in LibreOffice and in Excel imports with 100% matched lines" (D-63):
 * the request workbook (`RequestWorkbook`) and the rows the engine's table reader gives back for it, as each program saves
 * it: Excel's .xlsx (numbers as numbers, the hidden key column kept), LibreOffice's .csv in a locale with a decimal comma
 * (rates as text, `;` split by the reader), and a sheet where the key column was deleted (matched by position number).
 */
class OfferImportTest {
    private static final List<Frozen> LINES = List.of(
            new Frozen("wall | ext | 0.2", "1.1", "B.01", List.of(), "External wall 200 mm", "m2", new BigDecimal("120.5"), "unchanged"),
            new Frozen("slab | gf", "1.2", "B.02", List.of(), "Ground slab", "m3", new BigDecimal("33"), "unchanged"),
            new Frozen("door | d1", "2.1", "C.01", List.of(), "Door D1", "pcs", new BigDecimal("4"), "unchanged"),
            new Frozen("note | tbc", "2.2", null, List.of(), "Allowance, quantity to be confirmed", "item", null, "unchanged"));

    private static List<String> row(String... cells) {
        return List.of(cells);
    }

    @Test
    void excelsXlsxMatchesEveryLineByTheHiddenKey() {
        // As openpyxl reads the saved workbook: number cells as plain decimals, the hidden column A still there.
        var rows = new ArrayList<List<String>>();
        rows.add(row("Line key", "No.", "Code", "Description", "Unit", "Quantity", "Rate", "Note"));
        rows.add(row("wall | ext | 0.2", "1.1", "B.01", "External wall 200 mm", "m2", "120.5", "48.75", ""));
        rows.add(row("slab | gf", "1.2", "B.02", "Ground slab", "m3", "33", "120", "C30/37"));
        rows.add(row("door | d1", "2.1", "C.01", "Door D1", "pcs", "4", "455.333333333", ""));
        rows.add(row("note | tbc", "2.2", "", "Allowance, quantity to be confirmed", "item", "", "1500", ""));
        var result = OfferImport.read(rows, LINES);
        assertThat(result.report().matched()).isEqualTo(4);
        assertThat(result.report().rows()).isEqualTo(4);
        assertThat(result.report().unknownRows()).isEmpty();
        assertThat(result.report().invalid()).isEmpty();
        assertThat(result.rates().get("wall | ext | 0.2")).isEqualByComparingTo("48.75");
        // A formula's long decimal is rounded to the rate's 4 decimals.
        assertThat(result.rates().get("door | d1")).isEqualByComparingTo("455.3333");
        assertThat(result.notes()).containsEntry("slab | gf", "C30/37");
    }

    @Test
    void libreOfficesCsvWithDecimalCommasMatchesEveryLine() {
        var rows = new ArrayList<List<String>>();
        rows.add(row("Line key", "No.", "Code", "Description", "Unit", "Quantity", "Rate", "Note"));
        rows.add(row("wall | ext | 0.2", "1.1", "B.01", "External wall 200 mm", "m2", "120,5", "48,75", ""));
        rows.add(row("slab | gf", "1.2", "B.02", "Ground slab", "m3", "33", "1.250,50", ""));
        rows.add(row("door | d1", "2.1", "C.01", "Door D1", "pcs", "4", "€ 455,00", ""));
        rows.add(row("note | tbc", "2.2", "", "Allowance", "item", "", "", "by agreement"));
        rows.add(row("", "", "", "", "", "", "", ""));
        var result = OfferImport.read(rows, LINES);
        assertThat(result.report().matched()).isEqualTo(4);
        assertThat(result.report().unknownRows()).isEmpty();
        assertThat(result.rates().get("slab | gf")).isEqualByComparingTo("1250.50");
        assertThat(result.rates().get("door | d1")).isEqualByComparingTo("455");
        assertThat(result.rates()).doesNotContainKey("note | tbc");
        assertThat(result.notes()).containsEntry("note | tbc", "by agreement");
    }

    @Test
    void withoutTheKeyColumnAUniquePositionNumberMatches() {
        var rows = new ArrayList<List<String>>();
        rows.add(row("Offer from Acme"));
        rows.add(row("No.", "Description", "Unit", "Rate"));
        rows.add(row("1.1", "External wall", "m2", "48"));
        rows.add(row("2.1", "Door", "pcs", "455"));
        rows.add(row("9.9", "Something else", "m", "1"));
        rows.add(row("2.1", "Door", "pcs", "abc"));
        var result = OfferImport.read(rows, LINES);
        assertThat(result.report().matched()).isEqualTo(3);
        assertThat(result.report().unknownRows()).containsExactly(5);
        assertThat(result.report().invalid()).hasSize(1);
        assertThat(result.report().invalid().getFirst().row()).isEqualTo(6);
        assertThat(result.rates()).containsOnlyKeys("wall | ext | 0.2", "door | d1");
    }

    @Test
    void aFileWithoutARateColumnIsRefused() {
        assertThatThrownBy(() -> OfferImport.read(List.of(row("Ref", "Description"), row("1", "x")), LINES))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void ratesAreReadAsSpreadsheetsWriteThem() {
        assertThat(OfferImport.parse("12.5")).isEqualByComparingTo("12.5");
        assertThat(OfferImport.parse("12,5")).isEqualByComparingTo("12.5");
        assertThat(OfferImport.parse("1,234.50")).isEqualByComparingTo("1234.5");
        assertThat(OfferImport.parse("1.234,50")).isEqualByComparingTo("1234.5");
        assertThat(OfferImport.parse("1 234,5 RSD")).isEqualByComparingTo("1234.5");
        assertThat(OfferImport.parse("1.234.567")).isEqualByComparingTo("1234567");
        assertThatThrownBy(() -> OfferImport.parse("-3")).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> OfferImport.parse("n/a")).isInstanceOf(IllegalArgumentException.class);
        // QA BUG-110: one mark before three digits is 1250 by one vendor's format and 1.25 by another's.
        for (String twoWays : new String[] {"1,250", "12.500", "125,000"}) {
            assertThatThrownBy(() -> OfferImport.parse(twoWays)).as(twoWays).isInstanceOf(IllegalArgumentException.class);
        }
        assertThat(OfferImport.parse("1250.125")).isEqualByComparingTo("1250.125");
        assertThat(OfferImport.parse("0,125")).isEqualByComparingTo("0.125");
    }

    @Test
    void anExchangeRateIsAPlainNumberAndACommaIsRefused() {
        assertThat(Offers.exchangeRate("117.25")).isEqualByComparingTo("117.25");
        // QA BUG-110: "1,250" was stored as 1.25.
        for (String wrong : new String[] {"1,250", "117,25", "0", "abc"}) {
            assertThatThrownBy(() -> Offers.exchangeRate(wrong)).as(wrong).isInstanceOf(RuntimeException.class);
        }
    }

    @Test
    void theRequestWorkbookIsAProtectedSheetWithAHiddenKeyAndOpenRateAndNoteColumns() throws Exception {
        byte[] file = RequestWorkbook.write("Shell & core <phase 1>", LINES, Map.of("slab | gf", new BigDecimal("120.0000")),
                Map.of("slab | gf", "C30/37"));
        var parts = new HashMap<String, String>();
        try (var zip = new ZipInputStream(new ByteArrayInputStream(file))) {
            for (var entry = zip.getNextEntry(); entry != null; entry = zip.getNextEntry()) {
                parts.put(entry.getName(), new String(zip.readAllBytes(), StandardCharsets.UTF_8));
            }
        }
        assertThat(parts).containsKeys("[Content_Types].xml", "_rels/.rels", "xl/workbook.xml", "xl/_rels/workbook.xml.rels",
                "xl/styles.xml", "xl/worksheets/sheet1.xml");
        String sheet = parts.get("xl/worksheets/sheet1.xml");
        assertThat(sheet).contains("<col min=\"1\" max=\"1\" width=\"0\" hidden=\"1\" customWidth=\"1\"/>");
        assertThat(sheet).contains("<sheetProtection sheet=\"1\"");
        assertThat(sheet).contains("<t xml:space=\"preserve\">wall | ext | 0.2</t>");
        // The rate typed before is in its open cell (style 1); quantities are numbers; an empty rate cell is open too.
        assertThat(sheet).contains("<c r=\"G3\" s=\"1\"><v>120.0000</v></c>");
        assertThat(sheet).contains("<c r=\"F2\"><v>120.5</v></c>");
        assertThat(sheet).contains("<c r=\"G2\" s=\"1\"/>");
        assertThat(parts.get("xl/styles.xml")).contains("<protection locked=\"0\"/>");
        assertThat(parts.get("xl/workbook.xml")).contains("name=\"Shell &amp; core &lt;phase 1&gt;\"");
        // The header row is the one the import reads back.
        assertThat(sheet).contains(">Line key<").contains(">Rate<").contains(">Note<");
    }
}
