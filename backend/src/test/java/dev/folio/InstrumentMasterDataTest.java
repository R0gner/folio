package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.InstrumentDetail;
import dev.folio.core.model.CoreModels.SecurityInfo;
import dev.folio.core.ops.WatchlistOps;
import java.time.LocalDate;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Watchlist;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import org.junit.jupiter.api.Test;

/** Verifies security detail master data and retired flag against direct PP core Security fields. */
class InstrumentMasterDataTest {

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
}
