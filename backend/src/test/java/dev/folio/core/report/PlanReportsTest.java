package dev.folio.core.report;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.ClientFilters;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.PlanMonthlyTotal;
import dev.folio.core.model.CoreModels.PlanOverviewItem;
import dev.folio.core.model.CoreModels.PlansOverview;
import dev.folio.core.model.CoreModels.TransactionItem;
import dev.folio.core.model.CoreModels.TransactionsPage;
import dev.folio.fixtures.Presets;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.Transaction;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class PlanReportsTest {

    private static final LocalDate TODAY = Presets.DEFAULT_AS_OF;
    private Client client;

    @BeforeEach
    void build() {
        client = Presets.find("plans").orElseThrow().build(Presets.DEFAULT_SEED, TODAY, 1);
    }

    @Test
    void datesAndBookingsAreThoseOfPpCore() {
        PlansOverview overview = PlanReports.overview("plans", client, null, null, TODAY);
        Map<String, PlanOverviewItem> items = overview.plans().stream()
            .collect(Collectors.toMap(i -> i.plan().name(), Function.identity()));
        assertEquals(client.getPlans().size(), items.size());
        for (InvestmentPlan plan : client.getPlans()) {
            PlanOverviewItem item = items.get(plan.getName());
            long booked = plan.getTransactions(client).stream().mapToLong(p -> p.getTransaction().getAmount()).sum();
            assertEquals(booked / 100.0, item.bookedTotal(), plan.getName());
            assertEquals(booked / 100.0, item.bookedTotalInReportingCurrency(), plan.getName());
            assertEquals(plan.getLastDate().orElseThrow(), item.plan().lastExecution(), plan.getName());
            assertEquals(plan.getDateOfNextTransactionToBeGenerated(), item.plan().nextExecution(), plan.getName());
        }
        assertEquals(6000.0, items.get("Monthly World ETF").bookedTotal());
        List<LocalDate> dates = overview.plans().stream().map(i -> i.plan().nextExecution()).toList();
        assertEquals(dates.stream().sorted().toList(), dates, "soonest first");
    }

    @Test
    void monthlyTotalsPerTypeLeaveOutDormantPlans() {
        // 250 + 600/3 + 2000/12 a month, 25 every week and 100 every two weeks (108.71 + 217.41)
        assertEquals(List.of(
            new PlanMonthlyTotal("PURCHASE_OR_DELIVERY", 942.79, 5),
            new PlanMonthlyTotal("DEPOSIT", 1500.0, 1),
            new PlanMonthlyTotal("REMOVAL", 900.0, 1),
            new PlanMonthlyTotal("INTEREST", 13.33, 1)), PlanReports.overview("plans", client, null, null, TODAY).totals());

        PlansOverview later = PlanReports.overview("plans", client, null, null, TODAY.plusMonths(3));
        assertEquals("DUE", status(later, "Yearly Bond ETF"));
        assertEquals("DORMANT", status(later, "Monthly World ETF"));
        assertEquals("DORMANT", later.plans().get(later.plans().size() - 1).status(), "dormant plans last");
        assertEquals(List.of("PURCHASE_OR_DELIVERY", "INTEREST"), later.totals().stream().map(PlanMonthlyTotal::type).toList());
    }

    private static String status(PlansOverview overview, String plan) {
        return overview.plans().stream().filter(i -> i.plan().name().equals(plan)).findFirst().orElseThrow().status();
    }

    @ParameterizedTest
    @CsvSource({"1, 10000", "3, 3333", "12, 833", "101, 43482", "102, 21741", "104, 10871"})
    void amountPerMonth(int interval, long expected) {
        assertEquals(expected, PlanReports.monthlyAmount(10_000, interval));
    }

    @ParameterizedTest
    @CsvSource({
        "1, 2026-01-14, UPCOMING", "1, 2026-01-15, DUE", "1, 2026-02-15, DUE", "1, 2026-02-16, DORMANT",
        "102, 2026-01-29, DUE", "102, 2026-01-30, DORMANT"
    })
    void dormantAfterOneMissedInterval(int interval, LocalDate today, String expected) {
        InvestmentPlan plan = new InvestmentPlan("p");
        plan.setInterval(interval);
        assertEquals(expected, PlanReports.status(plan, LocalDate.of(2026, 1, 15), today));
    }

    @Test
    void depotAndAccountFiltersPickTheirPlans() {
        String depot = client.getPortfolios().get(0).getUUID();
        assertEquals(5, PlanReports.overview("plans", client, depot, null, TODAY).plans().size());
        String salary = client.getAccounts().stream().filter(a -> a.getName().startsWith("Salary")).findFirst().orElseThrow().getUUID();
        assertEquals(Set.of("Monthly salary deposit", "Monthly rent removal"),
            PlanReports.overview("plans", client, salary, null, TODAY).plans().stream().map(i -> i.plan().name()).collect(Collectors.toSet()));
    }

    @Test
    void severalOwnersAndGroupsPickThePlansOfAnyOfThem() {
        Client groups = Presets.find("client-filters").orElseThrow().build(Presets.DEFAULT_SEED, TODAY, 1);
        Portfolio own = groups.getPortfolios().get(0);
        Portfolio joint = groups.getPortfolios().get(1);
        Account ownCash = groups.getAccounts().get(0);
        Account jointCash = groups.getAccounts().get(1);
        purchase(groups, "own", own, ownCash);
        purchase(groups, "joint", joint, jointCash);
        purchase(groups, "own depot, joint cash", own, jointCash);

        assertEquals(Set.of("own", "own depot, joint cash"), names(groups, own.getUUID()));
        assertEquals(Set.of("own", "joint", "own depot, joint cash"), names(groups, ownCash.getUUID() + "," + jointCash.getUUID()));
        String half = ClientFilters.list(groups).get(1).uuid();
        assertEquals(Set.of("joint", "own depot, joint cash"), names(groups, half));
        assertEquals(Set.of("own", "joint", "own depot, joint cash"), names(groups, half + "," + ownCash.getUUID()));
        assertEquals(200.0, PlanReports.overview("f", groups, half, null, TODAY).totals().get(0).monthlyAmount(),
            "a group's share does not cut the plans");
    }

    private static void purchase(Client client, String name, Portfolio portfolio, Account account) {
        InvestmentPlan plan = new InvestmentPlan(name);
        plan.setType(InvestmentPlan.Type.PURCHASE_OR_DELIVERY);
        plan.setSecurity(client.getSecurities().get(0));
        plan.setPortfolio(portfolio);
        plan.setAccount(account);
        plan.setStart(TODAY.plusDays(1));
        plan.setInterval(1);
        plan.setAmount(10_000);
        client.addPlan(plan);
    }

    private static Set<String> names(Client client, String filter) {
        return PlanReports.overview("f", client, filter, null, TODAY).plans().stream().map(i -> i.plan().name()).collect(Collectors.toSet());
    }

    @Test
    void categoryFilterPicksPlansThatBuyFromIt() {
        Taxonomy taxonomy = new Taxonomy("Groups");
        Classification root = new Classification("root", "Groups");
        taxonomy.setRootNode(root);
        Classification bonds = new Classification(root, "bonds", "Bonds");
        root.addChild(bonds);
        client.addTaxonomy(taxonomy);
        Security bond = client.getPlans().stream().filter(p -> p.getName().equals("Yearly Bond ETF")).findFirst().orElseThrow().getSecurity();
        bonds.addAssignment(new Classification.Assignment(bond));
        PlansOverview overview = PlanReports.overview("plans", client, taxonomy.getId() + ":bonds", null, TODAY);
        assertEquals(List.of("Yearly Bond ETF"), overview.plans().stream().map(i -> i.plan().name()).toList());
    }

    @Test
    void transactionsOfOnePlan() {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        for (InvestmentPlan plan : client.getPlans()) {
            TransactionsPage page = adapter.computeTransactions("plans", client, null, null, null, null, Set.of(), null,
                plan.getName(), null, null, null, 1000, 0);
            assertEquals(plan.getTransactions().stream().map(Transaction::getUUID).collect(Collectors.toSet()),
                page.transactions().stream().map(TransactionItem::uuid).collect(Collectors.toSet()), plan.getName());
            assertTrue(page.totalCount() > 0);
        }
        CoreValidationException e = assertThrows(CoreValidationException.class, () -> adapter.computeTransactions(
            "plans", client, null, null, null, null, Set.of(), null, "nope", null, null, null, 10, 0));
        assertEquals(ErrorCode.PLAN_NOT_FOUND, e.code());
    }
}
