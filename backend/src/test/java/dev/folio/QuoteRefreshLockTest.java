package dev.folio;

import static dev.folio.StubQuoteFeed.closes;
import static dev.folio.StubQuoteFeed.quote;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.StubQuoteFeed.Script;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.QuoteFailure;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeedData;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Quotes are downloaded without the file's lock: everybody else can read and edit the file while a feed is slow. */
class QuoteRefreshLockTest {

    private static final LocalDate TODAY = LocalDate.now();
    private static final SecurityPrice STORED = new SecurityPrice(TODAY.minusDays(1), Values.Quote.factorize(100));
    private static final SecurityPrice NEW = new SecurityPrice(TODAY, Values.Quote.factorize(105));
    private static final String API = "/api/v1/files/quotes";

    private final CountDownLatch asked = new CountDownLatch(1);
    private final CountDownLatch answer = new CountDownLatch(1);

    @TempDir
    Path dir;

    @BeforeAll
    static void installFeed() {
        StubQuoteFeed.install();
    }

    @AfterAll
    static void uninstallFeed() {
        StubQuoteFeed.uninstall();
    }

    @AfterEach
    void resetFeed() {
        answer.countDown();
        StubQuoteFeed.reset();
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "/quotes/refresh",
        "/changes {\"changes\":[{\"op\":\"instrument.refreshQuotes\",\"input\":{\"uuid\":\"%s\"}}]}",
        "/changes {\"changes\":[{\"op\":\"instrument.update\",\"input\":{\"uuid\":\"%s\",\"fetchQuotes\":true}}]}",
        "/changes {\"changes\":[{\"op\":\"instrument.create\",\"input\":{\"name\":\"New\",\"currency\":\"EUR\",\"ticker\":\"S\","
            + "\"feed\":\"FOLIO-TEST-STUB\",\"fetchQuotes\":true}}]}"})
    void readsAndEditsGoOnWhileAFeedIsSlow(String request) throws Exception {
        Security share = share("S");
        try (TestApp app = start(share)) {
            long before = app.registry.require("quotes").revision();
            String[] parts = request.formatted(share.getUUID()).split(" ", 2);
            CompletableFuture<JsonNode> refresh = whileDownloading(app, parts[0], parts.length > 1 ? parts[1] : null);

            for (String read : List.of("/holdings", "/transactions", "/overview", "/quotes/status")) {
                HttpResponse<String> response = app.http.send(HttpRequest.newBuilder(URI.create(app.base + API + read))
                    .timeout(Duration.ofSeconds(5)).build(), HttpResponse.BodyHandlers.ofString());
                assertEquals(200, response.statusCode(), read);
            }
            edit(app, "instrument.update", "{\"uuid\":\"%s\",\"note\":\"edited meanwhile\"}".formatted(share.getUUID()));
            assertFalse(refresh.isDone());

            answer.countDown();
            refresh.get(10, TimeUnit.SECONDS);
            assertEquals(before + 2, app.registry.require("quotes").revision(), "one save for the edit, one for the quotes");
            Client saved = saved();
            assertEquals("edited meanwhile", saved.getSecurities().get(0).getNote());
            Security refreshed = saved.getSecurities().get(saved.getSecurities().size() - 1);
            assertEquals(NEW, refreshed.getPrices().get(refreshed.getPrices().size() - 1));
        }
    }

    @Test
    void whatWasDeletedOrEditedMeanwhileKeepsTheEdit() throws Exception {
        Security same = share("SAME");
        Security deleted = share("DELETED");
        Security moved = share("MOVED");
        Security emptied = share("EMPTIED");
        Security retired = share("RETIRED");
        try (TestApp app = start(same, deleted, moved, emptied, retired)) {
            // The old feed of the moved security fails; that says nothing about the new one.
            StubQuoteFeed.script("MOVED", Script.merge(QuoteFeedData.withError(new IOException("gone")), null));
            CompletableFuture<JsonNode> refresh = whileDownloading(app, "/quotes/refresh", null);
            edit(app, "instrument.update", "{\"uuid\":\"%s\",\"name\":\"Renamed\"}".formatted(same.getUUID()));
            edit(app, "instrument.delete", "{\"uuid\":\"%s\"}".formatted(deleted.getUUID()));
            edit(app, "instrument.update", "{\"uuid\":\"%s\",\"feedUrl\":\"https://other.example\"}".formatted(moved.getUUID()));
            edit(app, "instrument.deletePrices", "{\"uuid\":\"%s\"}".formatted(emptied.getUUID()));
            edit(app, "instrument.update", "{\"uuid\":\"%s\",\"retired\":true}".formatted(retired.getUUID()));
            answer.countDown();

            JsonNode result = refresh.get(10, TimeUnit.SECONDS);
            assertEquals(1, result.get("updatedSecurities").asInt(), result.toString());
            assertEquals(3, result.get("skippedSecurities").asInt(), result.toString());
            assertEquals(0, result.get("failedSecurities").asInt(), result.toString());
            assertTrue(result.get("saved").asBoolean(), result.toString());
            assertNull(app.quoteSources.lastRefreshFailures().get("quotes"));

            List<Security> saved = saved().getSecurities();
            assertEquals(List.of("Renamed", "MOVED", "EMPTIED", "RETIRED"), saved.stream().map(Security::getName).toList());
            assertEquals(List.of(List.of(STORED, NEW), List.of(STORED), List.of(), List.of(STORED)),
                saved.stream().map(Security::getPrices).toList());
        }
    }

    @Test
    void aFailedDownloadIsNotedAndKeepsTheFailureOfASecurityAddedMeanwhile() throws Exception {
        Security share = share("S");
        try (TestApp app = start(share)) {
            StubQuoteFeed.script("S", Script.merge(QuoteFeedData.withError(new IOException("no closes")), null));
            CompletableFuture<JsonNode> refresh = whileDownloading(app, "/quotes/refresh", null);
            String added = edit(app, "instrument.create", "{\"name\":\"Added\",\"currency\":\"EUR\"}")
                .get("results").get(0).get("uuid").asText();
            app.quoteSources.recordRefresh("quotes", Set.of(added), Set.of(share.getUUID(), added),
                List.of(new QuoteFailure(added, "Added", QuoteFeed.MANUAL, "its own")), null);
            answer.countDown();

            assertEquals(1, refresh.get(10, TimeUnit.SECONDS).get("failedSecurities").asInt());
            assertEquals(List.of("its own", "no closes"), app.quoteSources.lastRefreshFailures().get("quotes").stream()
                .map(QuoteFailure::message).toList());
        }
    }

    // ---- helpers -------------------------------------------------------------------------------

    /** Sends the request and returns once a feed was asked; the feeds answer when {@link #answer} is open. */
    private CompletableFuture<JsonNode> whileDownloading(TestApp app, String path, String body) throws Exception {
        StubQuoteFeed.listen((security, source) -> {
            asked.countDown();
            try {
                assertTrue(answer.await(20, TimeUnit.SECONDS));
            } catch (InterruptedException e) {
                throw new AssertionError(e);
            }
        });
        CompletableFuture<JsonNode> request = CompletableFuture.supplyAsync(() -> {
            try {
                return app.json("POST", API + path, body, 200);
            } catch (Exception e) {
                throw new AssertionError(e);
            }
        });
        assertTrue(asked.await(10, TimeUnit.SECONDS), "no feed was asked");
        return request;
    }

    private static JsonNode edit(TestApp app, String op, String input) {
        return CompletableFuture.supplyAsync(() -> {
            try {
                return app.json("POST", API + "/changes",
                    "{\"changes\":[{\"op\":\"" + op + "\",\"input\":" + input + "}]}", 200);
            } catch (Exception e) {
                throw new AssertionError(e);
            }
        }).orTimeout(5, TimeUnit.SECONDS).join();
    }

    private static Security share(String ticker) {
        Security s = new Security(ticker, "EUR");
        s.setTickerSymbol(ticker);
        s.setFeed(StubQuoteFeed.ID);
        s.addPrice(STORED);
        StubQuoteFeed.script(ticker, Script.merge(closes(quote(TODAY, 105)), quote(TODAY, 105)));
        return s;
    }

    private TestApp start(Security... securities) throws Exception {
        Client client = new Client();
        client.setBaseCurrency("EUR");
        for (Security s : securities) client.addSecurity(s);
        new PortfolioClientAdapter().saveNew(client, dir.resolve("quotes.portfolio"), false);
        return TestApp.startEmpty(dir);
    }

    private Client saved() throws Exception {
        return new PortfolioClientAdapter().load(dir.resolve("quotes.portfolio"), null);
    }
}
