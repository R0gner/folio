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

    @Test
    void aGroupIsCreatedChangedAndDeletedWithoutChangingItsUuid() throws Exception {
        try (TestApp app = start()) {
            Client client = app.registry.require("client-filters").client();
            String depot = client.getPortfolios().get(1).getUUID();
            String cash = client.getAccounts().get(0).getUUID();
            String created = changes(app, """
                {"changes":[{"op":"clientFilter.create","input":{"name":" ","elements":[
                  {"uuid":"%s","sharePercent":33.33},{"uuid":"%s","sharePercent":100}]}}]}""".formatted(cash, depot), 200)
                .get("results").get(0).get("uuid").asText();
            assertEquals(created + "|Joint Depot, Own Cash|" + depot + "," + cash + ":3333", definition(app, created),
                "depots first, 100 % left out, the names stand in for an empty name");
            double half = app.get(FILE + "holdings?asOf=" + TO + "&filter=" + depot).get("totalValue").asDouble() / 2;
            changes(app, """
                {"changes":[{"op":"clientFilter.update","input":{"uuid":"%s","name":"Half",
                  "elements":[{"uuid":"%s","sharePercent":50}]}}]}""".formatted(created, depot), 200);
            assertEquals(created + "|Half|" + depot + ":5000", definition(app, created));
            assertEquals(half, app.get(FILE + "holdings?asOf=" + TO + "&filter=" + created).get("totalValue").asDouble(), 2 * CENT);
            changes(app, """
                {"changes":[{"op":"clientFilter.delete","input":{"uuid":"%s"}}]}""".formatted(created), 200);
            assertEquals(5, app.get(FILE + "client-filters").get("filters").size());
            assertEquals("client-filter-not-found", changes(app, """
                {"changes":[{"op":"clientFilter.delete","input":{"uuid":"%s"}}]}""".formatted(created), 404).path("code").asText());
        }
    }

    @Test
    void renamingKeepsTheContentsAndDeletedAccountsStay() throws Exception {
        try (TestApp app = start()) {
            Client client = app.registry.require("client-filters").client();
            List<String> before = definitions(client);
            SavedFilter group = ClientFilters.list(client).get(3);
            String own = group.portfolios().get(0).getUUID();
            String gone = group.unknownTokens().get(0);
            JsonNode unchanged = changes(app, """
                {"changes":[{"op":"clientFilter.update","input":{"uuid":"%s","name":"%s","elements":[{"uuid":"%s"}]}}]}"""
                .formatted(group.uuid(), group.name(), own), 200);
            assertFalse(unchanged.get("changed").asBoolean());

            changes(app, """
                {"changes":[{"op":"clientFilter.update","input":{"uuid":"%s","name":"Renamed"}}]}""".formatted(group.uuid()), 200);
            assertEquals(before.get(3).replace("|" + group.name() + "|", "|Renamed|"), definition(app, group.uuid()));
            String joint = client.getPortfolios().get(1).getUUID();
            changes(app, """
                {"changes":[{"op":"clientFilter.update","input":{"uuid":"%s","elements":[{"uuid":"%s"}]}}]}"""
                .formatted(group.uuid(), joint), 200);
            assertEquals(group.uuid() + "|Renamed|" + joint + "," + gone, definition(app, group.uuid()));
        }
    }

    @Test
    void groupsKeepTheirContentsWhenReordered() throws Exception {
        try (TestApp app = start()) {
            List<String> before = definitions(app.registry.require("client-filters").client());
            List<String> uuids = before.stream().map(d -> d.substring(0, d.indexOf('|'))).toList();
            String reorder = "{\"changes\":[{\"op\":\"clientFilter.reorder\",\"input\":{\"uuids\":%s}}]}";
            changes(app, reorder.formatted(TestApp.JSON.writeValueAsString(uuids.reversed())), 200);
            assertEquals(before.reversed(), definitions(app.registry.require("client-filters").client()));
            changes(app, reorder.formatted(TestApp.JSON.writeValueAsString(uuids.subList(1, 5))), 422);
        }
    }

    @Test
    void sharesAndElementsAreChecked() throws Exception {
        try (TestApp app = start()) {
            String cash = app.registry.require("client-filters").client().getAccounts().get(0).getUUID();
            String element = "{\"uuid\":\"" + cash + "\"}";
            String create = "{\"changes\":[{\"op\":\"clientFilter.create\",\"input\":{\"name\":\"X\",\"elements\":[%s]}}]}";
            for (String share : List.of("0", "0.001", "33.333", "100.01", "-5")) {
                changes(app, create.formatted("{\"uuid\":\"" + cash + "\",\"sharePercent\":" + share + "}"), 422);
            }
            changes(app, create.formatted(""), 422);
            changes(app, create.formatted(element + "," + element), 422);
            changes(app, create.formatted("{\"uuid\":\"gone\"}"), 404);
            assertEquals(5, app.get(FILE + "client-filters").get("filters").size());
        }
    }

    private static JsonNode changes(TestApp app, String body, int status) throws Exception {
        return app.json("POST", FILE + "changes", body, status);
    }

    private static String definition(TestApp app, String uuid) throws Exception {
        return definitions(app.registry.require("client-filters").client()).stream()
            .filter(d -> d.startsWith(uuid + "|")).findFirst().orElseThrow();
    }

    private static List<String> definitions(Client client) {
        return client.getSettings().getConfigurationSet(ClientFilters.KEY).getConfigurations()
            .map(c -> c.getUUID() + "|" + c.getName() + "|" + c.getData()).toList();
    }

    private static List<String> texts(JsonNode list, String field) {
        return StreamSupport.stream(list.spliterator(), false).map(n -> n.get(field).asText()).toList();
    }
}
