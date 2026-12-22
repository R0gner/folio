package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.ClientFilters;
import dev.folio.core.ClientFilters.SavedFilter;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.fixtures.Presets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.StreamSupport;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ConfigurationSet.Configuration;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.CategoryType;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.snapshot.filter.PortfolioClientFilter;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** PP desktop's grouped accounts as filter: read like PP reads them, calculated by PP's own filter. */
class ClientFiltersTest {

    private static final double CENT = 0.005;
    private static final LocalDate FROM = LocalDate.of(2023, 12, 31);
    private static final LocalDate TO = Presets.DEFAULT_AS_OF;
    private static final String FILE = "/api/v1/files/client-filters/";

    @TempDir
    Path tempDir;

    private TestApp start() throws Exception {
        Files.write(tempDir.resolve("client-filters.xml"), WriteHarness.presetXml("client-filters"));
        return TestApp.startEmpty(tempDir);
    }

    private static Client preset() {
        return Presets.find("client-filters").orElseThrow().build(Presets.DEFAULT_SEED, TO, 1);
    }

    @Test
    void theListNamesTheGroupsInTheOrderOfTheFile() throws Exception {
        try (TestApp app = start()) {
            JsonNode report = app.get(FILE + "client-filters");
            JsonNode filters = report.get("filters");
            assertEquals(List.of("Own", "Half of the joint accounts", "My share of everything", "With a deleted account",
                "Only deleted accounts"), texts(filters, "name"));
            JsonNode mixed = filters.get(2);
            assertEquals(List.of("Own Depot", "Joint Depot", "Own Cash", "Joint Cash"), texts(mixed.get("elements"), "name"));
            assertEquals(List.of("PORTFOLIO", "PORTFOLIO", "ACCOUNT", "ACCOUNT"), texts(mixed.get("elements"), "kind"));
            assertEquals(List.of("100.0", "50.0", "100.0", "25.0"), texts(mixed.get("elements"), "sharePercent"));
            assertEquals(1, filters.get(3).get("unknownElements").asInt());
            assertTrue(filters.get(3).get("usable").asBoolean());
            assertEquals(2, filters.get(4).get("unknownElements").asInt());
            assertFalse(filters.get(4).get("usable").asBoolean());
            assertEquals(report, app.tool("folio_list_client_filters", "{\"fileId\":\"client-filters\"}"));
        }
    }

