package dev.folio.service;

import dev.folio.core.ErrorCode;
import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.model.CsvModels.CsvMapping;
import dev.folio.core.model.CsvModels.CsvTemplate;
import dev.folio.core.model.CsvModels.CsvTemplateInfo;
import dev.folio.core.model.CsvModels.CsvTemplatesResponse;
import dev.folio.core.model.SearchModels.QuotePreview;
import dev.folio.core.model.SearchModels.SecurityHitReport;
import dev.folio.core.model.SearchModels.SecuritySearchReport;
import dev.folio.core.model.ChangeModels.ChangesetResponse;
import dev.folio.core.model.CoreModels.BenchmarksResponse;
import dev.folio.core.model.CoreModels.SaveBenchmarksRequest;
import dev.folio.core.model.DashboardModels.DashboardsResponse;
import dev.folio.core.model.DashboardModels.SaveDashboardsRequest;
import dev.folio.core.model.Nullable;
import dev.folio.core.model.WriteModels.*;
import dev.folio.core.ops.AccountOps;
import dev.folio.core.ops.InstrumentOps;
import dev.folio.core.ops.OperationCatalog;
import dev.folio.core.ops.TransactionOps;
import dev.folio.service.PersistenceService.BackupInfo;
import dev.folio.service.PersistenceService.RestoreResult;
import dev.folio.service.ServiceExceptions.DuplicateConflictException;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.IOException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import java.util.List;
import java.util.Objects;
import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReentrantLock;

/**
 * Resource-style write endpoints (v0.2.0 contract) plus search, reconciliation, backups, audit and
 * accounting rules. Every portfolio mutation is delegated to the {@link MutationExecutor} as a
 * one-operation changeset, so these methods only translate request and response shapes.
 */
public class WriteService {

    private static final Logger log = LoggerFactory.getLogger(WriteService.class);

    private final PortfolioRegistry registry;
    private final PortfolioWriteAdapter writeAdapter;
    private final PersistenceService persistence;
    private final CalculationService calculations;
    private final AuditLogService auditLog;
    private final AccountingRulesService accountingRules;
    private final DashboardService dashboards;
    private final CsvTemplateService csvTemplates;
    private final BenchmarkService benchmarks;
    private final MutationExecutor executor;
    private final OperationCatalog catalog;
    private final PortfolioClientAdapter readAdapter;
    private volatile QuoteSourceService quoteSources;
    private volatile SecuritySearchService search;
    /** Serializes the last name check and move of new files (create, import) and file deletion. */
    /** Never {@code synchronized}: a deletion holds it while it waits for the file, see {@link PortfolioRegistry}. */
    private final Lock newFileLock = new ReentrantLock();

    private static final java.util.regex.Pattern FILE_NAME =
        java.util.regex.Pattern.compile("^[\\p{L}\\p{N}][\\p{L}\\p{N} _.-]{0,79}$");

    private static final int MAX_IMPORT_BYTES = 200 << 20;

    public record Download(String fileName, byte[] bytes) {}

    public record DeleteFileResponse(
        String fileId,
        String fileName,
        boolean deletedBackups,
        int deletedSnapshotsCount,
        int deletedDailyBackupsCount,
        int keptBackupsCount,
        @Nullable String preDeleteSnapshotId,
        boolean deletedAccountingRules,
        boolean deletedAuditLog
    ) {}

    public void setQuoteSources(QuoteSourceService quoteSources) {
        this.quoteSources = quoteSources;
    }

    public void setSearch(SecuritySearchService search) {
        this.search = search;
    }

    public WriteService(
            FolioConfig config,
            PortfolioRegistry registry,
            PortfolioClientAdapter readAdapter,
            PortfolioWriteAdapter writeAdapter,
            PersistenceService persistence,
            CalculationService calculations,
            AuditLogService auditLog,
            AccountingRulesService accountingRules) {
        this.registry = registry;
        this.writeAdapter = writeAdapter;
        this.persistence = persistence;
        this.calculations = calculations;
        this.auditLog = auditLog;
        this.accountingRules = accountingRules;
        this.dashboards = new DashboardService(registry);
        this.benchmarks = new BenchmarkService(registry);
        this.readAdapter = readAdapter;
        this.csvTemplates = new CsvTemplateService(registry.dataDir());
        this.catalog = new OperationCatalog(writeAdapter, new PortfolioImportAdapter(csvTemplates::list),
            this::requireSearch);
        this.executor = new MutationExecutor(config, registry, readAdapter, persistence, calculations, auditLog, catalog);
    }

