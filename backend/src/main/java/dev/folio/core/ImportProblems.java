package dev.folio.core;

import dev.folio.core.model.ImportModels.ImportProblem;
import java.text.MessageFormat;
import java.text.ParseException;
import java.text.ParsePosition;
import java.util.List;
import name.abuchen.portfolio.Messages;
import name.abuchen.portfolio.datatransfer.csv.CSVImporter;

/**
 * Turns what PP reports about a file it could not read (in part) into a code with its values, so the web UI
 * can say it in the user's language. PP only hands out finished sentences, built from its own message
 * patterns; the same patterns take them apart again. Anything else keeps PP's text as {@code other}.
 */
final class ImportProblems {

    /** No importer knows the document. */
    static final String UNSUPPORTED = "unsupported";
    /** The document itself cannot be read (damaged, empty). */
    static final String UNREADABLE = "unreadable";
    /** A row lacks a required {@code field}. */
    static final String MISSING_FIELD = "missing-field";
    /** A row names no security although its type needs one. */
    static final String MISSING_SECURITY = "missing-security";
    /** {@code value} is no valid {@code field} (date, number, ...). */
    static final String INVALID_VALUE = "invalid-value";
    /** A row has fewer columns than the header, so PP cannot read the columns at all. */
    static final String ROW_TOO_SHORT = "row-too-short";
    static final String OTHER = "other";

    private ImportProblems() {}

    static ImportProblem of(String code, String message) {
        return new ImportProblem(code, null, null, null, message);
    }

    /** One error of PP's CSV importer: an exception per row, its cause being what is wrong with the row. */
    static ImportProblem ofCsv(Exception error, CSVImporter importer) {
        String message = describe(error);
        Object[] row = parse(Messages.CSVLineXwithMsgY, message);
        if (error.getCause() == null || row == null) return of(OTHER, message);
        Integer line = lineOf(row[0]);
        String reason = describe(error.getCause());

        Object[] missing = parse(Messages.CSVImportMissingField, reason);
        if (missing != null) {
            return new ImportProblem(MISSING_FIELD, line, fieldNamed(importer, String.valueOf(missing[0])), null, message);
        }
        if (parse(Messages.CSVImportMissingSecurity, reason) != null) {
            return new ImportProblem(MISSING_SECURITY, line, null, null, message);
        }
        Object[] invalid = parse(Messages.MsgErrorParseErrorWithGivenPattern, reason);
        if (invalid != null) {
            String value = String.valueOf(invalid[0]);
            return new ImportProblem(INVALID_VALUE, line, fieldHolding(importer, line, value), value, message);
        }
        return new ImportProblem(OTHER, line, null, null, message);
    }

    static String describe(Throwable e) {
        return e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
    }

    private static Object[] parse(String pattern, String text) {
        ParsePosition at = new ParsePosition(0);
        return new MessageFormat(pattern).parse(text, at);
    }

    /** PP numbers rows from 1 and formats the number for the server's locale ("1,234"). */
    private static Integer lineOf(Object formatted) {
        try {
            return new MessageFormat("{0,number}").parse(String.valueOf(formatted))[0] instanceof Number n ? n.intValue() : null;
        } catch (ParseException e) {
            return null;
        }
    }

    private static String fieldNamed(CSVImporter importer, String name) {
        return importer.getExtractor().getFields().stream()
            .filter(f -> name.equals(f.getName()))
            .map(CSVImporter.Field::getCode)
            .findFirst().orElse(null);
    }

    /** PP does not say which column the value came from; the row does. */
    private static String fieldHolding(CSVImporter importer, Integer line, String value) {
        int index = line == null ? -1 : line - 1 - importer.getSkipLines() - (importer.isFirstLineHeader() ? 1 : 0);
        List<String[]> rows = importer.getRawValues();
        if (index < 0 || index >= rows.size()) return null;
        String[] row = rows.get(index);
        for (CSVImporter.Column column : importer.getColumns()) {
            int i = column.getColumnIndex();
            if (column.getField() != null && i < row.length && row[i] != null && value.equals(row[i].trim())) {
                return column.getField().getCode();
            }
        }
        return null;
    }
}
