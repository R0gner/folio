package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.service.FolioConfig;
import java.io.IOException;
import name.abuchen.portfolio.PortfolioLog;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.impl.PortfolioPerformanceFeed;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.Test;
import org.osgi.framework.FrameworkUtil;

/** The PP quote service ("PP" feed) works outside OSGi: it needs its bundle version for the User-Agent. */
class PpQuoteServiceTest {

    @Test
    void ppFeedSeesPpCoreBundleVersion() {
        assertNotNull(FrameworkUtil.getBundle(PortfolioPerformanceFeed.class));
        assertEquals(FolioConfig.PP_CORE_VERSION,
            FrameworkUtil.getBundle(PortfolioPerformanceFeed.class).getVersion().toString());
        // PP's feeds log a failed latest quote this way; without a bundle the call throws instead of logging
        assertDoesNotThrow(() -> PortfolioLog.abbreviated(java.util.List.of(new IOException("no latest quote"))));
    }

    /** Real fetch of a PP sample symbol (no login needed); skipped without network. */
    @Test
    void ppFeedFetchesHistoricalPricesForASampleSymbol() throws Exception {
        Security security = new Security("Amazon", "USD");
        security.setTickerSymbol("AMZN");
        security.setFeed(PortfolioPerformanceFeed.ID);
        QuoteFeedData data = Factory.getQuoteFeed(PortfolioPerformanceFeed.class).getHistoricalQuotes(security, false);
        Assumptions.assumeFalse(data.getErrors().stream().anyMatch(e -> e instanceof IOException
            && !(e instanceof name.abuchen.portfolio.util.WebAccess.WebAccessException)), "no network: " + data.getErrors());
        assertEquals(java.util.List.of(), data.getErrors());
        assertFalse(data.getPrices().isEmpty(), "PP sample symbol returned no prices");
    }
}
