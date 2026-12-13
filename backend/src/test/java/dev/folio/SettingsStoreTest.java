package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.ErrorCode;
import dev.folio.service.ServiceExceptions.RevisionConflictException;
import dev.folio.service.ServiceExceptions.ValidationException;
import dev.folio.service.SettingsStore;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import net.jqwik.api.Arbitraries;
import net.jqwik.api.Arbitrary;
import net.jqwik.api.Combinators;
import net.jqwik.api.ForAll;
import net.jqwik.api.Property;
import net.jqwik.api.Provide;
import net.jqwik.api.lifecycle.AddLifecycleHook;
import net.jqwik.api.lifecycle.PropagationMode;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The settings write path: a stale revision changes nothing, a change that fails validation changes nothing, the
 * file is never left half-written, and concurrent writers that retry on conflict never lose an acknowledged write.
 */
@AddLifecycleHook(value = VerifyDepth.class, propagateTo = PropagationMode.ALL_DESCENDANTS)
class SettingsStoreTest {

    @TempDir
    Path dir;

    @Test
    void aStaleRevisionIsAConflictAndChangesNothing() throws Exception {
        SettingsStore<String> store = SettingsStore.text(dir.resolve("rules.md"), "rules", ErrorCode.RULES_CHANGED);
        assertEquals(SettingsStore.ABSENT, store.read().revision());
        String r1 = store.update(SettingsStore.ABSENT, old -> "# A").revision();
        String r2 = store.update(r1, old -> old + "\n# B").revision();

        RevisionConflictException e = assertThrows(RevisionConflictException.class,
            () -> store.update(r1, old -> "# stale tab"));
        assertEquals(ErrorCode.RULES_CHANGED, e.code());
        assertEquals(r2, e.params().get("version"));
        assertEquals("# A\n# B", Files.readString(store.file()));
        assertEquals(r2, store.read().revision());
        // no revision = last write wins (old clients), still through the same atomic path
        store.update(null, old -> "# blind");
        assertEquals("# blind", Files.readString(store.file()));
        assertEquals(List.of("rules.md"), listDir());
    }

    @Test
    void aChangeThatFailsValidationWritesNothing() throws Exception {
        SettingsStore<String> store = SettingsStore.text(dir.resolve("rules.md"), "rules", ErrorCode.RULES_CHANGED);
        String r1 = store.update(null, old -> "kept").revision();
        assertThrows(ValidationException.class, () -> store.update(r1, old -> {
            throw new ValidationException("entry 2 of 2 is invalid");
        }));
        assertEquals("kept", Files.readString(store.file()));
        assertEquals(r1, store.read().revision());
        assertEquals(List.of("rules.md"), listDir());
    }

    @Test
    void aFailedSaveLeavesTheOldFileAndNoTempFile() throws Exception {
        Path file = dir.resolve("rules.md");
        SettingsStore<String> store = SettingsStore.text(file, "rules", ErrorCode.RULES_CHANGED);
        store.update(null, old -> "old");
        // the temp file's name is taken by a directory: the save fails before the move
        Files.createDirectories(dir.resolve(".rules.md.tmp").resolve("blocker"));
        assertThrows(IOException.class, () -> store.update(null, old -> "new"));
        assertEquals("old", Files.readString(file));
    }

    @Test
    void twoWritersThatRetryOnConflictNeverLoseAnAcknowledgedWrite() throws Exception {
        SettingsStore<String> store = SettingsStore.text(dir.resolve("log.md"), "log", ErrorCode.RULES_CHANGED);
        int perWriter = 40;
        ExecutorService pool = Executors.newFixedThreadPool(2);
        try {
            List<Future<Integer>> writers = new ArrayList<>();
            for (String name : List.of("a", "b")) {
                writers.add(pool.submit(appender(store, name, perWriter)));
            }
            for (Future<Integer> w : writers) w.get();
            List<String> lines = Files.readAllLines(store.file(), StandardCharsets.UTF_8);
            assertEquals(2 * perWriter, lines.size(), "acknowledged appends: " + lines);
            for (String name : List.of("a", "b")) {
                for (int i = 0; i < perWriter; i++) assertTrue(lines.contains(name + i), name + i + " lost");
            }
        } finally {
            pool.shutdownNow();
        }
    }

