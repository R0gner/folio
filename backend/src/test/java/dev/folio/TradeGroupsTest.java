package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.ClientViews;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.TradeGroup;
import dev.folio.core.model.CoreModels.TradeGroupMember;
import dev.folio.core.model.CoreModels.TradeItem;
import dev.folio.core.model.CoreModels.TradesReport;
import dev.folio.core.report.TradeQuery;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.LongStream;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.snapshot.security.SnapshotCache;
import name.abuchen.portfolio.snapshot.trades.Trade;
import name.abuchen.portfolio.snapshot.trades.TradeCategory;
import name.abuchen.portfolio.snapshot.trades.TradeCollector;
import name.abuchen.portfolio.snapshot.trades.TradeCollectorException;
import name.abuchen.portfolio.snapshot.trades.TradeGrouping;
import name.abuchen.portfolio.snapshot.trades.TradesGroupedByTaxonomy;
import name.abuchen.portfolio.util.Interval;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Filters and groups of the trades list against Portfolio Performance's own trades view. */
class TradeGroupsTest {

    private static final PortfolioClientAdapter ADAPTER = new PortfolioClientAdapter();
    private static final double CENT = 0.0051;
    private static final double EXACT = 1e-7;

    @TempDir
    Path tempDir;

    @ParameterizedTest
    @ValueSource(strings = {"sample", "taxonomies-deep", "multi-currency", "edge-basic", "oversell", "client-filters"})
    void groupsAreThoseOfPpsTradesView(String file) throws Exception {
        Client client = load(file);
        for (String filter : List.of("all", client.getPortfolios().get(0).getUUID())) {
            for (String currency : List.of("EUR", "USD")) {
                CurrencyConverter converter = ClientViews.createConverter(client, currency);
                for (TradeGrouping lots : TradeGrouping.values()) {
                    List<Trade> trades = collect(ClientViews.applyFilter(client, filter), converter, lots);
                    for (Taxonomy taxonomy : client.getTaxonomies()) {
                        TradesReport report = ADAPTER.computeTrades(file, client, filter, currency,
                            query(null, null, null, lots, taxonomy.getId(), "entryDate"));
                        assertEquals(trades.size(), report.trades().size());
                        assertLikePp(new TradesGroupedByTaxonomy(taxonomy, trades, converter).asList(), report,
                            file + " " + filter + " " + currency + " " + lots + " " + taxonomy.getName());
                    }
                }
            }
        }
    }

    private static void assertLikePp(List<TradeCategory> expected, TradesReport report, String where) {
        assertEquals(expected.size(), report.groups().size(), where);
        Map<String, TradeGroup> byId = report.groups().stream().collect(Collectors.toMap(TradeGroup::id, Function.identity()));
        for (TradeCategory category : expected) {
            TradeGroup group = byId.get(category.getTaxonomyClassification().getId());
            String at = where + " " + category.getClassification().getName();
            assertEquals(category.getTotalEntryValue().getAmount() / 100.0, group.entryValue(), CENT, at);
            assertEquals(category.getTotalExitValue().getAmount() / 100.0, group.exitValue(), CENT, at);
            assertEquals(category.getTotalProfitLoss().getAmount() / 100.0, group.profitLoss(), CENT, at);
            assertEquals(category.getAverageReturn(), group.returnPct(), EXACT, at);
            assertEquals(category.getAverageIRR(), group.irr(), EXACT, at);
            assertEquals(category.getAverageHoldingPeriod(), group.averageHoldingPeriodDays(), at);
            assertEquals(category.getTradeCount(), group.trades().size(), at);
            assertEquals(category.getTradeAssignments().stream().mapToDouble(TradeCategory.TradeAssignment::getWeight).sum(),
                group.trades().stream().mapToDouble(TradeGroupMember::weight).sum(), EXACT, at);
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"sample", "multi-currency", "edge-basic", "client-filters"})
    void aSecuritysGroupAddsUpToItsTrades(String file) throws Exception {
        Client client = load(file);
        TradesReport report = ADAPTER.computeTrades(file, client, "all", "EUR",
            query(null, null, null, TradeGrouping.PER_LOT, TradeQuery.BY_SECURITY, "profitLoss"));
        Map<String, List<TradeItem>> bySecurity = report.trades().stream().collect(Collectors.groupingBy(TradeItem::securityUuid));
        assertFalse(bySecurity.isEmpty());
        assertEquals(bySecurity.keySet(), report.groups().stream().map(TradeGroup::id).collect(Collectors.toSet()));
        for (TradeGroup group : report.groups()) {
            List<TradeItem> own = bySecurity.get(group.id());
            assertEquals(own.stream().map(TradeItem::id).toList(), group.trades().stream().map(TradeGroupMember::tradeId).toList());
            assertTrue(group.trades().stream().allMatch(t -> t.weight() == 1.0));
            assertEquals(own.get(0).securityName(), group.name());
            assertEquals(List.of(), group.path());
            assertEquals(own.stream().mapToDouble(TradeItem::profitLoss).sum(), group.profitLoss(), CENT * own.size());
            assertEquals(own.stream().mapToDouble(TradeItem::entryValue).sum(), group.entryValue(), CENT * own.size());
        }
        List<Double> gains = report.groups().stream().map(TradeGroup::profitLoss).toList();
        assertEquals(gains.stream().sorted(Comparator.reverseOrder()).toList(), gains);
    }

