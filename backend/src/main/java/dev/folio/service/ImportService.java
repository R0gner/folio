package dev.folio.service;

import dev.folio.core.model.ChangeModels.ChangesetResponse;
import dev.folio.core.model.CsvModels.CsvMapping;
import dev.folio.core.model.ImportModels.*;
import dev.folio.core.ops.ImportOps;
import java.io.IOException;
import java.util.List;
import java.util.function.Consumer;

/**
 * PDF and CSV imports for the upload routes. The import itself is the catalog operation
 * {@code import.pdf} / {@code import.csv}, so dry run, snapshot, atomic save, rollback and audit come
 * from the {@link MutationExecutor}.
 */
public class ImportService {

    private final MutationExecutor executor;

    public ImportService(MutationExecutor executor) {
        this.executor = executor;
    }

    public ImportResponse importPdf(String fileId, List<UploadedFile> uploads,
                                    ImportOptions options, boolean dryRun, String source) throws IOException {
        ChangesetResponse res = executor.executeOne(fileId, executor.catalog().get("import.pdf"),
            pdfInput(uploads, options),
            dryRun, defaultSource(source, "pdf-import"));
        return toResponse(fileId, res);
    }

    /** Dry run of a PDF import that reports each analyzed document to {@code onFile} as soon as it is done. */
    public ImportResponse previewPdf(String fileId, List<UploadedFile> uploads, ImportOptions options, String source,
                                     Consumer<ImportFileProgress> onFile) throws IOException {
        ChangesetResponse res = executor.previewOne(fileId, executor.catalog().get("import.pdf"),
            pdfInput(uploads, options),
            defaultSource(source, "pdf-import"),
            event -> {
                if (event instanceof ImportFileProgress p) onFile.accept(p);
            });
        return toResponse(fileId, res);
    }

    public ImportResponse importCsv(String fileId, UploadedFile upload, String preset,
                                    String numberFormat, String language, CsvMapping mapping, ImportOptions options,
                                    boolean dryRun, String source) throws IOException {
        ChangesetResponse res = executor.executeOne(fileId, executor.catalog().get("import.csv"),
            new ImportOps.CsvInput(upload, preset, numberFormat, mapping, language,
                options.portfolioUuid(), options.accountUuid(), options.targets(), options.securities(),
                options.skipDuplicates(), options.items(), options.convertToDelivery(), options.removeDividends(), options.importNotes()),
            dryRun, defaultSource(source, "csv-import"));
        return toResponse(fileId, res);
    }

    private static ImportOps.PdfInput pdfInput(List<UploadedFile> uploads, ImportOptions options) {
        return new ImportOps.PdfInput(uploads, options.portfolioUuid(), options.accountUuid(), options.targets(), options.securities(),
                options.skipDuplicates(), options.items(), options.convertToDelivery(), options.removeDividends(), options.importNotes());
    }

    private static ImportResponse toResponse(String fileId, ChangesetResponse res) {
        ImportCoreResult r = (ImportCoreResult) res.results().get(0).result();
        // A preview reports what would be imported in 'items'; importedCount counts committed items only.
        int imported = res.dryRun() || res.backupId() == null ? 0 : r.importedCount();
        return new ImportResponse(fileId, res.dryRun(), res.revision(), res.backupId(),
            imported, r.skippedDuplicates(), r.files(), r.items(), r.newSecurities());
    }

    private static String defaultSource(String source, String fallback) {
        return source == null || source.isBlank() ? fallback : source.trim();
    }
}