    /** Reads, writes back what it read plus one line, rereads and retries on a conflict; returns the conflicts. */
    private static Callable<Integer> appender(SettingsStore<String> store, String name, int count) {
        return () -> {
            int conflicts = 0;
            for (int i = 0; i < count; i++) {
                String line = name + i;
                while (true) {
                    SettingsStore.Versioned<String> seen = store.read();
                    try {
                        // like a form: the new document is built from what this writer read, not from `old`
                        store.update(seen.revision(), old -> seen.value() + line + "\n");
                        break;
                    } catch (RevisionConflictException e) {
                        conflicts++;
                    }
                }
            }
            return conflicts;
        };
    }

    // ---- property: two editors, random interleavings ------------------------------------------------

    /** Editor 0 or 1 reads; writes text based on what it read (or blindly); a write may fail validation. */
    record Step(int editor, boolean read, boolean blind, boolean invalid, int text) {}

    @Provide
    Arbitrary<List<Step>> steps() {
        Arbitrary<Step> step = Combinators.combine(Arbitraries.integers().between(0, 1), Arbitraries.of(true, false),
            Arbitraries.integers().between(0, 9).map(n -> n == 0), Arbitraries.integers().between(0, 5).map(n -> n == 0),
            Arbitraries.integers().between(0, 3)).as(Step::new);
        return step.list().ofMinSize(1).ofMaxSize(25);
    }

    /**
     * Against a model: a write based on what an editor read succeeds exactly when the stored document still is
     * what it read (else 409, nothing changes); an invalid write changes nothing; after every step the file holds
     * the model's content and the store reports its revision.
     */
    @Property(tries = 30)
    void editsFollowTheModel(@ForAll("steps") List<Step> steps) throws Exception {
        Path file = Files.createTempDirectory("settings-prop").resolve("doc.md");
        SettingsStore<String> store = SettingsStore.text(file, "doc", ErrorCode.RULES_CHANGED);
        Optional<String> stored = Optional.empty();
        List<Optional<String>> seen = new ArrayList<>(List.of(Optional.empty(), Optional.empty()));
        List<String> seenRevision = new ArrayList<>(List.of(SettingsStore.ABSENT, SettingsStore.ABSENT));
        for (Step s : steps) {
            if (s.read()) {
                SettingsStore.Versioned<String> v = store.read();
                seen.set(s.editor(), v.exists() ? Optional.of(v.value()) : Optional.empty());
                seenRevision.set(s.editor(), v.revision());
                continue;
            }
            String next = "editor" + s.editor() + " text" + s.text();
            boolean current = s.blind() || seen.get(s.editor()).equals(stored);
            try {
                store.update(s.blind() ? null : seenRevision.get(s.editor()), old -> {
                    if (s.invalid()) throw new ValidationException("invalid");
                    return next;
                });
                assertTrue(current && !s.invalid(), "accepted a write based on a stale read: " + s);
                stored = Optional.of(next);
            } catch (RevisionConflictException e) {
                assertFalse(current, "refused a write based on the current document: " + s);
            } catch (ValidationException e) {
                assertTrue(s.invalid());
            }
            assertEquals(stored, Files.exists(file) ? Optional.of(Files.readString(file)) : Optional.empty());
            assertEquals(stored.map(t -> SettingsStore.revisionOf(t.getBytes(StandardCharsets.UTF_8)))
                .orElse(SettingsStore.ABSENT), store.read().revision());
        }
        assertEquals(Map.of(), leftovers(file.getParent()));
        Files.deleteIfExists(file);
        Files.delete(file.getParent());
    }

    private static Map<String, Long> leftovers(Path dir) throws IOException {
        try (var files = Files.list(dir)) {
            return files.filter(p -> p.getFileName().toString().endsWith(".tmp"))
                .collect(java.util.stream.Collectors.toMap(p -> p.getFileName().toString(), p -> 1L));
        }
    }

    private List<String> listDir() throws IOException {
        try (var files = Files.list(dir)) {
            return files.map(p -> p.getFileName().toString()).sorted().toList();
        }
    }
}
