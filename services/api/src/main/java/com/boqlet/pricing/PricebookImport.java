package com.boqlet.pricing;

import com.boqlet.pricing.PricingApi.ImportProblem;
import com.boqlet.pricing.PricingApi.ImportResult;
import com.boqlet.pricing.PricingApi.ImportSummary;
import com.boqlet.pricing.PricingApi.PricebookItemInput;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * F20 §1 "Excel": a filled pricebook file (its rows as text, read by the engine's table reader) against the pricebook's
 * items, as proposed changes for review: new and changed items, items the file doesn't have, problems by row and
 * column. Nothing is saved here. An item is the same when its Ref is; without a Ref, when its description and unit
 * are. Pure, so it is tested without a database (PricebookImportTest).
 */
final class PricebookImport {
    static final int MAX_ROWS = 20_000;
    static final String COLUMNS_NEEDED = "The file needs the columns Description, Unit and Rate (Ref, Trade, Price date and Notes are optional).";
    private static final Map<String, Pattern> HEADERS = new LinkedHashMap<>();

    static {
        HEADERS.put("ref", Pattern.compile("ref|reference|code|item( no\\.?| number)?|no\\.?|nr\\.?|pos(ition)?|šifra|sifra|art(ikel)?( ?nr\\.?)?"));
        HEADERS.put("description", Pattern.compile("description|desc|text|item text|opis|naziv|beschreibung|kurztext|désignation|descripción"));
        HEADERS.put("unit", Pattern.compile("unit|units|uom|u\\.?m\\.?|jedinica( mere)?|j\\.?m\\.?|jed\\.?|einheit|me|unité|unidad"));
        HEADERS.put("rate", Pattern.compile("rate|unit rate|price|unit price|cena|jedinična cena|jed\\.? cena|preis|einheitspreis|ep|prix|prix unitaire|precio"));
        HEADERS.put("trade", Pattern.compile("trade|trades|category|kategorija|vrsta radova|gewerk"));
        HEADERS.put("priceDate", Pattern.compile("price date|date|datum|datum cene|preisdatum"));
        HEADERS.put("notes", Pattern.compile("notes?|remarks?|comments?|napomena|bemerkung"));
    }

    private static final Map<String, String> LABELS = Map.of("ref", "Ref", "description", "Description", "unit", "Unit",
            "rate", "Rate", "trade", "Trade", "priceDate", "Price date", "notes", "Notes");
    private static final DateTimeFormatter DOTTED = DateTimeFormatter.ofPattern("d.M.uuuu");

    private PricebookImport() {}

    /** An item of the pricebook as the import compares it. */
    record Existing(java.util.UUID id, String ref, String description, String unit, BigDecimal rate, String trade,
                    LocalDate priceDate, String notes) {}

    /** The header row (0-based) and the column of each field found; null without Description, Unit and Rate. */
    record Header(int row, Map<String, Integer> columns) {}

    static Header header(List<List<String>> rows) {
        for (int r = 0; r < Math.min(rows.size(), 30); r++) {
            var columns = new HashMap<String, Integer>();
            List<String> cells = rows.get(r);
            for (int c = 0; c < cells.size(); c++) {
                String cell = normal(cells.get(c));
                for (var field : HEADERS.entrySet()) {
                    if (!columns.containsKey(field.getKey()) && !columns.containsValue(c) && field.getValue().matcher(cell).matches()) {
                        columns.put(field.getKey(), c);
                    }
                }
            }
            if (columns.containsKey("description") && columns.containsKey("unit") && columns.containsKey("rate")) return new Header(r, columns);
        }
        return null;
    }

    /**
     * The file's changes against the pricebook. Rates are read in the owning firm's number format (`marks`; QA
     * BUG-110), or for a vendor's pricebook (null) as an offer file's are ({@link OfferImport#parse}).
     */
    static ImportResult diff(List<List<String>> rows, List<Existing> existing, NumberMarks marks) {
        var header = header(rows);
        if (header == null) throw new IllegalArgumentException(COLUMNS_NEEDED);
        if (rows.size() - header.row() - 1 > MAX_ROWS) throw new IllegalArgumentException("A pricebook file has at most 20000 rows.");
        var byRef = new HashMap<String, Existing>();
        var byText = new HashMap<String, Existing>();
        for (Existing item : existing) {
            if (!item.ref().isBlank()) byRef.putIfAbsent(item.ref().strip(), item);
            else byText.putIfAbsent(textKey(item.description(), item.unit()), item);
        }
        var upsert = new ArrayList<PricebookItemInput>();
        var problems = new ArrayList<ImportProblem>();
        var matched = new HashSet<java.util.UUID>();
        var seen = new HashSet<String>();
        int added = 0;
        int changed = 0;
        for (int r = header.row() + 1; r < rows.size(); r++) {
            List<String> row = rows.get(r);
            int number = r + 1;
            if (row.stream().allMatch(cell -> cell == null || cell.isBlank())) continue;
            String ref = cell(row, header, "ref");
            String description = cell(row, header, "description");
            String unit = cell(row, header, "unit");
            String rateText = cell(row, header, "rate").replace(" ", "").replace("\u00a0", "").replace("\u202f", "");
            var rowProblems = new ArrayList<ImportProblem>();
            if (description.isEmpty()) rowProblems.add(new ImportProblem(number, LABELS.get("description"), "The description is empty."));
            if (unit.isEmpty()) rowProblems.add(new ImportProblem(number, LABELS.get("unit"), "The unit is empty."));
            BigDecimal rate = null;
            try {
                rate = marks != null ? EstimateMath.parseFileRate(rateText, marks) : OfferImport.parse(rateText);
            } catch (IllegalArgumentException wrong) {
                rowProblems.add(new ImportProblem(number, LABELS.get("rate"), rateText.isEmpty() ? "The rate is empty." : wrong.getMessage()));
            }
            LocalDate priceDate = null;
            String dateText = cell(row, header, "priceDate");
            if (!dateText.isEmpty()) {
                priceDate = date(dateText);
                if (priceDate == null) rowProblems.add(new ImportProblem(number, LABELS.get("priceDate"), "Write the date as 2026-03-31 or 31.3.2026."));
            }
            String key = ref.isEmpty() ? "text:" + textKey(description, unit) : "ref:" + ref;
            if (rowProblems.isEmpty() && !seen.add(key)) {
                rowProblems.add(new ImportProblem(number, LABELS.get(ref.isEmpty() ? "description" : "ref"), "The same item is in the file twice."));
            }
            if (!rowProblems.isEmpty()) {
                problems.addAll(rowProblems);
                // A row that can't be read doesn't remove the item it names.
                Existing named = ref.isEmpty() ? byText.get(textKey(description, unit)) : byRef.get(ref);
                if (named != null) matched.add(named.id());
                continue;
            }
            String trade = cell(row, header, "trade");
            String notes = cell(row, header, "notes");
            Existing before = ref.isEmpty() ? byText.get(textKey(description, unit)) : byRef.get(ref);
            if (before == null) {
                added++;
                upsert.add(new PricebookItemInput(null, ref, description, unit, EstimateMath.text(rate), trade, null, priceDate, notes));
                continue;
            }
            matched.add(before.id());
            boolean same = before.description().equals(description) && before.unit().equals(unit) && before.rate().compareTo(rate) == 0
                    && before.trade().equals(trade) && before.notes().equals(notes)
                    && (priceDate == null || priceDate.equals(before.priceDate()));
            if (!same) {
                changed++;
                upsert.add(new PricebookItemInput(before.id(), ref, description, unit, EstimateMath.text(rate), trade, null, priceDate, notes));
            }
        }
        var delete = existing.stream().map(Existing::id).filter(id -> !matched.contains(id)).toList();
        return new ImportResult(List.copyOf(upsert), delete, new ImportSummary(added, changed, delete.size()), List.copyOf(problems));
    }

    static String textKey(String description, String unit) {
        return normal(description) + "\u0000" + EstimateMath.unitKey(unit);
    }

    /** Lower case, one space between words, no trailing colon: how headers and texts are compared. */
    static String normal(String text) {
        if (text == null) return "";
        String plain = text.strip().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        return plain.endsWith(":") ? plain.substring(0, plain.length() - 1).strip() : plain;
    }

    private static String cell(List<String> row, Header header, String field) {
        Integer column = header.columns().get(field);
        if (column == null || column >= row.size()) return "";
        return Objects.requireNonNullElse(row.get(column), "").strip();
    }

    /** ISO (an Excel date cell reads as `2026-03-31 00:00:00`) or day.month.year. */
    static LocalDate date(String text) {
        try {
            if (text.length() >= 10 && text.charAt(4) == '-') return LocalDate.parse(text.substring(0, 10));
            return LocalDate.parse(text.replace(" ", ""), DOTTED);
        } catch (DateTimeParseException | StringIndexOutOfBoundsException wrong) {
            return null;
        }
    }

    static Set<String> fields() {
        return HEADERS.keySet();
    }
}
