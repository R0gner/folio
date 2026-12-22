package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.benmanes.caffeine.cache.Ticker;
import dev.folio.api.FolioServer;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.live.LiveQuoteSource;
import dev.folio.core.search.QuoteProbe;
import dev.folio.core.search.SecuritySource;
import dev.folio.service.AccountingRulesService;
import dev.folio.service.AuditLogService;
import dev.folio.service.CalculationService;
import dev.folio.service.FolioConfig;
import dev.folio.service.ImportService;
import dev.folio.service.LivePortfolios;
import dev.folio.service.LiveQuoteService;
import dev.folio.service.LiveService;
import dev.folio.service.LiveSettingsService;
import dev.folio.service.YahooOfferService;
import dev.folio.service.NoticeService;
import dev.folio.service.QuoteSourceService;
import dev.folio.service.PersistenceService;
import dev.folio.service.PortfolioRegistry;
import dev.folio.service.QuoteUpdateService;
import dev.folio.service.SecuritySearchService;
import dev.folio.service.WriteService;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import name.abuchen.portfolio.online.QuoteFeed;

/** Full Folio server (REST + MCP) on a copy of fixtures/sample.xml, with small HTTP helpers. */
final class TestApp implements AutoCloseable {

    static final ObjectMapper JSON = new ObjectMapper();

    final Path dataDir;
    final PortfolioRegistry registry;
    final QuoteSourceService quoteSources;
    final String base;
    final HttpClient http = HttpClient.newHttpClient();
    private final FolioServer server;
    private final QuoteUpdateService quotes;
    private final LiveQuoteService liveQuotes;
    private final SecuritySearchService search;
    private int rpcId;

    private TestApp(Path dataDir, PortfolioRegistry registry, QuoteSourceService quoteSources,
                    FolioServer server, QuoteUpdateService quotes, LiveQuoteService liveQuotes,
                    SecuritySearchService search, int port) {
        this.dataDir = dataDir;
        this.registry = registry;
        this.quoteSources = quoteSources;
        this.server = server;
        this.quotes = quotes;
        this.liveQuotes = liveQuotes;
        this.search = search;
        this.base = "http://127.0.0.1:" + port;
    }

    static TestApp start(Path dataDir) throws Exception {
        return start(dataDir, false);
    }

    static TestApp start(Path dataDir, boolean readOnly) throws Exception {
        Path dest = dataDir.resolve("sample.xml");
        if (!Files.exists(dest)) {
            Files.copy(sampleFixture(), dest);
        }
        return startServer(dataDir, readOnly);
    }

    /** A first start: the data folder holds no portfolio file yet. */
    static TestApp startEmpty(Path dataDir) throws Exception {
        return startServer(dataDir, false);
    }

    /** Like {@link #start(Path)}, also serving a built web UI from {@code staticDir}. */
    static TestApp startWithStatic(Path dataDir, Path staticDir) throws Exception {
        Files.copy(sampleFixture(), dataDir.resolve("sample.xml"));
        return startServer(dataDir, staticDir, false);
    }

    static Path sampleFixture() {
        return Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml");
    }

    private static TestApp startServer(Path dataDir, boolean readOnly) throws Exception {
        return startServer(dataDir, null, readOnly);
    }

    /** On a copy of the sample file, with these search sources instead of none. */
    static TestApp startWithSearch(Path dataDir, List<SecuritySource> sources) throws Exception {
        Files.copy(sampleFixture(), dataDir.resolve("sample.xml"));
        return startServer(dataDir, null, false, sources, id -> null);
    }

    /** On the portfolio files already in {@code dataDir}, with live quotes from {@code feeds} instead of none. */
    static TestApp startWithLive(Path dataDir, Function<String, QuoteFeed> feeds) throws Exception {
        return startServer(dataDir, null, false, List.of(), feeds);
    }

    private static TestApp startServer(Path dataDir, Path staticDir, boolean readOnly) throws Exception {
        return startServer(dataDir, staticDir, readOnly, List.of(), id -> null);
    }

