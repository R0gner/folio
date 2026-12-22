package dev.folio.service;

import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import java.io.IOException;
import java.nio.file.FileSystems;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardWatchEventKinds;
import java.nio.file.WatchEvent;
import java.nio.file.WatchKey;
import java.nio.file.WatchService;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Function;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.Client;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Discovers, loads, locks, and hot-reloads Portfolio Performance files in FOLIO_DATA_DIR.
 */
public class PortfolioRegistry implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(PortfolioRegistry.class);
    private static final long WATCH_DEBOUNCE_MS = 300;

    public record FileSummary(
        String id,
        String name,
        String baseCurrency,
        long revision,
        Instant lastModified,
        int securitiesCount,
        int accountsCount,
        int portfoliosCount,
        int transactionsCount,
        boolean encrypted
    ) {}

    /** An encrypted file without a password that opens it; its {@code id} stays the same once it is open. */
    public record LockedFile(String id, String name) {}

    /** Wrong passwords in a row for one file: from the fifth on, each costs a minute. */
    private record WrongPasswords(int count, Instant blockedUntil) {
        static final WrongPasswords NONE = new WrongPasswords(0, Instant.EPOCH);

        WrongPasswords oneMore(Instant now) {
            return new WrongPasswords(count + 1, count + 1 >= 5 ? now.plusSeconds(60) : Instant.EPOCH);
        }
    }

    @FunctionalInterface
    public interface WriteAction<T> {
        T apply(ManagedPortfolio managed) throws IOException;
    }

    private final Path dataDir;
    private final PortfolioClientAdapter adapter;
    private final Map<String, char[]> filePasswords;
    private final ConcurrentHashMap<String, ManagedPortfolio> portfolios = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Path, String> pathToId = new ConcurrentHashMap<>();
    /** id -> id the pre-#88 rule gave the same file, allocated the same way (for the startup migration). */
    private final ConcurrentHashMap<String, String> legacyIds = new ConcurrentHashMap<>();
    /** id -> last revision of a file that is gone: another file under this id counts on from there. */
    private final ConcurrentHashMap<String, Long> lastRevisions = new ConcurrentHashMap<>();
    /** Encrypted files Folio has no password for, by path. */
    private final ConcurrentHashMap<Path, LockedFile> locked = new ConcurrentHashMap<>();
    private final Map<String, WrongPasswords> wrongPasswords = new ConcurrentHashMap<>();
    /**
     * Held while a file gets its id, through its whole parse; never wait for a portfolio's lock inside. A lock and not
     * {@code synchronized}, like {@link #unlocking}: a virtual thread that waits inside a monitor keeps its carrier.
     */
    private final ReentrantLock registration = new ReentrantLock();
    /** Held for one try of a password; the file's write lock may be waited for inside. */
    private final ReentrantLock unlocking = new ReentrantLock();
    private final Clock clock;
    private final ScheduledExecutorService debounceExecutor = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "folio-watch-debounce");
        t.setDaemon(true);
        return t;
    });
    private final ConcurrentHashMap<Path, ScheduledFuture<?>> pendingReloads = new ConcurrentHashMap<>();

    private volatile boolean running;
    private WatchService watchService;
    private Thread watchThread;

    public PortfolioRegistry(Path dataDir, PortfolioClientAdapter adapter, Map<String, char[]> filePasswords) {
        this(dataDir, adapter, filePasswords, Clock.systemUTC());
    }

    public PortfolioRegistry(Path dataDir, PortfolioClientAdapter adapter, Map<String, char[]> filePasswords, Clock clock) {
        this.clock = clock;
        this.dataDir = dataDir.toAbsolutePath().normalize();
        this.adapter = adapter;
        this.filePasswords = filePasswords != null ? filePasswords : Map.of();
    }

    public void start() throws IOException {
        Files.createDirectories(dataDir);
        scanDirectory();
        FileIdMigration.run(dataDir, renamedIds());
        startWatcher();
    }

    public void scanDirectory() throws IOException {
        try (Stream<Path> stream = Files.list(dataDir)) {
            List<Path> files = stream
                .filter(Files::isRegularFile)
                .filter(PortfolioRegistry::isSupportedPortfolioFile)
                .sorted(Comparator.comparing(p -> p.getFileName().toString()))
                .toList();

            for (Path file : files) {
                loadOrReloadFile(file);
            }
        }
    }

    private void startWatcher() {
        try {
            this.watchService = FileSystems.getDefault().newWatchService();
            dataDir.register(watchService,
                StandardWatchEventKinds.ENTRY_CREATE,
                StandardWatchEventKinds.ENTRY_MODIFY,
                StandardWatchEventKinds.ENTRY_DELETE);
            this.running = true;
            this.watchThread = new Thread(this::watchLoop, "folio-file-watcher");
            this.watchThread.setDaemon(true);
            this.watchThread.start();
            log.info("Watching {} for portfolio file changes", dataDir);
        } catch (IOException e) {
            log.warn("Could not start file watcher on {}: {}", dataDir, e.getMessage());
        }
    }

    private void watchLoop() {
        while (running) {
            WatchKey key;
            try {
                key = watchService.take();
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                break;
            } catch (Exception e) {
                if (running) {
                    log.warn("File watcher stopped unexpectedly: {}", e.getMessage());
                }
                break;
            }

            for (WatchEvent<?> event : key.pollEvents()) {
                WatchEvent.Kind<?> kind = event.kind();
                if (kind == StandardWatchEventKinds.OVERFLOW) {
                    continue;
                }
                @SuppressWarnings("unchecked")
                Path fileName = ((WatchEvent<Path>) event).context();
                Path fullPath = dataDir.resolve(fileName).toAbsolutePath().normalize();
                if (!isSupportedPortfolioFile(fullPath)) {
                    continue;
                }
                scheduleDebouncedEvent(fullPath);
            }
            if (!key.reset()) {
                break;
            }
        }
    }

    private void scheduleDebouncedEvent(Path path) {
        ScheduledFuture<?> prev = pendingReloads.get(path);
        if (prev != null) {
            prev.cancel(false);
        }
        ScheduledFuture<?>[] holder = new ScheduledFuture<?>[1];
        ScheduledFuture<?> future = debounceExecutor.schedule(() -> {
            pendingReloads.remove(path, holder[0]);
            // Always check current disk existence instead of trusting a delayed ENTRY_DELETE event:
            // deleting and immediately recreating a file of the same name must never unregister the new file.
            if (!Files.exists(path)) {
                removeFile(path);
            } else {
                loadOrReloadFile(path);
            }
        }, WATCH_DEBOUNCE_MS, TimeUnit.MILLISECONDS);
        holder[0] = future;
        pendingReloads.put(path, future);
    }

    /** Loads a new file or takes over an external change; a file that cannot be opened is logged, never thrown. */
    public void loadOrReloadFile(Path path) {
        Path normalized = path.toAbsolutePath().normalize();
        try {
            load(normalized, null);
        } catch (Exception e) {
            log.error("Failed to load portfolio file {}: {}", normalized, e.getMessage());
        }
    }

    /** @param given password somebody entered for this file; null = the configured one, if any */
    private void load(Path file, char[] given) throws IOException {
        if (!Files.isRegularFile(file) || reloadRegistered(file)) return;
        registration.lock();
        try {
            if (!pathToId.containsKey(file)) {
                registerFile(file, given);
                return;
            }
        } finally {
            registration.unlock();
        }
        reloadRegistered(file); // registered by another thread meanwhile
    }

    /** False when the file is not registered (any more), so it has to be opened like a new one. */
    private boolean reloadRegistered(Path file) throws IOException {
        String existingId = pathToId.get(file);
        ManagedPortfolio managed = existingId == null ? null : portfolios.get(existingId);
        if (managed == null) return false;
        managed.lock().writeLock().lock();
        try {
            if (managed.isDeleted() || !Files.isRegularFile(file)) {
                return true;
            }
            // Fix #7: Compute mtime & SHA-256 INSIDE the write lock, BEFORE loading
            Instant diskMtime = Files.getLastModifiedTime(file).toInstant();
            String diskSha = PersistenceService.computeSha256(file);

            // Same content as loaded (our own atomic save, a touch, or an edit reverted before
            // its reload ran): nothing to reload, but adopt the new mtime so the optimistic
            // guard does not refuse every later write.
            if (diskSha.equals(managed.loadedSha256())) {
                managed.adoptMtime(diskMtime);
                return true;
            }
            boolean encrypted = adapter.isEncrypted(file);
            if (encrypted ? managed.password() == null : managed.encrypted()) {
                return passwordChanged(managed);
            }
            Client reloaded;
            try {
                reloaded = adapter.load(file, managed.password());
            } catch (PortfolioClientAdapter.WrongPasswordException e) {
                return passwordChanged(managed);
            } catch (Exception e) {
                // Keep serving the loaded state; the notice and FILE_UNREADABLE tell the user (#224).
                if (PersistenceService.computeSha256(file).equals(diskSha)) {
                    managed.markUnreadable(e.getMessage(), diskSha);
                }
                log.error("Failed to reload portfolio '{}' after external change, keeping the last "
                    + "loaded state: {}", existingId, e.getMessage());
                return true;
            }
            if (!PersistenceService.computeSha256(file).equals(diskSha)) {
                return true; // changed while parsing: the parse may not match diskSha; its own event reloads
            }
            managed.updateState(reloaded, diskMtime, diskSha);
            log.info("Reloaded portfolio '{}' after external change (revision={})", existingId, managed.revision());
            return true;
        } finally {
            managed.lock().writeLock().unlock();
        }
    }

    /**
     * Somebody set, changed or removed the password outside Folio. The loaded state goes, and the file is opened
     * like a new one: saving on with the old password would undo that change. Write lock only.
     */
    private boolean passwordChanged(ManagedPortfolio managed) {
        log.info("The password of portfolio '{}' was changed outside Folio", managed.fileId());
        unregisterUnderWriteLock(managed);
        return false;
    }

    private void registerFile(Path file, char[] given) throws IOException {
        String fileName = file.getFileName().toString();
        Instant diskMtime = Files.getLastModifiedTime(file).toInstant();
        String diskSha = PersistenceService.computeSha256(file);
        LockedFile waiting = locked.get(file);
        String id = waiting != null ? waiting.id() : allocateFileId(file);
        String legacyId = legacyIds.containsKey(id) ? legacyIds.get(id) : allocateLegacyFileId(file);
        boolean encrypted = adapter.isEncrypted(file);
        // Folio saves with the password it has: one entered for a file that is plain by now must not encrypt it.
        char[] entered = encrypted ? given : null;
        char[] password = entered != null ? entered : resolvePassword(id, fileName);
        // FOLIO_FILE_PASSWORDS may still name the file by its pre-#88 id.
        if (password == null) password = resolvePassword(legacyId, fileName);
        if (encrypted && password == null) {
            lock(file, id, legacyId, "it is password protected");
            return;
        }
        Client client;
        try {
            client = adapter.load(file, password);
        } catch (PortfolioClientAdapter.WrongPasswordException e) {
            if (entered != null) throw e;
            lock(file, id, legacyId, "the password in FOLIO_FILE_PASSWORDS does not open it");
            return;
        } catch (Exception e) {
            if (entered == null && locked.remove(file) != null) legacyIds.remove(id); // replaced by something unreadable
            throw e;
        }
        ManagedPortfolio managed = new ManagedPortfolio(id, file, encrypted, password, client, diskMtime, diskSha,
            lastRevisions.getOrDefault(id, 0L) + 1);
        portfolios.put(id, managed);
        legacyIds.put(id, legacyId);
        pathToId.put(file, id);
        locked.remove(file);
        log.info("Loaded portfolio '{}' from {} (base={}, securities={}, accounts={}, portfolios={})",
            id, fileName, client.getBaseCurrency(),
            client.getSecurities().size(), client.getAccounts().size(), client.getPortfolios().size());
    }

    private void lock(Path file, String id, String legacyId, String reason) {
        legacyIds.put(id, legacyId);
        if (locked.put(file, new LockedFile(id, file.getFileName().toString())) == null) {
            log.info("Portfolio '{}' stays locked: {}. Open it in the web UI.", id, reason);
        }
    }

    /**
     * Opens a locked file with the password somebody entered. Folio keeps it in memory only, to save the file with it;
     * after a restart the file is locked again. A file that is open already is answered as it is.
     */
    public FileSummary unlock(String fileId, char[] password) throws IOException {
        unlocking.lock(); // one try at a time, so parallel ones cannot pass the limit
        try {
            Path file = lockedPath(fileId);
            if (file == null) return summary(require(fileId).fileId());
            String name = file.getFileName().toString();
            if (password.length == 0) throw wrongPassword(name);
            WrongPasswords wrong = wrongPasswords.getOrDefault(fileId, WrongPasswords.NONE);
            long waitSeconds = Duration.between(clock.instant(), wrong.blockedUntil()).toSeconds();
            if (waitSeconds > 0) {
                throw new ServiceExceptions.TooManyAttemptsException(ErrorCode.FILE_PASSWORD_ATTEMPTS,
                    Map.of("name", name, "seconds", waitSeconds),
                    "Too many wrong passwords for '" + name + "'. Try again in " + waitSeconds + " seconds.");
            }
            try {
                load(file, password);
            } catch (PortfolioClientAdapter.WrongPasswordException e) {
                wrongPasswords.put(fileId, wrong.oneMore(clock.instant()));
                log.warn("Wrong password for locked portfolio '{}'", fileId);
                throw wrongPassword(name);
            } catch (IOException | RuntimeException e) {
                log.error("Failed to open locked portfolio '{}': {}", fileId, e.getMessage());
                throw new ServiceExceptions.ValidationException(ErrorCode.FILE_INVALID, Map.of(),
                    "Not a readable Portfolio Performance file.");
            }
            wrongPasswords.remove(fileId);
            return summary(require(fileId).fileId());
        } finally {
            unlocking.unlock();
        }
    }

    static ServiceExceptions.ValidationException wrongPassword(String name) {
        return new ServiceExceptions.ValidationException(ErrorCode.FILE_PASSWORD_WRONG, Map.of("name", name),
            "The password does not open '" + name + "'.");
    }

    /** Password protected files that are not open, by name. */
    public List<LockedFile> lockedFiles() {
        return locked.values().stream().sorted(Comparator.comparing(LockedFile::name)).toList();
    }

    private Path lockedPath(String fileId) {
        return locked.entrySet().stream().filter(e -> e.getValue().id().equals(fileId))
            .map(Map.Entry::getKey).findFirst().orElse(null);
    }

    public boolean isLocked(String fileId) {
        return lockedPath(fileId) != null;
    }

    /** Where a file lies, whether it is open or locked. */
    public Path pathOf(String fileId) {
        Path file = lockedPath(fileId);
        return file != null ? file : require(fileId).path();
    }

    /**
     * Runs {@code deletion} on a locked file while nobody can open it. It gets the file as a portfolio without content:
     * enough to copy and delete the bytes on disk.
     *
     * @return false when the file is not locked (any more)
     */
    public boolean deleteLocked(String fileId, WriteAction<?> deletion) throws IOException {
        unlocking.lock();
        registration.lock();
        try {
            Path file = lockedPath(fileId);
            if (file == null) return false;
            ManagedPortfolio managed = new ManagedPortfolio(fileId, file, true, null, new Client(),
                Files.getLastModifiedTime(file).toInstant(), PersistenceService.computeSha256(file),
                lastRevisions.getOrDefault(fileId, 0L) + 1);
            managed.lock().writeLock().lock();
            try {
                deletion.apply(managed);
            } finally {
                managed.lock().writeLock().unlock();
            }
            locked.remove(file);
            wrongPasswords.remove(fileId);
            return true;
        } finally {
            registration.unlock();
            unlocking.unlock();
        }
    }

    private void removeFile(Path path) {
        Path normalized = path.toAbsolutePath().normalize();
        String id = pathToId.get(normalized);
        if (id == null) {
            registration.lock();
            try {
                LockedFile gone = Files.exists(normalized) ? null : locked.remove(normalized);
                if (gone != null) legacyIds.remove(gone.id());
            } finally {
                registration.unlock();
            }
            return;
        }
        ManagedPortfolio managed = portfolios.get(id);
        if (managed == null) {
            pathToId.remove(normalized, id);
            return;
        }
        managed.lock().writeLock().lock();
        try {
            // Re-check under the write lock: a delete followed immediately by a recreate leaves the file on disk.
            if (Files.exists(normalized) || managed.isDeleted() || portfolios.get(id) != managed) {
                return;
            }
            unregisterUnderWriteLock(managed);
            log.info("Unregistered removed portfolio '{}'", id);
        } finally {
            managed.lock().writeLock().unlock();
        }
    }

    /**
     * Unregisters {@code managed}, cancels any pending debounced reload for its path, and marks it deleted so
     * concurrent threads waiting on its lock fail cleanly with 404. Caller MUST hold {@code managed.lock().writeLock()}.
     */
    public void unregisterUnderWriteLock(ManagedPortfolio managed) {
        Path normalized = managed.path().toAbsolutePath().normalize();
        ScheduledFuture<?> pending = pendingReloads.remove(normalized);
        if (pending != null) {
            pending.cancel(false);
        }
        managed.markDeleted();
        lastRevisions.put(managed.fileId(), managed.revision());
        pathToId.remove(normalized, managed.fileId());
        portfolios.remove(managed.fileId(), managed);
        legacyIds.remove(managed.fileId());
    }

    /** The configured password for a file that is not registered yet (null when none is set). */
    public char[] passwordFor(String fileName) {
        int dot = fileName.lastIndexOf('.');
        return resolvePassword(dot > 0 ? fileName.substring(0, dot).toLowerCase(Locale.ROOT) : fileName, fileName);
    }

    private char[] resolvePassword(String id, String fileName) {
        if (filePasswords.containsKey(id)) return filePasswords.get(id);
        if (filePasswords.containsKey(fileName)) return filePasswords.get(fileName);
        return null;
    }

    private String allocateFileId(Path path) {
        return unique(fileIdBase(stemOf(path)),
            id -> portfolios.containsKey(id) || locked.values().stream().anyMatch(l -> l.id().equals(id)));
    }

    /** The id the pre-#88 rule would have given this file, allocated against the files registered so far. */
    private String allocateLegacyFileId(Path path) {
        return unique(legacyFileIdBase(stemOf(path)), legacyIds::containsValue);
    }

    private static String stemOf(Path path) {
        String fileName = path.getFileName().toString();
        int dot = fileName.lastIndexOf('.');
        return dot > 0 ? fileName.substring(0, dot) : fileName;
    }

    private static String unique(String base, java.util.function.Predicate<String> taken) {
        String candidate = base;
        int suffix = 2;
        while (taken.test(candidate)) {
            candidate = base + "-" + suffix++;
        }
        return candidate;
    }

    /**
     * The id of a file in URLs and API paths: its name in lower case, German umlauts transliterated
     * (ä -> ae, ß -> ss), other diacritics stripped (é -> e), anything else but a-z, 0-9, '_' and '-' a dash (#88).
     */
    static String fileIdBase(String stem) {
        String german = stem.toLowerCase(Locale.ROOT)
            .replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss");
        String ascii = java.text.Normalizer.normalize(german, java.text.Normalizer.Form.NFD).replaceAll("\\p{M}+", "");
        return slug(ascii);
    }

    /** The id rule before #88 (non-ASCII letters dropped); only to find state stored under the old id. */
    static String legacyFileIdBase(String stem) {
        return slug(stem.toLowerCase(Locale.ROOT));
    }

    private static String slug(String lower) {
        String base = lower.replaceAll("[^a-z0-9_-]+", "-").replaceAll("^-+|-+$", "");
        return base.isEmpty() ? "portfolio" : base;
    }

    /** Files whose id changed with the #88 rule, as new id -> old id (ids allocated in this process). */
    public Map<String, String> renamedIds() {
        Map<String, String> out = new java.util.TreeMap<>();
        legacyIds.forEach((id, legacy) -> {
            if (!id.equals(legacy)) out.put(id, legacy);
        });
        return out;
    }

    public static boolean isSupportedPortfolioFile(Path path) {
        String name = path.getFileName().toString();
        if (name.startsWith(".")) {
            return false;
        }
        String lower = name.toLowerCase(Locale.ROOT);
        return lower.endsWith(".portfolio") || lower.endsWith(".xml");
    }

    public Path dataDir() {
        return dataDir;
    }

    /** Loads a file that Folio itself just created and returns its id (null when it could not be loaded). */
    public String register(Path path, char[] password) throws IOException {
        load(path.toAbsolutePath().normalize(), password);
        return pathToId.get(path.toAbsolutePath().normalize());
    }

    public FileSummary summary(String fileId) {
        return listFiles().stream().filter(f -> f.id().equals(fileId)).findFirst()
            .orElseThrow(() -> new ServiceExceptions.PortfolioNotFoundException("No file '" + fileId + "'."));
    }

    public int count() {
        return portfolios.size();
    }

    public List<FileSummary> listFiles() {
        List<FileSummary> list = new ArrayList<>();
        for (ManagedPortfolio managed : portfolios.values()) {
            managed.lock().readLock().lock();
            try {
                if (managed.isDeleted()) {
                    continue;
                }
                Client c = managed.client();
                list.add(new FileSummary(
                    managed.fileId(),
                    managed.path().getFileName().toString(),
                    c.getBaseCurrency(),
                    managed.revision(),
                    managed.loadedMtime(),
                    c.getSecurities().size(),
                    c.getAccounts().size(),
                    c.getPortfolios().size(),
                    c.getAllTransactions().size(),
                    managed.encrypted()
                ));
            } finally {
                managed.lock().readLock().unlock();
            }
        }
        list.sort(Comparator.comparing(FileSummary::id));
        return list;
    }

    /** Files whose content on disk no longer loads after an external change, by id. */
    public List<ManagedPortfolio> unreadableFiles() {
        return portfolios.values().stream().filter(m -> !m.isDeleted() && m.unreadableError() != null)
            .sorted(Comparator.comparing(ManagedPortfolio::fileId)).toList();
    }

    public ManagedPortfolio require(String fileId) {
        ManagedPortfolio managed = portfolios.get(fileId);
        if (managed == null || managed.isDeleted()) {
            throw notFound(fileId);
        }
        return managed;
    }

    private dev.folio.core.CodedException notFound(String fileId) {
        for (LockedFile file : locked.values()) {
            if (file.id().equals(fileId)) {
                return new ServiceExceptions.FileLockedException(ErrorCode.FILE_LOCKED, Map.of("name", file.name()),
                    "'" + file.name() + "' is password protected and locked. Only the user can open it, in Folio's web UI.");
            }
        }
        return new PortfolioNotFoundException(ErrorCode.FILE_NOT_FOUND, java.util.Map.of("file", fileId),
            "No portfolio file with id '" + fileId + "' is registered.");
    }

    /**
     * Never call this, or {@link #writeLocked}, inside {@code synchronized} or a {@code computeIfAbsent}: on Java 21 a
     * virtual thread that waits there keeps its carrier thread. With as many of them as the machine has cores, whoever
     * is next for the file cannot run any more and the server hangs for good.
     */
    public <T> T readLocked(String fileId, Function<ManagedPortfolio, T> action) {
        ManagedPortfolio managed = require(fileId);
        managed.lock().readLock().lock();
        try {
            if (managed.isDeleted()) {
                throw notFound(fileId);
            }
            if (managed.isPoisoned()) {
                throw new ServiceExceptions.ServiceUnavailableException(ErrorCode.FILE_UNAVAILABLE, java.util.Map.of("file", fileId),
                    "Portfolio '" + fileId + "' is temporarily unavailable after a failed recovery: "
                        + managed.poisonedReason());
            }
            return action.apply(managed);
        } finally {
            managed.lock().readLock().unlock();
        }
    }

    public <T> T writeLocked(String fileId, WriteAction<T> action) throws IOException {
        ManagedPortfolio managed = require(fileId);
        managed.lock().writeLock().lock();
        try {
            if (managed.isDeleted()) {
                throw notFound(fileId);
            }
            if (managed.isPoisoned()) {
                throw new ServiceExceptions.ServiceUnavailableException(ErrorCode.FILE_UNAVAILABLE, java.util.Map.of("file", fileId),
                    "Portfolio '" + fileId + "' is temporarily unavailable after a failed recovery: "
                        + managed.poisonedReason());
            }
            return action.apply(managed);
        } finally {
            managed.lock().writeLock().unlock();
        }
    }

    @Override
    public void close() {
        running = false;
        debounceExecutor.shutdownNow();
        if (watchService != null) {
            try {
                watchService.close();
            } catch (IOException ignored) {
                // ignore on shutdown
            }
        }
        if (watchThread != null) {
            watchThread.interrupt();
        }
    }
}
