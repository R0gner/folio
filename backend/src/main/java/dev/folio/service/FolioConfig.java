package dev.folio.service;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

public record FolioConfig(
    int port,
    Path dataDir,
    Path staticDir,
    String authMode,
    String password,
    Set<String> apiTokens,
    Map<String, char[]> filePasswords,
    boolean backupEnabled,
    int backupRetentionDays,
    boolean quoteRefreshEnabled,
    int quoteRefreshHourUtc,
    boolean readOnly,
    SnapshotRetention snapshotRetention,
    Set<String> corsOrigins
) {
    public static final String VERSION = "0.2.10";
    public static final String PP_CORE_VERSION = "0.91.0";

    /** Backward-compatible constructor defaulting readOnly=false, default snapshot retention, corsOrigins=empty. */
    public FolioConfig(
        int port,
        Path dataDir,
        Path staticDir,
        String authMode,
        String password,
        Set<String> apiTokens,
        Map<String, char[]> filePasswords,
        boolean backupEnabled,
        int backupRetentionDays,
        boolean quoteRefreshEnabled,
        int quoteRefreshHourUtc
    ) {
        this(port, dataDir, staticDir, authMode, password, apiTokens, filePasswords,
            backupEnabled, backupRetentionDays, quoteRefreshEnabled, quoteRefreshHourUtc, false,
            SnapshotRetention.defaults(), Set.of());
    }

    /** Convenience constructor: default hourly/daily/weekly snapshot tiers, corsOrigins=empty. */
    public FolioConfig(
        int port,
        Path dataDir,
        Path staticDir,
        String authMode,
        String password,
        Set<String> apiTokens,
        Map<String, char[]> filePasswords,
        boolean backupEnabled,
        int backupRetentionDays,
        boolean quoteRefreshEnabled,
        int quoteRefreshHourUtc,
        boolean readOnly,
        int writeBackupKeep
    ) {
        this(port, dataDir, staticDir, authMode, password, apiTokens, filePasswords,
            backupEnabled, backupRetentionDays, quoteRefreshEnabled, quoteRefreshHourUtc, readOnly,
            SnapshotRetention.withKeepLast(writeBackupKeep), Set.of());
    }

    /**
     * Daily ECB exchange rate refresh (read-only data in {@code <dataDir>/exchange-rates/}, never
     * touches portfolio files). On unless {@code FOLIO_FX_REFRESH_ENABLED=false}.
     */
    public static boolean fxRefreshEnabled() {
        return !"false".equalsIgnoreCase(envOrDefault("FOLIO_FX_REFRESH_ENABLED", "true"));
    }

    /**
     * Desktop preferences file with quote source API keys ({@code FOLIO_PP_PREFS_FILE}); default
     * {@code <dataDir>/name.abuchen.portfolio.ui.prefs} (null here means that default). Imported at
     * start whenever its content changed.
     */
    public static Path ppPrefsFile() {
        String v = System.getenv("FOLIO_PP_PREFS_FILE");
        return v == null || v.isBlank() ? null : Path.of(v.trim()).toAbsolutePath().normalize();
    }

    /** Copy the log into {@code <dataDir>/logs/folio.log} (rotated, 5 x 5 MB); off with FOLIO_LOG_FILE=false. */
    public static boolean logFileEnabled() {
        return !"false".equalsIgnoreCase(envOrDefault("FOLIO_LOG_FILE", "true"));
    }

    public static FolioConfig fromEnv() {
        int port = parseInt(System.getenv("FOLIO_PORT"), 8080);
        Path dataDir = Path.of(envOrDefault("FOLIO_DATA_DIR", "./data")).toAbsolutePath().normalize();
        Path staticDir = resolveStaticDir(System.getenv("FOLIO_STATIC_DIR"));
        String authMode = envOrDefault("AUTH_MODE", "none").toLowerCase(Locale.ROOT);
        String password = System.getenv("FOLIO_PASSWORD");
        Set<String> apiTokens = parseCsvSet(System.getenv("FOLIO_API_TOKENS"));
        Map<String, char[]> filePasswords = parseFilePasswords(System.getenv("FOLIO_FILE_PASSWORDS"));
        boolean backupEnabled = !"false".equalsIgnoreCase(envOrDefault("FOLIO_BACKUP_ENABLED", "true"));
        int backupRetentionDays = parseInt(System.getenv("FOLIO_BACKUP_RETENTION_DAYS"), 7);
        boolean quoteRefreshEnabled = "true".equalsIgnoreCase(envOrDefault("FOLIO_QUOTE_REFRESH_ENABLED", "false"));
        int quoteRefreshHourUtc = parseInt(System.getenv("FOLIO_QUOTE_REFRESH_HOUR_UTC"), 22);
        boolean readOnly = "true".equalsIgnoreCase(envOrDefault("FOLIO_READ_ONLY", "false"));
        SnapshotRetention snapshotRetention = new SnapshotRetention(
            parseInt(System.getenv("FOLIO_WRITE_BACKUP_KEEP"), SnapshotRetention.DEFAULT_KEEP_LAST),
            parseInt(System.getenv("FOLIO_BACKUP_KEEP_HOURLY"), SnapshotRetention.DEFAULT_KEEP_HOURLY),
            parseInt(System.getenv("FOLIO_BACKUP_KEEP_DAILY"), SnapshotRetention.DEFAULT_KEEP_DAILY),
            parseInt(System.getenv("FOLIO_BACKUP_KEEP_WEEKLY"), SnapshotRetention.DEFAULT_KEEP_WEEKLY),
            ZoneId.systemDefault());
        Set<String> corsOrigins = parseCsvSet(System.getenv("FOLIO_CORS_ORIGINS"));

        return new FolioConfig(
            port,
            dataDir,
            staticDir,
            authMode,
            password,
            apiTokens,
            filePasswords,
            backupEnabled,
            backupRetentionDays,
            quoteRefreshEnabled,
            quoteRefreshHourUtc,
            readOnly,
            snapshotRetention,
            corsOrigins
        );
    }

    private static Path resolveStaticDir(String configured) {
        if (configured != null && !configured.isBlank()) {
            Path p = Path.of(configured).toAbsolutePath().normalize();
            return Files.isDirectory(p) ? p : null;
        }
        for (String candidate : new String[] { "/app/static", "../frontend/dist", "./frontend/dist" }) {
            Path p = Path.of(candidate).toAbsolutePath().normalize();
            if (Files.isDirectory(p) && Files.exists(p.resolve("index.html"))) {
                return p;
            }
        }
        return null;
    }

    private static String envOrDefault(String key, String fallback) {
        String val = System.getenv(key);
        return (val == null || val.isBlank()) ? fallback : val.trim();
    }

    private static int parseInt(String val, int fallback) {
        if (val == null || val.isBlank()) return fallback;
        try {
            return Integer.parseInt(val.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static Set<String> parseCsvSet(String val) {
        if (val == null || val.isBlank()) return Collections.emptySet();
        return Arrays.stream(val.split(","))
            .map(String::trim)
            .filter(s -> !s.isEmpty())
            .collect(Collectors.toUnmodifiableSet());
    }

    private static Map<String, char[]> parseFilePasswords(String val) {
        if (val == null || val.isBlank()) return Collections.emptyMap();
        Map<String, char[]> map = new HashMap<>();
        for (String entry : val.split(",")) {
            int eq = entry.indexOf('=');
            if (eq > 0 && eq < entry.length() - 1) {
                map.put(entry.substring(0, eq).trim(), entry.substring(eq + 1).toCharArray());
            }
        }
        return Collections.unmodifiableMap(map);
    }
}
