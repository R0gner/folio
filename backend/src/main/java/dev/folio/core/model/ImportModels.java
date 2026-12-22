package dev.folio.core.model;

import dev.folio.core.ops.Doc;
import java.time.LocalDate;
import java.util.List;

/**
 * Immutable Java 21 records for PDF and CSV import preview & commit responses.
 * Zero HTTP or Javalin dependencies.
 */
public final class ImportModels {

    private ImportModels() {}

    public record UploadedFile(
        @Doc(value = "File name incl. extension.", required = true) String filename,
        @Doc(value = "File content, base64-encoded.", required = true) byte[] bytes
    ) {}

    /** Why a file, or one row of it, was not read. {@code message} is Portfolio Performance's English text. */
    public record ImportProblem(
        @Doc("unsupported, unreadable, missing-field, missing-security, invalid-value, row-too-short or other") String code,
        @Doc("Line of the CSV file; such a row is not imported") @Nullable Integer line,
        @Doc("Portfolio Performance's code of the CSV field, e.g. date, value, shares") @Nullable String field,
        @Nullable String value,
        String message
    ) {}

    public record ImportedFileSummary(
        String filename,
        @Nullable String extractorLabel,
        @Doc("CSV read by Portfolio Performance's general importer: the kind of rows, e.g. account-transaction")
        @Nullable String csvType,
        @Doc("Bookings found in the file; new securities are not counted") int itemCount,
        List<String> errors,
        @Doc("The same errors with a code and their values, for display") List<ImportProblem> problems
    ) {
        public ImportedFileSummary(String filename, @Nullable String extractorLabel, @Nullable String csvType, int itemCount,
                                   List<ImportProblem> problems) {
            this(filename, extractorLabel, csvType, itemCount, problems.stream().map(ImportProblem::message).toList(), problems);
        }
    }

    public record ImportedItemPreview(
        int index,
        String filename,
        String type,
        LocalDate date,
        @Nullable String securityName,
        @Nullable String isin,
        @Nullable String ticker,
        @Doc("The file does not have this security yet: booking the item creates it from the document's data")
        boolean newSecurity,
        double shares,
        double amount,
        double fees,
        double taxes,
        String currency,
        boolean duplicate,
        @Nullable String duplicateReason,
        @Doc("Earlier file of the same batch with byte-identical content; such items are never booked")
        @Nullable String sameDocumentAs,
        List<String> warnings
    ) {}

    /** One analyzed document while a PDF import runs: {@code done} of {@code total}, in completion order. */
    public record ImportFileProgress(int index, int done, int total, ImportedFileSummary file) {}

    public record ImportCoreResult(
        int importedCount,
        int skippedDuplicates,
        List<String> createdTransactionUuids,
        List<ImportedFileSummary> files,
        List<ImportedItemPreview> items
    ) {}

    public record ImportResponse(
        String fileId,
        boolean dryRun,
        long revision,
        @Nullable String backupId,
        int importedCount,
        int skippedDuplicates,
        List<ImportedFileSummary> files,
        List<ImportedItemPreview> items
    ) {}
}
