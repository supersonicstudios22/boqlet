package com.boqlet.pricing;

import com.boqlet.pricing.PricingApi.EstimateLine;
import com.boqlet.pricing.PricingApi.EstimateSection;
import com.boqlet.pricing.PricingApi.PriceSource;
import com.boqlet.pricing.PricingApi.SectionRef;
import com.boqlet.pricing.PricingApi.Totals;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * The estimate's arithmetic, in one place (F20 §2; D-60): amount = rate × the run's quantity, rounded half-up to
 * 2 decimals per line; a section's net is the sum of its lines' amounts, every level; the total the sum of every
 * line's; tax a percentage of it. Quantities are the run's, never measured again; nothing here reads or writes core
 * data. Pure functions, so the rules are tested without a database (EstimateMathTest).
 */
final class EstimateMath {
    static final int MONEY_SCALE = 2;
    static final int RATE_SCALE = 4;
    static final String UNCLASSIFIED = "~";

    private EstimateMath() {}

    /** A line of the run, as the estimate shows it. */
    record Line(String key, String positionNo, String itemCode, List<SectionRef> path, String description, String unit,
                BigDecimal quantity) {}

    /** The price a line has: its own (a pick or a typed rate) or the rate list's. */
    record Price(BigDecimal rate, PriceSource source, LocalDate priceDate, boolean unitMismatch, String note) {}

    record Priced(List<EstimateLine> lines, List<EstimateSection> sections, Totals totals) {}

    /** A unit as lines and entries are matched on: trimmed, lower case, no spaces or carets, `²`/`³` as 2/3. */
    static String unitKey(String unit) {
        if (unit == null) return "";
        return unit.strip().toLowerCase(Locale.ROOT).replace("²", "2").replace("³", "3").replaceAll("[\\s^]", "");
    }

    /**
     * A rate the API is sent: a plain number, digits and a point before any decimals ("1250.5"), as the app sends
     * what the firm typed after reading it in the firm's number format (QA BUG-110). A comma is refused, never
     * guessed: "1,250" is 1250 in one firm and 1.25 in another. At most 4 decimals; never negative.
     */
    static BigDecimal parseRate(String text) {
        if (text == null) throw new IllegalArgumentException("A rate is a number.");
        String plain = text.strip();
        if (plain.indexOf(',') >= 0) {
            throw new IllegalArgumentException("A rate is a plain number with a point before any decimals, as 1250.5: no commas.");
        }
        if (!NumberMarks.plain(plain)) throw new IllegalArgumentException("A rate is a number of 0 or more.");
        return rate(new BigDecimal(plain));
    }

    /** A rate read from a file in the firm's number format ({@link NumberMarks#readFile}). */
    static BigDecimal parseFileRate(String text, NumberMarks marks) {
        BigDecimal value = marks.readFile(text);
        if (value == null) {
            throw new IllegalArgumentException("A rate is a number of 0 or more in the firm's number format (decimal mark "
                    + marks.decimal() + "); one that reads two ways, as 1.250, is refused.");
        }
        return rate(value);
    }

    private static BigDecimal rate(BigDecimal value) {
        if (value.stripTrailingZeros().scale() > RATE_SCALE) throw new IllegalArgumentException("A rate has at most 4 decimals.");
        if (value.precision() - value.scale() > 16) throw new IllegalArgumentException("The rate is too large.");
        return value.setScale(RATE_SCALE, RoundingMode.UNNECESSARY);
    }

    /** A percentage from 0 to 100, at most 4 decimals. */
    static BigDecimal parsePercent(String text) {
        BigDecimal value = parseRate(text);
        if (value.compareTo(BigDecimal.valueOf(100)) > 0) throw new IllegalArgumentException("A percentage is 100 at most.");
        return value;
    }

    static BigDecimal amount(BigDecimal rate, BigDecimal quantity) {
        if (rate == null || quantity == null) return null;
        return rate.multiply(quantity).setScale(MONEY_SCALE, RoundingMode.HALF_UP);
    }