    private static TestApp startServer(Path dataDir, Path staticDir, boolean readOnly, List<SecuritySource> sources,
                                       Function<String, QuoteFeed> liveFeeds) throws Exception {
        FolioConfig config = new FolioConfig(
            0, dataDir, staticDir, "none", null, Set.of(), Map.of(), false, 7, false, 22, readOnly, 20);
        PortfolioClientAdapter readAdapter = new PortfolioClientAdapter();
        PersistenceService persistence = new PersistenceService(readAdapter, false, 7, 20);
        PortfolioRegistry registry = new PortfolioRegistry(dataDir, readAdapter, Map.of());
        registry.start();
        Clock clock = Clock.systemDefaultZone();
        LiveQuoteService liveQuotes = new LiveQuoteService(clock);
        LiveSettingsService liveSettings = new LiveSettingsService(dataDir);
        LiveQuoteSource liveSource = new LiveQuoteSource(liveFeeds, id -> true, () -> null, clock);
        LivePortfolios livePortfolios = new LivePortfolios(registry, readAdapter, liveQuotes, liveSource,
            liveSettings::enabled, clock);
        CalculationService calc = new CalculationService(registry, readAdapter, livePortfolios);
        QuoteUpdateService quotes = new QuoteUpdateService(registry, readAdapter, persistence, false, 22, readOnly);
        AccountingRulesService rules = new AccountingRulesService(dataDir);
        WriteService writeService = new WriteService(config, registry, readAdapter, new PortfolioWriteAdapter(),
            persistence, calc, new AuditLogService(dataDir), rules);
        QuoteSourceService quoteSources = new QuoteSourceService(dataDir, null, registry);
        quoteSources.start(false);
        quotes.setQuoteSources(quoteSources);
        writeService.setQuoteSources(quoteSources);
        SecuritySearchService search = new SecuritySearchService(registry, quoteSources, sources,
            SecuritySearchService.Timing.DEFAULT, Ticker.systemTicker(), QuoteProbe::fetch);
        writeService.setSearch(search);
        NoticeService notices = new NoticeService(quoteSources, null, registry);
        notices.setSearch(search);
        FolioServer server = new FolioServer(config, registry, calc, quotes, writeService,
            new ImportService(writeService.executor()), rules, quoteSources, notices,
            new LiveService(livePortfolios, calc, liveSettings,
                new YahooOfferService(registry, livePortfolios, liveSource, writeService.executor())));
        int port = server.start(0);
        return new TestApp(dataDir, registry, quoteSources, server, quotes, liveQuotes, search, port);
    }

    FolioServer server() {
        return server;
    }

    QuoteUpdateService quotes() {
        return quotes;
    }

    HttpResponse<String> send(String method, String path, String body) throws Exception {
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(base + path)).header("Content-Type", "application/json");
        b.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
        return http.send(b.build(), HttpResponse.BodyHandlers.ofString());
    }

    JsonNode json(String method, String path, String body, int expectedStatus) throws Exception {
        HttpResponse<String> res = send(method, path, body);
        assertEquals(expectedStatus, res.statusCode(), method + " " + path + " -> " + res.body());
        return JSON.readTree(res.body());
    }

    JsonNode get(String path) throws Exception {
        return json("GET", path, null, 200);
    }

    /** POST /files/sample/changes and expect {@code status}. */
    JsonNode changes(String body, int status) throws Exception {
        return json("POST", "/api/v1/files/sample/changes", body, status);
    }

    JsonNode mcp(String method, String paramsJson) throws Exception {
        String body = "{\"jsonrpc\":\"2.0\",\"id\":" + (++rpcId) + ",\"method\":\"" + method + "\",\"params\":" + paramsJson + "}";
        return json("POST", "/mcp", body, 200);
    }

    /** Calls an MCP tool and returns its parsed JSON payload; fails on tool errors. */
    JsonNode tool(String name, String argsJson) throws Exception {
        JsonNode resp = mcp("tools/call", "{\"name\":\"" + name + "\",\"arguments\":" + argsJson + "}");
        assertFalse(resp.path("result").path("isError").asBoolean(),
            "Tool " + name + " failed: " + resp.path("result").path("content"));
        return JSON.readTree(resp.path("result").path("content").get(0).path("text").asText());
    }

    /** Calls an MCP tool that is expected to fail and returns its error text. */
    String toolError(String name, String argsJson) throws Exception {
        JsonNode resp = mcp("tools/call", "{\"name\":\"" + name + "\",\"arguments\":" + argsJson + "}");
        assertEquals(true, resp.path("result").path("isError").asBoolean(), "Tool " + name + " should fail");
        return resp.path("result").path("content").get(0).path("text").asText();
    }

    int backupCount() throws Exception {
        return get("/api/v1/files/sample/backups").path("backups").size();
    }

    static HttpResponse<String> postMultipart(HttpClient http, String url, String fieldName,
                                                      String filename, String contentType, byte[] data) throws Exception {
        return postMultipart(http, url, fieldName, contentType, java.util.Map.of(filename, data));
    }

    /** One multipart request with several files in the same field. */
    static HttpResponse<String> postMultipart(HttpClient http, String url, String fieldName, String contentType,
                                              java.util.Map<String, byte[]> files) throws Exception {
        String boundary = "----FolioTestBoundary12345";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (var file : new java.util.TreeMap<>(files).entrySet()) {
            out.write(("--" + boundary + "\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(("Content-Disposition: form-data; name=\"" + fieldName + "\"; filename=\"" + file.getKey() + "\"\r\n")
                .getBytes(StandardCharsets.UTF_8));
            out.write(("Content-Type: " + contentType + "\r\n\r\n").getBytes(StandardCharsets.UTF_8));
            out.write(file.getValue());
            out.write("\r\n".getBytes(StandardCharsets.UTF_8));
        }
        out.write(("--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));

        return http.send(
            HttpRequest.newBuilder(URI.create(url))
                .header("Content-Type", "multipart/form-data; boundary=" + boundary)
                .POST(HttpRequest.BodyPublishers.ofByteArray(out.toByteArray()))
                .build(),
            HttpResponse.BodyHandlers.ofString());
    }

    @Override
    public void close() {
        quotes.close();
        liveQuotes.close();
        search.close();
        server.close();
        registry.close();
    }
}
