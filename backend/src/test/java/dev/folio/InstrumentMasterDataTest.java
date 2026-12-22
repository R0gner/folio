package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.ClientViews;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.InstrumentDetail;
import dev.folio.core.model.CoreModels.SecurityInfo;
import dev.folio.core.ops.WatchlistOps;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.CostMethod;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.TaxesAndFees;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.Watchlist;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import org.junit.jupiter.api.Test;

/** Verifies security detail master data and retired flag against direct PP core Security fields. */
class InstrumentMasterDataTest {

    /** A watched security: its only stored price is older than the file's first booking, its latest quote newer. */
    @Test
    void maxShowsEveryPriceOfASecurityWithoutBookingsAndEndsAtTheLatestQuote() {
        Client client = new Client();
        client.setBaseCurrency("EUR");
        Account cash = new Account("Cash");
        cash.setCurrencyCode("EUR");
        cash.addTransaction(new name.abuchen.portfolio.model.AccountTransaction(LocalDateTime.of(2020, 1, 2, 0, 0), "EUR",
            Values.Amount.factorize(100), null, name.abuchen.portfolio.model.AccountTransaction.Type.DEPOSIT));
        client.addAccount(cash);
        Security sec = new Security("Index", null);
        sec.addPrice(new SecurityPrice(LocalDate.of(2018, 1, 2), Values.Quote.factorize(24_824)));
        sec.setLatest(new name.abuchen.portfolio.model.LatestSecurityPrice(LocalDate.of(2021, 1, 8), Values.Quote.factorize(31_097.97)));
        client.addSecurity(sec);

        LocalDate end = LocalDate.of(2026, 1, 1);
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        InstrumentDetail max = adapter.computeInstrumentDetail("test", client, sec.getUUID(), "all", null, end, "EUR").orElseThrow();
        assertEquals(sec.getPricesIncludingLatest().stream().map(SecurityPrice::getDate).toList(),
            max.prices().stream().map(p -> p.date()).toList());
        InstrumentDetail year = adapter.computeInstrumentDetail(
            "test", client, sec.getUUID(), "all", LocalDate.of(2020, 6, 1), end, "EUR").orElseThrow();
        assertEquals(1, year.prices().size(), "a chosen period keeps its start");
    }

    @Test
    void securityDetailExposesAllMasterDataFieldsFromPpCore() {
        Client client = new Client();
        client.setBaseCurrency("EUR");

        Security sec = new Security("Global Equity ETF", "USD");
        sec.setIsin("IE00B4L5Y983");
        sec.setWkn("A0RPWH");
        sec.setTickerSymbol("IWDA.AS");
        sec.setTargetCurrencyCode("EUR");
        sec.setCalendar("xetra");
        sec.setFeed("YAHOO");
        sec.setLatestFeed("YAHOO-ADJUSTEDCLOSE");
        sec.setNote("Core world ETF\nAccumulating");
        sec.setRetired(true);
        sec.addPrice(new SecurityPrice(LocalDate.of(2024, 11, 15), Values.Quote.factorize(95.5)));
        client.addSecurity(sec);

        Watchlist wl = new Watchlist();
        wl.setName("Tracked");
        wl.addSecurity(sec);
        client.addWatchlist(wl);

        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        InstrumentDetail detail = adapter.computeInstrumentDetail(
            "test", client, sec.getUUID(), "all", LocalDate.of(2024, 1, 1), LocalDate.of(2024, 12, 31), "EUR"
        ).orElseThrow();

        SecurityInfo info = detail.security();
        assertEquals(sec.getFeed(), info.feed());
        assertEquals(Factory.getQuoteFeedProvider("YAHOO").getName(), info.feedName());
        assertEquals(sec.getLatestFeed(), info.latestFeed());
        assertEquals(Factory.getQuoteFeedProvider("YAHOO-ADJUSTEDCLOSE").getName(), info.latestFeedName());
        assertEquals(sec.getTargetCurrencyCode(), info.targetCurrency());
        assertEquals(sec.getCalendar(), info.calendar());
        assertEquals(sec.getNote(), info.note());
        assertEquals(LocalDate.of(2024, 11, 15), info.latestPriceDate());
        assertTrue(info.retired());

        // Watchlist entry also carries retired state
        WatchlistOps.WatchlistsReport watchlists = WatchlistOps.report("test", client);
        assertTrue(watchlists.watchlists().get(0).securities().get(0).retired());

        // Manual security with blank optional fields maps blanks to null
        Security manual = new Security("Manual Bond", "EUR");
        manual.setFeed(QuoteFeed.MANUAL);
        manual.setNote("   ");
        manual.setCalendar("");
        manual.setTargetCurrencyCode("");
        client.addSecurity(manual);

        SecurityInfo manualInfo = adapter.computeInstrumentDetail(
            "test", client, manual.getUUID(), "all", LocalDate.of(2024, 1, 1), LocalDate.of(2024, 12, 31), "EUR"
        ).orElseThrow().security();
        assertEquals(QuoteFeed.MANUAL, manualInfo.feed());
        assertEquals(Factory.getQuoteFeedProvider(QuoteFeed.MANUAL).getName(), manualInfo.feedName());
        assertNull(manualInfo.latestFeed());
        assertNull(manualInfo.latestFeedName());
        assertNull(manualInfo.targetCurrency());
        assertNull(manualInfo.calendar());
        assertNull(manualInfo.note());
        assertFalse(manualInfo.retired());
    }