    /**
     * Creates a new, empty portfolio file in the data folder (never overwrites) and registers it.
     * Building it up happens through ordinary changesets afterwards.
     */
    public PortfolioRegistry.FileSummary createFile(String fileName, String baseCurrency, String format, String source)
            throws IOException {
        return createFile(fileName, baseCurrency, format, source, null, null);
    }

    public PortfolioRegistry.FileSummary createFile(String fileName, String baseCurrency, String format, String source,
                                                    String accountName, String depotName)
            throws IOException {
        requireWritable();
        String stem = fileName == null ? "" : fileName.trim();
        String fmt = format == null || format.isBlank() ? null : format.trim().toLowerCase(java.util.Locale.ROOT);
        if (fmt != null && !fmt.equals("portfolio") && !fmt.equals("xml")) {
            throw new ValidationException("format must be 'portfolio' or 'xml'.");
        }
        // "Depot.xml" names the file and its format; the extension is never part of the name.
        int dot = stem.lastIndexOf('.');
        String ext = dot > 0 ? stem.substring(dot + 1).toLowerCase(java.util.Locale.ROOT) : "";
        if (ext.equals("portfolio") || ext.equals("xml")) {
            if (fmt != null && !fmt.equals(ext)) {
                throw new ValidationException("name ends in '." + ext + "' but format is '" + fmt + "'.");
            }
            fmt = ext;
            stem = stem.substring(0, dot).trim();
        }
        if (fmt == null) fmt = "portfolio";
        if (!FILE_NAME.matcher(stem).matches() || stem.endsWith(".")) {
            throw new ValidationException(ErrorCode.FILE_NAME_INVALID, java.util.Map.of(), "name must be 1-80 letters, digits, spaces, '_', '-' or '.', "
                + "starting with a letter or digit.");
        }
        String currency = baseCurrency == null || baseCurrency.isBlank() ? "EUR"
            : baseCurrency.trim().toUpperCase(java.util.Locale.ROOT);
        if (name.abuchen.portfolio.money.CurrencyUnit.getInstance(currency) == null) {
            throw new ValidationException("Unknown currency '" + baseCurrency + "'.");
        }
        String initialAccount = accountName == null ? "" : accountName.trim();
        String initialDepot = depotName == null ? "" : depotName.trim();
        java.nio.file.Path target = newFileTarget(stem, fmt);
        name.abuchen.portfolio.model.Client client = new name.abuchen.portfolio.model.Client();
        client.setBaseCurrency(currency);
        name.abuchen.portfolio.model.Account createdAccount = null;
        if (!initialAccount.isEmpty()) {
            createdAccount = new name.abuchen.portfolio.model.Account(initialAccount);
            createdAccount.setCurrencyCode(currency);
            client.addAccount(createdAccount);
        }
        if (!initialDepot.isEmpty()) {
            name.abuchen.portfolio.model.Portfolio createdDepot = new name.abuchen.portfolio.model.Portfolio(initialDepot);
            if (createdAccount != null) {
                createdDepot.setReferenceAccount(createdAccount);
            }
            client.addPortfolio(createdDepot);
        }
        java.nio.file.Path tmp = registry.dataDir().resolve(".folio-new-" + java.util.UUID.randomUUID() + ".tmp");
        try {
            readAdapter.saveNew(client, tmp, fmt.equals("xml"));
            moveIntoPlace(tmp, target);
        } finally {
            java.nio.file.Files.deleteIfExists(tmp);
        }
        return registerNew(target, null, "FILE_CREATED", "Created empty file " + target.getFileName() + " (base currency "
            + currency + ")", source, "file.create",
            List.of(dev.folio.core.ops.FieldChange.of("baseCurrency", null, currency)));
    }