    @Test
    void everyGroupAndCombinationIsCalculatedLikePp() throws Exception {
        try (TestApp app = start()) {
            Client client = app.registry.require("client-filters").client();
            Portfolio own = client.getPortfolios().get(0);
            Portfolio joint = client.getPortfolios().get(1);
            Account ownCash = client.getAccounts().get(0);
            Account jointCash = client.getAccounts().get(1);
            List<String> groups = ClientFilters.list(client).stream().map(SavedFilter::uuid).toList();

            Map<String, PortfolioClientFilter> expected = Map.of(
                groups.get(0), new PortfolioClientFilter(own, ownCash),
                groups.get(1), new PortfolioClientFilter(List.of(joint), List.of(jointCash), Map.of(joint, 5000, jointCash, 5000)),
                groups.get(2), new PortfolioClientFilter(List.of(own, joint), List.of(ownCash, jointCash), Map.of(joint, 5000, jointCash, 2500)),
                groups.get(3), new PortfolioClientFilter(own),
                own.getUUID() + "," + ownCash.getUUID(), new PortfolioClientFilter(own, ownCash),
                own.getUUID() + "," + joint.getUUID(), new PortfolioClientFilter(List.of(own, joint), List.of()),
                // The joint depot counts in full on its own and half in the group: the higher share wins.
                groups.get(1) + "," + joint.getUUID(),
                new PortfolioClientFilter(List.of(joint), List.of(jointCash), Map.of(jointCash, 5000)),
                groups.get(1) + "," + groups.get(2),
                new PortfolioClientFilter(List.of(own, joint), List.of(ownCash, jointCash), Map.of(joint, 5000, jointCash, 5000)));

            CurrencyConverter converter = new CurrencyConverterImpl(new ExchangeRateProviderFactory(client), "EUR");
            expected.forEach((filter, pp) -> assertDoesNotThrow(() -> {
                Client view = pp.filter(client);
                String range = "?filter=" + filter + "&from=" + FROM + "&to=" + TO;
                double total = ClientSnapshot.create(view, converter, TO).getMonetaryAssets().getAmount() / 100.0;
                assertTrue(total > 0);
                assertEquals(total, app.get(FILE + "holdings?filter=" + filter + "&asOf=" + TO).get("totalValue").asDouble(), CENT);

                PerformanceIndex index = PerformanceIndex.forClient(view, converter, Interval.of(FROM, TO), new ArrayList<>());
                ClientPerformanceSnapshot snapshot = index.getClientPerformanceSnapshot().orElseThrow();
                JsonNode overview = app.get(FILE + "overview" + range).get("kpis");
                assertEquals(total, overview.get("totalValue").asDouble(), CENT);
                assertEquals(snapshot.getAbsoluteDelta().getAmount() / 100.0, overview.get("absoluteGain").asDouble(), CENT);
                JsonNode performance = app.get(FILE + "performance" + range).get("kpis");
                assertEquals(index.getFinalAccumulatedPercentage(), performance.get("ttwror").asDouble(), 1e-8);
                assertEquals(index.getPerformanceIRR(), performance.get("irr").asDouble(), 1e-8);
                assertEquals(snapshot.getValue(CategoryType.FEES).getAmount() / 100.0,
                    app.get(FILE + "fees" + range).get("netTotal").asDouble(), CENT);
                assertEquals(snapshot.getValue(CategoryType.TAXES).getAmount() / 100.0,
                    app.get(FILE + "taxes" + range).get("netTotal").asDouble(), CENT);
                JsonNode dividends = app.get(FILE + "dividends" + range);
                assertEquals(snapshot.getValue(CategoryType.EARNINGS).getAmount() / 100.0,
                    dividends.get("totalDividends").asDouble() + dividends.get("totalInterest").asDouble(), CENT);
            }, filter));
        }
    }

    @Test
    void allAccountsTogetherAreTheWholeFile() throws Exception {
        try (TestApp app = start()) {
            Client client = app.registry.require("client-filters").client();
            List<String> all = new ArrayList<>(client.getPortfolios().stream().map(Portfolio::getUUID).toList());
            client.getAccounts().forEach(a -> all.add(a.getUUID()));
            String query = "performance?from=" + FROM + "&to=" + TO;
            assertEquals(app.get(FILE + query).get("kpis"), app.get(FILE + query + "&filter=" + String.join(",", all)).get("kpis"));
        }
    }

    @Test
    void theBookingListKeepsFullAmountsAndRealIds() throws Exception {
        try (TestApp app = start()) {
            JsonNode filters = app.get(FILE + "client-filters").get("filters");
            String half = filters.get(1).get("uuid").asText();
            JsonNode elements = filters.get(1).get("elements");
            JsonNode grouped = app.get(FILE + "transactions?limit=1000&filter=" + half).get("transactions");
            assertFalse(grouped.isEmpty());
            assertEquals(app.get(FILE + "transactions?limit=1000&filter=" + elements.get(0).get("uuid").asText() + ","
                + elements.get(1).get("uuid").asText()).get("transactions"), grouped);
            Map<String, JsonNode> unfiltered = new java.util.HashMap<>();
            app.get(FILE + "transactions?limit=1000").get("transactions").forEach(t -> unfiltered.put(t.get("uuid").asText(), t));
            grouped.forEach(t -> assertEquals(unfiltered.get(t.get("uuid").asText()), t));
        }
    }

