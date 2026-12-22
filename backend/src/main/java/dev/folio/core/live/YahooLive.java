package dev.folio.core.live;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.time.Instant;
import java.util.Optional;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.online.impl.YahooFinanceQuoteFeed;

/**
 * Yahoo's answer to PP's request for the latest quote also holds the time of the quote and the trading hours, which PP
 * drops. Asking through the feed's own request method also shows its HTTP errors, which PP only logs.
 */
final class YahooLive {

    private static final ObjectMapper JSON = new ObjectMapper();

    private YahooLive() {}

    /** Null when the answer holds no price. */
    static @Nullable Quote fetch(YahooFinanceQuoteFeed feed, Security security) throws IOException {
        String answer = feed.rpcLatestQuote(security);
        // PP reads the price itself, pence and pounds included.
        Optional<LatestSecurityPrice> price = new YahooFinanceQuoteFeed() {
            @Override
            public String rpcLatestQuote(Security ignored) {
                return answer;
            }
        }.getLatestQuote(security);
        if (price.isEmpty()) return null;

        JsonNode meta = JSON.readTree(answer).path("chart").path("result").path(0).path("meta");
        JsonNode hours = meta.path("currentTradingPeriod").path("regular");
        return new Quote(feed.getId(), price.get(), meta.path("currency").asText(null), instant(meta.path("regularMarketTime")),
            instant(hours.path("start")), instant(hours.path("end")));
    }

    private static @Nullable Instant instant(JsonNode epochSeconds) {
        return epochSeconds.isIntegralNumber() ? Instant.ofEpochSecond(epochSeconds.asLong()) : null;
    }
}