    /**
     * Copies an existing Portfolio Performance file (e.g. from the desktop app) into the data folder and
     * registers it. The upload is loaded once before it lands there, so a broken or locked file never
     * appears in the folder; an encrypted file needs {@code given} or its password in FOLIO_FILE_PASSWORDS.
     */
    public PortfolioRegistry.FileSummary importFile(String uploadName, byte[] bytes, String source,
                                                    char @Nullable [] given) throws IOException {
        requireWritable();
        if (bytes == null || bytes.length == 0) {
            throw new ValidationException(ErrorCode.FILE_INVALID, java.util.Map.of(), "The upload is empty.");
        }
        if (bytes.length > MAX_IMPORT_BYTES) {
            throw new ValidationException(ErrorCode.FILE_TOO_LARGE, java.util.Map.of("mb", MAX_IMPORT_BYTES >> 20),
                "Portfolio files are limited to " + (MAX_IMPORT_BYTES >> 20) + " MB.");
        }
        String fileName = uploadName == null ? "" : uploadName.substring(uploadName.replace('\\', '/').lastIndexOf('/') + 1);
        int dot = fileName.lastIndexOf('.');
        String ext = dot > 0 ? fileName.substring(dot + 1).toLowerCase(java.util.Locale.ROOT) : "";
        if (!ext.equals("portfolio") && !ext.equals("xml")) {
            throw new ValidationException(ErrorCode.FILE_INVALID, java.util.Map.of(),
                "Only Portfolio Performance files (.portfolio or .xml) can be imported.");
        }
        java.nio.file.Path target = newFileTarget(importStem(fileName.substring(0, dot)), ext);
        // A dot file is ignored by the folder watcher until it is moved into place.
        java.nio.file.Path tmp = registry.dataDir().resolve(".folio-import-" + java.util.UUID.randomUUID() + "." + ext);
        try {
            java.nio.file.Files.write(tmp, bytes);
            boolean encrypted = readAdapter.isEncrypted(tmp);
            // Folio saves with the password it has: one sent along with a plain file must not encrypt it.
            char[] opened = encrypted ? given : null;
            char[] password = opened != null ? opened : registry.passwordFor(target.getFileName().toString());
            if (encrypted && password == null) throw needsPassword(fileName);
            name.abuchen.portfolio.model.Client client;
            try {
                client = readAdapter.load(tmp, password);
            } catch (PortfolioClientAdapter.WrongPasswordException e) {
                if (opened == null) throw needsPassword(fileName);
                throw PortfolioRegistry.wrongPassword(fileName);
            } catch (Exception e) {
                // PP core's reason is an XStream debug dump with internal class names: log only.
                log.info("Import of '{}' rejected: {}", fileName, e.toString());
                throw new ValidationException(ErrorCode.FILE_INVALID, java.util.Map.of(),
                    "Not a readable Portfolio Performance file.");
            }
            moveIntoPlace(tmp, target);
            return registerNew(target, opened, "FILE_IMPORTED", "Imported " + target.getFileName() + " ("
                + client.getAccounts().size() + " accounts, " + client.getPortfolios().size() + " depots, "
                + client.getSecurities().size() + " securities)", source, "file.import",
                List.of(dev.folio.core.ops.FieldChange.of("accounts", null, client.getAccounts().size()),
                    dev.folio.core.ops.FieldChange.of("depots", null, client.getPortfolios().size()),
                    dev.folio.core.ops.FieldChange.of("securities", null, client.getSecurities().size())));
        } finally {
            java.nio.file.Files.deleteIfExists(tmp);
        }
    }

    private static ValidationException needsPassword(String fileName) {
        return new ValidationException(ErrorCode.FILE_ENCRYPTED, java.util.Map.of("name", fileName),
            "The file is encrypted. Send its password in the form field 'password'.");
    }

    /** "Depot (2)" becomes "Depot 2": file ids and names stay within {@link #FILE_NAME}. */
    private static String importStem(String stem) {
        String clean = stem.replaceAll("[^\\p{L}\\p{N} _.-]", "").replaceAll("^[^\\p{L}\\p{N}]+", "")
            .replaceAll("\\s+", " ").trim();
        if (clean.length() > 80) clean = clean.substring(0, 80).trim();
        while (clean.endsWith(".")) clean = clean.substring(0, clean.length() - 1);
        return clean.isEmpty() ? "Portfolio" : clean;
    }