    @Test
    void aSplitSecurityCountsWithItsShareAndTheRestHasNoCategory() throws Exception {
        Client client = load("taxonomies-deep");
        Taxonomy taxonomy = client.getTaxonomies().get(0);
        Security partial = client.getSecurities().stream()
            .filter(s -> s.getName().equals("Generic Half-classified Fund")).findFirst().orElseThrow();
        for (String sortDir : List.of("asc", "desc")) {
            TradesReport report = ADAPTER.computeTrades("t", client, "all", "EUR", new TradeQuery(null, null, null, partial.getUUID(),
                null, taxonomy.getId(), "profitLoss", sortDir));
            assertEquals(2, report.groups().size());
            TradeGroup america = report.groups().get(0);
            assertEquals("North America", america.name());
            assertEquals(List.of("Equity", "Developed Markets"), america.path());
            assertEquals(0.5, america.trades().get(0).weight());
            TradeGroup rest = report.groups().get(1);
            assertEquals(Classification.UNASSIGNED_ID, rest.id());
            assertEquals(0.5, rest.trades().get(0).weight());
            assertEquals(report.summary().totalProfitLoss(), america.profitLoss() + rest.profitLoss(), 2 * CENT);
        }
    }

    /** Bitcoin has lots that are sold in parts: PP hands those out as copies with a new UUID on every call. */
    @Test
    void aTradeKeepsItsIdFromCallToCall() throws Exception {
        for (TradeGrouping lots : TradeGrouping.values()) {
            List<List<TradeItem>> runs = new ArrayList<>();
            for (int i = 0; i < 2; i++) {
                runs.add(ADAPTER.computeTrades("sample", load("sample"), "all", "EUR", query(null, null, null, lots, null, null)).trades());
            }
            assertEquals(runs.get(0), runs.get(1));
            assertEquals(runs.get(0).size(), runs.get(0).stream().map(TradeItem::id).distinct().count());
        }
    }

    @Test
    void filtersNarrowTradesSummaryAndGroupsAlike() throws Exception {
        Client client = load("sample");
        TradesReport all = ADAPTER.computeTrades("sample", client, "all", "EUR", query(null, null, null, TradeGrouping.COMBINED, null, null));
        assertNull(all.groups());
        assertEquals(all.trades().size(), all.unfilteredTrades());
        for (String result : List.of("profit", "loss")) {
            TradesReport report = ADAPTER.computeTrades("sample", client, "all", "EUR",
                query(null, result, null, TradeGrouping.COMBINED, TradeQuery.BY_SECURITY, null));
            List<String> expected = all.trades().stream()
                .filter(t -> "profit".equals(result) ? t.profitLoss() > 0 : t.profitLoss() < 0).map(TradeItem::id).toList();
            assertFalse(expected.isEmpty(), result);
            assertEquals(expected, report.trades().stream().map(TradeItem::id).toList());
            assertEquals(expected.size(), report.summary().totalTrades());
            assertEquals(expected.size(), report.groups().stream().mapToInt(g -> g.trades().size()).sum());
            assertEquals(all.trades().size(), report.unfilteredTrades());
        }
        TradesReport found = ADAPTER.computeTrades("sample", client, "all", "EUR",
            query("closed", null, " bitCOIN ", TradeGrouping.COMBINED, TradeQuery.BY_SECURITY, null));
        assertEquals(3, found.trades().size());
        assertEquals(1, found.groups().size());
        assertEquals("Bitcoin", found.groups().get(0).name());

        assertThrows(CoreNotFoundException.class, () -> ADAPTER.computeTrades("sample", client, "all", "EUR",
            query(null, null, null, TradeGrouping.COMBINED, "gone", null)));
        assertThrows(IllegalArgumentException.class, () -> ADAPTER.computeTrades("sample", client, "all", "EUR",
            query(null, "even", null, TradeGrouping.COMBINED, null, null)));
    }

    @ParameterizedTest
    @ValueSource(strings = {"sample", "multi-currency", "plans", "edge-basic", "negative-cash"})
    void theTurnoverRateIsTheOneOfPpsWidget(String file) throws Exception {
        Client client = load(file);
        LocalDate first = ClientViews.earliestTransactionDate(client);
        for (Interval interval : List.of(Interval.of(first.minusDays(9), first.plusYears(3)),
                Interval.of(first.minusYears(2), first.minusYears(1)))) {
            Double actual = ADAPTER.computePeriodReports(file, client, "all", interval.getStart(), interval.getEnd(), "EUR")
                .overview().kpis().turnoverRate();
            PerformanceIndex index = PerformanceIndex.forClient(client, ClientViews.createConverter(client, "EUR"), interval,
                new ArrayList<>());
            double average = LongStream.of(index.getTotals()).average().orElse(0);
            if (average <= 0) {
                assertNull(actual, file);
            } else {
                assertEquals(Math.min(LongStream.of(index.getBuys()).sum(), LongStream.of(index.getSells()).sum()) / average,
                    actual, EXACT, file);
            }
        }
    }

    private static TradeQuery query(String status, String result, String search, TradeGrouping lots, String groupBy, String sortBy) {
        return new TradeQuery(status, result, search, null, lots == TradeGrouping.PER_LOT ? "separate" : "combined",
            groupBy, sortBy, null);
    }

    private static List<Trade> collect(Client client, CurrencyConverter converter, TradeGrouping lots) {
        TradeCollector collector = new TradeCollector(client, converter, lots, new SnapshotCache());
        List<Trade> trades = new ArrayList<>();
        for (Security security : client.getSecurities()) {
            try {
                trades.addAll(collector.collect(security));
            } catch (TradeCollectorException e) {
                // PP lists it as an error; none of its trades are shown.
            }
        }
        return trades;
    }
    private Client load(String name) throws Exception {
        if (name.equals("sample")) {
            return ADAPTER.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);
        }
        Path file = tempDir.resolve(name + ".xml");
        Files.write(file, WriteHarness.presetXml(name));
        return ADAPTER.load(file, null);
    }
}
