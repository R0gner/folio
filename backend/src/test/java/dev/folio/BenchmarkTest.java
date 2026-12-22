package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.ClientViews;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.BenchmarkSeries;
import dev.folio.core.model.CoreModels.PerformanceReport;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Securities as comparison lines of the performance, checked against PP's own series, and the stored choice. */
class BenchmarkTest {

    private static final PortfolioClientAdapter ADAPTER = new PortfolioClientAdapter();
    private static final LocalDate FROM = LocalDate.of(2020, 3, 12);
    private static final LocalDate TO = LocalDate.of(2021, 8, 17);
    private static final String PATH = "/api/v1/files/sample/benchmarks";

    @TempDir
    Path tempDir;

    private Client client;

    @BeforeEach
    void load() throws Exception {
        client = ADAPTER.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
    }

    private Security add(String name, String currency, Object... dayAndPrice) {
        Security security = new Security(name, currency);
        for (int i = 0; i < dayAndPrice.length; i += 2) {
            security.addPrice(new SecurityPrice((LocalDate) dayAndPrice[i], Values.Quote.factorize((double) dayAndPrice[i + 1])));
        }
        client.addSecurity(security);
        return security;
    }

    private PerformanceReport report(LocalDate from, LocalDate to, String currency, Security... benchmarks) {
        return ADAPTER.computePeriodReports("sample", client, "all", from, to, currency,
            java.util.Arrays.stream(benchmarks).map(Security::getUUID).toList()).performance();
    }

    @Test
    void everyValueIsPpsOwnSeriesOnTheSameDay() {
        Security ends = add("Ends early", "EUR", FROM.minusDays(9), 100.0, FROM.plusDays(40), 120.0);
        Security starts = add("Starts late", "USD", FROM.plusDays(30), 50.0, TO.plusDays(3), 75.0);
        Security index = add("No currency", null, FROM.minusDays(3), 100.0, TO, 103.0);
        for (String currency : List.of("EUR", "USD")) {
            Security[] all = {client.getSecurities().get(0), ends, starts, index};
            PerformanceIndex pp = PerformanceIndex.forClient(client, ClientViews.createConverter(client, currency),
                Interval.of(FROM, TO), new ArrayList<>());
            for (Security security : all) {
                PerformanceReport report = report(FROM, TO, currency, security);
                BenchmarkSeries actual = report.benchmarks().get(0);
                PerformanceIndex expected = PerformanceIndex.forSecurity(pp, security);
                List<LocalDate> dates = List.of(expected.getDates());
                assertEquals(security.getName(), actual.name());
                assertEquals(report.series().size(), actual.values().size());
                assertEquals(dates.get(dates.size() - 1), actual.lastDate());
                for (int i = 0; i < report.series().size(); i++) {
                    int at = dates.indexOf(report.series().get(i).date());
                    if (at < 0) assertNull(actual.values().get(i), security + " " + report.series().get(i).date());
                    else assertEquals(expected.getAccumulatedPercentage()[at], actual.values().get(i), 1e-8);
                }
            }
        }
        BenchmarkSeries early = report(FROM, TO, "EUR", ends).benchmarks().get(0);
        assertEquals(FROM.plusDays(40), early.lastDate(), "the line ends with the last price");
        assertEquals(0.2, early.values().get(40), 1e-8);
        assertNull(early.values().get(41));
        BenchmarkSeries late = report(FROM, TO, "EUR", starts).benchmarks().get(0);
        assertNull(late.values().get(29));
        assertEquals(report(FROM, TO, "EUR").series().get(30).accumulatedReturn(), late.values().get(30), 1e-8,
            "a later start joins the portfolio's line, as in PP");
    }

    @Test
    void aSecurityWithoutPricesInThePeriodHasNoLine() {
        Security none = add("None", "EUR");
        Security before = add("Before", "EUR", FROM.minusYears(1), 10.0, FROM.minusMonths(6), 11.0);
        Security after = add("After", "EUR", TO.plusDays(1), 10.0);
        Security latestOnly = add("Latest only", "EUR");
        latestOnly.setLatest(new LatestSecurityPrice(TO.minusDays(5), Values.Quote.factorize(10)));
        for (Security security : List.of(none, before, after, latestOnly)) {
            BenchmarkSeries series = report(FROM, TO, "EUR", security).benchmarks().get(0);
            assertNull(series.lastDate(), security.getName());
            assertTrue(series.values().stream().allMatch(java.util.Objects::isNull), security.getName());
        }
    }

    @Test
    void theChoiceIsStoredBesideTheFile() throws Exception {
        String first = client.getSecurities().get(0).getUUID();
        String second = client.getSecurities().get(1).getUUID();
        try (TestApp app = TestApp.start(tempDir)) {
            assertEquals(0, app.get(PATH).get("benchmarks").size());
            long revision = app.registry.require("sample").revision();
            JsonNode saved = app.json("PUT", PATH, body(second, first, second), 200);
            assertEquals(List.of(second, first), uuids(saved), "in the order chosen, each once");
            assertEquals(saved, app.get(PATH));
            assertEquals(revision, app.registry.require("sample").revision());
            assertEquals(0, app.backupCount());

            JsonNode unknown = app.json("PUT", PATH, body("nope"), 422);
            assertEquals("instrument-not-found", unknown.get("code").asText());
            app.json("PUT", PATH, body("a", "b", "c", "d"), 422);
            app.json("PUT", PATH, "{}", 422);
            assertEquals(saved, app.get(PATH), "a refused choice changes nothing");

            JsonNode performance = app.get("/api/v1/files/sample/performance?benchmarks=" + second + "," + first);
            assertEquals(List.of(second, first), uuids(performance));
            assertNotNull(performance.get("benchmarks").get(0).get("lastDate").asText(null));
            assertEquals(performance, app.tool("folio_get_performance",
                "{\"fileId\":\"sample\",\"benchmarks\":[\"" + second + "\",\"" + first + "\"]}"));
            assertEquals(0, app.get("/api/v1/files/sample/performance").get("benchmarks").size());
            assertEquals("instrument-not-found",
                app.json("GET", "/api/v1/files/sample/performance?benchmarks=nope", null, 400).get("code").asText());
            app.json("GET", "/api/v1/files/sample/performance?benchmarks=a,b,c,d", null, 400);
        }
        Path stored = tempDir.resolve("benchmarks").resolve("sample.json");
        Files.writeString(stored, "{\"securityUuids\":[\"deleted-since\",\"" + first + "\"]}");
        try (TestApp app = TestApp.start(tempDir)) {
            assertEquals(List.of(first), uuids(app.get(PATH)));
            Files.writeString(stored, "not json");
            assertEquals(0, app.get(PATH).get("benchmarks").size());
            app.json("PUT", PATH, body(), 200);
            assertFalse(Files.readString(stored).contains("not json"));
        }
    }

    private static String body(String... uuids) {
        return TestApp.JSON.valueToTree(java.util.Map.of("securityUuids", List.of(uuids))).toString();
    }

    private static List<String> uuids(JsonNode response) {
        List<String> result = new ArrayList<>();
        response.get("benchmarks").forEach(b -> result.add(b.get("securityUuid").asText()));
        return result;
    }
}
