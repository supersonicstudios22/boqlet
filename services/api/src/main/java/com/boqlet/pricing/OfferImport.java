package com.boqlet.pricing;

import com.boqlet.pricing.OfferMath.Frozen;
import com.boqlet.pricing.PricingApi.ImportInvalid;
import com.boqlet.pricing.PricingApi.ImportReport;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * The offer's Excel round-trip (F11 vendor side §4): the request workbook (`RequestWorkbook`) comes back filled, saved by
 * Excel or LibreOffice as .xlsx or .csv, read by the engine's table reader (data only). Rows are matched to the request's
 * lines by the hidden line key column (or, when a program dropped it, by a unique position number); a rate is taken where
 * one is typed. Nothing is submitted: the rates go into the draft with this report (matched rows, unknown rows, values
 * that are not rates).
 */
final class OfferImport {
    static final String KEY = "Line key";
    static final String POSITION = "No.";
    static final String RATE = "Rate";
    static final String NOTE = "Note";
    private static final Pattern TWO_WAYS = Pattern.compile("[1-9][0-9]{0,2}[.,][0-9]{3}");
    private static final Pattern DIGITS = Pattern.compile("[0-9]+([.][0-9]+)?");

    private OfferImport() {}

    record Result(Map<String, BigDecimal> rates, Map<String, String> notes, ImportReport report) {}

    static Result read(List<List<String>> rows, List<Frozen> lines) {
        int header = -1;
        for (int i = 0; i < Math.min(rows.size(), 20) && header < 0; i++) {
            for (String cell : rows.get(i)) if (name(cell).equals(name(KEY)) || name(cell).equals(name(RATE))) header = i;
        }
        if (header < 0) throw new IllegalArgumentException("The file has no Rate column: use the request's workbook.");
        var columns = new HashMap<String, Integer>();
        var head = rows.get(header);
        for (int c = 0; c < head.size(); c++) columns.putIfAbsent(name(head.get(c)), c);
        Integer key = columns.get(name(KEY));
        Integer position = columns.get(name(POSITION));
        Integer rate = columns.get(name(RATE));
        Integer note = columns.get(name(NOTE));
        if (rate == null) throw new IllegalArgumentException("The file has no Rate column: use the request's workbook.");
        var byKey = new HashMap<String, Frozen>();
        var byPosition = new HashMap<String, Frozen>();
        var duplicatePositions = new java.util.HashSet<String>();
        for (Frozen line : lines) {
            byKey.put(line.key(), line);
            if (line.positionNo() != null && !line.positionNo().isBlank() && byPosition.put(line.positionNo(), line) != null) {
                duplicatePositions.add(line.positionNo());
            }
        }
        duplicatePositions.forEach(byPosition::remove);
        var rates = new LinkedHashMap<String, BigDecimal>();
        var notes = new LinkedHashMap<String, String>();
        var unknown = new ArrayList<Integer>();
        var invalid = new ArrayList<ImportInvalid>();
        int matched = 0;
        int data = 0;
        for (int r = header + 1; r < rows.size(); r++) {
            var row = rows.get(r);
            if (row.stream().allMatch(cell -> cell == null || cell.isBlank())) continue;
            data++;
            String keyCell = clean(cell(row, key));
            Frozen line = keyCell.isEmpty() ? null : byKey.get(keyCell);
            if (line == null && keyCell.isEmpty()) {
                String pos = clean(cell(row, position));
                if (!pos.isEmpty()) line = byPosition.get(pos);
            }
            if (line == null) {
                unknown.add(r + 1);
                continue;
            }
            matched++;
            String raw = clean(cell(row, rate));
            if (!raw.isEmpty()) {
                try {
                    rates.put(line.key(), parse(raw));
                } catch (IllegalArgumentException wrong) {
                    invalid.add(new ImportInvalid(r + 1, RATE, raw.length() > 100 ? raw.substring(0, 100) : raw));
                }
            }
            String text = clean(cell(row, note));
            if (!text.isEmpty()) notes.put(line.key(), text.length() > 2000 ? text.substring(0, 2000) : text);
        }
        return new Result(rates, notes, new ImportReport(matched, data, List.copyOf(unknown), List.copyOf(invalid)));
    }

    /**
     * A rate as a spreadsheet writes it: "12.5" (a number cell), "12,50" (a comma for decimals), "1.234,50" or
     * "1,234.50" (the last mark is the decimal one), spaces and currency signs ignored; rounded half-up to 4 decimals.
     * One mark before exactly three digits ("1,250", "12.500") is refused: it is 1250 or 1.25 by the vendor's format,
     * which the file doesn't say (QA BUG-110), so the row is reported, never guessed.
     */
    static BigDecimal parse(String raw) {
        String text = raw.replaceAll("[\\s\\u00a0\\u202f']", "").replaceAll("[^0-9.,-]", "");
        if (text.startsWith("-")) throw new IllegalArgumentException("A rate is 0 or more.");
        int dot = text.lastIndexOf('.');
        int comma = text.lastIndexOf(',');
        if (dot >= 0 && comma >= 0) {
            text = dot > comma ? text.replace(",", "") : text.replace(".", "").replace(',', '.');
        } else if (comma >= 0 || dot >= 0) {
            char mark = comma >= 0 ? ',' : '.';
            int last = Math.max(comma, dot);
            if (text.indexOf(mark) != last) {
                text = text.replace(String.valueOf(mark), "");
            } else if (TWO_WAYS.matcher(text).matches()) {
                // QA BUG-110: one mark before three digits is a thousands mark in one firm and a decimal mark in another.
                throw new IllegalArgumentException("Not a rate: it reads two ways.");
            } else {
                text = text.replace(',', '.');
            }
        }
        if (!DIGITS.matcher(text).matches()) throw new IllegalArgumentException("Not a rate.");
        BigDecimal value = new BigDecimal(text).setScale(EstimateMath.RATE_SCALE, RoundingMode.HALF_UP);
        if (value.precision() - value.scale() > 16) throw new IllegalArgumentException("The rate is too large.");
        return value;
    }

    private static String cell(List<String> row, Integer column) {
        return column == null || column >= row.size() || row.get(column) == null ? "" : row.get(column);
    }

    /** A cell's text: trimmed, without the apostrophe a spreadsheet or our CSV puts before text. */
    private static String clean(String cell) {
        String text = cell.strip();
        return text.startsWith("'") ? text.substring(1).strip() : text;
    }

    private static String name(String cell) {
        return cell == null ? "" : cell.strip().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
    }
}
