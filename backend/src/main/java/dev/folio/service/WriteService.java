package dev.folio.service;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.PortfolioWriteAdapter.CoreDuplicateException;
import dev.folio.core.PortfolioWriteAdapter.CoreNotFoundException;
import dev.folio.core.PortfolioWriteAdapter.CoreValidationException;
import dev.folio.core.PortfolioWriteAdapter.InstrumentCoreMutation;
import dev.folio.core.model.WriteModels.*;
import dev.folio.service.PersistenceService.BackupInfo;
import dev.folio.service.PersistenceService.RestoreResult;
import dev.folio.service.ServiceExceptions.DuplicateConflictException;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import dev.folio.service.ServiceExceptions.ReadOnlyException;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.IOException;
import java.util.List;
import name.abuchen.portfolio.model.Client;

/**
 * Orchestrates all v0.2.0 structural write operations, security search, reconciliation,
 * Pre-Write Snapshot Backups, restore, and append-only audit logging.
 */
public class WriteService {

    private final FolioConfig config;
    private final PortfolioRegistry registry;
    private final PortfolioClientAdapter readAdapter;
    private final PortfolioWriteAdapter writeAdapter;
    private final PersistenceService persistence;
    private final CalculationService calculations;
    private final AuditLogService auditLog;
    private final AccountingRulesService accountingRules;

    public WriteService(
            FolioConfig config,
            PortfolioRegistry registry,
            PortfolioClientAdapter readAdapter,
            PortfolioWriteAdapter writeAdapter,
            PersistenceService persistence,
            CalculationService calculations,
            AuditLogService auditLog,
            AccountingRulesService accountingRules) {
        this.config = config;
        this.registry = registry;
        this.readAdapter = readAdapter;
        this.writeAdapter = writeAdapter;
        this.persistence = persistence;
        this.calculations = calculations;
        this.auditLog = auditLog;
        this.accountingRules = accountingRules;
    }

    public void requireWritable() {
        if (config.readOnly()) {
            throw new ReadOnlyException("Folio is running in read-only mode (FOLIO_READ_ONLY=true).");
        }
    }

    public BatchTransactionResponse createTransactions(String fileId, BatchTransactionRequest request,
                                                       Boolean queryDryRun) throws IOException {
        // Fix #17: OR combination — ?dryRun=false never overrides body dryRun:true
        boolean dryRun = Boolean.TRUE.equals(queryDryRun)
            || (request != null && Boolean.TRUE.equals(request.dryRun()));

        if (!dryRun) {
            requireWritable();
        }

        if (dryRun) {
            return registry.readLocked(fileId, managed -> {
                BatchTransactionCoreResult preview = runCore(() ->
                    writeAdapter.applyTransactionBatch(managed.client(), request, true));
                return new BatchTransactionResponse(
                    fileId,
                    true,
                    managed.revision(),
                    null,
                    preview.created(),
                    preview.skippedDuplicates(),
                    preview.warnings()
                );
            });
        }

        return registry.writeLocked(fileId, managed -> {
            // 1. Validate ALL items & detect duplicates before creating backup or mutating Client
            BatchTransactionCoreResult preview = runCore(() ->
                writeAdapter.applyTransactionBatch(managed.client(), request, true));

            if (preview.created().isEmpty()) {
                return new BatchTransactionResponse(
                    fileId,
                    false,
                    managed.revision(),
                    null,
                    preview.created(),
                    preview.skippedDuplicates(),
                    preview.warnings()
                );
            }

            // 2. Capture prior state & take exactly 1 durable Pre-Write Snapshot Backup
            java.time.Instant prevMtime = managed.loadedMtime();
            String prevSha = managed.loadedSha256();
            String backupId = persistence.createPreWriteSnapshot(managed);

            // 3. Apply batch to Client and persist atomically (rollback from immutable snapshot or poison on failure)
            BatchTransactionCoreResult committed;
            try {
                committed = runCore(() ->
                    writeAdapter.applyTransactionBatch(managed.client(), request, false));
                persistence.saveAtomically(managed, false);
            } catch (IOException | RuntimeException e) {
                rollbackFromSnapshotOrPoison(managed, backupId, prevMtime, prevSha, e);
                throw e;
            }

            calculations.invalidateAll();
            List<String> uuids = committed.created().stream().map(CreatedTransactionSummary::uuid).toList();
            String summary = "Created " + committed.created().size() + " transaction(s) (skipped "
                + committed.skippedDuplicates().size() + " duplicate(s))";
            auditLog.append(fileId, "TRANSACTIONS_CREATED", summary, backupId, uuids,
                request != null ? request.source() : null);

            return new BatchTransactionResponse(
                fileId,
                false,
                managed.revision(),
                backupId,
                committed.created(),
                committed.skippedDuplicates(),
                committed.warnings()
            );
        });
    }