    /** Money as the contract writes it: a decimal string with at least 2 decimals ("12.50", "3.1250" stays). */
    static String text(BigDecimal value) {
        if (value == null) return null;
        int scale = Math.max(MONEY_SCALE, value.stripTrailingZeros().scale());
        return value.setScale(scale, RoundingMode.HALF_UP).toPlainString();
    }

    static String pathKey(List<SectionRef> path, int depth) {
        if (path.isEmpty()) return UNCLASSIFIED;
        var codes = new ArrayList<String>();
        for (int i = 0; i <= depth; i++) codes.add(path.get(i).code());
        return String.join("/", codes);
    }

    /**
     * Every line priced (`prices` by line key; a line without one is unpriced), the sections in the lines' order
     * (parents before their children), and the totals. `otherCurrency`: lines whose rate-list entry is in another
     * currency, flagged and left unpriced. `staleMonths`: a price dated before `date` minus that is stale.
     */
    static Priced price(List<Line> lines, Map<String, Price> prices, Set<String> otherCurrency, BigDecimal taxPct,
                        LocalDate date, int staleMonths) {
        LocalDate staleBefore = date.minusMonths(Math.max(0, staleMonths));
        var priced = new ArrayList<EstimateLine>(lines.size());
        var sections = new LinkedHashMap<String, Section>();
        BigDecimal net = BigDecimal.ZERO.setScale(MONEY_SCALE);
        int unpriced = 0;
        for (Line line : lines) {
            Price price = prices.get(line.key());
            BigDecimal rate = price == null ? null : price.rate();
            BigDecimal amount = amount(rate, line.quantity());
            if (amount != null) net = net.add(amount);
            if (rate == null) unpriced++;
            boolean stale = price != null && price.priceDate() != null && price.priceDate().isBefore(staleBefore);
            priced.add(new EstimateLine(line.key(), line.positionNo(), line.itemCode(), line.path(), line.description(),
                    line.unit(), line.quantity(), text(rate), text(amount), price == null ? null : price.source(),
                    price == null ? null : price.priceDate(), stale ? Boolean.TRUE : null,
                    (price != null && price.unitMismatch()) ? Boolean.TRUE : null,
                    (price == null && otherCurrency.contains(line.key())) ? Boolean.TRUE : null,
                    price == null ? null : price.note()));
            int levels = Math.max(1, line.path().size());
            for (int depth = 0; depth < levels; depth++) {
                String key = pathKey(line.path(), depth);
                var ref = line.path().isEmpty() ? new SectionRef(UNCLASSIFIED, "") : line.path().get(depth);
                int level = depth;
                var section = sections.computeIfAbsent(key, k -> new Section(k, ref.code(), ref.title(), level));
                if (amount != null) section.net = section.net.add(amount);
                if (rate == null) section.unpriced++;
            }
        }
        var list = new ArrayList<EstimateSection>(sections.size());
        var bySection = new LinkedHashMap<String, String>();
        for (var section : sections.values()) {
            list.add(new EstimateSection(section.path, section.code, section.title, section.depth, text(section.net), section.unpriced));
            bySection.put(section.path, text(section.net));
        }
        BigDecimal tax = taxPct == null ? null : net.multiply(taxPct).movePointLeft(2).setScale(MONEY_SCALE, RoundingMode.HALF_UP);
        BigDecimal gross = tax == null ? null : net.add(tax);
        return new Priced(List.copyOf(priced), List.copyOf(list), new Totals(bySection, text(net), text(tax), text(gross), unpriced));
    }

    private static final class Section {
        final String path;
        final String code;
        final String title;
        final int depth;
        BigDecimal net = BigDecimal.ZERO.setScale(MONEY_SCALE);
        int unpriced;

        Section(String path, String code, String title, int depth) {
            this.path = path;
            this.code = code;
            this.title = title;
            this.depth = depth;
        }
    }
}
