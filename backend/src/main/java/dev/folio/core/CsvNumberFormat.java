package dev.folio.core;

import dev.folio.core.CoreErrors.CoreValidationException;
import java.text.DecimalFormatSymbols;
import java.text.ParsePosition;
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
 * The chosen format is one of PP's two, but strict, see {@link CsvAmountFormat}.
 */
final class CsvNumberFormat {

    /** The accepted {@code numberFormat} values, each naming its decimal separator by example. */
    static final String DECIMAL_COMMA = "1.234,56";
    static final String DECIMAL_POINT = "1,234.56";

    /** PP's codes of its two amount formats. */
    private static final String COMMA_CODE = "0.000,00";
    private static final String POINT_CODE = "0,000.00";

    private static final CsvAmountFormat COMMA = new CsvAmountFormat(',');
    private static final CsvAmountFormat POINT = new CsvAmountFormat('.');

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
            CSVImporter.Column column = amountColumns.get(c);
            if (sep == null) sep = POINT_CODE.equals(column.getFormat().getCode()) ? '.' : ',';
            column.setFormat(format(sep));
        }
    }

    /** The amount format with one of PP's codes, or null. */
    static CSVImporter.FieldFormat format(String code) {
        return COMMA_CODE.equals(code) ? format(',') : POINT_CODE.equals(code) ? format('.') : null;
    }

    private static CSVImporter.FieldFormat format(char decimalSeparator) {
        return new CSVImporter.FieldFormat(decimalSeparator == ',' ? COMMA_CODE : POINT_CODE,
            String.valueOf(decimalSeparator), decimalSeparator == ',' ? COMMA : POINT);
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
     * The decimal separator a single value proves, or null when it proves none: no separator at all, one that reads
     * as a thousands group in one format and as a decimal in the other ("1.234"), or no number in either.
     */
    static Character decimalSeparatorOf(String value) {
        if (value == null) return null;
        boolean comma = COMMA.parseObject(value, new ParsePosition(0)) != null;
        boolean point = POINT.parseObject(value, new ParsePosition(0)) != null;
        return comma == point ? null : comma ? ',' : '.';
    }
}