    @Test
    void averagePurchasePriceInSecurityCurrencyMatchesPpForSameAndForeignCurrency() {
        Client client = new Client();
        client.setBaseCurrency("EUR");
        Account cash = new Account("Cash");
        cash.setCurrencyCode("EUR");
        Portfolio depot = new Portfolio("Depot");
        depot.setReferenceAccount(cash);
        client.addAccount(cash);
        client.addPortfolio(depot);

        Security eurSec = new Security("Euro ETF", "EUR");
        eurSec.addPrice(new SecurityPrice(LocalDate.of(2024, 6, 1), Values.Quote.factorize(120)));
        client.addSecurity(eurSec);

        BuySellEntry eurBuy = new BuySellEntry(depot, cash);
        eurBuy.setType(PortfolioTransaction.Type.BUY);
        eurBuy.setDate(LocalDateTime.of(2024, 1, 10, 0, 0));
        eurBuy.setSecurity(eurSec);
        eurBuy.setShares(10 * Values.Share.factor());
        eurBuy.setCurrencyCode("EUR");
        eurBuy.setAmount(1010_00L);
        eurBuy.getPortfolioTransaction().addUnit(new Transaction.Unit(Transaction.Unit.Type.FEE, Money.of("EUR", 10_00L)));
        eurBuy.insert();

        Security usdSec = new Security("US Stock", "USD");
        usdSec.addPrice(new SecurityPrice(LocalDate.of(2024, 6, 1), Values.Quote.factorize(220)));
        client.addSecurity(usdSec);

        // 10 shares bought at 200 USD each (2000 USD) = 1800 EUR (rate 0.90 EUR/USD)
        BuySellEntry usdBuy = new BuySellEntry(depot, cash);
        usdBuy.setType(PortfolioTransaction.Type.BUY);
        usdBuy.setDate(LocalDateTime.of(2024, 2, 1, 0, 0));
        usdBuy.setSecurity(usdSec);
        usdBuy.setShares(10 * Values.Share.factor());
        usdBuy.setCurrencyCode("EUR");
        usdBuy.setAmount(1800_00L);
        usdBuy.getPortfolioTransaction().addUnit(new Transaction.Unit(
            Transaction.Unit.Type.GROSS_VALUE, Money.of("EUR", 1800_00L), Money.of("USD", 2000_00L), new BigDecimal("0.90")));
        usdBuy.insert();

        Security index = new Security("Index", null);
        client.addSecurity(index);

        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        InstrumentDetail eurDetail = adapter.computeInstrumentDetail(
            "t", client, eurSec.getUUID(), "all", LocalDate.of(2024, 1, 1), LocalDate.of(2024, 12, 31), "EUR"
        ).orElseThrow();
        assertEquals(eurDetail.position().averagePurchasePrice(), eurDetail.position().averagePurchasePriceInSecurityCurrency(), 1e-6);
        assertEquals(101.0, eurDetail.position().averagePurchasePriceInSecurityCurrency(), 1e-6);

        InstrumentDetail usdDetail = adapter.computeInstrumentDetail(
            "t", client, usdSec.getUUID(), "all", LocalDate.of(2024, 1, 1), LocalDate.of(2024, 12, 31), "EUR"
        ).orElseThrow();
        var ppUsd = LazySecurityPerformanceSnapshot.create(
            client, ClientViews.createConverter(client, "USD"), ClientViews.allTime(client, LocalDate.now())
        ).getRecord(usdSec).orElseThrow();
        double expectedUsdAvg = PpNumberUtil.quote(ppUsd.getCostPerSharesHeld(CostMethod.FIFO, TaxesAndFees.INCLUDED));
        assertEquals(expectedUsdAvg, usdDetail.position().averagePurchasePriceInSecurityCurrency(), 1e-6);
        assertEquals(200.0, usdDetail.position().averagePurchasePriceInSecurityCurrency(), 1e-4);
        assertEquals(180.0, usdDetail.position().averagePurchasePrice(), 1e-4);

        InstrumentDetail indexDetail = adapter.computeInstrumentDetail(
            "t", client, index.getUUID(), "all", LocalDate.of(2024, 1, 1), LocalDate.of(2024, 12, 31), "EUR"
        ).orElseThrow();
        assertNull(indexDetail.position().averagePurchasePriceInSecurityCurrency());
    }
}
