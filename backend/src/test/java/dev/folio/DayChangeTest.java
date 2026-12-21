package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.OverviewKpis;
import java.time.LocalDate;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** The overview's day change belongs to the last day on which a held security has a price. */
class DayChangeTest {

    private static final LocalDate START = LocalDate.of(2024, 1, 2);
    private static final LocalDate WEDNESDAY = LocalDate.of(2024, 6, 12);
    private static final LocalDate THURSDAY = WEDNESDAY.plusDays(1);
    private static final LocalDate FRIDAY = WEDNESDAY.plusDays(2);
    private static final LocalDate SATURDAY = WEDNESDAY.plusDays(3);
    private static final LocalDate SUNDAY = WEDNESDAY.plusDays(4);

    private final PortfolioClientAdapter adapter = new PortfolioClientAdapter();
    private final Client client = new Client();
    private final Account account = new Account("Cash");
    private final Portfolio depot = new Portfolio("Depot");

    @BeforeEach
    void emptyDepotWithCash() {
        client.setBaseCurrency("EUR");
        account.setCurrencyCode("EUR");
        client.addAccount(account);
        depot.setReferenceAccount(account);
        client.addPortfolio(depot);
        deposit(START, 10_000);
    }

    @Test
    void saturdayAndSundayShowFriday() {
        Security stock = held("Stock", START, 100);
        price(stock, THURSDAY, 110);
        price(stock, FRIDAY, 121);
        for (LocalDate end : new LocalDate[] {FRIDAY, SATURDAY, SUNDAY}) {
            // 10 shares, 9,000 cash: 10,100 -> 10,210
            assertChange(FRIDAY, 110, 110 / 10_100.0, kpis(null, end));
        }
    }

    @Test
    void aWeekdayHolidayShowsTheTradingDayBefore() {
        Security stock = held("Stock", START, 100);
        price(stock, WEDNESDAY, 110);
        price(stock, FRIDAY, 121);
        assertChange(WEDNESDAY, 100, 100 / 10_000.0, kpis(null, THURSDAY));
    }

    @Test
    void theStoredLatestQuoteCountsLikeAClosingPrice() {
        LocalDate today = LocalDate.now();
        Security stock = held("Stock", START, 100);
        price(stock, today.minusDays(1), 110);
        assertChange(today.minusDays(1), 100, 100 / 10_000.0, kpis(null, null));

        stock.setLatest(new LatestSecurityPrice(today, Values.Quote.factorize(112)));
        assertChange(today, 20, 20 / 10_100.0, kpis(null, null));
    }

    @Test
    void aPriceDatedAfterTheEndIsLeftOut() {
        LocalDate today = LocalDate.now();
        Security stock = held("Stock", START, 100);
        price(stock, today, 110);
        price(stock, today.plusDays(1), 130);
        assertChange(today, 100, 100 / 10_000.0, kpis(null, null));
        assertChange(today, 100, 100 / 10_000.0, kpis(null, today.plusDays(1)));
    }

    @Test
    void aSecurityQuotedEveryDayMakesSundayCount() {
        Security stock = held("Stock", START, 100);
        price(stock, FRIDAY, 121);
        Security coin = held("Coin", START, 50);
        price(coin, SATURDAY, 60);
        price(coin, SUNDAY, 57);
        assertChange(SUNDAY, -30, -30 / 10_310.0, kpis(null, SUNDAY));
    }

    @Test
    void anOldFileShowsItsLastPriceEvenBeforeThePeriod() {
        Security stock = held("Stock", START, 100);
        price(stock, FRIDAY, 105);
        LocalDate end = FRIDAY.plusWeeks(7);
        assertChange(FRIDAY, 50, 50 / 10_000.0, kpis(null, end));
        assertChange(FRIDAY, 50, 50 / 10_000.0, kpis(end.minusDays(7), end));
    }