    /** The data-folder path for a new file, refusing names that differ from an existing file only in case. */
    private java.nio.file.Path newFileTarget(String stem, String fmt) throws IOException {
        java.nio.file.Path dir = registry.dataDir();
        java.nio.file.Path target = dir.resolve(stem + "." + fmt).normalize();
        if (!dir.equals(target.getParent())) throw new ValidationException("Invalid file name.");
        requireNoClash(target);
        return target;
    }

    /** Case- and format-insensitive, so names stay distinct on every file system and as file ids. */
    private static void requireNoClash(java.nio.file.Path target) throws IOException {
        String n0 = target.getFileName().toString();
        String wanted = n0.substring(0, n0.lastIndexOf('.')).toLowerCase(java.util.Locale.ROOT);
        try (java.util.stream.Stream<java.nio.file.Path> files = java.nio.file.Files.list(target.getParent())) {
            java.util.Optional<java.nio.file.Path> clash = files
                .filter(p -> {
                    String n = p.getFileName().toString();
                    int dot = n.lastIndexOf('.');
                    return dot > 0 && n.substring(0, dot).toLowerCase(java.util.Locale.ROOT).equals(wanted);
                })
                .findFirst();
            if (clash.isPresent()) throw fileExists(clash.get());
        }
    }

    /**
     * Checks the name again and moves the finished file in, as one step: parallel creates of one name
     * (a double click, two agents) all pass the early check while their files are being written.
     */
    private void moveIntoPlace(java.nio.file.Path tmp, java.nio.file.Path target) throws IOException {
        newFileLock.lock();
        try {
            requireNoClash(target);
            try {
                java.nio.file.Files.move(tmp, target);
            } catch (java.nio.file.FileAlreadyExistsException e) {
                throw fileExists(target);
            }
        } finally {
            newFileLock.unlock();
        }
    }

    private static DuplicateConflictException fileExists(java.nio.file.Path file) {
        String name = file.getFileName().toString();
        return new DuplicateConflictException(ErrorCode.FILE_EXISTS, java.util.Map.of("name", name),
            "A file named '" + name + "' already exists.");
    }

    private PortfolioRegistry.FileSummary registerNew(java.nio.file.Path target, char @Nullable [] password,
                                                      String action, String summary,
                                                      String source, String op,
                                                      List<dev.folio.core.ops.FieldChange> values) throws IOException {
        String id = registry.register(target, password);
        if (id == null) throw new IOException("Wrote " + target.getFileName() + " but could not load it.");
        auditLog.append(id, action, summary, null, List.of(), source == null || source.isBlank() ? "api" : source.trim(),
            List.of(op), List.of(new AuditLogService.ChangeDetail(op, target.getFileName().toString(),
                values.stream().map(dev.folio.core.ops.FieldChange::field).toList(), null, summary, values, null)));
        return registry.summary(id);
    }

