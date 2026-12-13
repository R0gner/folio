package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.service.ErrorLogService;
import dev.folio.service.ErrorLogService.ErrorEntry;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Unexpected errors are grouped, persisted, marked done by the user and reopened when they recur. */
class ErrorLogServiceTest {

    @TempDir
    Path dataDir;

    private static RuntimeException boom() {
        return new IllegalStateException("boom");
    }

    @Test
    void groupsPersistsResolvesAndReopens() {
        ErrorLogService log = new ErrorLogService(dataDir);
        for (int i = 0; i < 3; i++) log.record("Quote fetch (feed PP)", boom());
        log.record("POST /api/v1/files/{id}/changes", new NullPointerException("x"));

        assertEquals(2, log.open().size());
        ErrorEntry quote = log.open().stream().filter(e -> e.where().startsWith("Quote")).findFirst().orElseThrow();
        assertEquals(3, quote.count());
        assertTrue(quote.stackTrace().contains("IllegalStateException: boom"));

        // survives a restart
        ErrorLogService reloaded = new ErrorLogService(dataDir);
        assertEquals(2, reloaded.open().size());

        reloaded.resolve(quote.id());
        assertEquals(1, reloaded.open().size());
        reloaded.record("Quote fetch (feed PP)", boom());
        ErrorEntry again = reloaded.open().stream().filter(e -> e.id().equals(quote.id())).findFirst().orElseThrow();
        assertEquals(4, again.count());

        reloaded.resolve(null);
        assertTrue(reloaded.open().isEmpty());
    }

    @Test
    void skipsDamagedEntriesOfAHandEditedFile() throws Exception {
        java.nio.file.Files.createDirectories(dataDir.resolve("logs"));
        ErrorLogService first = new ErrorLogService(dataDir);
        first.record("Quote fetch (feed PP)", boom());
        String valid = java.nio.file.Files.readString(dataDir.resolve("logs").resolve("errors.json")).trim();
        java.nio.file.Files.writeString(dataDir.resolve("logs").resolve("errors.json"),
            "[{\"id\":\"z\"}," + valid.substring(1));

        ErrorLogService log = new ErrorLogService(dataDir);
        assertEquals(1, log.open().size());
        assertNotNull(log.open().get(0).type());
    }
}