    @Test
    void aSecuritySoldBeforeDoesNotDecideTheDay() {
        Security stock = held("Stock", START, 100);
        price(stock, WEDNESDAY, 110);
        Security sold = held("Sold", START, 50);
        price(sold, WEDNESDAY, 50);
        price(sold, SATURDAY, 80);
        trade(PortfolioTransaction.Type.SELL, sold, THURSDAY, 500);
        assertChange(WEDNESDAY, 100, 100 / 10_000.0, kpis(null, SUNDAY));
    }

    @Test
    void aSecurityStillHeldOnItsPriceDayCountsAfterItWasSold() {
        Security stock = held("Stock", START, 100);
        price(stock, WEDNESDAY, 110);
        Security sold = held("Sold", START, 50);
        price(sold, FRIDAY, 60);
        trade(PortfolioTransaction.Type.SELL, sold, SUNDAY, 600);
        assertChange(FRIDAY, 100, 100 / 10_100.0, kpis(null, SUNDAY));
    }

    @Test
    void depositsOfTheDayAreNoGain() {
        Security stock = held("Stock", START, 100);
        price(stock, FRIDAY, 110);
        deposit(FRIDAY, 5_000);
        assertChange(FRIDAY, 100, 100 / 15_000.0, kpis(null, SUNDAY));
    }

    @Test
    void aTradingDayWithoutAChangeKeepsItsDate() {
        Security stock = held("Stock", START, 100);
        price(stock, FRIDAY, 100);
        assertChange(FRIDAY, 0, 0, kpis(null, SUNDAY));
    }

    @Test
    void nothingHeldOrNoPricesGiveNoDay() {
        assertNoChange(kpis(null, SUNDAY));

        Security sold = held("Sold", START, 100);
        price(sold, WEDNESDAY, 110);
        trade(PortfolioTransaction.Type.SELL, sold, THURSDAY, 1_100);
        assertNoChange(kpis(null, SUNDAY));

        client.removeSecurity(sold);
        Security unpriced = new Security("Unpriced", "EUR");
        client.addSecurity(unpriced);
        trade(PortfolioTransaction.Type.BUY, unpriced, THURSDAY, 1_000);
        assertNoChange(kpis(null, SUNDAY));
    }

    private OverviewKpis kpis(LocalDate from, LocalDate to) {
        return adapter.computePeriodReports("day", client, "all", from, to, "EUR").overview().kpis();
    }

    private static void assertChange(LocalDate day, double amount, double pct, OverviewKpis kpis) {
        assertEquals(day, kpis.dayChangeDate());
        assertEquals(amount, kpis.dayChange(), 0.001);
        assertEquals(pct, kpis.dayChangePct(), 1e-7);
    }

    private static void assertNoChange(OverviewKpis kpis) {
        assertNull(kpis.dayChangeDate());
        assertNull(kpis.dayChangePct());
        assertEquals(0.0, kpis.dayChange());
    }

    /** Ten shares bought at {@code price} on {@code day}, which is also the first quote. */
    private Security held(String name, LocalDate day, double price) {
        Security security = new Security(name, "EUR");
        client.addSecurity(security);
        price(security, day, price);
        trade(PortfolioTransaction.Type.BUY, security, day, 10 * price);
        return security;
    }

    private static void price(Security security, LocalDate day, double value) {
        security.addPrice(new SecurityPrice(day, Values.Quote.factorize(value)));
    }

    private void deposit(LocalDate day, double value) {
        account.addTransaction(new AccountTransaction(day.atStartOfDay(), "EUR", Values.Amount.factorize(value), null,
            AccountTransaction.Type.DEPOSIT));
    }

    private void trade(PortfolioTransaction.Type type, Security security, LocalDate day, double total) {
        BuySellEntry entry = new BuySellEntry(depot, account);
        entry.setType(type);
        entry.setDate(day.atStartOfDay());
        entry.setSecurity(security);
        entry.setShares(Values.Share.factorize(10));
        entry.setMonetaryAmount(Money.of("EUR", Values.Amount.factorize(total)));
        entry.insert();
    }
}
