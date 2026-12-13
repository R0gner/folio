package dev.folio.core;

import dev.folio.core.CoreErrors.CoreValidationException;
import java.text.DecimalFormatSymbols;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import name.abuchen.portfolio.datatransfer.csv.CSVImporter;

/**
 * Picks the number format of every amount column of PP's CSV importer. PP guesses it from the server's
 * Java locale, so on an English server "1234,56" becomes 123456 and "1.234,56" becomes 1.23. PP desktop
 * shows the guess for the user to correct; here nobody can, so the format comes from, in this order:
 * the caller's explicit {@code numberFormat}, the column's own values, the values of the file's other
 * amount columns (one exporter writes one format), the caller's UI language, and only then PP's guess.
 * The chosen format is one of PP's own amount formats, so PP still does the parsing.
 */
final class CsvNumberFormat {

    /** The accepted {@code numberFormat} values, each naming its decimal separator by example. */
    static final String DECIMAL_COMMA = "1.234,56";
    static final String DECIMAL_POINT = "1,234.56";

    private CsvNumberFormat() {}

    /** The decimal separator {@code numberFormat} asks for, or null when absent. */
    static Character parseOverride(String numberFormat) {
        if (numberFormat == null || numberFormat.isBlank()) return null;
        return switch (numberFormat.trim()) {
            case DECIMAL_COMMA -> ',';
            case DECIMAL_POINT -> '.';
            default -> throw new CoreValidationException("Unknown numberFormat '" + numberFormat.trim()
                + "'. Use " + DECIMAL_COMMA + " (decimal comma) or " + DECIMAL_POINT + " (decimal point).");
        };
    }

    /** The decimal separator of a language tag such as "de" or "en-US"; null when absent or neither ',' nor '.'. */
    static Character languageSeparator(String language) {
        if (language == null || language.isBlank()) return null;
        Locale locale = Locale.forLanguageTag(language.trim());
        if (locale.getLanguage().isEmpty()) return null;
        char sep = DecimalFormatSymbols.getInstance(locale).getDecimalSeparator();
        return sep == ',' || sep == '.' ? sep : null;
    }

    static void apply(CSVImporter importer, Character override, Character languageHint) {
        List<CSVImporter.Column> amountColumns = new ArrayList<>();
        List<Character> detected = new ArrayList<>();
        int commaVotes = 0;
        int pointVotes = 0;
        for (CSVImporter.Column column : importer.getColumns()) {
            if (!(column.getField() instanceof CSVImporter.AmountField)) continue;
            int[] votes = new int[2];
            for (String[] row : importer.getRawValues()) {
                int i = column.getColumnIndex();
                Character sep = i < row.length ? decimalSeparatorOf(row[i]) : null;
                if (sep != null) votes[sep == ',' ? 0 : 1]++;
            }
            amountColumns.add(column);
            detected.add(decide(votes[0], votes[1]));
            commaVotes += votes[0];
            pointVotes += votes[1];
        }
        Character fileWide = decide(commaVotes, pointVotes);
        for (int c = 0; c < amountColumns.size(); c++) {
            Character sep = firstNonNull(override, detected.get(c), fileWide, languageHint);
            if (sep == null) continue;
            CSVImporter.Column column = amountColumns.get(c);
            // PP's own amount format codes: "0.000,00" parses a decimal comma, "0,000.00" a decimal point.
            column.setFormat(column.getField().textToFormat(sep == ',' ? "0.000,00" : "0,000.00"));
        }
    }

    private static Character decide(int commaVotes, int pointVotes) {
        if (commaVotes > 0 && pointVotes == 0) return ',';
        if (pointVotes > 0 && commaVotes == 0) return '.';
        return null;
    }

    private static Character firstNonNull(Character... candidates) {
        for (Character c : candidates) {
            if (c != null) return c;
        }
        return null;
    }

    /**
     * The decimal separator a single value proves, or null when it proves none: no separator at all, or
     * one separator followed by exactly three digits ("1.234", "12,345"), which reads as a thousands group
     * in one format and as a decimal in the other.
     */
    static Character decimalSeparatorOf(String value) {
        if (value == null) return null;
        StringBuilder sb = new StringBuilder();
        for (char ch : value.toCharArray()) {
            if (Character.isDigit(ch) || ch == ',' || ch == '.') sb.append(ch);
        }
        String s = sb.toString();
        int lastComma = s.lastIndexOf(',');
        int lastPoint = s.lastIndexOf('.');
        if (lastComma >= 0 && lastPoint >= 0) return lastComma > lastPoint ? ',' : '.';
        int at = Math.max(lastComma, lastPoint);
        if (at < 0) return null;
        char sep = s.charAt(at);
        char other = sep == ',' ? '.' : ',';
        // A separator that repeats groups thousands: "1.234.567".
        if (s.indexOf(sep) != at) return other;
        String integer = s.substring(0, at);
        int fractionDigits = s.length() - at - 1;
        if (fractionDigits != 3) return sep;
        // A thousands group never follows a lone zero or more than three digits: "0,125", "1234,567".
        if (integer.isEmpty() || "0".equals(integer) || integer.length() > 3) return sep;
        return null;
    }
}
