package com.boqlet.pricing;

import com.boqlet.pricing.PricingApi.Comparison;
import com.boqlet.pricing.PricingApi.ComparisonLine;
import com.boqlet.pricing.PricingApi.ComparisonRate;
import com.boqlet.pricing.PricingApi.ComparisonVendor;
import com.boqlet.pricing.PricingApi.GroupRef;
import com.boqlet.pricing.PricingApi.LineChanges;
import com.boqlet.pricing.PricingApi.OfferRequestLine;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

/**
 * The arithmetic of offer requests (F11), without the database: line changes between two frozen sets, rates carried
 * over by line key and unit (BR-43), amounts and totals in decimals (BR-47), and the side-by-side comparison (F11 §3:
 * lowest and median per line, deviation from the median, ranking by total). Normalising missing rates with the median
 * is a view only; nothing here is stored.
 */
final class OfferMath {
    private OfferMath() {}

    /** A frozen request line. */
    record Frozen(String key, String positionNo, String code, List<GroupRef> path, String description, String unit,
                  BigDecimal quantity, String change) {
        OfferRequestLine view() {
            return new OfferRequestLine(key, positionNo, code, path, description, unit, quantity, change);
        }

        String unitKey() {
            return EstimateMath.unitKey(unit);
        }
    }

    /** One vendor's submitted offer, as the comparison reads it. */
    record Submitted(UUID invitation, String company, UUID offer, Map<String, BigDecimal> rates, Map<String, String> notes,
                     OffsetDateTime submittedAt, LocalDate validUntil, String qualifications, String generalNotes) {}

    /** What changed from one update's lines to the next: by line key; changed = unit, quantity or text differ. */
    static LineChanges diff(List<Frozen> before, List<Frozen> after) {
        var old = new LinkedHashMap<String, Frozen>();
        for (Frozen line : before) old.put(line.key(), line);
        var added = new ArrayList<String>();
        var changed = new ArrayList<String>();
        var seen = new java.util.HashSet<String>();
        for (Frozen line : after) {
            seen.add(line.key());
            Frozen was = old.get(line.key());
            if (was == null) added.add(line.key());
            else if (differs(was, line)) changed.add(line.key());
        }
        var removed = new ArrayList<String>();
        for (String key : old.keySet()) if (!seen.contains(key)) removed.add(key);
        return new LineChanges(List.copyOf(added), List.copyOf(removed), List.copyOf(changed));
    }

    static boolean differs(Frozen a, Frozen b) {
        return !a.unitKey().equals(b.unitKey()) || !sameQuantity(a.quantity(), b.quantity())
                || !Objects.equals(a.description(), b.description()) || !Objects.equals(a.code(), b.code());
    }

    private static boolean sameQuantity(BigDecimal a, BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }

    /** The lines of `after` marked added or changed against `before` (unchanged otherwise). */
    static List<Frozen> marked(List<Frozen> before, List<Frozen> after) {
        var changes = diff(before, after);
        var result = new ArrayList<Frozen>(after.size());
        for (Frozen line : after) {
            String change = changes.added().contains(line.key()) ? "added" : changes.changed().contains(line.key()) ? "changed" : "unchanged";
            result.add(new Frozen(line.key(), line.positionNo(), line.code(), line.path(), line.description(), line.unit(), line.quantity(), change));
        }
        return result;
    }

    /** BR-43: a rate of the previous update stays on a line of the next with the same key and unit; any other is dropped. */
    static Map<String, BigDecimal> carry(List<Frozen> before, Map<String, BigDecimal> rates, List<Frozen> after) {
        var units = new HashMap<String, String>();
        for (Frozen line : before) units.put(line.key(), line.unitKey());
        var result = new LinkedHashMap<String, BigDecimal>();
        for (Frozen line : after) {
            BigDecimal rate = rates.get(line.key());
            if (rate != null && line.unitKey().equals(units.get(line.key()))) result.put(line.key(), rate);
        }
        return result;
    }

    /** The sum of the rounded amounts of the rated lines (BR-47); null when no line has a rate and a quantity. */
    static BigDecimal total(List<Frozen> lines, Map<String, BigDecimal> rates) {
        BigDecimal sum = null;
        for (Frozen line : lines) {
            BigDecimal amount = EstimateMath.amount(rates.get(line.key()), line.quantity());
            if (amount != null) sum = sum == null ? amount : sum.add(amount);
        }
        return sum;
    }

