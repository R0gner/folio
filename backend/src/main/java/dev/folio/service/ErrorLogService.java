package dev.folio.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Unexpected backend errors ("Fehler" in the UI): grouped by kind and place, with count, first and
 * last time and the latest stack trace. Unlike warnings they do not resolve themselves; the user
 * marks them done, and a recurrence opens them again. Persisted in {@code <dataDir>/logs/errors.json}.
 */
public class ErrorLogService {

    private static final Logger log = LoggerFactory.getLogger(ErrorLogService.class);
    private static final int MAX_ENTRIES = 100;
    private static final int MAX_TRACE = 20_000;

    public record ErrorEntry(String id, String where, String type, @Nullable String message, int count, Instant firstAt,
                             Instant lastAt, boolean resolved, String stackTrace) {}

    private final Path file;
    private final ObjectMapper mapper = new ObjectMapper()
        .registerModule(new JavaTimeModule())
        .disable(SerializationFeature.WRITE_DATES_AS_TIMESTAMPS);
    private final Map<String, ErrorEntry> entries = new LinkedHashMap<>();

    public ErrorLogService(Path dataDir) {
        this.file = dataDir.resolve("logs").resolve("errors.json");
        try {
            if (Files.isRegularFile(file)) {
                for (ErrorEntry e : mapper.readValue(file.toFile(), ErrorEntry[].class)) {
                    // Folio always writes id and type; anything else is a damaged or hand-edited file.
                    if (e != null && e.id() != null && e.type() != null) entries.put(e.id(), e);
                }
            }
        } catch (IOException e) {
            log.warn("Could not read error log {}: {}", file, e.getMessage());
        }
    }

    public synchronized void record(String where, Throwable error) {
        String type = error.getClass().getName();
        String id = fingerprint(where, type, firstFrame(error));
        String trace = stackTrace(error);
        Instant now = Instant.now();
        ErrorEntry old = entries.get(id);
        ErrorEntry next = old == null
            ? new ErrorEntry(id, where, type, error.getMessage(), 1, now, now, false, trace)
            : new ErrorEntry(id, where, type, error.getMessage(), old.count() + 1, old.firstAt(), now, false, trace);
        entries.remove(id);
        entries.put(id, next);
        while (entries.size() > MAX_ENTRIES) entries.remove(entries.keySet().iterator().next());
        save();
    }

    /** Open errors, newest first. */
    public synchronized List<ErrorEntry> open() {
        List<ErrorEntry> list = new ArrayList<>(entries.values().stream().filter(e -> !e.resolved()).toList());
        list.sort(Comparator.comparing(ErrorEntry::lastAt).reversed());
        return list;
    }

    /** Marks one error done ({@code id}) or all ({@code null}); returns how many were open. */
    public synchronized int resolve(String id) {
        int n = 0;
        for (ErrorEntry e : new ArrayList<>(entries.values())) {
            if (!e.resolved() && (id == null || e.id().equals(id))) {
                entries.put(e.id(), new ErrorEntry(e.id(), e.where(), e.type(), e.message(), e.count(), e.firstAt(),
                    e.lastAt(), true, e.stackTrace()));
                n++;
            }
        }
        if (id != null && n == 0 && !entries.containsKey(id)) {
            throw new ServiceExceptions.PortfolioNotFoundException("No error with id " + id);
        }
        save();
        return n;
    }

    private void save() {
        try {
            Files.createDirectories(file.getParent());
            Path tmp = file.resolveSibling("errors.json.tmp");
            mapper.writerWithDefaultPrettyPrinter().writeValue(tmp.toFile(), entries.values());
            Files.move(tmp, file, StandardCopyOption.REPLACE_EXISTING);
        } catch (IOException e) {
            log.warn("Could not save error log {}: {}", file, e.getMessage());
        }
    }

    private static String firstFrame(Throwable e) {
        StackTraceElement[] frames = e.getStackTrace();
        return frames.length == 0 ? "" : frames[0].toString();
    }

    private static String stackTrace(Throwable e) {
        StringWriter out = new StringWriter();
        e.printStackTrace(new PrintWriter(out));
        String s = out.toString();
        return s.length() > MAX_TRACE ? s.substring(0, MAX_TRACE) + "\n…" : s;
    }

    private static String fingerprint(String where, String type, String frame) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256")
                .digest((where + "|" + type + "|" + frame).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(hash, 0, 8);
        } catch (Exception e) {
            return Integer.toHexString((where + type + frame).hashCode());
        }
    }
}
