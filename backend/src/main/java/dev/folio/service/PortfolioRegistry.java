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

    @FunctionalInterface
    public interface WriteAction<T> {
        T apply(ManagedPortfolio managed) throws IOException;
    }

    private final Path dataDir;
    private final PortfolioClientAdapter adapter;
    private final Map<String, char[]> filePasswords;
    private final ConcurrentHashMap<String, ManagedPortfolio> portfolios = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<Path, String> pathToId = new ConcurrentHashMap<>();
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
        this.dataDir = dataDir.toAbsolutePath().normalize();
        this.adapter = adapter;
        this.filePasswords = filePasswords != null ? filePasswords : Map.of();
    }

    public void start() throws IOException {
        Files.createDirectories(dataDir);
        scanDirectory();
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
                scheduleDebouncedEvent(fullPath, kind);
            }
            if (!key.reset()) {
                break;
            }
        }
    }

    private void scheduleDebouncedEvent(Path path, WatchEvent.Kind<?> kind) {
        ScheduledFuture<?> prev = pendingReloads.get(path);
        if (prev != null) {
            prev.cancel(false);
        }
        ScheduledFuture<?> future = debounceExecutor.schedule(() -> {
            pendingReloads.remove(path);
            if (kind == StandardWatchEventKinds.ENTRY_DELETE || !Files.exists(path)) {
                removeFile(path);
            } else {
                loadOrReloadFile(path);
            }
        }, WATCH_DEBOUNCE_MS, TimeUnit.MILLISECONDS);
        pendingReloads.put(path, future);
    }

    public void loadOrReloadFile(Path path) {
        Path normalized = path.toAbsolutePath().normalize();
        if (!Files.isRegularFile(normalized)) {
            return;
        }
        try {
            String existingId = pathToId.get(normalized);

            if (existingId != null) {
                ManagedPortfolio managed = portfolios.get(existingId);
                if (managed != null) {
                    managed.lock().writeLock().lock();
                    try {
                        if (!Files.isRegularFile(normalized)) {
                            return;
                        }
                        // Fix #7: Compute mtime & SHA-256 INSIDE the write lock, BEFORE loading
                        Instant diskMtime = Files.getLastModifiedTime(normalized).toInstant();
                        String diskSha = PersistenceService.computeSha256(normalized);

                        // Same content as loaded (our own atomic save, a touch, or an edit reverted before
                        // its reload ran): nothing to reload, but adopt the new mtime so the optimistic
                        // guard does not refuse every later write.
                        if (diskSha.equals(managed.loadedSha256())) {
                            managed.adoptMtime(diskMtime);
                            return;
                        }
                        Client reloaded = adapter.load(normalized, managed.password());
                        if (!PersistenceService.computeSha256(normalized).equals(diskSha)) {
                            return; // changed while parsing: the parse may not match diskSha; its own event reloads
                        }
                        managed.updateState(reloaded, diskMtime, diskSha);
                        log.info("Reloaded portfolio '{}' after external change (revision={})",
                            existingId, managed.revision());
                    } finally {
                        managed.lock().writeLock().unlock();
                    }
                    return;
                }
            }

            Instant diskMtime = Files.getLastModifiedTime(normalized).toInstant();
            String diskSha = PersistenceService.computeSha256(normalized);
            String id = allocateFileId(normalized);
            boolean encrypted = adapter.isEncrypted(normalized);
            char[] password = resolvePassword(id, normalized.getFileName().toString());
            Client client = adapter.load(normalized, password);
            ManagedPortfolio managed = new ManagedPortfolio(id, normalized, encrypted, password, client, diskMtime, diskSha);
            portfolios.put(id, managed);
            pathToId.put(normalized, id);
            log.info("Loaded portfolio '{}' from {} (base={}, securities={}, accounts={}, portfolios={})",
                id, normalized.getFileName(), client.getBaseCurrency(),
                client.getSecurities().size(), client.getAccounts().size(), client.getPortfolios().size());
        } catch (Exception e) {
            log.error("Failed to load portfolio file {}: {}", normalized, e.getMessage());
        }
    }

    private void removeFile(Path path) {
        String id = pathToId.remove(path.toAbsolutePath().normalize());
        if (id != null) {
            portfolios.remove(id);
            log.info("Unregistered removed portfolio '{}'", id);
        }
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
        String fileName = path.getFileName().toString();
        int dot = fileName.lastIndexOf('.');
        String stem = dot > 0 ? fileName.substring(0, dot) : fileName;
        String base = stem.toLowerCase(Locale.ROOT)
            .replaceAll("[^a-z0-9_-]+", "-")
            .replaceAll("^-+|-+$", "");
        if (base.isEmpty()) {
            base = "portfolio";
        }
        String candidate = base;
        int suffix = 2;
        while (portfolios.containsKey(candidate)) {
            candidate = base + "-" + suffix++;
        }
        return candidate;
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
    public String register(Path path) {
        loadOrReloadFile(path);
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

    public ManagedPortfolio require(String fileId) {
        ManagedPortfolio managed = portfolios.get(fileId);
        if (managed == null) {
            throw new PortfolioNotFoundException(ErrorCode.FILE_NOT_FOUND, java.util.Map.of("file", fileId),
                "No portfolio file with id '" + fileId + "' is registered.");
        }
        return managed;
    }

    public <T> T readLocked(String fileId, Function<ManagedPortfolio, T> action) {
        ManagedPortfolio managed = require(fileId);
        managed.lock().readLock().lock();
        try {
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
