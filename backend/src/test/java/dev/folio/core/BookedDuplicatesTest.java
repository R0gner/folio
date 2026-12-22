package dev.folio.core;

import dev.folio.core.model.ImportModels.ImportDuplicateOf;
import name.abuchen.portfolio.datatransfer.ImportAction.Status.Code;
import name.abuchen.portfolio.datatransfer.actions.DetectDuplicatesAction;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.AccountTransferEntry;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.money.Values;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

/** Wherever PP's action finds a duplicate, Folio names the booking it found. */
class BookedDuplicatesTest {
    private static final LocalDate DAY = LocalDate.of(2025, 3, 3);

    private final Client client = new Client();
    private final Security fund = new Security("Fund", "EUR");
    private final Account cash = account("Cash");
    private final Account savings = account("Savings");
    private final Portfolio first = portfolio("First depot");
    private final Portfolio second = portfolio("Second depot");
    private final DetectDuplicatesAction pp = new DetectDuplicatesAction(client);
    private final BookedDuplicates booked = new BookedDuplicates(client, pp);

    @BeforeEach
    void addSecurity() {
        client.addSecurity(fund);
    }

    @Test
    void purchaseInAnotherDepotOnTheSameCashAccount() {
        purchase(first, DAY).insert();
        BuySellEntry again = purchase(second, DAY);
        assertEquals(Code.WARNING, pp.process(again, cash, second).getCode());
        booked.process(again, cash, second);
        assertEquals(at(first.getUUID(), "First depot", DAY), booked.found());
    }

    @Test
    void purchaseTheSavingsPlanBookedAsDeliverySomeDaysBefore() {
        PortfolioTransaction delivery = delivery(DAY.minusDays(3));
        first.addTransaction(delivery);
        InvestmentPlan plan = new InvestmentPlan("Monthly");
        plan.setSecurity(fund);
        plan.getTransactions().add(delivery);
        client.addPlan(plan);
        BuySellEntry bought = purchase(second, DAY);
        assertEquals(Code.WARNING, pp.process(bought, cash, second).getCode());
        booked.process(bought, cash, second);
        assertEquals(at(first.getUUID(), "First depot", DAY.minusDays(3)), booked.found());
    }

    @Test
    void depositDeliveryAndTransfers() {
        cash.addTransaction(deposit(cash, DAY));
        booked.process(deposit(cash, DAY), cash);
        assertEquals(at(cash.getUUID(), "Cash", DAY), booked.found());

        second.addTransaction(delivery(DAY));
        booked.process(delivery(DAY), second);
        assertEquals(at(second.getUUID(), "Second depot", DAY), booked.found());

        cashTransfer().insert();
        assertEquals(Code.WARNING, pp.process(cashTransfer(), savings, cash).getCode());
        booked.process(cashTransfer(), savings, cash);
        assertEquals(at(savings.getUUID(), "Savings", DAY), booked.found());
    }

    @Test
    void nothingForABookingTheFileDoesNotHave() {
        purchase(first, DAY).insert();
        booked.process(purchase(second, DAY.plusDays(1)), cash, second);
        assertNull(booked.found());
    }

    private static ImportDuplicateOf at(String uuid, String name, LocalDate date) {
        return new ImportDuplicateOf(uuid, name, date);
    }

    private Account account(String name) {
        Account account = new Account(name);
        account.setCurrencyCode("EUR");
        client.addAccount(account);
        return account;
    }

    private Portfolio portfolio(String name) {
        Portfolio portfolio = new Portfolio(name);
        client.addPortfolio(portfolio);
        return portfolio;
    }

    private BuySellEntry purchase(Portfolio depot, LocalDate day) {
        BuySellEntry entry = new BuySellEntry(depot, cash);
        entry.setType(PortfolioTransaction.Type.BUY);
        entry.setDate(day.atStartOfDay());
        entry.setSecurity(fund);
        entry.setShares(Values.Share.factorize(10));
        entry.setCurrencyCode("EUR");
        entry.setAmount(Values.Amount.factorize(100));
        return entry;
    }

    private PortfolioTransaction delivery(LocalDate day) {
        return new PortfolioTransaction(day.atStartOfDay(), "EUR", Values.Amount.factorize(100), fund,
            Values.Share.factorize(10), PortfolioTransaction.Type.DELIVERY_INBOUND, 0, 0);
    }

    private AccountTransaction deposit(Account account, LocalDate day) {
        return new AccountTransaction(day.atStartOfDay(), account.getCurrencyCode(), Values.Amount.factorize(50), null,
            AccountTransaction.Type.DEPOSIT);
    }

    private AccountTransferEntry cashTransfer() {
        AccountTransferEntry entry = new AccountTransferEntry(savings, cash);
        entry.setDate(DAY.atStartOfDay());
        entry.setCurrencyCode("EUR");
        entry.setAmount(Values.Amount.factorize(70));
        return entry;
    }
}
