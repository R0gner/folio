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

    /** Where some of the documents go. The first entry that names a document counts, one naming its bank comes second. */
    public record ImportTarget(
        @Doc("Only this document: files[].document of a dry run") @Nullable String document,
        @Doc("Only documents of this bank: files[].extractorLabel of a dry run") @Nullable String bank,
        @Doc("Depot UUID") @Nullable String portfolioUuid,
        @Doc("Cash account UUIDs, one per currency: a booking goes to the one in its currency") @Nullable List<String> accountUuids
    ) {}

    /** How to import, the same for PDF and CSV. Null means the default. */
    public record ImportOptions(
        @Nullable String portfolioUuid,
        @Nullable String accountUuid,
        @Nullable List<ImportTarget> targets,
        @Nullable Boolean skipDuplicates,
        @Nullable List<String> items,
        @Nullable Boolean convertToDelivery,
        @Nullable Boolean removeDividends,
        @Nullable Boolean importNotes
    ) {}

    /** The account for one currency of a document; null when the file has none in it. */
    public record ImportTargetAccount(String currency, @Nullable String accountUuid) {}

    /** Why a file, or one row of it, was not read. {@code message} is Portfolio Performance's English text. */
    public record ImportProblem(
        @Doc("unsupported, unreadable, missing-field, missing-security, invalid-value, row-too-short or other") String code,
        @Doc("Line of the CSV file; such a row is not imported") @Nullable Integer line,
        @Doc("Portfolio Performance's code of the CSV field, e.g. date, value, shares") @Nullable String field,
        @Nullable String value,
        String message
    ) {}

    public record ImportedFileSummary(
        @Doc("Names the document by its content, for a target of its own") String document,
        String filename,
        @Nullable String extractorLabel,
        @Doc("CSV read by Portfolio Performance's general importer: the kind of rows, e.g. account-transaction")
        @Nullable String csvType,
        @Doc("Bookings found in the file; new securities are not counted") int itemCount,
        List<String> errors,
        @Doc("The same errors with a code and their values, for display") List<ImportProblem> problems,
        @Doc("Depot its bookings go to; null while the file is only analyzed") @Nullable String portfolioUuid,
        @Doc("Cash account per currency of its bookings") List<ImportTargetAccount> accounts
    ) {
        public ImportedFileSummary(String document, String filename, @Nullable String extractorLabel, @Nullable String csvType,
                                   int itemCount, List<ImportProblem> problems) {
            this(document, filename, extractorLabel, csvType, itemCount, problems.stream().map(ImportProblem::message).toList(),
                problems, null, List.of());
        }

        public ImportedFileSummary withTarget(@Nullable String portfolioUuid, List<ImportTargetAccount> accounts) {
            return new ImportedFileSummary(document, filename, extractorLabel, csvType, itemCount, errors, problems,
                portfolioUuid, accounts);
        }
    }

    public record ImportedItemPreview(
        @Doc("Stays the same for the same document, whatever else the batch holds; names the item in 'items' of the import")
        String id,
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
        @Doc("False: never booked. Portfolio Performance reports an error (see warnings), or it is in sameDocumentAs")
        boolean importable,
        boolean duplicate,
        @Nullable String duplicateReason,
        @Doc("Earlier file of the same batch with byte-identical content; such items are never booked")
        @Nullable String sameDocumentAs,
        List<String> warnings,
        @Doc("Depot it goes to; null when it needs none") @Nullable String portfolioUuid,
        @Doc("Cash account it goes to; null when it needs none") @Nullable String accountUuid,
        @Doc(value = "What the portfolio file has none of, so the item cannot be imported: a cash account in its currency, or a depot",
            allowed = {"account", "depot"}) @Nullable String missingTarget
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
