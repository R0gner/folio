package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.folio.fixtures.Presets;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.snapshot.SecurityPosition;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/**
 * Golden master of the main read reports (overview, holdings, performance) over fixture presets, plus a
 * differential check against Portfolio Performance core called directly ("pp-ref"): the API must show what PP
 * computes for the same file. A change to a golden file is a change of reported numbers: review it like code.
 * Regenerate with {@code ./gradlew test -PupdateGolden --tests dev.folio.GoldenReportsTest}.
 *
 * <p>Only single-currency presets: foreign currencies depend on PP's process-wide ECB rates, which other tests
 * may refresh.
 */
class GoldenReportsTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final Path GOLDEN = Path.of("src/test/resources/golden");
    private static final LocalDate FROM = LocalDate.of(2023, 1, 1);
    private static final LocalDate TO = Presets.DEFAULT_AS_OF;
    private static final double CENT = 0.005;

    private static Path dataDir;
    private static TestApp app;

    @BeforeAll
    static void start() throws Exception {
        dataDir = Files.createTempDirectory("folio-golden-");
        for (String preset : List.of("edge-basic", "retired", "oversell", "plans", "client-filters")) {
            Files.write(dataDir.resolve(preset + ".xml"), WriteHarness.presetXml(preset));
        }
        app = TestApp.startEmpty(dataDir);
    }

    @AfterAll
    static void stop() {
        if (app != null) app.close();
    }

    @ParameterizedTest
    @ValueSource(strings = {"edge-basic", "retired", "oversell", "plans", "client-filters"})
    void reportsMatchTheGoldenFile(String preset) throws Exception {
        String range = "from=" + FROM + "&to=" + TO;
        ObjectNode actual = JSON.createObjectNode();
        actual.set("overview", app.get(path(preset, "overview?" + range)).path("kpis"));
        actual.set("holdings", holdings(app.get(path(preset, "holdings?asOf=" + TO + "&includeZero=true"))));
        actual.set("performance", app.get(path(preset, "performance?" + range)).path("kpis"));
        actual.set("calculation", calculation(app.get(path(preset, "performance/calculation?" + range))));
        actual.set("monthlyReturns", app.get(path(preset, "performance/monthly?" + range)).path("years"));
        actual.set("contributors", contributors(app.get(path(preset, "performance/contributors?" + range))));
        actual.set("risk", app.get(path(preset, "performance/risk?" + range)).path("figures"));
        String text = JSON.writerWithDefaultPrettyPrinter().writeValueAsString(actual) + "\n";

        Path golden = GOLDEN.resolve(preset + ".json");
        String update = System.getProperty("folio.golden.update");
        if (update != null) {
            Files.createDirectories(Path.of(update));
            Files.writeString(Path.of(update).resolve(preset + ".json"), text, StandardCharsets.UTF_8);
            return;
        }
        assertTrue(Files.exists(golden), golden + " is missing; run ./gradlew test -PupdateGolden");
        assertEquals(Files.readString(golden, StandardCharsets.UTF_8), text,
            "reported numbers changed; if intended, regenerate with ./gradlew test -PupdateGolden and review the diff");
    }

    /** Folio's numbers vs. PP core's own snapshot and performance index on the same file (pp-ref). */
    @ParameterizedTest
    @ValueSource(strings = {"edge-basic", "retired", "oversell", "plans", "client-filters"})
    void apiAgreesWithPortfolioPerformanceCore(String preset) throws Exception {
        Client client = app.registry.require(preset).client();
        CurrencyConverter converter = new CurrencyConverterImpl(new ExchangeRateProviderFactory(client),
            client.getBaseCurrency());
        ClientSnapshot snapshot = ClientSnapshot.create(client, converter, TO);

        JsonNode holdings = app.get(path(preset, "holdings?asOf=" + TO));
        assertEquals(snapshot.getMonetaryAssets().getAmount() / 100.0, holdings.path("totalValue").asDouble(), CENT,
            "total valuation");
        Map<String, SecurityPosition> positions = new HashMap<>();
        snapshot.getJointPortfolio().getPositionsBySecurity().forEach((s, p) -> positions.put(s.getUUID(), p));
        List<String> listed = new ArrayList<>();
        for (JsonNode h : holdings.path("holdings")) {
            SecurityPosition p = positions.get(h.path("securityUuid").asText());
            assertNotNull(p, h.path("name").asText() + " is a PP position");
            listed.add(h.path("securityUuid").asText());
            assertEquals(p.getShares() / 1e8, h.path("shares").asDouble(), 1e-8, h.path("name").asText() + " shares");
            assertEquals(p.calculateValue().getAmount() / 100.0, h.path("marketValue").asDouble(), CENT,
                h.path("name").asText() + " market value");
        }
        positions.forEach((uuid, p) -> assertTrue(p.getShares() <= 0 || listed.contains(uuid),
            p.getSecurity().getName() + " is held but not listed"));

        PerformanceIndex index = PerformanceIndex.forClient(client, converter, Interval.of(FROM, TO), new ArrayList<>());
        JsonNode kpis = app.get(path(preset, "performance?from=" + FROM + "&to=" + TO)).path("kpis");
        assertEquals(index.getFinalAccumulatedPercentage(), kpis.path("ttwror").asDouble(), 1e-8, "TTWROR");
        long[] totals = index.getTotals();
        assertEquals(totals[totals.length - 1] / 100.0, kpis.path("endValue").asDouble(), CENT, "end value");

        // PP's widgets "Absolute change" and "Performance neutral transfers"; the first entry is the day before.
        JsonNode overview = app.get(path(preset, "overview?from=" + FROM + "&to=" + TO)).path("kpis");
        assertEquals((totals[totals.length - 1] - totals[0]) / 100.0, overview.path("absoluteChange").asDouble(), CENT, "absolute change");
        long transfers = 0;
        for (int i = 1; i < index.getTransferals().length; i++) transfers += index.getTransferals()[i];
        assertEquals(transfers / 100.0, overview.path("netTransfers").asDouble(), CENT, "transfers");
    }

    private static String path(String preset, String report) {
        return "/api/v1/files/" + preset + "/" + report;
    }

    private static JsonNode calculation(JsonNode report) {
        ObjectNode out = JSON.createObjectNode();
        for (JsonNode line : report.path("lines")) {
            ObjectNode row = out.putObject(line.path("type").asText());
            row.set("amount", line.path("amount"));
            for (JsonNode item : line.path("items")) {
                row.set(item.path("name").asText(item.path("kind").asText()), item.path("amount"));
            }
        }
        return out;
    }

    private static JsonNode contributors(JsonNode report) {
        ObjectNode out = report.deepCopy();
        out.remove(List.of("fileId", "filter", "currency", "from", "to"));
        for (JsonNode c : out.path("contributors")) ((ObjectNode) c).remove("securityUuid");
        return out;
    }

    /** Key figures per position, without UUIDs, ISINs or price dates, so the golden file stays small and readable. */
    private static JsonNode holdings(JsonNode report) {
        ObjectNode out = JSON.createObjectNode();
        for (String f : List.of("totalValue", "securitiesValue", "cashValue")) out.set(f, report.path(f));
        ArrayNode rows = out.putArray("holdings");
        for (JsonNode h : report.path("holdings")) {
            ObjectNode row = rows.addObject();
            for (String f : List.of("name", "shares", "currentPrice", "marketValue", "costBasis", "unrealizedGain",
                    "realizedGain", "dividendsTotal", "ttwror", "irr", "closed", "retired")) {
                row.set(f, h.path(f));
            }
        }
        ArrayNode cash = out.putArray("cashAccounts");
        for (JsonNode a : report.path("cashAccounts")) {
            cash.addObject().put("name", a.path("name").asText()).set("balance", a.path("balance"));
        }
        return out;
    }
}
