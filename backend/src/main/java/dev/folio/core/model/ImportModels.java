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

    public record ImportedFileSummary(
        String filename,
        @Nullable String extractorLabel,
        int itemCount,
        List<String> errors
    ) {}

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
