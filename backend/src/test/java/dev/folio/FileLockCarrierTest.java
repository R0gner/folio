package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantReadWriteLock;
import java.util.stream.IntStream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.io.TempDir;

/** Requests that wait for a file being written leave the threads to everybody else, however many they are. */
@Timeout(value = 120, threadMode = Timeout.ThreadMode.SEPARATE_THREAD)
class FileLockCarrierTest {

    private static final String API = "/api/v1/files/sample";
    /** More than the server has carrier threads. */
    private static final int WAITING = Runtime.getRuntime().availableProcessors() + 2;

    @TempDir
    Path dir;

    @Test
    void theServerAnswersWhileManyRequestsWaitForAFile() throws Exception {
        try (TestApp app = TestApp.start(dir)) {
            app.get(API + "/live");
            String security = app.get(API + "/instruments").get("instruments").get(0).get("uuid").asText();
            List<String> stuck = new ArrayList<>();
            int waited = 0;
            for (String path : reads(app, security)) {
                CountDownLatch written = new CountDownLatch(1);
                CompletableFuture<Void> write = write(app, written);
                List<CompletableFuture<HttpResponse<String>>> waiting = new ArrayList<>();
                for (int i = 0; i < WAITING; i++) waiting.add(send(app, path, 60));
                ReentrantReadWriteLock lock = app.registry.require("sample").lock();
                try {
                    Poll.until(() -> lock.hasQueuedThreads() || waiting.stream().anyMatch(CompletableFuture::isDone), Duration.ofSeconds(5));
                    if (lock.hasQueuedThreads()) waited++;
                    // Several, because the last of the waiting requests may still be on their way.
                    if (IntStream.range(0, 20).anyMatch(i -> send(app, "/api/v1/health", 2).handle((response, e) -> e != null).join())) {
                        stuck.add(path);
                    }
                } finally {
                    written.countDown();
                }
                write.get(10, TimeUnit.SECONDS);
                for (CompletableFuture<HttpResponse<String>> request : waiting) request.get(30, TimeUnit.SECONDS);
            }
            assertEquals(List.of(), stuck);
            assertTrue(waited > 15, "only " + waited + " reads waited for the file");
        }
    }

    /** Opening a password protected file takes one try at a time, and each may wait for a file. */
    @Test
    void theServerAnswersWhileManyTriesOfAPasswordWait() throws Exception {
        try (TestApp app = TestApp.start(dir)) {
            HttpRequest unlock = HttpRequest.newBuilder(URI.create(app.base + API + "/unlock")).timeout(Duration.ofSeconds(60))
                .header("content-type", "application/json").POST(HttpRequest.BodyPublishers.ofString("{\"password\":\"x\"}")).build();
            CountDownLatch written = new CountDownLatch(1);
            CompletableFuture<Void> write = write(app, written);
            List<CompletableFuture<HttpResponse<String>>> waiting = new ArrayList<>();
            try {
                for (int i = 0; i < WAITING; i++) waiting.add(app.http.sendAsync(unlock, HttpResponse.BodyHandlers.ofString()));
                Poll.until(() -> app.registry.require("sample").lock().hasQueuedThreads(), Duration.ofSeconds(5));
                assertTrue(IntStream.range(0, 20).allMatch(i -> send(app, "/api/v1/health", 2).handle((response, e) -> e == null).join()));
            } finally {
                written.countDown();
            }
            write.get(10, TimeUnit.SECONDS);
            for (CompletableFuture<HttpResponse<String>> tried : waiting) assertEquals(200, tried.get(30, TimeUnit.SECONDS).statusCode());
        }
    }

    /** Every GET of a file that needs no other id than that of a security. */
    private static List<String> reads(TestApp app, String security) throws Exception {
        List<String> paths = new ArrayList<>();
        JsonNode documented = app.get("/api/v1/openapi.json").get("paths");
        documented.fields().forEachRemaining(path -> {
            String concrete = path.getKey().replace("{id}", "sample").replaceFirst("(instruments|securities)/\\{uuid}", "$1/" + security);
            if (path.getValue().has("get") && concrete.startsWith(API) && !concrete.contains("{")) paths.add(concrete);
        });
        assertFalse(paths.isEmpty());
        return paths;
    }

    /** Holds the file like a change that is being saved until {@code written}. */
    private static CompletableFuture<Void> write(TestApp app, CountDownLatch written) throws Exception {
        CountDownLatch locked = new CountDownLatch(1);
        CompletableFuture<Void> write = CompletableFuture.runAsync(() -> {
            try {
                app.registry.writeLocked("sample", managed -> {
                    locked.countDown();
                    try {
                        return written.await(30, TimeUnit.SECONDS);
                    } catch (InterruptedException e) {
                        throw new AssertionError(e);
                    }
                });
            } catch (java.io.IOException e) {
                throw new AssertionError(e);
            }
        });
        assertTrue(locked.await(10, TimeUnit.SECONDS));
        return write;
    }

    private static CompletableFuture<HttpResponse<String>> send(TestApp app, String path, int seconds) {
        return app.http.sendAsync(HttpRequest.newBuilder(URI.create(app.base + path)).timeout(Duration.ofSeconds(seconds)).build(),
            HttpResponse.BodyHandlers.ofString());
    }
}
