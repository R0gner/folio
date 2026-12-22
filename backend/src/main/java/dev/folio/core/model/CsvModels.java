package dev.folio.core.model;

import dev.folio.core.ops.Doc;
import java.util.List;

/** How a CSV file is read: what a caller asks for, and what an import made of the file. */
public final class CsvModels {

    private CsvModels() {}

    /** What the caller decided; everything left out is found out from the file. */
    public record CsvMapping(
        @Doc(value = "What the rows are: bookings with a cash account, or of a depot only",
            allowed = {"account-transaction", "portfolio-transaction"}) @Nullable String kind,
        @Doc("Separator of the columns: one of , ; | and the tab character") @Nullable String delimiter,
        @Doc("Lines before the header, or before the first row without one") @Nullable Integer skipLines,
        @Doc("Whether there is a line with the names of the columns") @Nullable Boolean header,
        @Doc("What the columns are; a column that is not listed is ignored. Omit the list to detect them")
        @Nullable List<CsvMappingColumn> columns,
        @Doc("What the values of the type column mean; others are detected") @Nullable List<CsvMappingType> types
    ) {}

    public record CsvMappingColumn(
        @Doc("Position from 0; counts without a header, and between columns of the same name") int index,
        @Doc("Name in the header") @Nullable String name,
        @Doc("One of csv.fields[].code of a dry run; null: ignored") @Nullable String field,
        @Doc("Date: one of csv.columns[].formats. Amounts: 0.000,00 (decimal comma) or 0,000.00. Null: detected")
        @Nullable String format
    ) {}

    public record CsvMappingType(
        @Doc(value = "Value in the file", required = true) String value,
        @Doc("Booking type such as BUY or DEPOSIT; null: these rows are left out") @Nullable String type
    ) {}

    /** A saved mapping. It is used for every file whose header has its columns. */
    public record CsvTemplate(String name, CsvMapping mapping) {}

    public record CsvTemplatesDocument(int schema, List<CsvTemplate> templates) {}

    public record CsvTemplateInfo(String name) {}

    public record CsvTemplatesResponse(List<CsvTemplateInfo> templates) {}

    /** How the file was read. */
    public record CsvLayout(
        @Doc("Saved template or Portfolio Performance configuration that fits the file") @Nullable String template,
        String kind,
        String delimiter,
        int skipLines,
        boolean header,
        List<CsvColumn> columns,
        @Doc("Values of the type column, the most frequent first") List<CsvTypeValue> types,
        @Doc("What a column can be in this kind of file") List<CsvField> fields,
        @Doc("Codes of required fields no column has") List<String> missing,
        @Doc("False: something is missing, guessed or ambiguous, so the user should look at it before importing")
        boolean complete
    ) {}

    public record CsvField(String code, boolean required) {}

    public record CsvColumn(
        int index,
        @Doc("Name in the header; empty without one") String name,
        @Nullable String field,
        @Nullable String format,
        @Doc("The caller or the template decided on the format") boolean formatChosen,
        @Doc("The field was guessed from the name or the values") boolean guessed,
        @Doc("Date: the formats that fit the values as well. More than one means the days are ambiguous") List<String> formats,
        @Doc("The first different values") List<String> samples
    ) {}

    public record CsvTypeValue(
        String value,
        @Doc("Rows with it") int count,
        @Doc("Booking type; null: unknown, these rows are left out") @Nullable String type,
        @Doc("The type was guessed") boolean guessed
    ) {}
}