    /**
     * Deletes a portfolio file from {@code FOLIO_DATA_DIR}. Blocked in read-only mode (403).
     * Verifies {@code expectedRevision} (if given) and the optimistic file guard under {@code newFileLock}
     * and the file's write lock. When {@code deleteBackups} is false, takes a final fsynced pre-delete
     * snapshot and archives all snapshots, daily backups, and per-file accounting rules into
     * {@code backups/_deleted/<fileId>-<ts>/}. The audit log is always kept with a final {@code FILE_DELETED} entry.
     */
    public DeleteFileResponse deleteFile(String fileId, boolean deleteBackups,
                                         @Nullable Long expectedRevision, @Nullable String source) throws IOException {
        requireWritable();
        String actor = (source == null || source.isBlank()) ? "api" : source.trim();
        PersistenceService.DeleteFileResult res;
        newFileLock.lock();
        try {
            PersistenceService.DeleteFileResult[] done = new PersistenceService.DeleteFileResult[1];
            PortfolioRegistry.WriteAction<Void> deletion = managed -> {
                if (managed.isDeleted()) {
                    throw new PortfolioNotFoundException(ErrorCode.FILE_NOT_FOUND, java.util.Map.of("file", fileId),
                        "No portfolio file with id '" + fileId + "' is registered.");
                }
                if (expectedRevision != null && managed.revision() != expectedRevision) {
                    throw new ServiceExceptions.OptimisticLockConflictException(
                        ErrorCode.FILE_CHANGED,
                        java.util.Map.of("file", fileId),
                        "Portfolio '" + fileId + "' changed (expected revision " + expectedRevision
                            + ", current " + managed.revision() + ").");
                }
                done[0] = persistence.deleteFile(
                    managed,
                    deleteBackups,
                    () -> registry.unregisterUnderWriteLock(managed),
                    accountingRules
                );
                return null;
            };
            if (!registry.deleteLocked(fileId, deletion)) {
                ManagedPortfolio managed = registry.require(fileId);
                managed.lock().writeLock().lock();
                try {
                    deletion.apply(managed);
                } finally {
                    managed.lock().writeLock().unlock();
                }
            }
            res = done[0];
        } finally {
            newFileLock.unlock();
        }

        calculations.invalidateAll();
        FileSidecars.clearSharedState(fileId, quoteSources);

        String summary = deleteBackups
            ? "Deleted " + res.fileName() + " including "
                + (res.deletedSnapshotsCount() + res.deletedDailyBackupsCount()) + " backup(s)"
            : "Deleted " + res.fileName() + " (archived " + res.keptBackupsCount() + " backup(s))";
        auditLog.append(
            fileId,
            "FILE_DELETED",
            summary,
            res.preDeleteSnapshotId(),
            List.of(),
            actor,
            List.of("file.delete"),
            List.of(new AuditLogService.ChangeDetail("file.delete", res.fileName(), List.of(), null, summary,
                List.of(), null))
        );
        log.info("Deleted portfolio file '{}' (deleteBackups={}, source={})", fileId, deleteBackups, actor);

        return new DeleteFileResponse(
            res.fileId(),
            res.fileName(),
            res.deletedBackups(),
            res.deletedSnapshotsCount(),
            res.deletedDailyBackupsCount(),
            res.keptBackupsCount(),
            res.preDeleteSnapshotId(),
            res.deletedAccountingRules(),
            res.deletedAuditLog()
        );
    }

    /**
     * The file exactly as it is on disk; read under the file's read lock so no save is half-way. Folio never writes a
     * locked one, so that needs no lock, and it stays encrypted.
     */
    public Download download(String fileId) throws IOException {
        if (registry.isLocked(fileId)) {
            java.nio.file.Path file = registry.pathOf(fileId);
            return new Download(file.getFileName().toString(), java.nio.file.Files.readAllBytes(file));
        }
        return registry.readLocked(fileId, m -> {
            try {
                return new Download(m.path().getFileName().toString(), java.nio.file.Files.readAllBytes(m.path()));
            } catch (IOException e) {
                throw new java.io.UncheckedIOException(e);
            }
        });
    }

    public MutationExecutor executor() {
        return executor;
    }

    public AuditLogService auditLog() {
        return auditLog;
    }

    public void requireWritable() {
        executor.requireWritable();
    }

    public BatchTransactionResponse createTransactions(String fileId, BatchTransactionRequest request,
                                                       Boolean queryDryRun) throws IOException {
        // ?dryRun=false never overrides body dryRun:true
        boolean dryRun = Boolean.TRUE.equals(queryDryRun)
            || (request != null && Boolean.TRUE.equals(request.dryRun()));
        if (request == null) {
            throw new ValidationException("Request must include a non-empty 'transactions' list.");
        }
        ChangesetResponse res = executor.executeOne(fileId, catalog.get("transactions.create"),
            new TransactionOps.CreateInput(request.skipDuplicates(), request.transactions()), dryRun, request.source());
        BatchTransactionCoreResult r = firstResult(res);
        return new BatchTransactionResponse(fileId, res.dryRun(), res.revision(), res.backupId(),
            r.created(), r.skippedDuplicates(), r.warnings());
    }