    @Test
    void aGroupNarrowsToCategoriesAndAnUnusableOneIsAnUnknownFilter() throws Exception {
        try (TestApp app = start()) {
            JsonNode filters = app.get(FILE + "client-filters").get("filters");
            String half = filters.get(1).get("uuid").asText();
            JsonNode held = app.get(FILE + "holdings?asOf=" + TO + "&filter=" + half).get("holdings");
            String security = held.get(0).get("securityUuid").asText();
            JsonNode res = app.json("POST", FILE + "changes", """
                {"changes":[
                  {"op":"taxonomy.create","ref":"$tax","input":{"name":"Style"}},
                  {"op":"category.create","ref":"$c","input":{"taxonomyId":"$tax","name":"Core"}},
                  {"op":"taxonomy.assign","input":{"taxonomyId":"$tax","assignments":[
                    {"uuid":"%s","categories":[{"categoryId":"$c"}]}]}}]}""".formatted(security), 200);
            String category = res.get("results").get(0).get("uuid").asText() + ":" + res.get("results").get(1).get("uuid").asText();
            JsonNode both = app.get(FILE + "holdings?asOf=" + TO + "&filter=" + half + "," + category).get("holdings");
            assertEquals(List.of(security), texts(both, "securityUuid"));
            assertEquals(held.get(0).get("shares").asDouble(), both.get(0).get("shares").asDouble(), 1e-6);

            String dead = filters.get(4).get("uuid").asText();
            JsonNode problem = app.json("GET", FILE + "overview?filter=" + dead, null, 400);
            assertEquals("filter-not-found", problem.path("code").asText());
            assertEquals("filter-not-found", app.json("GET", FILE + "overview?filter=" + half + ",gone", null, 400).path("code").asText());
        }
    }

    @Test
    void entriesAreReadAsLenientlyAsPpReadsThem() {
        Client client = preset();
        Portfolio depot = client.getPortfolios().get(0);
        Account cash = client.getAccounts().get(0);
        String d = depot.getUUID();
        String c = cash.getUUID();
        Map<String, List<Integer>> shares = Map.of(
            d + "," + c, List.of(10000, 10000),
            c + ":2500," + d + ":5000", List.of(5000, 2500),
            d + ":10000," + c + ":1", List.of(10000, 1),
            d + ":0," + c + ":10001", List.of(10000, 10000),
            d + ":half," + c + ":", List.of(10000, 10000),
            "," + d + ",,gone:5000," + c + ": 50 ", List.of(10000, 50));
        shares.forEach((data, expected) -> {
            SavedFilter f = ClientFilters.parse(client, new Configuration("Group", data));
            assertEquals(List.of(depot), f.portfolios(), data);
            assertEquals(List.of(cash), f.accounts(), data);
            assertEquals(expected, List.of(f.weight(depot), f.weight(cash)), data);
            assertEquals(data.contains("gone") ? List.of("gone:5000") : List.of(), f.unknownTokens(), data);
        });
        assertFalse(ClientFilters.parse(client, new Configuration("Group", "")).usable());
        assertEquals("Own Depot, Own Cash", ClientFilters.parse(client, new Configuration(" ", c + "," + d)).name());
    }

    @Test
    void groupsSurviveSavingInBothFormats() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = preset();
        List<String> before = definitions(client);
        assertEquals(5, before.size());
        for (String name : List.of("a.xml", "b.portfolio")) {
            Path file = tempDir.resolve(name);
            adapter.saveNew(client, file, name.endsWith(".xml"));
            Client loaded = adapter.load(file, null);
            assertEquals(before, definitions(loaded), name);
            adapter.save(loaded, file, null);
            assertEquals(before, definitions(adapter.load(file, null)), name + " saved again");
        }
    }

    private static List<String> definitions(Client client) {
        return client.getSettings().getConfigurationSet(ClientFilters.KEY).getConfigurations()
            .map(c -> c.getUUID() + "|" + c.getName() + "|" + c.getData()).toList();
    }

    private static List<String> texts(JsonNode list, String field) {
        return StreamSupport.stream(list.spliterator(), false).map(n -> n.get(field).asText()).toList();
    }
}