    /** Lines with a quantity and no rate. */
    static int missing(List<Frozen> lines, Map<String, BigDecimal> rates) {
        int count = 0;
        for (Frozen line : lines) if (line.quantity() != null && rates.get(line.key()) == null) count++;
        return count;
    }

    static BigDecimal median(List<BigDecimal> values) {
        if (values.isEmpty()) return null;
        var sorted = values.stream().sorted().toList();
        int middle = sorted.size() / 2;
        if (sorted.size() % 2 == 1) return sorted.get(middle);
        return sorted.get(middle - 1).add(sorted.get(middle)).divide(BigDecimal.valueOf(2), EstimateMath.RATE_SCALE, RoundingMode.HALF_UP);
    }

    /**
     * The comparison (F11 §3): per line every vendor's rate and amount with its flags (missing: a line with a quantity
     * and no rate; deviates: more than `deviationPct` from the line's median, with two rates or more; lowest; note), the
     * lowest and median rate and the firm's own estimate rate; per vendor the total, whether complete, and the rank by
     * total (complete offers first). `fillMissing` puts the median in place of a missing rate, marked `filled`.
     */
    static Comparison compare(UUID request, int update, String currency, BigDecimal deviationPct, List<Frozen> lines,
                              List<Submitted> vendors, Map<String, BigDecimal> estimate, boolean fillMissing) {
        var used = new LinkedHashMap<UUID, Map<String, BigDecimal>>();
        for (Submitted vendor : vendors) used.put(vendor.invitation(), new HashMap<>(vendor.rates()));
        var rows = new ArrayList<ComparisonLine>(lines.size());
        for (Frozen line : lines) {
            var present = new ArrayList<BigDecimal>();
            for (Submitted vendor : vendors) {
                BigDecimal rate = vendor.rates().get(line.key());
                if (rate != null) present.add(rate);
            }
            BigDecimal lowest = present.stream().min(Comparator.naturalOrder()).orElse(null);
            BigDecimal median = median(present);
            var rates = new ArrayList<ComparisonRate>(vendors.size());
            for (Submitted vendor : vendors) {
                BigDecimal rate = vendor.rates().get(line.key());
                boolean filled = false;
                var flags = new ArrayList<String>();
                if (rate == null && line.quantity() != null) flags.add("missing");
                if (rate == null && fillMissing && median != null) {
                    rate = median;
                    filled = true;
                    used.get(vendor.invitation()).put(line.key(), median);
                }
                if (!filled && rate != null && present.size() >= 2 && median != null && median.signum() > 0
                        && rate.subtract(median).abs().multiply(BigDecimal.valueOf(100))
                                .compareTo(median.multiply(deviationPct)) > 0) {
                    flags.add("deviates");
                }
                if (!filled && rate != null && present.size() >= 2 && rate.compareTo(lowest) == 0) flags.add("lowest");
                String note = vendor.notes().get(line.key());
                if (note != null && !note.isBlank()) flags.add("note");
                rates.add(new ComparisonRate(vendor.invitation(), EstimateMath.text(rate), EstimateMath.text(EstimateMath.amount(rate, line.quantity())),
                        List.copyOf(flags), note, filled ? Boolean.TRUE : null));
            }
            rows.add(new ComparisonLine(line.view(), List.copyOf(rates), EstimateMath.text(lowest), EstimateMath.text(median),
                    EstimateMath.text(estimate.get(line.key()))));
        }
        record Ranked(Submitted vendor, BigDecimal total, boolean complete) {}
        var ranked = new ArrayList<Ranked>();
        for (Submitted vendor : vendors) {
            var rates = used.get(vendor.invitation());
            ranked.add(new Ranked(vendor, total(lines, rates), missing(lines, vendor.rates()) == 0));
        }
        var order = ranked.stream().filter(r -> r.total() != null)
                .sorted(Comparator.comparing((Ranked r) -> !r.complete()).thenComparing(Ranked::total)).toList();
        var columns = new ArrayList<ComparisonVendor>(vendors.size());
        for (Ranked r : ranked) {
            int index = order.indexOf(r);
            columns.add(new ComparisonVendor(r.vendor().invitation(), r.vendor().company(), r.vendor().offer(), EstimateMath.text(r.total()),
                    index < 0 ? null : index + 1, r.complete(), r.vendor().submittedAt(), r.vendor().validUntil(),
                    r.vendor().qualifications(), r.vendor().generalNotes()));
        }
        return new Comparison(request, update, currency, deviationPct, List.copyOf(columns), List.copyOf(rows),
                EstimateMath.text(total(lines, estimate)));
    }
}
