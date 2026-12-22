package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.ClientFilters;
import dev.folio.core.ClientViews;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.BenchmarkSeries;
import dev.folio.core.model.CoreModels.PerformanceReport;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ConfigurationSet.Configuration;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.snapshot.filter.PortfolioClientFilter;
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
        return report("all", from, to, currency,
            java.util.Arrays.stream(benchmarks).map(Security::getUUID).toArray(String[]::new));
    }

    private PerformanceReport report(String filter, LocalDate from, LocalDate to, String currency, String... ids) {
        return ADAPTER.computePeriodReports("sample", client, filter, from, to, currency, List.of(ids)).performance();
    }

    private Portfolio depot(String name, Account reference) {
        Portfolio depot = new Portfolio(name);
        depot.setReferenceAccount(reference);
        client.addPortfolio(depot);
        return depot;
    }

    private Account account(String name, String currency, LocalDate day, double deposit) {
        Account account = new Account(name);
        account.setCurrencyCode(currency);
        account.addTransaction(new AccountTransaction(day.atStartOfDay(), currency, Values.Amount.factorize(deposit), null,
            AccountTransaction.Type.DEPOSIT));
        client.addAccount(account);
        return account;
    }

    private static void trade(PortfolioTransaction.Type type, Portfolio depot, Security security, LocalDate day, double amount) {
        BuySellEntry entry = new BuySellEntry(depot, depot.getReferenceAccount());
        entry.setType(type);
        entry.setDate(day.atStartOfDay());
        entry.setCurrencyCode(depot.getReferenceAccount().getCurrencyCode());
        entry.setSecurity(security);
        entry.setShares(Values.Share.factorize(10));
        entry.setAmount(Values.Amount.factorize(amount));
        entry.insert();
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

    /** Depots, accounts, groups and categories, whatever the main line is filtered to: PP's own index for each. */
    @Test
    void everyPartOfThePortfolioIsPpsOwnIndex() {
        Account cash = account("Cash", "USD", FROM.plusDays(5), 5000);
        Security stock = add("Stock", "USD", FROM.minusDays(3), 100.0, FROM.plusDays(60), 130.0, TO, 90.0);
        Portfolio depot = depot("Depot", cash);
        trade(PortfolioTransaction.Type.BUY, depot, stock, FROM.plusDays(10), 1000);
        Portfolio sample = client.getPortfolios().get(0);
        Configuration group = new Configuration("Half", depot.getUUID() + ":5000," + cash.getUUID());
        client.getSettings().getConfigurationSet(ClientFilters.KEY).add(group);
        Taxonomy taxonomy = client.getTaxonomies().get(0);
        Classification category = new Classification(taxonomy.getRoot(), "mine", "Mine");
        category.addAssignment(new Classification.Assignment(stock, 4000));
        taxonomy.getRoot().addChild(category);

        for (String currency : List.of("EUR", "USD")) {
            CurrencyConverter converter = ClientViews.createConverter(client, currency);
            Interval period = Interval.of(FROM, TO);
            List<Exception> warnings = new ArrayList<>();
            Client half = new PortfolioClientFilter(List.of(depot), List.of(cash), Map.of(depot, 5000)).filter(client);
            Map<String, PerformanceIndex> expected = Map.of(
                "all", PerformanceIndex.forClient(client, converter, period, warnings),
                sample.getUUID(), PerformanceIndex.forPortfolio(client, converter, sample, period, warnings),
                depot.getUUID(), PerformanceIndex.forPortfolio(client, converter, depot, period, warnings),
                depot.getUUID() + ":with-account", PerformanceIndex.forPortfolioPlusAccount(client, converter, depot, period, warnings),
                cash.getUUID(), PerformanceIndex.forAccount(client, converter, cash, period, warnings),
                group.getUUID(), PerformanceIndex.forClient(half, converter, period, warnings),
                taxonomy.getId() + ":mine", PerformanceIndex.forClassification(client, converter, category, period, warnings));
            expected.forEach((id, pp) -> {
                for (String filter : List.of("all", cash.getUUID())) {
                    PerformanceReport report = report(filter, FROM, TO, currency, id);
                    BenchmarkSeries actual = report.benchmarks().get(0);
                    assertEquals(List.of(pp.getDates()), report.series().stream().map(p -> p.date()).toList());
                    assertEquals(TO, actual.lastDate(), actual.kind());
                    assertEquals(pp.getFinalAccumulatedPercentage(), actual.values().getLast(), 1e-8, actual.kind());
                    for (int i = 0; i < actual.values().size(); i++) {
                        if (actual.values().get(i) != null) {
                            assertEquals(pp.getAccumulatedPercentage()[i], actual.values().get(i), 1e-8, actual.kind());
                        } else {
                            assertEquals(0, pp.getAccumulatedPercentage()[i], actual.kind() + " before its start");
                            assertEquals(0, pp.getTotals()[i], actual.kind() + " before its start");
                        }
                    }
                }
            });
            PerformanceReport all = report("all", FROM, TO, currency, "all");
            assertEquals(all.kpis().ttwror(), all.benchmarks().get(0).values().getLast(), "the whole portfolio is the unfiltered line");
        }
        List<BenchmarkSeries> named = report("all", FROM, TO, "EUR", depot.getUUID() + ":with-account", group.getUUID(),
            taxonomy.getId() + ":mine").benchmarks();
        assertEquals(List.of("Depot + Cash", "Half", "Mine"), named.stream().map(BenchmarkSeries::name).toList());
        assertEquals(List.of("DEPOT_WITH_ACCOUNT", "GROUP", "CATEGORY"), named.stream().map(BenchmarkSeries::kind).toList());
    }

    @Test
    void aPartOfThePortfolioIsALineOnlyWhileItHoldsSomething() {
        Account cash = account("Cash", "EUR", FROM.minusYears(1), 5000);
        Security stock = add("Stock", "EUR", FROM.minusDays(3), 100.0, FROM.plusDays(20), 110.0);
        Portfolio depot = depot("Closed", cash);
        trade(PortfolioTransaction.Type.BUY, depot, stock, FROM.plusDays(10), 1000);
        trade(PortfolioTransaction.Type.SELL, depot, stock, FROM.plusDays(40), 1100);

        BenchmarkSeries line = report("all", FROM, TO, "EUR", depot.getUUID()).benchmarks().get(0);
        assertNull(line.values().get(9));
        assertNotNull(line.values().get(10));
        assertEquals(FROM.plusDays(40), line.lastDate());
        assertEquals(0.1, line.values().get(40), 1e-8);
        assertNull(line.values().get(41));

        BenchmarkSeries later = report("all", FROM.plusDays(60), TO, "EUR", depot.getUUID()).benchmarks().get(0);
        assertNull(later.lastDate(), "nothing held in the period");
        assertTrue(later.values().stream().allMatch(java.util.Objects::isNull));
    }

    @Test
    void theChoiceIsStoredBesideTheFile() throws Exception {
        String first = client.getSecurities().get(0).getUUID();
        String second = client.getSecurities().get(1).getUUID();
        try (TestApp app = TestApp.start(tempDir)) {
            assertEquals(0, app.get(PATH).get("benchmarks").size());
            long revision = app.registry.require("sample").revision();
            JsonNode saved = app.json("PUT", PATH, body(second, first, second), 200);
            assertEquals(List.of(second, first), ids(saved), "in the order chosen, each once");
            assertEquals(saved, app.get(PATH));
            assertEquals(revision, app.registry.require("sample").revision());
            assertEquals(0, app.backupCount());

            JsonNode unknown = app.json("PUT", PATH, body("nope"), 422);
            assertEquals("benchmark-not-found", unknown.get("code").asText());
            app.json("PUT", PATH, body("a", "b", "c", "d"), 422);
            app.json("PUT", PATH, "{}", 422);
            assertEquals(saved, app.get(PATH), "a refused choice changes nothing");

            JsonNode performance = app.get("/api/v1/files/sample/performance?benchmarks=" + second + "," + first);
            assertEquals(List.of(second, first), ids(performance));
            assertNotNull(performance.get("benchmarks").get(0).get("lastDate").asText(null));
            assertEquals(performance, app.tool("folio_get_performance",
                "{\"fileId\":\"sample\",\"benchmarks\":[\"" + second + "\",\"" + first + "\"]}"));
            assertEquals(0, app.get("/api/v1/files/sample/performance").get("benchmarks").size());
            assertEquals("benchmark-not-found",
                app.json("GET", "/api/v1/files/sample/performance?benchmarks=nope", null, 400).get("code").asText());
            app.json("GET", "/api/v1/files/sample/performance?benchmarks=a,b,c,d", null, 400);
        }
        Path stored = tempDir.resolve("benchmarks").resolve("sample.json");
        Files.writeString(stored, "{\"securityUuids\":[\"deleted-since\",\"" + first + "\"]}");
        try (TestApp app = TestApp.start(tempDir)) {
            assertEquals(List.of(first), ids(app.get(PATH)), "stored under the first name");

            String depot = client.getPortfolios().get(0).getUUID();
            JsonNode saved = app.json("PUT", PATH, body(depot + ":with-account", "all", first), 200);
            assertEquals(List.of("DEPOT_WITH_ACCOUNT", "PORTFOLIO", "SECURITY"),
                List.of(saved.get("benchmarks").get(0).get("kind").asText(), saved.get("benchmarks").get(1).get("kind").asText(),
                    saved.get("benchmarks").get(2).get("kind").asText()));
            assertEquals(saved, app.get(PATH));
            for (String id : List.of("nope:with-account", "nope:nope", client.getTaxonomies().get(0).getId() + ":nope")) {
                assertEquals("benchmark-not-found", app.json("PUT", PATH, body(id), 422).get("code").asText());
            }
            app.json("PUT", PATH, "{\"ids\":[null]}", 422);
            Files.writeString(stored, "not json");
            assertEquals(0, app.get(PATH).get("benchmarks").size());
            app.json("PUT", PATH, body(), 200);
            assertFalse(Files.readString(stored).contains("not json"));
        }
    }

    private static String body(String... ids) {
        return TestApp.JSON.valueToTree(Map.of("ids", List.of(ids))).toString();
    }

    private static List<String> ids(JsonNode response) {
        List<String> result = new ArrayList<>();
        response.get("benchmarks").forEach(b -> result.add(b.get("id").asText()));
        return result;
    }
}
