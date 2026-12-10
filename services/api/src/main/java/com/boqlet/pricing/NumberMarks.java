package com.boqlet.pricing;

import java.math.BigDecimal;
import java.util.regex.Pattern;

/**
 * A firm's number format (org settings' `numberFormat`): its decimal mark and its thousands mark (QA BUG-110). The
 * reader is the app's `parseNumber` (`apps/app/src/i18n/parse-number.ts`, BUG-002), so a number in a file reads as
 * the firm types it: strict on purpose, never a guess. The decimal mark is the firm's only; the thousands mark (the
 * firm's, or spaces, which can mean nothing else) counts only where it groups three digits of a whole part that
 * doesn't start with 0. So in a `1,234.56` firm "1,234" is 1234 and "12,5" is refused.
 */
record NumberMarks(String decimal, String thousands) {
    /** The default of a new org (`Orgs`): a point and a narrow space. */
    static final NumberMarks DEFAULT = new NumberMarks(".", " ");
    private static final Pattern DIGITS = Pattern.compile("[0-9]*");
    private static final Pattern PLAIN = Pattern.compile("[0-9]+(\\.[0-9]+)?");

    /** The marks of an org's settings, the default for what is missing or not a mark. */
    static NumberMarks of(String decimal, String thousands) {
        String mark = ",".equals(decimal) ? "," : ".";
        return new NumberMarks(mark, thousands == null ? DEFAULT.thousands() : thousands);
    }

    /** The number `text` means in this format, or null when it isn't one; negative numbers are not read. */
    BigDecimal read(String text) {
        if (text == null) return null;
        String s = text.strip().replaceAll("\\s", " ");
        int at = s.indexOf(decimal);
        String whole = at < 0 ? s : s.substring(0, at);
        String fraction = at < 0 ? "" : s.substring(at + 1);
        if (!DIGITS.matcher(fraction).matches()) return null;
        if (!DIGITS.matcher(whole).matches()) {
            String grouping = null;
            for (String mark : new String[] {" ", thousands.replaceAll("\\s", " ")}) {
                if (!mark.isEmpty() && !mark.equals(decimal)
                        && whole.matches("[1-9][0-9]{0,2}(?:" + Pattern.quote(mark) + "[0-9]{3})+")) {
                    grouping = mark;
                    break;
                }
            }
            if (grouping == null) return null;
            whole = whole.replace(grouping, "");
        }
        if (whole.isEmpty() && fraction.isEmpty()) return null;
        return new BigDecimal((whole.isEmpty() ? "0" : whole) + (fraction.isEmpty() ? "" : "." + fraction));
    }

    /**
     * A number in a file the firm imports: as the firm writes it, or as a program writes it ("1250.5": a number cell,
     * the pricebook's own CSV). Refused when the two readings differ ("1.250" in a `1.234,56` firm is 1250 there and
     * 1.25 here), never guessed.
     */
    BigDecimal readFile(String text) {
        BigDecimal firm = read(text);
        String plain = text == null ? "" : text.strip();
        BigDecimal machine = PLAIN.matcher(plain).matches() ? new BigDecimal(plain) : null;
        if (firm != null && machine != null && firm.compareTo(machine) != 0) return null;
        return firm != null ? firm : machine;
    }

    /** True when `text` is a plain number as the API takes it: digits, and a point before any decimals. */
    static boolean plain(String text) {
        return text != null && PLAIN.matcher(text).matches();
    }
}
