package dev.folio.core.report;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.model.CoreModels.RebalancingCategory;
import dev.folio.core.model.CoreModels.RebalancingPosition;
import dev.folio.core.model.CoreModels.RebalancingReport;
import dev.folio.core.model.CoreModels.TaxonomyTree;
import dev.folio.fixtures.Presets;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Classification.Assignment;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.Values;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/**
 * The expected amounts of the first tests are those of PP desktop's {@code TaxonomyModelTest}: securities at a
 * price of 1, 100 to 900 shares each, one category tree per case.
 */
class RebalancingReportsTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 1, 15);

    private Client client;
    private Portfolio portfolio;
    private Taxonomy taxonomy;
    private Classification root;
    private Security a;
    private Security b;
    private Security c;

    @BeforeEach
    void build() {
        client = new Client();
        portfolio = new Portfolio("Depot");
        client.addPortfolio(portfolio);
        a = security("A");
        b = security("B");
        c = security("C");
        taxonomy = new Taxonomy("Mix");
        root = new Classification("root", "Mix");
        root.setWeight(Classification.ONE_HUNDRED_PERCENT);
        taxonomy.setRootNode(root);
        client.addTaxonomy(taxonomy);
    }

    private Security security(String name) {
        Security security = new Security(name, "EUR");
        security.setLatest(new LatestSecurityPrice(TODAY, Values.Quote.factorize(1)));
        client.addSecurity(security);
        return security;
    }

    private void hold(Security security, long shares) {
        portfolio.addTransaction(new PortfolioTransaction(TODAY.minusDays(1).atStartOfDay(), "EUR", 10_000, security,
            shares * Values.Share.factor(), PortfolioTransaction.Type.DELIVERY_INBOUND, 0, 0));
    }

    private static Classification category(Classification parent, String name, int percent) {
        Classification category = new Classification(parent, name, name);
        category.setWeight(percent * 100);
        parent.addChild(category);
        return category;
    }

    private static void assign(Classification category, Security security, int percent) {
        category.addAssignment(new Assignment(security, percent * 100));
    }

    private RebalancingReport report() {
        return report(BigDecimal.ZERO);
    }

    private RebalancingReport report(BigDecimal amount) {
        return RebalancingReports.rebalancing("f", client, taxonomy.getId(), null, TODAY, null, amount, true).orElseThrow();
    }

    /** "name change" per position, `~` = ambiguous, `!` = not exact. */
    private static List<String> changes(RebalancingReport report) {
        return report.positions().stream()
            .map(p -> p.name() + " " + p.change() + (p.ambiguous() ? "~" : "") + (p.exact() ? "" : "!")).sorted().toList();
    }

    @Test
    void sellsWhatIsTooMuchAndBuysWhatIsMissing() {
        assign(category(root, "X", 50), a, 100);
        assign(category(root, "Y", 50), b, 100);
        hold(a, 100);
        RebalancingReport report = report();
        assertEquals(List.of("A -50.0", "B 50.0"), changes(report));
        assertEquals(List.of("B", "A"), report.positions().stream().map(RebalancingPosition::name).toList(), "buys first");
        assertEquals(-50.0, report.positions().get(1).changeShares());
        RebalancingCategory x = report.categories().get(0);
        assertEquals(List.of(0.5, 1.0, 50.0, 100.0, -50.0),
            List.of(x.targetWeight(), x.actualWeight(), x.targetValue(), x.actualValue(), x.change()));
        assertTrue(report.weightsComplete());
    }

    @Test
    void securitiesInSeveralCategoriesAndLevels() {
        Classification x = category(root, "X", 75);
        assign(x, a, 50);
        assign(x, b, 50);
        assign(category(x, "XY", 50), b, 50);
        assign(category(x, "XZ", 50), c, 100);
        assign(category(root, "Y", 25), a, 50);
        hold(a, 200);
        hold(b, 100);
        hold(c, 900);
        RebalancingReport report = report();
        assertEquals(List.of("A 400.0", "B 300.0", "C -700.0"), changes(report));
        assertEquals(List.of("X", "Y"), position(report, "A").categories());
        // X is due 900 of 1200; A and B directly in it hold 150, the rest is shared out.
        assertEquals(375.0, report.categories().get(0).children().get(0).targetValue());
    }

    @Test
    void assignmentsToTheTaxonomyItself() {
        assign(root, a, 50);
        assign(root, b, 50);
        Classification x = category(root, "X", 75);
        assign(category(x, "XY", 50), b, 50);
        assign(category(x, "XZ", 50), c, 100);
        assign(category(root, "Y", 25), a, 50);
        hold(a, 200);
        hold(b, 100);
        hold(c, 900);
        assertEquals(List.of("A 169.23", "B 453.85", "C -623.08"), changes(report()));
    }

    @Test
    void severalSolutionsAreMarked() {
        Classification x = category(root, "X", 50);
        assign(x, a, 25);
        assign(x, b, 50);
        assign(x, c, 75);
        Classification y = category(root, "Y", 50);
        assign(y, a, 75);
        assign(y, b, 50);
        assign(y, c, 25);
        hold(a, 200);
        hold(b, 100);
        hold(c, 900);
        RebalancingReport report = report();
        assertTrue(report.positions().stream().allMatch(p -> p.ambiguous() && p.exact()));
        assertEquals(700.0, position(report, "A").change() - position(report, "C").change(), 0.011);

        taxonomy.setUsedForRebalancing(b, false);
        report = report();
        assertEquals(List.of("A 350.0", "B null", "C -350.0"), changes(report));
        assertFalse(position(report, "B").included());
        assertNull(position(report, "B").changeShares());
        assertEquals("B", report.positions().get(2).name(), "not included ones last");
    }

    @Test
    void targetsThatCannotBeMetGiveTheClosestSolution() {
        Classification x = category(root, "X", 25);
        assign(x, a, 50);
        assign(x, b, 10);
        Classification y = category(root, "Y", 25);
        assign(y, a, 25);
        assign(y, b, 10);
        Classification z = category(root, "Z", 50);
        assign(z, a, 25);
        assign(z, b, 80);
        hold(a, 100);
        assertEquals(List.of("A -48.97!", "B 48.97!"), changes(report()));
    }

    @Test
    void anEmptyCategoryKeepsItsShareOpen() {
        assign(category(root, "X", 50), a, 100);
        assign(category(root, "Y", 25), b, 100);
        category(root, "Z", 25);
        hold(a, 200);
        hold(b, 100);
        RebalancingReport report = report();
        assertEquals(List.of("A 0.0!", "B 0.0!"), changes(report));
        assertEquals(75.0, report.categories().get(2).change());
        assertEquals(0.0, report.categories().get(2).actualWeight());
    }

    @Test
    void saysWhenPartlyAssignedSecuritiesKeepTheAmountsFromAddingUp() {
        Classification x = category(root, "X", 50);
        assign(x, a, 50);
        assign(category(root, "Y", 50), b, 100);
        hold(a, 100);
        hold(b, 150);
        // X holds 50 of 200 and needs 50 more, which takes 100 of A.
        assertEquals(List.of("A 100.0", "B -50.0"), changes(report()));
        assertTrue(report().partlyAssigned());

        assign(x, a, 50);
        assertFalse(report().partlyAssigned(), "all of A is assigned, in two parts");
        assertFalse(report(BigDecimal.TEN).partlyAssigned(), "the amounts add up to the one to invest");
    }

    @Test
    void anAmountToInvestIsSpreadOnTopAndLeavesTheTargetsAlone() {
        assign(category(root, "X", 75), a, 100);
        assign(category(root, "Y", 25), b, 100);
        hold(a, 100);
        hold(b, 100);
        RebalancingReport invest = report(new BigDecimal("100.4"));
        assertEquals(List.of("A 125.3", "B -24.9"), changes(invest), "50 and -50, plus 75 % and 25 % of the amount");
        assertEquals(100.4, invest.amountToInvest());
        assertEquals(report().categories(), invest.categories());
        assertEquals(List.of("A -25.0", "B -75.0"), changes(report(new BigDecimal("-100"))));
    }

    @Test
    void amountsToInvestAsInPpsOwnTests() {
        assign(category(root, "X", 50), a, 100);
        assign(category(root, "Y", 50), b, 100);
        hold(a, 100);
        assertEquals(List.of("A 0.0", "B 100.0"), changes(report(new BigDecimal("100"))));
        assertEquals(List.of("A -100.0"), changes(report(new BigDecimal("-100"))), "B, without a value, has nothing to do");
        assertEquals(List.of("A -50.0", "B 50.0"), changes(report(BigDecimal.ZERO)));
    }

    @Test
    void anAmountToInvestIsSharedOutThroughAllLevels() {
        Classification x = category(root, "X", 50);
        assign(category(x, "XY", 40), a, 100);
        assign(category(x, "XZ", 60), b, 100);
        assign(category(root, "Y", 50), c, 100);
        hold(a, 200);
        hold(b, 300);
        hold(c, 500);
        assertEquals(List.of("A 200.0", "B 300.0", "C 500.0"), changes(report(new BigDecimal("1000"))));
        taxonomy.setUsedForRebalancing(c, false);
        assertEquals(List.of("A 400.0", "B 600.0", "C null"), changes(report(new BigDecimal("1000"))), "all of it goes where trading is allowed");
    }

    @Test
    void marksWhatWouldTakeMoreThanThereIs() {
        assign(category(root, "X", 100), a, 100);
        assign(category(root, "Y", 0), b, 100);
        hold(a, 100);
        hold(b, 50);
        assertFalse(report().positions().stream().anyMatch(RebalancingPosition::moreThanHeld), "selling all of B is possible");
        RebalancingReport report = report(new BigDecimal("-200"));
        assertEquals(List.of("A -150.0", "B -50.0"), changes(report));
        assertTrue(position(report, "A").moreThanHeld());
        assertFalse(position(report, "B").moreThanHeld());
    }

    @Test
    void weightsThatDoNotAddUpAndUnassignedValueAreReported() {
        assign(category(root, "X", 50), a, 100);
        assign(category(root, "Y", 40), b, 100);
        hold(a, 100);
        hold(c, 300);
        RebalancingReport report = report();
        assertFalse(report.weightsComplete());
        assertEquals(100.0, report.totalValue());
        assertEquals(300.0, report.unassignedValue());
        assertTrue(RebalancingReports.rebalancing("f", client, "nope", null, TODAY, null, BigDecimal.ZERO, true).isEmpty());
    }

    private RebalancingReport ofWhatIsHeld(int amount) {
        return RebalancingReports.rebalancing("f", client, taxonomy.getId(), null, TODAY, null, BigDecimal.valueOf(amount), false).orElseThrow();
    }

    /** The positions' changes, by their shares in it, make up what each category needs. */
    private static void assertChange(double expected, RebalancingReport report, Map<Security, Double> shares) {
        double sum = shares.entrySet().stream()
            .mapToDouble(e -> report.positions().stream().filter(p -> p.name().equals(e.getKey().getName())).mapToDouble(p -> p.change() * e.getValue()).sum())
            .sum();
        assertEquals(expected, sum, 0.02);
    }

    @Test
    void whatWasSoldTakesNoPartInAShrinkingOrGrowingCategory() {
        Classification x = category(root, "X", 50);
        Classification y = category(root, "Y", 50);
        assign(x, a, 100);
        assign(x, security("Sold in X"), 100);
        assign(y, b, 100);
        assign(y, security("Sold in Y"), 100);
        hold(a, 300);
        hold(b, 100);
        assertEquals(4, report().positions().size());
        assertEquals(List.of("A -100.0", "B 100.0"), changes(ofWhatIsHeld(0)));
        assertTrue(ofWhatIsHeld(0).positions().stream().noneMatch(p -> p.moreThanHeld() || p.ambiguous() || !p.exact()));
        assertEquals(List.of("A -50.0", "B 150.0"), changes(ofWhatIsHeld(100)));
    }

    @Test
    void aGrowingCategoryWithoutHoldingsBuysAllThatAreNotRetired() {
        assign(category(root, "X", 50), a, 100);
        Classification y = category(root, "Y", 50);
        assign(y, b, 100);
        assign(y, c, 100);
        Security retired = security("Retired");
        retired.setRetired(true);
        assign(y, retired, 100);
        hold(a, 400);
        assertEquals(List.of("A -200.0", "B 100.0~", "C 100.0~"), changes(ofWhatIsHeld(0)));
    }

    @Test
    void aCategoryWithNothingToBuyLeavesItsAmountToTheOthers() {
        assign(category(root, "X", 50), a, 100);
        assign(category(root, "Y", 25), b, 100);
        Security retired = security("Retired");
        retired.setRetired(true);
        assign(category(root, "Z", 25), retired, 100);
        hold(a, 100);
        hold(b, 300);
        RebalancingReport report = ofWhatIsHeld(0);
        assertEquals(0, report.positions().stream().mapToDouble(RebalancingPosition::change).sum(), 0.01);
        assertEquals(2, report.positions().size());
        assertFalse(position(report, "A").exact());
    }

    @Test
    void nestedCategoriesAndSharedSecuritiesStillAddUp() {
        Classification x = category(root, "X", 60);
        Classification x1 = category(x, "X1", 50);
        Classification x2 = category(x, "X2", 50);
        Classification y = category(root, "Y", 40);
        Security shared = security("Shared");
        Security sold = security("Sold");
        assign(x1, a, 100);
        assign(x1, sold, 50);
        assign(x2, shared, 60);
        assign(y, shared, 40);
        assign(y, sold, 50);
        assign(y, b, 100);
        hold(a, 700);
        hold(b, 300);
        RebalancingReport report = ofWhatIsHeld(0);
        // X2 is empty and has to grow by 300: the shared one is bought, though it is not held.
        assertTrue(report.positions().stream().noneMatch(p -> p.name().equals("Sold")));
        assertChange(-400, report, Map.of(a, 1.0));
        assertChange(300, report, Map.of(shared, 0.6));
        assertChange(100, report, Map.of(shared, 0.4, b, 1.0));
        assertEquals(0, report.positions().stream().mapToDouble(RebalancingPosition::change).sum(), 0.02);
        assertEquals(report().categories(), report.categories());
    }

    @Test
    void aWithdrawalIsNotTakenFromWhatIsNotHeld() {
        assign(category(root, "X", 90), a, 100);
        assign(category(root, "Y", 10), b, 100);
        hold(a, 1000);
        // Y should grow by 100, less its share of what is withdrawn.
        assertEquals(List.of("A -5000.0!"), changes(ofWhatIsHeld(-5000)));
    }

    @Test
    void somethingAssignedToMoreThanAllOfItLeavesTheUnassignedValueAlone() {
        assign(category(root, "X", 50), a, 100);
        assign(category(root, "Y", 50), a, 60);
        hold(a, 100);
        hold(c, 300);
        assertEquals(160.0, report().totalValue());
        assertEquals(300.0, report().unassignedValue());
    }

    @Test
    void theUnassignedValueIsThatOfTheAllocation() {
        client = Presets.find("taxonomies-deep").orElseThrow().build(Presets.DEFAULT_SEED, TODAY, 1);
        List<TaxonomyTree> trees = TaxonomyReports.taxonomies("f", client, null, TODAY, null).taxonomies();
        assertTrue(trees.stream().anyMatch(tree -> tree.unassignedValue() != 0));
        for (TaxonomyTree tree : trees) {
            taxonomy = client.getTaxonomy(tree.id());
            assertEquals(tree.unassignedValue(), report().unassignedValue(), tree.name());
        }
    }

    @Test
    void aDeepTreeWithForeignCurrencyAndAFilter() {
        Client deep = Presets.find("taxonomies-deep").orElseThrow().build(Presets.DEFAULT_SEED, Presets.DEFAULT_AS_OF, 1);
        Taxonomy allocation = deep.getTaxonomies().get(0);
        RebalancingReport report = RebalancingReports.rebalancing("deep", deep, allocation.getId(), null, Presets.DEFAULT_AS_OF, null, BigDecimal.ZERO, true).orElseThrow();
        Map<String, RebalancingPosition> byName = report.positions().stream().collect(Collectors.toMap(RebalancingPosition::name, p -> p));
        assertEquals("ACCOUNT", byName.get("Cash Account").kind());
        assertNull(byName.get("Cash Account").changeShares());

        // Shares × price in the security's currency is the amount again, converted at the rate of the day.
        RebalancingPosition us = byName.get("Generic US Total Market ETF");
        Security security = deep.getSecurities().stream().filter(s -> s.getUUID().equals(us.uuid())).findFirst().orElseThrow();
        double price = security.getSecurityPrice(Presets.DEFAULT_AS_OF).getValue() / (double) Values.Quote.factor();
        double rate = ReportScope.of("deep", deep, null, "EUR").converter()
            .getRate(Presets.DEFAULT_AS_OF, "USD").getValue().doubleValue();
        assertEquals(us.change(), us.changeShares() * price * rate, 0.02);
        assertFalse(report.categories().get(0).children().get(0).weightsComplete(), "Developed Markets: 40 + 50 %");

        String depot = deep.getPortfolios().get(0).getUUID();
        RebalancingReport depotOnly = RebalancingReports.rebalancing("deep", deep, allocation.getId(), depot, Presets.DEFAULT_AS_OF, null, BigDecimal.ZERO, true).orElseThrow();
        assertEquals(report.totalValue() - byName.get("Cash Account").value(), depotOnly.totalValue(), 0.02);
    }

    private static RebalancingPosition position(RebalancingReport report, String name) {
        return report.positions().stream().filter(p -> p.name().equals(name)).findFirst().orElseThrow();
    }
}
