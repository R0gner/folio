package dev.folio.service;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.PortfolioWriteAdapter.CoreValidationException;
import dev.folio.core.model.ImportModels.*;
import dev.folio.service.ServiceExceptions.ReadOnlyException;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.IOException;
import java.nio.file.Path;
import java.time.Instant;
import java.util.List;
import name.abuchen.portfolio.model.Client;

/**
 * Orchestrates PDF and CSV imports with dry-run preview, read-only enforcement,
 * Pre-Write Snapshot Backup, atomic save, snapshot rollback/poison on failure, and audit logging.
 */
public class ImportService {

    private final FolioConfig config;
    private final PortfolioRegistry registry;
    private final PortfolioClientAdapter readAdapter;
    private final PortfolioImportAdapter importAdapter;
    private final PersistenceService persistence;
    private final CalculationService calculations;
    private final AuditLogService auditLog;

    public ImportService(
            FolioConfig config,
            PortfolioRegistry registry,
            PortfolioClientAdapter readAdapter,
            PortfolioImportAdapter importAdapter,
            PersistenceService persistence,
            CalculationService calculations,
            AuditLogService auditLog) {
        this.config = config;
        this.registry = registry;
        this.readAdapter = readAdapter;
        this.importAdapter = importAdapter;
        this.persistence = persistence;
        this.calculations = calculations;
        this.auditLog = auditLog;
    }

    public ImportResponse importPdf(String fileId, List<UploadedFile> uploads,
                                    String portfolioUuid, String accountUuid,
                                    boolean dryRun, boolean skipDuplicates, String source) throws IOException {
        return runImport(fileId, dryRun, "PDF_IMPORTED",
            (source == null || source.isBlank()) ? "pdf-import" : source.trim(),
            client -> importAdapter.importPdf(client, uploads, portfolioUuid, accountUuid, dryRun, skipDuplicates));
    }

    public ImportResponse importCsv(String fileId, UploadedFile upload, String preset,
                                    String portfolioUuid, String accountUuid,
                                    boolean dryRun, boolean skipDuplicates, String source) throws IOException {
        return runImport(fileId, dryRun, "CSV_IMPORTED",
            (source == null || source.isBlank()) ? "csv-import" : source.trim(),
            client -> importAdapter.importCsv(client, upload, preset, portfolioUuid, accountUuid, dryRun, skipDuplicates));
    }

    @FunctionalInterface
    private interface CoreImporter {
        ImportCoreResult execute(Client client) throws IOException;
    }

    private ImportResponse runImport(String fileId, boolean dryRun, String auditAction,
                                     String source, CoreImporter importer) throws IOException {
        if (!dryRun && config.readOnly()) {
            throw new ReadOnlyException("Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
        }

        if (dryRun) {
            return registry.readLocked(fileId, managed -> {
                try {
                    ImportCoreResult res = importer.execute(managed.client());
                    return new ImportResponse(
                        fileId, true, managed.revision(), null,
                        0, res.skippedDuplicates(), res.files(), res.items());
                } catch (CoreValidationException e) {
                    throw new ValidationException(e.getMessage());
                } catch (IOException e) {
                    throw new RuntimeException("Import preview failed: " + e.getMessage(), e);
                }
            });
        }

        return registry.writeLocked(fileId, managed -> {
            Instant prevMtime = managed.loadedMtime();
            String prevSha = managed.loadedSha256();
            String backupId = persistence.createPreWriteSnapshot(managed);

            ImportCoreResult res;
            try {
                res = importer.execute(managed.client());
                if (res.importedCount() > 0) {
                    persistence.saveAtomically(managed, false);
                }
            } catch (CoreValidationException e) {
                rollbackFromSnapshotOrPoison(managed, backupId, prevMtime, prevSha, e);
                throw new ValidationException(e.getMessage());
            } catch (IOException | RuntimeException e) {
                rollbackFromSnapshotOrPoison(managed, backupId, prevMtime, prevSha, e);
                throw e;
            }

            if (res.importedCount() > 0) {
                calculations.invalidateAll();
                String summary = "Imported " + res.importedCount() + " item(s) from " + res.files().size()
                    + " file(s) (skipped " + res.skippedDuplicates() + " duplicate(s))";
                auditLog.append(fileId, auditAction, summary, backupId, res.createdTransactionUuids(), source);
            }

            return new ImportResponse(
                fileId, false, managed.revision(),
                res.importedCount() > 0 ? backupId : null,
                res.importedCount(), res.skippedDuplicates(), res.files(), res.items());
        });
    }

    private void rollbackFromSnapshotOrPoison(ManagedPortfolio managed, String backupId,
                                              Instant prevMtime, String prevSha, Exception cause) {
        try {
            Path snapshotFile = PersistenceService.snapshotDirFor(
                managed.path().getParent(), managed.fileId()).resolve(backupId);
            Client clean = readAdapter.load(snapshotFile, managed.password());
            managed.rollbackState(clean, prevMtime, prevSha);
        } catch (Exception rollbackErr) {
            managed.poison("Import failed (" + cause.getMessage() + ") and snapshot rollback failed ("
                + rollbackErr.getMessage() + ").");
        }
    }
}