    public DeleteTransactionResult deleteTransaction(String fileId, String txUuid, String source) throws IOException {
        ChangesetResponse res = executor.executeOne(fileId, catalog.get("transaction.delete"),
            new TransactionOps.DeleteInput(txUuid), false, source);
        TransactionOps.Deleted r = firstResult(res);
        return new DeleteTransactionResult(fileId, r.deletedUuid(), r.deletedCrossEntry(), res.revision(), res.backupId());
    }

    /** A stored transaction as an edit form needs it (the fields of transaction.update). */
    public TransactionDraft describeTransaction(String fileId, String txUuid) {
        return registry.readLocked(fileId, managed -> runCore(() ->
            TransactionDraft.of(fileId, txUuid, writeAdapter.describeTransaction(managed.client(), txUuid))));
    }

    public dev.folio.core.ops.TaxonomyOps.TaxonomyStructure describeTaxonomies(String fileId) {
        return registry.readLocked(fileId, managed -> runCore(() ->
            dev.folio.core.ops.TaxonomyOps.describe(fileId, managed.client())));
    }

    /** Every search source at once, independent of a file. */
    public SecuritySearchResponse searchSecurities(String query, int limit) {
        return requireSearch().searchAll(query, limit);
    }

    /** Global search over the file and every online source; see {@link dev.folio.core.model.SearchModels}. */
    public SecuritySearchReport searchSecurities(String fileId, String query, int answered, int limit) {
        return requireSearch().search(fileId, query, answered, limit);
    }

    /** One hit with every source asked specifically for it, and which of them did not answer. */
    public SecurityHitReport describeSearchHit(String fileId, String key) {
        return requireSearch().describe(fileId, key);
    }

    /** Downloads recent quotes of an offer; never writes. */
    public QuotePreview previewQuotes(String fileId, String offer) {
        return runCore(() -> requireSearch().preview(fileId, offer));
    }

    private SecuritySearchService requireSearch() {
        SecuritySearchService s = search;
        if (s == null) throw new IllegalStateException("The security search is not wired.");
        return s;
    }

    public InstrumentMutationResponse createInstrument(String fileId, InstrumentOps.CreateInput input,
                                                       String source) throws IOException {
        return instrumentResponse(fileId, executor.executeOne(fileId, catalog.get("instrument.create"),
            Objects.requireNonNull(input), false, source));
    }

    public InstrumentMutationResponse patchInstrument(String fileId, InstrumentOps.UpdateInput input,
                                                      String source) throws IOException {
        return instrumentResponse(fileId, executor.executeOne(fileId, catalog.get("instrument.update"),
            Objects.requireNonNull(input), false, source));
    }

    private static InstrumentMutationResponse instrumentResponse(String fileId, ChangesetResponse res) {
        InstrumentOps.InstrumentResult r = firstResult(res);
        return new InstrumentMutationResponse(fileId, res.revision(), res.backupId(), r.quotesFetched(), r.security());
    }