    public DeleteTransactionResult deleteTransaction(String fileId, String txUuid, String source) throws IOException {
        requireWritable();
        return registry.writeLocked(fileId, managed -> {
            // Confirm existence before creating snapshot
            boolean exists = managed.client().getAllTransactions().stream()
                .anyMatch(p -> txUuid.equals(p.getTransaction().getUUID()));
            if (!exists) {
                throw new PortfolioNotFoundException("No transaction with uuid '" + txUuid + "' in file '" + fileId + "'.");
            }

            java.time.Instant prevMtime = managed.loadedMtime();
            String prevSha = managed.loadedSha256();
            String backupId = persistence.createPreWriteSnapshot(managed);
            boolean hadCrossEntry;
            try {
                hadCrossEntry = runCore(() -> writeAdapter.deleteTransaction(managed.client(), txUuid));
                persistence.saveAtomically(managed, false);
            } catch (IOException | RuntimeException e) {
                rollbackFromSnapshotOrPoison(managed, backupId, prevMtime, prevSha, e);
                throw e;
            }

            calculations.invalidateAll();
            auditLog.append(fileId, "TRANSACTION_DELETED",
                "Deleted transaction " + txUuid + (hadCrossEntry ? " (with coupled cross-entry)" : ""),
                backupId, List.of(txUuid), source);

            return new DeleteTransactionResult(fileId, txUuid, hadCrossEntry, managed.revision(), backupId);
        });
    }

    public SecuritySearchResponse searchSecurities(String query) {
        return runCore(() -> writeAdapter.searchSecurities(query));
    }

    public InstrumentMutationResponse createInstrument(String fileId, CreateInstrumentRequest req) throws IOException {
        requireWritable();
        return registry.writeLocked(fileId, managed -> {
            // Pre-validate name & ISIN uniqueness before taking snapshot
            if (req == null || req.name() == null || req.name().isBlank()) {
                throw new ValidationException("Instrument 'name' is required.");
            }
            if (req.isin() != null && !req.isin().isBlank()) {
                String isin = req.isin().trim();
                boolean dup = managed.client().getSecurities().stream()
                    .anyMatch(s -> isin.equalsIgnoreCase(s.getIsin()));
                if (dup) {
                    throw new DuplicateConflictException("An instrument with ISIN '" + isin + "' already exists.");
                }
            }

            java.time.Instant prevMtime = managed.loadedMtime();
            String prevSha = managed.loadedSha256();
            String backupId = persistence.createPreWriteSnapshot(managed);
            InstrumentCoreMutation res;
            try {
                res = runCore(() -> writeAdapter.createInstrument(managed.client(), req));
                persistence.saveAtomically(managed, false);
            } catch (IOException | RuntimeException e) {
                rollbackFromSnapshotOrPoison(managed, backupId, prevMtime, prevSha, e);
                throw e;
            }

            calculations.invalidateAll();
            auditLog.append(fileId, "INSTRUMENT_CREATED",
                "Created instrument '" + res.security().name() + "' (" + res.security().uuid() + ")",
                backupId, List.of(), req.source());

            return new InstrumentMutationResponse(
                fileId, managed.revision(), backupId, res.quotesFetched(), res.security());
        });
    }

