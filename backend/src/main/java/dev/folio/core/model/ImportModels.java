package dev.folio.core.model;

import java.time.LocalDate;
import java.util.List;

/**
 * Immutable Java 21 records for PDF and CSV import preview & commit responses.
 * Zero HTTP or Javalin dependencies.
 */
public final class ImportModels {

    private ImportModels() {}

    public record UploadedFile(String filename, byte[] bytes) {}

    public record ImportedFileSummary(
        String filename,
        String extractorLabel,
        int itemCount,
        List<String> errors
    ) {}

    public record ImportedItemPreview(
        int index,
        String filename,
        String type,
        LocalDate date,
        String securityName,
        String isin,
        String ticker,
        double shares,
        double amount,
        double fees,
        double taxes,
        String currency,
        boolean duplicate,
        String duplicateReason,
        List<String> warnings
    ) {}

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
        String backupId,
        int importedCount,
        int skippedDuplicates,
        List<ImportedFileSummary> files,
        List<ImportedItemPreview> items
    ) {}
}
