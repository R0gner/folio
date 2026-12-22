package dev.folio.core.report;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.*;
import dev.folio.fixtures.AmountScaler;
import dev.folio.fixtures.Presets;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.snapshot.AssetCategory;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** Holdings grouped by a classification equal PP's own grouping and add up to the ungrouped positions. */
class HoldingsGroupingTest {

    private static final double CENT = 0.0101;
    private final PortfolioClientAdapter adapter = new PortfolioClientAdapter();

    private HoldingsReport report(Client client, String filter, LocalDate day, boolean closed, Taxonomy taxonomy) {
        return adapter.computeHoldings("f", client, filter, day, "EUR", closed, taxonomy.getId()).orElseThrow();
    }

    @ParameterizedTest
    @ValueSource(strings = {"multi-currency", "taxonomies-deep"})
    void groupsAreThoseOfPortfolioPerformance(String preset) {
        Client client = build(preset);
        CurrencyConverter converter = dev.folio.core.ClientViews.createConverter(client, "EUR");
        for (LocalDate day : List.of(Presets.DEFAULT_AS_OF, LocalDate.of(2023, 6, 30))) {
            for (Taxonomy taxonomy : client.getTaxonomies()) {
                List<AssetCategory> expected = ClientSnapshot.create(client, converter, day).groupByTaxonomy(taxonomy).asList();
                List<HoldingGroup> groups = report(client, "all", day, false, taxonomy).grouping().groups();
                assertEquals(expected.stream().map(c -> c.getClassification().getId()).toList(),
                    groups.stream().map(HoldingGroup::id).toList());
                for (int i = 0; i < groups.size(); i++) {
                    HoldingGroup group = groups.get(i);
                    assertEquals(PpNumberUtil.money(expected.get(i).getValuation()), group.value(), 0.001, group.name());
                    assertEquals(expected.get(i).getShare(), group.weight(), 0.0001, group.name());
                    assertEquals(expected.get(i).getPositions().size(), group.holdings().size() + group.cashAccounts().size());
                    double rows = group.holdings().stream().mapToDouble(HoldingItem::marketValue).sum()
                        + group.cashAccounts().stream().mapToDouble(CashHoldingItem::valueInReportingCurrency).sum();
                    assertEquals(group.value(), rows, CENT, group.name());
                    assertEquals(group.unrealizedGain(),
                        group.holdings().stream().mapToDouble(HoldingItem::unrealizedGain).sum(), CENT, group.name());
                }
            }
        }
    }

    @Test
    void groupsAddUpToTheUngroupedPositions() {
        Client client = build("multi-currency");
        for (String filter : List.of("all", client.getPortfolios().get(1).getUUID(), client.getAccounts().get(4).getUUID())) {
            HoldingsReport report = report(client, filter, Presets.DEFAULT_AS_OF, false, client.getTaxonomies().get(0));
            List<HoldingGroup> groups = report.grouping().groups();
            assertEquals(report.totalValue(), groups.stream().mapToDouble(HoldingGroup::value).sum(), CENT, filter);
            assertEquals(report.cashValue(), groups.stream().mapToDouble(HoldingGroup::cashValue).sum(), CENT, filter);
            assertEquals(report.holdings().stream().mapToDouble(HoldingItem::unrealizedGain).sum(),
                groups.stream().mapToDouble(HoldingGroup::unrealizedGain).sum(), 5 * CENT, filter);
            assertEquals(report.holdings().stream().mapToDouble(HoldingItem::costBasis).sum(),
                groups.stream().mapToDouble(HoldingGroup::costBasis).sum(), 5 * CENT, filter);
        }
    }

    /** With the factor, cents times scaled shares exceed a long, which breaks PP's own formula. */
    @ParameterizedTest
    @ValueSource(ints = {1, 1000})
    void aDividedPositionCountsWithItsPart(int amountFactor) {
        Client client = build("taxonomies-deep");
        AmountScaler.scale(client, amountFactor);
        HoldingsReport report = report(client, "all", Presets.DEFAULT_AS_OF, false, client.getTaxonomies().get(0));
        HoldingItem whole = item(report.holdings(), "Generic 60/40 Balanced Fund");
        HoldingGroup equity = group(report, "Equity");
        HoldingItem part = item(equity.holdings(), whole.name());
        assertEquals(0.6, equity.parts().get(whole.securityUuid()), 1e-9);
        assertEquals(whole.shares() * 0.6, part.shares(), 1e-6);
        assertEquals(whole.marketValue() * 0.6, part.marketValue(), CENT);
        assertEquals(whole.unrealizedGain() * 0.6, part.unrealizedGain(), CENT);
        assertEquals(whole.costBasis() * 0.6, part.costBasis(), CENT);
        assertEquals(whole.unrealizedGainPct(), part.unrealizedGainPct());
        assertEquals(equity.unrealizedGain() / equity.costBasis(), equity.unrealizedGainPct(), 1e-6);
        assertEquals(whole.currentPrice(), part.currentPrice());
        assertFalse(equity.parts().containsKey(item(report.holdings(), "Generic German Large Cap ETF").securityUuid()));

        // Half of it has no category.
        HoldingGroup rest = report.grouping().groups().getLast();
        assertEquals(Classification.UNASSIGNED_ID, rest.id());
        assertEquals(0.5, rest.parts().get(item(report.holdings(), "Generic Half-classified Fund").securityUuid()), 1e-9);
    }