    public InstrumentMutationResponse patchInstrument(String fileId, String uuid,
                                                      PatchInstrumentRequest req) throws IOException {
        requireWritable();
        return registry.writeLocked(fileId, managed -> {
            boolean exists = managed.client().getSecurities().stream()
                .anyMatch(s -> uuid.equals(s.getUUID()));
            if (!exists) {
                throw new PortfolioNotFoundException("No instrument with uuid '" + uuid + "' in file '" + fileId + "'.");
            }
            if (req != null && req.isin() != null && !req.isin().isBlank()) {
                String newIsin = req.isin().trim();
                boolean dup = managed.client().getSecurities().stream()
                    .anyMatch(s -> !s.getUUID().equals(uuid) && newIsin.equalsIgnoreCase(s.getIsin()));
                if (dup) {
                    throw new DuplicateConflictException("Another instrument already uses ISIN '" + newIsin + "'.");
                }
            }

            java.time.Instant prevMtime = managed.loadedMtime();
            String prevSha = managed.loadedSha256();
            String backupId = persistence.createPreWriteSnapshot(managed);
            InstrumentCoreMutation res;
            try {
                res = runCore(() -> writeAdapter.patchInstrument(managed.client(), uuid, req));
                persistence.saveAtomically(managed, false);
            } catch (IOException | RuntimeException e) {
                rollbackFromSnapshotOrPoison(managed, backupId, prevMtime, prevSha, e);
                throw e;
            }

            calculations.invalidateAll();
            auditLog.append(fileId, "INSTRUMENT_UPDATED",
                "Updated instrument '" + res.security().name() + "' (" + uuid + ")",
                backupId, List.of(), req != null ? req.source() : null);

            return new InstrumentMutationResponse(
                fileId, managed.revision(), backupId, res.quotesFetched(), res.security());
        });
    }

    public AccountMutationResponse patchAccount(String fileId, String uuid, PatchAccountRequest req) throws IOException {
        requireWritable();
        if (req == null || req.retired() == null) {
            throw new ValidationException("Patch payload must set 'retired'.");
        }
        return registry.writeLocked(fileId, managed -> {
            boolean exists = managed.client().getAccounts().stream().anyMatch(a -> uuid.equals(a.getUUID()))
                || managed.client().getPortfolios().stream().anyMatch(p -> uuid.equals(p.getUUID()));
            if (!exists) {
                throw new PortfolioNotFoundException(
                    "No account or depot with uuid '" + uuid + "' in file '" + fileId + "'.");
            }

            java.time.Instant prevMtime = managed.loadedMtime();
            String prevSha = managed.loadedSha256();
            String backupId = persistence.createPreWriteSnapshot(managed);
            AccountMutationResponse res;
            try {
                res = runCore(() -> writeAdapter.setAccountRetired(fileId, managed.client(), uuid, req.retired()));
                persistence.saveAtomically(managed, false);
            } catch (IOException | RuntimeException e) {
                rollbackFromSnapshotOrPoison(managed, backupId, prevMtime, prevSha, e);
                throw e;
            }

            calculations.invalidateAll();
            auditLog.append(fileId, "ACCOUNT_UPDATED",
                (res.retired() ? "Marked inactive: " : "Marked active: ") + res.name() + " (" + uuid + ")",
                backupId, List.of(), req.source());

            return new AccountMutationResponse(fileId, managed.revision(), backupId, uuid, res.kind(),
                res.name(), res.retired());
        });
    }

    public ReconcileResponse reconcile(String fileId, ReconcileRequest req) {
        return registry.readLocked(fileId, managed ->
            runCore(() -> writeAdapter.reconcile(fileId, managed.client(), req)));
    }

    public List<BackupInfo> listBackups(String fileId) throws IOException {
        ManagedPortfolio managed = registry.require(fileId);
        return persistence.listBackups(managed.path().getParent(), fileId);
    }

    public RestoreResult restoreBackup(String fileId, String backupId, String source) throws IOException {
        requireWritable();
        return registry.writeLocked(fileId, managed -> {
            RestoreResult result = persistence.restoreBackup(managed, backupId);
            calculations.invalidateAll();
            auditLog.append(fileId, "BACKUP_RESTORED",
                "Restored backup '" + backupId + "' (pre-restore snapshot '" + result.preRestoreBackupId() + "')",
                result.preRestoreBackupId(), List.of(), source);
            return result;
        });
    }

    public AuditLogService.AuditLogResponse listAudit(String fileId, int limit) throws IOException {
        registry.require(fileId);
        return auditLog.list(fileId, limit);
    }

    public AccountingRulesService.AccountingRulesResponse getAccountingRules(String fileId) throws IOException {
        return getAccountingRules(fileId, "en");
    }

