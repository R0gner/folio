package dev.folio.service;

import dev.folio.core.model.Nullable;
import dev.folio.core.CodedException;
import dev.folio.core.ErrorCode;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import dev.folio.core.PpAccount;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.QuoteStatus;
import dev.folio.core.QuoteSourceCatalog.Kind;
import dev.folio.core.QuoteSourceCatalog.Source;
import dev.folio.core.QuoteStatus.LastRefresh;
import dev.folio.core.model.CoreModels.QuoteFailure;
import dev.folio.core.ops.Doc;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Properties;
import java.util.Set;
import java.util.TreeMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import java.util.function.Predicate;
import name.abuchen.portfolio.oauth.AuthenticationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Credentials for PP's quote sources (API keys and the PP account), kept in
 * {@code <dataDir>/quote-sources/}, separate from portfolio files. PP core still does all fetching;
 * this service only hands it the credentials, imports them from a desktop {@code .prefs} file
 * (mounted next to the portfolio or uploaded), checks the PP login daily and remembers the last
 * quote refresh failures for the notices.
 */
public class QuoteSourceService implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(QuoteSourceService.class);

    /** File name of the desktop preferences that hold the API keys. */
    public static final String PREFS_FILE_NAME = "name.abuchen.portfolio.ui.prefs";

    public record KeyState(String key, boolean set, @Nullable String hint) {}

    /** Last test fetch with the stored key: {@code ok}, when, with which security, provider's error. */
    public record KeyCheck(Instant at, boolean ok, @Nullable String security, @Nullable String error) {}

    public record SourceStatus(String id, String name, @Doc(allowed = {"account", "api_key"}) String kind,
                               boolean required, boolean ready, List<KeyState> keys, int securities,
                               @Nullable String helpUrl, @Nullable KeyCheck lastCheck,
                               @Doc("Version of this source's keys (a counter); send it back as `expectedVersion` "
                                   + "when changing them, so a change made elsewhere in the meantime is not "
                                   + "overwritten (409 keys-changed).")
                               String version) {}

    public record AccountStatus(boolean loggedIn, boolean expired, @Nullable String email, @Nullable String plan,
                                @Nullable Instant lastCheckAt, @Nullable String lastCheckResult) {}

    public record PrefsFileStatus(String path, boolean present, @Nullable Instant importedAt) {}

    public record QuoteSourcesStatus(List<SourceStatus> sources, AccountStatus ppAccount, PrefsFileStatus prefsFile) {}

    public record ImportResult(List<String> imported, int keys) {}

    public record LoginStart(String authorizeUrl) {}

    /** Persistent state (no secrets besides the keys map). Unknown fields (a newer Folio) are ignored, not fatal. */
    @JsonIgnoreProperties(ignoreUnknown = true)
    static final class State {
        public Map<String, String> keys = new TreeMap<>();
        public String prefsFileSha256;
        public Instant prefsImportedAt;
        public boolean ppLoginKnown;
        public Instant ppLastCheckAt;
        public String ppLastCheckResult;
        public Map<String, List<QuoteFailure>> lastRefreshFailures = new HashMap<>();
        public Map<String, LastRefresh> lastRefreshes = new HashMap<>();
        public Map<String, KeyCheck> keyChecks = new HashMap<>();
        /** Bumped on every change of a source's keys; the API's {@code version} the key forms send back. */
        public Map<String, Long> keyRevisions = new TreeMap<>();

        /** Missing maps (older or hand-edited files) as empty ones. */
        State normalized() {
            if (keys == null) keys = new TreeMap<>();
            if (lastRefreshFailures == null) lastRefreshFailures = new HashMap<>();
            if (lastRefreshes == null) lastRefreshes = new HashMap<>();
            if (keyChecks == null) keyChecks = new HashMap<>();
            if (keyRevisions == null) keyRevisions = new TreeMap<>();
            return this;
        }

        String revision(String sourceId) {
            return String.valueOf(keyRevisions.getOrDefault(sourceId, 0L));
        }

        void bump(String sourceId) {
            keyRevisions.merge(sourceId, 1L, Long::sum);
        }
    }

    private final Path dir;
    private final SettingsStore<State> store;
    private final Path prefsFile;
    private final PortfolioRegistry registry;
    private final ObjectMapper mapper = new ObjectMapper()
        .registerModule(new JavaTimeModule())
        .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
    /** Last saved state; replaced, never changed, so readers need no lock (changes go through {@link #update}). */
    private volatile State state = new State();
    private PpAccount pp;
    private ScheduledExecutorService scheduler;
    private volatile PpAccount.Identity identity;

    public QuoteSourceService(Path dataDir, Path prefsFile, PortfolioRegistry registry) {
        this.dir = dataDir.resolve("quote-sources");
        this.store = SettingsStore.of(dir.resolve("state.json"), "quote source keys", new SettingsStore.Codec<>() {
            @Override
            public State decode(byte[] bytes) {
                try {
                    return mapper.readValue(bytes, State.class).normalized();
                } catch (IOException e) {
                    log.warn("Could not read quote source state: {}", e.getMessage());
                    return new State();
                }
            }

            @Override
            public byte[] encode(State value) throws IOException {
                return mapper.writerWithDefaultPrettyPrinter().writeValueAsBytes(value);
            }

            @Override
            public State empty() {
                return new State();
            }
        }, true, ErrorCode.KEYS_CHANGED);
        this.prefsFile = prefsFile != null ? prefsFile : dataDir.resolve(PREFS_FILE_NAME);
        this.registry = registry;
    }

    /** Loads stored credentials, imports a changed prefs file, hands everything to PP core. */
    public void start(boolean scheduleChecks) {
        try {
            Files.createDirectories(dir);
            state = store.read().value();
        } catch (IOException e) {
            log.warn("Could not read quote source state: {}", e.getMessage());
        }
        state.keys.forEach(QuoteSourceCatalog::apply);
        importPrefsFileIfChanged();
        try {
            pp = new PpAccount(dir.resolve("pp-token"));
            if (pp.isLoggedIn() && !state.ppLoginKnown) updateQuietly(s -> s.ppLoginKnown = true);
        } catch (IOException e) {
            log.warn("{}", e.getMessage());
        }
        if (scheduleChecks && pp != null) {
            scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "folio-pp-login-check");
                t.setDaemon(true);
                return t;
            });
            scheduler.scheduleAtFixedRate(this::checkPpLoginSafe, 1, TimeUnit.DAYS.toMinutes(1), TimeUnit.MINUTES);
        }
    }

    // ---- status -------------------------------------------------------------------------------

    public QuoteSourcesStatus status() {
        Map<String, Integer> usage = usageCounts();
        List<SourceStatus> sources = new ArrayList<>();
        State st = state;
        for (Source s : QuoteSourceCatalog.sources()) {
            List<KeyState> keys = s.keys().stream().map(k -> {
                String v = st.keys.get(k);
                return new KeyState(k, v != null, v == null ? null : hint(v));
            }).toList();
            sources.add(new SourceStatus(s.id(), s.name(), s.kind().name().toLowerCase(Locale.ROOT), s.required(),
                isReady(s, st), keys, usage.getOrDefault(s.id(), 0), s.helpUrl(), st.keyChecks.get(s.id()),
                st.revision(s.id())));
        }
        return new QuoteSourcesStatus(sources, accountStatus(st),
            new PrefsFileStatus(prefsFile.toString(), Files.isRegularFile(prefsFile), st.prefsImportedAt));
    }

    /** Whether quotes of this feed can be fetched now (false only for a required source without credentials). */
    public boolean feedReady(String feedId) {
        return QuoteSourceCatalog.forFeed(feedId).map(this::isReady).orElse(true);
    }

    public boolean isReady(Source s) {
        return isReady(s, state);
    }

    private boolean isReady(Source s, State st) {
        if (s.kind() == Kind.ACCOUNT) return pp != null && pp.isLoggedIn();
        if (!s.required()) return true;
        return s.keys().stream().anyMatch(st.keys::containsKey);
    }

    /** Whether a key of this source is stored (also for sources that work without one). */
    public boolean hasKey(String sourceId) {
        State st = state;
        return QuoteSourceCatalog.byId(sourceId).stream().flatMap(s -> s.keys().stream()).anyMatch(st.keys::containsKey);
    }

    /** Changes with every change of the source's keys. */
    public String keyVersion(String sourceId) {
        return state.revision(sourceId);
    }

    public boolean ppLoginExpired() {
        return pp != null && !pp.isLoggedIn() && state.ppLoginKnown;
    }

    /** Plan of the signed-in PP account; null when signed out or not known. May ask PP's server the first time. */
    public @Nullable String ppPlan() {
        return accountStatus(state).plan();
    }

    /** One security that needs a source's credentials. */
    public record UsedBy(String fileId, String securityUuid, String securityName) {}

    /** Securities per source that need credentials, summed over all portfolio files. */
    public Map<String, Integer> usageCounts() {
        Map<String, Integer> counts = new LinkedHashMap<>();
        usage().forEach((id, list) -> counts.put(id, list.size()));
        return counts;
    }

    /**
     * Securities per source that need credentials, over all portfolio files, sorted by name per file. Only those
     * whose prices count today ({@link QuoteStatus#used}), so a sold one raises no warning.
     */
    public Map<String, List<UsedBy>> usage() {
        Map<String, List<UsedBy>> result = new LinkedHashMap<>();
        for (PortfolioRegistry.FileSummary file : registry.listFiles()) {
            try {
                Map<String, List<UsedBy>> perFile = registry.readLocked(file.id(), m -> {
                    Map<String, List<UsedBy>> out = new LinkedHashMap<>();
                    if (m.client() == null) return out;
                    Map<String, Set<String>> usage = QuoteSourceCatalog.usage(m.client());
                    if (usage.isEmpty()) return out;
                    Set<String> used = used(m.client());
                    Map<String, String> names = new HashMap<>();
                    m.client().getSecurities().forEach(sec -> names.put(sec.getUUID(), sec.getName()));
                    usage.forEach((id, uuids) -> {
                        List<UsedBy> users = uuids.stream().filter(used::contains)
                            .map(u -> new UsedBy(file.id(), u, names.get(u)))
                            .sorted(java.util.Comparator.comparing(UsedBy::securityName,
                                java.util.Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER)))
                            .toList();
                        if (!users.isEmpty()) out.put(id, users);
                    });
                    return out;
                });
                perFile.forEach((id, list) -> result.computeIfAbsent(id, k -> new ArrayList<>()).addAll(list));
            } catch (RuntimeException e) {
                log.debug("Skipping quote source usage of '{}': {}", file.id(), e.getMessage());
            }
        }
        return result;
    }

    private static Set<String> used(name.abuchen.portfolio.model.Client client) {
        return QuoteStatus.used(client, LocalDate.now()).stream()
            .map(name.abuchen.portfolio.model.Security::getUUID).collect(java.util.stream.Collectors.toSet());
    }

    public Map<String, List<QuoteFailure>> lastRefreshFailures() {
        return Map.copyOf(state.lastRefreshFailures);
    }

    /**
     * Current historical feed of each active (not retired) security of a file, so stale refresh
     * failures (feed switched to manual/another source, security retired) drop out of the notices.
     */
    public Map<String, String> activeFeeds(String fileId) {
        try {
            return registry.readLocked(fileId, m -> {
                Map<String, String> feeds = new HashMap<>();
                if (m.client() == null) return feeds;
                m.client().getSecurities().stream().filter(s -> !s.isRetired() && s.getFeed() != null)
                    .forEach(s -> feeds.put(s.getUUID(), s.getFeed()));
                return feeds;
            });
        } catch (RuntimeException e) {
            return Map.of();
        }
    }

    public Optional<LastRefresh> lastRefresh(String fileId) {
        return Optional.ofNullable(state.lastRefreshes.get(fileId));
    }

    /**
     * Called after every quote refresh, with the failures of the securities it {@code covered}. Earlier failures stay
     * for the other securities {@code inFile}, e.g. one that was added while the refresh was running.
     *
     * @param full set when the refresh was about every security of the file
     */
    public void recordRefresh(String fileId, Set<String> covered, Set<String> inFile, List<QuoteFailure> failures,
                              @Nullable LastRefresh full) {
        Predicate<QuoteFailure> stays = f -> inFile.contains(f.securityUuid()) && !covered.contains(f.securityUuid());
        if (full == null && failures.isEmpty()
            && state.lastRefreshFailures.getOrDefault(fileId, List.of()).stream().allMatch(stays)) return;
        updateQuietly(s -> {
            List<QuoteFailure> all = new ArrayList<>(s.lastRefreshFailures.getOrDefault(fileId, List.of()));
            all.removeIf(stays.negate());
            failures.forEach(f -> all.add(new QuoteFailure(f.securityUuid(), f.securityName(), f.feedId(), maskKeys(f.message()))));
            if (all.isEmpty()) s.lastRefreshFailures.remove(fileId);
            else s.lastRefreshFailures.put(fileId, List.copyOf(all));
            if (full != null) s.lastRefreshes.put(fileId, full);
        });
    }

    /** Removes all per-file state stored for a deleted portfolio file. */
    public void clearFile(String fileId) {
        updateQuietly(s -> {
            s.lastRefreshFailures.remove(fileId);
            s.lastRefreshes.remove(fileId);
        });
    }

    // ---- API keys -------------------------------------------------------------------------------

    /**
     * Sets keys of one source, all or none. {@code expectedVersion} is the source's version the form was
     * opened with ({@link SourceStatus#version}); null skips the check.
     */
    public QuoteSourcesStatus setKeys(String sourceId, Map<String, String> values, @Nullable String expectedVersion) {
        Source source = QuoteSourceCatalog.byId(sourceId)
            .filter(s -> s.kind() == Kind.API_KEY)
            .orElseThrow(() -> new ValidationException(ErrorCode.QUOTE_SOURCE_UNKNOWN, Map.of("id", String.valueOf(sourceId)),
                "Unknown quote source with API key: " + sourceId));
        if (values == null || values.isEmpty()) throw new ValidationException(ErrorCode.QUOTE_KEY_EMPTY, Map.of(), "No key given.");
        // Validate every entry first: a rejected request must not change anything.
        for (String key : values.keySet()) {
            if (!source.keys().contains(key)) {
                throw new ValidationException(ErrorCode.QUOTE_SOURCE_UNKNOWN, Map.of("id", String.valueOf(key)),
                    source.name() + " has no key " + key);
            }
        }
        update(source.id(), expectedVersion, s -> {
            values.forEach((key, value) -> {
                String v = value == null ? "" : value.trim();
                if (v.isEmpty()) s.keys.remove(key);
                else s.keys.put(key, v);
            });
            s.keyChecks.remove(source.id());
            s.bump(source.id());
        }, values.keySet());
        checkKeysQuietly(List.of(source));
        return status();
    }

    public QuoteSourcesStatus clearKeys(String sourceId, @Nullable String expectedVersion) {
        Source source = QuoteSourceCatalog.byId(sourceId)
            .orElseThrow(() -> new ValidationException(ErrorCode.QUOTE_SOURCE_UNKNOWN, Map.of("id", String.valueOf(sourceId)),
                "Unknown quote source: " + sourceId));
        update(source.id(), expectedVersion, s -> {
            source.keys().forEach(s.keys::remove);
            s.keyChecks.remove(source.id());
            s.bump(source.id());
        }, source.keys());
        return status();
    }

    /** Imports the known API keys from a desktop {@code name.abuchen.portfolio.ui.prefs}. */
    public ImportResult importPrefs(byte[] content) {
        Map<String, String> found = parsePrefs(content);
        if (found.isEmpty()) {
            throw new ValidationException(ErrorCode.PREFS_NO_KEYS, Map.of("file", PREFS_FILE_NAME), "No API keys found. Expected Portfolio Performance's "
                + PREFS_FILE_NAME + " (in the workspace under .metadata/.plugins/org.eclipse.core.runtime/.settings/).");
        }
        List<String> sources = new ArrayList<>();
        List<Source> touched = new ArrayList<>();
        for (Source s : QuoteSourceCatalog.sources()) {
            if (s.keys().stream().anyMatch(found::containsKey)) {
                sources.add(s.id());
                touched.add(s);
            }
        }
        update(null, null, s -> {
            s.keys.putAll(found);
            s.prefsImportedAt = Instant.now();
            touched.forEach(t -> {
                s.keyChecks.remove(t.id());
                s.bump(t.id());
            });
        }, found.keySet());
        log.info("Imported {} API key(s) from PP preferences ({})", found.size(), sources);
        checkKeysQuietly(touched);
        return new ImportResult(sources, found.size());
    }

    /**
     * Tries the stored key of {@code sourceId} with one historical fetch for a security that uses the
     * source (nothing is saved to the portfolio). Fails when no security uses it.
     */
    public QuoteSourcesStatus checkKey(String sourceId) {
        Source source = QuoteSourceCatalog.byId(sourceId)
            .filter(s -> s.kind() == Kind.API_KEY)
            .orElseThrow(() -> new ValidationException(ErrorCode.QUOTE_SOURCE_UNKNOWN, Map.of("id", String.valueOf(sourceId)),
                "Unknown quote source with API key: " + sourceId));
        if (!runCheck(source)) {
            throw new ValidationException(ErrorCode.QUOTE_CHECK_NO_SECURITY, Map.of("name", source.name()),
                "No security uses " + source.name() + ", so there is nothing to test the key with.");
        }
        return status();
    }

    /** After a key change: test it right away where a security uses the source. */
    private void checkKeysQuietly(List<Source> sources) {
        for (Source s : sources) {
            State st = state;
            if (s.keys().stream().noneMatch(st.keys::containsKey)) continue;
            try {
                runCheck(s);
            } catch (RuntimeException e) {
                log.warn("Key check for {} failed: {}", s.id(), maskKeys(e.getMessage()));
            }
        }
    }

    /** Returns false when no security uses the source. */
    private boolean runCheck(Source source) {
        name.abuchen.portfolio.model.Security sample = null;
        for (PortfolioRegistry.FileSummary file : registry.listFiles()) {
            try {
                sample = registry.readLocked(file.id(), m -> m.client() == null ? null
                    : QuoteSourceCatalog.sampleSecurity(m.client(), source).orElse(null));
            } catch (RuntimeException e) {
                log.debug("Skipping '{}' for key check: {}", file.id(), e.getMessage());
            }
            if (sample != null) break;
        }
        if (sample == null) return false;
        // The fetch only reads the security's feed settings; it runs outside the file lock.
        QuoteSourceCatalog.FeedTest test = QuoteSourceCatalog.testFetch(sample);
        KeyCheck check = new KeyCheck(Instant.now(), test.error() == null, test.securityName(), maskKeys(test.error()));
        update(null, null, s -> s.keyChecks.put(source.id(), check), Set.of());
        log.info("Key check {}: {}", source.id(), test.error() == null ? "ok" : test.error());
        return true;
    }

    /** Sources whose last key check failed (for the notices). */
    public Map<String, KeyCheck> failedKeyChecks() {
        Map<String, KeyCheck> failed = new HashMap<>();
        state.keyChecks.forEach((id, c) -> {
            if (!c.ok()) failed.put(id, c);
        });
        return failed;
    }

    static Map<String, String> parsePrefs(byte[] content) {
        Properties props = new Properties();
        try {
            props.load(new ByteArrayInputStream(content == null ? new byte[0] : content));
        } catch (IOException | IllegalArgumentException e) {
            throw new ValidationException(ErrorCode.PREFS_INVALID, Map.of(), "Not a preferences file: " + e.getMessage());
        }
        Set<String> known = QuoteSourceCatalog.knownKeys();
        Map<String, String> found = new TreeMap<>();
        for (String name : props.stringPropertyNames()) {
            String v = props.getProperty(name);
            if (known.contains(name) && v != null && !v.isBlank()) found.put(name, v.trim());
        }
        return found;
    }

    private void importPrefsFileIfChanged() {
        if (!Files.isRegularFile(prefsFile)) return;
        try {
            byte[] content = Files.readAllBytes(prefsFile);
            String sha = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(content));
            if (sha.equals(state.prefsFileSha256)) return;
            Map<String, String> found = parsePrefs(content);
            update(null, null, s -> {
                s.keys.putAll(found);
                s.prefsFileSha256 = sha;
                if (!found.isEmpty()) s.prefsImportedAt = Instant.now();
                QuoteSourceCatalog.sources().stream()
                    .filter(src -> src.keys().stream().anyMatch(found::containsKey))
                    .forEach(src -> s.bump(src.id()));
            }, found.keySet());
            log.info("Imported {} API key(s) from {}", found.size(), prefsFile);
        } catch (Exception e) {
            log.warn("Could not import PP preferences from {}: {}", prefsFile, e.getMessage());
        }
    }

    // ---- PP account -----------------------------------------------------------------------------

    public LoginStart startPpLogin() {
        try {
            return new LoginStart(requirePp().startLogin());
        } catch (AuthenticationException e) {
            throw loginFailed(e);
        }
    }

    private static ValidationException loginFailed(Exception e) {
        // The web UI shows only the translated sentence; PP's own reason stays in the log and the API.
        log.warn("PP login failed: {}", e.getMessage());
        return new ValidationException(ErrorCode.PP_LOGIN_FAILED,
            Map.of("reason", e.getMessage() == null ? "" : e.getMessage()), e.getMessage());
    }

    public QuoteSourcesStatus completePpLogin(String redirectedTo) {
        try {
            identity = requirePp().completeLogin(redirectedTo);
        } catch (AuthenticationException e) {
            throw loginFailed(e);
        } catch (CodedException e) {
            throw new ValidationException(e.code(), e.params(), e.getMessage());
        }
        update(null, null, s -> {
            s.ppLoginKnown = true;
            s.ppLastCheckAt = Instant.now();
            s.ppLastCheckResult = PpAccount.CheckResult.OK.name();
        }, Set.of());
        return status();
    }

    public QuoteSourcesStatus logoutPp() {
        requirePp().logout();
        identity = null;
        update(null, null, s -> {
            s.ppLoginKnown = false;
            s.ppLastCheckResult = null;
        }, Set.of());
        return status();
    }

    public QuoteSourcesStatus checkPpLogin() {
        PpAccount.CheckResult result = requirePp().check();
        Instant now = Instant.now();
        update(null, null, s -> {
            s.ppLastCheckAt = now;
            s.ppLastCheckResult = result.name();
        }, Set.of());
        if (result == PpAccount.CheckResult.EXPIRED) log.warn("PP account login expired; sign in again in Folio.");
        return status();
    }

    private void checkPpLoginSafe() {
        try {
            if (pp != null && pp.isLoggedIn()) checkPpLogin();
        } catch (RuntimeException e) {
            log.warn("PP login check failed: {}", e.getMessage());
            dev.folio.core.ErrorReporter.report("Daily PP login check", e);
        }
    }

    private AccountStatus accountStatus(State st) {
        if (pp == null) return new AccountStatus(false, false, null, null, null, "UNAVAILABLE");
        boolean loggedIn = pp.isLoggedIn();
        PpAccount.Identity id = identity;
        if (loggedIn && id == null) {
            id = pp.identity().orElse(null);
            identity = id;
        }
        return new AccountStatus(loggedIn, ppLoginExpired(), loggedIn && id != null ? id.email() : null,
            loggedIn && id != null ? id.plan() : null, st.ppLastCheckAt, st.ppLastCheckResult);
    }

    private PpAccount requirePp() {
        if (pp == null) {
            throw new ValidationException(ErrorCode.PP_LOGIN_UNAVAILABLE, Map.of(),
                "The PP login is unavailable in this build of PP core.");
        }
        return pp;
    }

    // ---- persistence ----------------------------------------------------------------------------

    private static String maskKeys(String text) {
        return QuoteSourceCatalog.redact(text);
    }

    static String hint(String value) {
        return QuoteSourceCatalog.hint(value);
    }

    /**
     * Applies {@code change} to a fresh copy of the stored state and saves it ({@link SettingsStore}): when the
     * change throws or the save fails, neither the state nor PP core's keys change. With a {@code sourceId}, the
     * change is refused (409 keys-changed) when that source's keys moved past {@code expectedVersion}. {@code keys} are handed
     * to PP core after the save, in save order.
     */
    private void update(@Nullable String sourceId, @Nullable String expectedVersion, Consumer<State> change,
                        java.util.Collection<String> keys) {
        try {
            store.update(null, s -> {
                if (sourceId != null) {
                    String current = s.revision(sourceId);
                    SettingsStore.requireRevision(expectedVersion, current, ErrorCode.KEYS_CHANGED,
                        Map.of("source", sourceId, "version", current),
                        "The keys of " + sourceId + " changed since version " + expectedVersion + " (now " + current
                            + "). Read them again (GET /quote-sources), or send no expectedVersion to overwrite.");
                }
                change.accept(s);
                return s;
            }, committed -> {
                state = committed;
                keys.forEach(k -> QuoteSourceCatalog.apply(k, committed.keys.get(k)));
            });
        } catch (IOException e) {
            throw new CodedException(ErrorCode.CREDENTIALS_NOT_SAVED, Map.of(),
                "Could not save quote source credentials: " + e.getMessage(), e);
        }
    }

    private void updateQuietly(Consumer<State> change) {
        try {
            update(null, null, change, Set.of());
        } catch (RuntimeException e) {
            log.warn("Could not save quote source state: {}", e.getMessage());
        }
    }

    Optional<String> storedKey(String key) {
        return Optional.ofNullable(state.keys.get(key));
    }

    @Override
    public void close() {
        if (scheduler != null) scheduler.shutdownNow();
    }
}