    /** PATCH /accounts/{uuid} serves cash accounts and depots alike, so pick the operation by kind. */
    public AccountMutationResponse patchAccount(String fileId, String uuid, PatchAccountRequest req) throws IOException {
        if (req == null || (req.retired() == null && req.name() == null && req.note() == null
                && req.referenceAccountUuid() == null)) {
            throw new ValidationException("Patch payload must set 'retired', 'name', 'note' or 'referenceAccountUuid'.");
        }
        boolean isDepot = registry.readLocked(fileId, managed ->
            managed.client().getPortfolios().stream().anyMatch(p -> uuid.equals(p.getUUID())));
        boolean isAccount = !isDepot && registry.readLocked(fileId, managed ->
            managed.client().getAccounts().stream().anyMatch(a -> uuid.equals(a.getUUID())));
        if (!isDepot && !isAccount) {
            throw new PortfolioNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, java.util.Map.of("uuid", uuid),
                "No account or depot with uuid '" + uuid + "' in file '" + fileId + "'.");
        }
        if (isAccount && req.referenceAccountUuid() != null) {
            throw new ValidationException("'referenceAccountUuid' only applies to depots.");
        }
        ChangesetResponse res = isDepot
            ? executor.executeOne(fileId, catalog.get("depot.update"),
                new AccountOps.DepotUpdateInput(uuid, req.name(), req.referenceAccountUuid(), req.note(), req.retired()),
                false, req.source())
            : executor.executeOne(fileId, catalog.get("account.update"),
                new AccountOps.AccountUpdateInput(uuid, req.name(), null, req.note(), req.retired()), false, req.source());
        AccountOps.AccountState r = firstResult(res);
        return new AccountMutationResponse(fileId, res.revision(), res.backupId(), r.uuid(), r.kind(), r.name(), r.retired());
    }

    public AssignTaxonomiesResponse assignTaxonomies(String fileId, String securityUuid,
                                                     AssignTaxonomiesRequest req, Boolean queryDryRun) throws IOException {
        boolean dryRun = Boolean.TRUE.equals(queryDryRun)
            || (req != null && Boolean.TRUE.equals(req.dryRun()));
        if (req == null) {
            throw new ValidationException("Request must include a non-empty 'assignments' list.");
        }
        ChangesetResponse res = executor.executeOne(fileId, catalog.get("instrument.classify"),
            new InstrumentOps.ClassifyInput(securityUuid, req.assignments()), dryRun, req.source());
        InstrumentOps.Classified r = firstResult(res);
        return new AssignTaxonomiesResponse(fileId, securityUuid, res.dryRun(), res.revision(), res.backupId(),
            r.assigned());
    }

    /** Tries a quote feed configuration on a copy of a security; never writes. */
    public InstrumentOps.FeedTestResult testQuoteFeed(String fileId, InstrumentOps.FeedTestInput input) {
        if (input == null) throw new ValidationException("Request body is required.");
        record Base(name.abuchen.portfolio.model.Security security, String baseCurrency) {}
        Base base = registry.readLocked(fileId, managed -> runCore(() -> new Base(
            input.uuid() != null ? InstrumentOps.require(managed.client(), input.uuid()).deepCopy() : null,
            managed.client().getBaseCurrency())));
        // The download runs outside the lock on a detached copy.
        return runCore(() -> InstrumentOps.testFeed(base.security(), base.baseCurrency(), input));
    }

    public ReconcileResponse reconcile(String fileId, ReconcileRequest req) {
        return registry.readLocked(fileId, managed ->
            runCore(() -> writeAdapter.reconcile(fileId, managed.client(), req)));
    }

    /**
     * A pre-write snapshot with the audit entry of the write that took it ({@code trigger}, null when the
     * log no longer holds it or the file is locked).
     */
    public record BackupItem(String backupId, java.time.Instant createdAt, long sizeBytes, String sha256,
                             @Nullable AuditLogService.AuditEntry trigger) {}

    public List<BackupItem> listBackups(String fileId) throws IOException {
        List<BackupInfo> backups = persistence.listBackups(registry.pathOf(fileId).getParent(), fileId);
        // The log names what is in the file, which stays closed as long as the file is locked.
        java.util.Map<String, AuditLogService.AuditEntry> triggers =
            registry.isLocked(fileId) ? java.util.Map.of() : auditLog.entriesByBackupId(fileId);
        return backups.stream()
            .map(b -> new BackupItem(b.backupId(), b.createdAt(), b.sizeBytes(), b.sha256(), triggers.get(b.backupId())))
            .toList();
    }

    public int dailyBackupsCount(String fileId) {
        return FileSidecars.dailyBackupCount(registry.pathOf(fileId).getParent(), fileId);
    }

    public boolean hasCustomAccountingRules(String fileId) {
        registry.pathOf(fileId);
        return accountingRules.hasCustomFileRules(fileId);
    }

    public int auditEntriesCount(String fileId) throws IOException {
        registry.pathOf(fileId);
        return auditLog.count(fileId);
    }

    public RestoreResult restoreBackup(String fileId, String backupId, String source) throws IOException {
        requireWritable();
        return registry.writeLocked(fileId, managed -> {
            RestoreResult result = persistence.restoreBackup(managed, backupId);
            calculations.invalidateAll();
            String summary = "Restored backup '" + backupId + "' (pre-restore snapshot '"
                + result.preRestoreBackupId() + "')";
            auditLog.append(fileId, "BACKUP_RESTORED", summary, result.preRestoreBackupId(), List.of(), source,
                List.of(), List.of(new AuditLogService.ChangeDetail("backup.restore", backupId, List.of(), null, summary)));
            return result;
        });
    }

    public AuditLogService.AuditLogResponse listAudit(String fileId, int limit, int offset) throws IOException {
        registry.require(fileId);
        return auditLog.list(fileId, limit, offset);
    }

    public AccountingRulesService.AccountingRulesResponse getAccountingRules(String fileId) throws IOException {
        return getAccountingRules(fileId, "en");
    }

    public AccountingRulesService.AccountingRulesResponse getAccountingRules(String fileId, String lang) throws IOException {
        registry.require(fileId);
        return accountingRules.getRules(fileId, lang);
    }

    public DashboardsResponse getDashboards(String fileId) throws IOException {
        return dashboards.get(fileId);
    }

    /** No audit entry: the portfolio's data stays as it is. */
    public DashboardsResponse saveDashboards(String fileId, SaveDashboardsRequest request) throws IOException {
        requireWritable();
        return dashboards.save(fileId, request.dashboards(), request.expectedVersion());
    }

    public CsvTemplatesResponse csvTemplates() {
        return templateNames(csvTemplates.list());
    }

    private static CsvTemplatesResponse templateNames(List<CsvTemplate> templates) {
        return new CsvTemplatesResponse(templates.stream().map(t -> new CsvTemplateInfo(t.name())).toList());
    }

    public CsvTemplatesResponse saveCsvTemplate(String name, CsvMapping mapping) {
        requireWritable();
        return templateNames(csvTemplates.save(name, mapping));
    }

    public CsvTemplatesResponse deleteCsvTemplate(String name) {
        requireWritable();
        return templateNames(csvTemplates.delete(name));
    }

    public BenchmarksResponse getBenchmarks(String fileId) throws IOException {
        return benchmarks.get(fileId);
    }

    /** No audit entry: the portfolio's data stays as it is. */
    public BenchmarksResponse saveBenchmarks(String fileId, SaveBenchmarksRequest request) throws IOException {
        requireWritable();
        return benchmarks.save(fileId, request.ids());
    }

    /** {@code expectedVersion}: see {@link AccountingRulesService#saveRules}; null = no check (last write wins). */
    public AccountingRulesService.AccountingRulesResponse saveAccountingRules(
            String fileId, String content, String scope, String expectedVersion, String source) throws IOException {
        requireWritable();
        registry.require(fileId);
        AccountingRulesService.AccountingRulesResponse previous = accountingRules.getRules(fileId);
        AccountingRulesService.AccountingRulesResponse saved =
            accountingRules.saveRules(fileId, content, scope, expectedVersion);
        String summary = "Saved " + saved.source() + " accounting rules (" + content.length() + " chars)";
        String diff = dev.folio.core.TextDiff.lines(previous.custom() ? previous.content() : "", saved.content());
        auditLog.append(fileId, "ACCOUNTING_RULES_UPDATED", summary, null, List.of(),
            (source == null || source.isBlank()) ? "api" : source, List.of("rules.save"),
            List.of(new AuditLogService.ChangeDetail("rules.save", null, List.of(), null, summary,
                List.of(), diff)));
        return saved;
    }

    @SuppressWarnings("unchecked")
    private static <T> T firstResult(ChangesetResponse res) {
        return (T) res.results().get(0).result();
    }

    @FunctionalInterface
    private interface CoreSupplier<T> {
        T get();
    }

    private static <T> T runCore(CoreSupplier<T> supplier) {
        try {
            return supplier.get();
        } catch (CoreValidationException e) {
            throw new ValidationException(e.code(), e.params(), e.getMessage());
        } catch (CoreDuplicateException e) {
            throw new DuplicateConflictException(e.code(), e.params(), e.getMessage());
        } catch (CoreNotFoundException e) {
            throw new PortfolioNotFoundException(e.code(), e.params(), e.getMessage());
        } catch (IllegalArgumentException e) {
            throw new ValidationException(e.getMessage());
        }
    }
}