    public AccountingRulesService.AccountingRulesResponse getAccountingRules(String fileId, String lang) throws IOException {
        registry.require(fileId);
        return accountingRules.getRules(fileId, lang);
    }

    public AssignTaxonomiesResponse assignTaxonomies(String fileId, String securityUuid,
                                                     AssignTaxonomiesRequest req, Boolean queryDryRun) throws IOException {
        boolean dryRun = Boolean.TRUE.equals(queryDryRun)
            || (req != null && Boolean.TRUE.equals(req.dryRun()));
        if (!dryRun) {
            requireWritable();
        }

        if (dryRun) {
            return registry.readLocked(fileId, managed -> {
                List<AssignedTaxonomyResult> preview = runCore(() ->
                    writeAdapter.assignTaxonomies(managed.client(), securityUuid, req, true));
                return new AssignTaxonomiesResponse(fileId, securityUuid, true, managed.revision(), null, preview);
            });
        }

        return registry.writeLocked(fileId, managed -> {
            // Validate all taxonomy/category IDs and weights BEFORE creating Pre-Write Snapshot
            runCore(() -> writeAdapter.assignTaxonomies(managed.client(), securityUuid, req, true));

            java.time.Instant prevMtime = managed.loadedMtime();
            String prevSha = managed.loadedSha256();
            String backupId = persistence.createPreWriteSnapshot(managed);

            List<AssignedTaxonomyResult> assigned;
            try {
                assigned = runCore(() -> writeAdapter.assignTaxonomies(managed.client(), securityUuid, req, false));
                persistence.saveAtomically(managed, false);
            } catch (IOException | RuntimeException e) {
                rollbackFromSnapshotOrPoison(managed, backupId, prevMtime, prevSha, e);
                throw e;
            }

            calculations.invalidateAll();
            auditLog.append(fileId, "TAXONOMY_ASSIGNED",
                "Assigned " + assigned.size() + " taxonomy classification(s) for instrument " + securityUuid,
                backupId, List.of(), req != null ? req.source() : null);

            return new AssignTaxonomiesResponse(fileId, securityUuid, false, managed.revision(), backupId, assigned);
        });
    }

    public AccountingRulesService.AccountingRulesResponse saveAccountingRules(
            String fileId, String content, String scope, String source) throws IOException {
        requireWritable();
        registry.require(fileId);
        AccountingRulesService.AccountingRulesResponse saved = accountingRules.saveRules(fileId, content, scope);
        auditLog.append(fileId, "ACCOUNTING_RULES_UPDATED",
            "Saved " + saved.source() + " accounting rules (" + content.length() + " chars)",
            null, List.of(), (source == null || source.isBlank()) ? "api" : source);
        return saved;
    }

    /**
     * Fix #2: Restores the live in-memory Client from the immutable pre-write snapshot file
     * with the exact prior (mtime, sha256), never touching or mis-hashing the live file.
     * If rollback fails, poisons the portfolio (HTTP 503) so ghost mutations are never served.
     */
    private void rollbackFromSnapshotOrPoison(ManagedPortfolio managed, String backupId,
                                              java.time.Instant prevMtime, String prevSha, Exception cause) {
        try {
            java.nio.file.Path snapshotFile = PersistenceService.snapshotDirFor(
                managed.path().getParent(), managed.fileId()).resolve(backupId);
            Client clean = readAdapter.load(snapshotFile, managed.password());
            managed.rollbackState(clean, prevMtime, prevSha);
        } catch (Exception rollbackErr) {
            managed.poison("Write failed (" + cause.getMessage() + ") and snapshot rollback failed ("
                + rollbackErr.getMessage() + ").");
        }
    }

    @FunctionalInterface
    private interface CoreSupplier<T> {
        T get();
    }

    private static <T> T runCore(CoreSupplier<T> supplier) {
        try {
            return supplier.get();
        } catch (CoreValidationException e) {
            throw new ValidationException(e.getMessage());
        } catch (CoreDuplicateException e) {
            throw new DuplicateConflictException(e.getMessage());
        } catch (CoreNotFoundException e) {
            throw new PortfolioNotFoundException(e.getMessage());
        } catch (IllegalArgumentException e) {
            throw new ValidationException(e.getMessage());
        }
    }
}
