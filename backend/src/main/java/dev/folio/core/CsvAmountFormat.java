package dev.folio.core;

import java.math.BigDecimal;
import java.text.ParsePosition;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import name.abuchen.portfolio.datatransfer.csv.CSVImporter;

/**
 * PP's amount format, but only for values that are a number as a whole. PP drops every character it does not know,
 * so "12a4,00" becomes 124.00 and "12-4,00" becomes 12.00; here such a value is an error of its row. A currency or
 * unit, a sign on either side, brackets and thousands separators in their places are fine.
 */
final class CsvAmountFormat extends CSVImporter.AmountFormat {

    private static final long serialVersionUID = 1L;

    private static final String SPACE = "[\\s\\u00A0\\u2007\\u202F]";
    private static final String SIGN = "[-+\\u2212\\u2013]";
    /** "€", "US$", "EUR", "Fr.", "Stk."; a single letter is a typing error or a debit mark. */
    private static final String UNIT = "(?:[A-Z]{0,3}\\p{Sc}|\\p{L}{2,5}\\.?)?";

    private final Pattern pattern;

    CsvAmountFormat(char decimalSeparator) {
        super(decimalSeparator);
        String point = Pattern.quote(String.valueOf(decimalSeparator));
        String group = "[" + (decimalSeparator == ',' ? "." : ",") + "'\\u2019 \\u00A0\\u2007\\u202F]";
        pattern = Pattern.compile("(?<s1>" + SIGN + "?)" + SPACE + "*" + UNIT + SPACE + "*(?<s2>" + SIGN + "?)" + SPACE + "*"
            + "(?<integer>[1-9]\\d{0,2}(?<group>" + group + ")\\d{3}(?:\\k<group>\\d{3})*|\\d+|(?=" + point + "\\d))"
            + "(?:" + point + "(?<fraction>\\d*))?(?<exponent>[eE][-+]?\\d{1,2})?"
            + SPACE + "*(?<s3>" + SIGN + "?)" + SPACE + "*" + UNIT + SPACE + "*(?<s4>" + SIGN + "?)");
    }

    @Override
    public Object parseObject(String source, ParsePosition pos) {
        String value = source.strip();
        // Accountants write a negative amount in brackets.
        boolean bracketed = value.startsWith("(") && value.endsWith(")");
        Matcher m = pattern.matcher(bracketed ? value.substring(1, value.length() - 1).strip() : value);
        String signs = m.matches() ? String.join("", Stream.of("s1", "s2", "s3", "s4").map(m::group).toList()) : null;
        if (signs == null || signs.length() > (bracketed ? 0 : 1)) {
            pos.setErrorIndex(0);
            return null;
        }
        String fraction = m.group("fraction");
        String exponent = m.group("exponent");
        BigDecimal number = new BigDecimal("0" + m.group("integer").replaceAll("\\D", "")
            + (fraction == null || fraction.isEmpty() ? "" : "." + fraction) + (exponent == null ? "" : exponent));
        pos.setIndex(source.length());
        return bracketed || !signs.isEmpty() && !signs.equals("+") ? number.negate() : number;
    }
}
