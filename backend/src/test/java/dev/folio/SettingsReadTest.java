package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;

import dev.folio.core.ops.ReportingPeriodOps;
import dev.folio.core.ops.WatchlistOps;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Watchlist;
import org.junit.jupiter.api.Test;

/** Reports run side by side on one client, so a read must not add PP's missing settings lists (HTTP 500 otherwise). */
class SettingsReadTest {

    @Test
    void readingPeriodsAndWatchlistsAddsNoSettings() {
        Client client = new Client();
        Watchlist watchlist = new Watchlist();
        watchlist.setName("Ideas");
        client.addWatchlist(watchlist);
        int before = client.getSettings().getConfigurationSets().size();

        assertEquals(3, ReportingPeriodOps.report("test", client).periods().size());
        WatchlistOps.report("test", client);

        assertEquals(before, client.getSettings().getConfigurationSets().size());
    }
}