    /** 70 % in one category and 50 % in another: PP counts the value in full in both, so cost and gain have to follow. */
    @Test
    void aPositionAssignedToMoreThanAllOfItKeepsCostAndGainInLineWithItsValue() {
        Client client = build("taxonomies-deep");
        Taxonomy taxonomy = client.getTaxonomies().get(0);
        HoldingsReport report = report(client, "all", Presets.DEFAULT_AS_OF, false, taxonomy);
        HoldingItem whole = item(report.holdings(), "Generic Over-classified Fund");
        Map.of("Equity", 0.7, "Fixed Income", 0.5).forEach((name, share) -> {
            HoldingGroup group = group(report, name);
            HoldingItem part = item(group.holdings(), whole.name());
            assertEquals(whole.marketValue() * share, part.marketValue(), CENT, name);
            assertEquals(whole.costBasis() * share, part.costBasis(), CENT, name);
            assertEquals(whole.unrealizedGain() * share, part.unrealizedGain(), CENT, name);
            assertEquals(whole.totalGain() * share, part.totalGain(), CENT, name);
            assertEquals(part.marketValue() - part.costBasis(), part.unrealizedGain(), 2 * CENT, name);
            assertEquals(group.value() - group.cashValue() - group.costBasis(), group.unrealizedGain(), 5 * CENT, name);
        });

        // The excess is the same everywhere, and every report names its cause.
        double excess = whole.marketValue() * 0.2;
        TaxonomyTree tree = adapter.computeTaxonomies("f", client, "all", Presets.DEFAULT_AS_OF, "EUR").taxonomies().get(0);
        RebalancingReport rebalancing = RebalancingReports.rebalancing("f", client, taxonomy.getId(), "all",
            Presets.DEFAULT_AS_OF, "EUR", BigDecimal.ZERO, true).orElseThrow();
        assertEquals(excess, report.grouping().groups().stream().mapToDouble(HoldingGroup::value).sum() - report.totalValue(), 5 * CENT);
        assertEquals(excess, tree.categories().stream().mapToDouble(TaxonomyCategoryNode::actualValue).sum() - tree.totalValue(), 5 * CENT);
        assertEquals(excess, rebalancing.totalValue() + rebalancing.unassignedValue() - tree.totalValue(), 5 * CENT);
        List<String> cause = List.of(whole.name());
        assertEquals(cause, report.grouping().overAssigned());
        assertEquals(cause, tree.overAssigned());
        assertEquals(cause, rebalancing.overAssigned());
        assertEquals(List.of(), report(client, "all", Presets.DEFAULT_AS_OF, false, client.getTaxonomies().get(1)).grouping().overAssigned());
    }

    @Test
    void closedPositionsAreListedInTheirCategory() {
        Client client = build("multi-currency");
        Taxonomy taxonomy = client.getTaxonomies().get(0);
        var security = client.getSecurities().get(0);
        var depot = client.getPortfolios().get(0);
        var sell = new name.abuchen.portfolio.model.PortfolioTransaction();
        sell.setType(name.abuchen.portfolio.model.PortfolioTransaction.Type.DELIVERY_OUTBOUND);
        sell.setSecurity(security);
        sell.setDateTime(Presets.DEFAULT_AS_OF.minusDays(1).atStartOfDay());
        sell.setCurrencyCode("EUR");
        sell.setShares(name.abuchen.portfolio.money.Values.Share.factorize(200));
        sell.setAmount(name.abuchen.portfolio.money.Values.Amount.factorize(9_000));
        depot.addTransaction(sell);

        HoldingsReport open = report(client, "all", Presets.DEFAULT_AS_OF, false, taxonomy);
        assertTrue(group(open, "Equity").holdings().stream().noneMatch(h -> h.securityUuid().equals(security.getUUID())));
        HoldingsReport all = report(client, "all", Presets.DEFAULT_AS_OF, true, taxonomy);
        HoldingItem closed = item(group(all, "Equity").holdings(), security.getName());
        assertTrue(closed.closed());
        assertEquals(group(open, "Equity").value(), group(all, "Equity").value());
        assertEquals(group(open, "Equity").unrealizedGainPct(), group(all, "Equity").unrealizedGainPct());
    }

    @Test
    void anUnknownClassificationIsNotFound() {
        assertTrue(adapter.computeHoldings("f", build("multi-currency"), "all", null, "EUR", false, "nope").isEmpty());
        assertNull(adapter.computeHoldings("f", build("multi-currency"), "all", null, "EUR", false).grouping());
    }

    private static Client build(String preset) {
        return Presets.find(preset).orElseThrow().build(Presets.DEFAULT_SEED, Presets.DEFAULT_AS_OF, 1);
    }

    private static HoldingGroup group(HoldingsReport report, String name) {
        return report.grouping().groups().stream().filter(g -> g.name().equals(name)).findFirst().orElseThrow();
    }

    private static HoldingItem item(List<HoldingItem> items, String name) {
        return items.stream().filter(h -> h.name().equals(name)).findFirst().orElseThrow();
    }
}
