package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;

/**
 * Tests wait for the signal with a deadline; fixed sleeps live only in {@link Poll} so a flaky delay
 * cannot creep back into the suite.
 */
class TestHygieneTest {

    @Test
    void threadSleepOnlyInTheDeadlinePollingHelper() throws Exception {
        Path testRoot = Path.of(System.getProperty("user.dir"), "src", "test", "java");
        assertTrue(Files.isDirectory(testRoot), "test source root not found: " + testRoot);
        List<Path> javaFiles;
        try (var paths = Files.walk(testRoot)) {
            javaFiles = paths.filter((p) -> p.toString().endsWith(".java")).toList();
        }
        String forbidden = "Thread." + "sleep(";
        List<String> offenders = new ArrayList<>();
        for (Path file : javaFiles) {
            if (file.getFileName().toString().equals("Poll.java")) continue;
            if (Files.readString(file).contains(forbidden)) {
                offenders.add(testRoot.relativize(file).toString());
            }
        }
        assertEquals(List.of(), offenders,
            "Poll with dev.folio.Poll.until(condition, timeout); fixed sleeps belong only in Poll.java");
    }
}
