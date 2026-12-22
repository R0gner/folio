package dev.folio.core.live;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.money.Values;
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

        JsonNode result = JSON.readTree(answer).path("chart").path("result").path(0);
        JsonNode meta = result.path("meta");
        JsonNode hours = meta.path("currentTradingPeriod").path("regular");
        return new Quote(feed.getId(), price.get(), meta.path("currency").asText(null), instant(meta.path("regularMarketTime")),
            instant(hours.path("start")), instant(hours.path("end")), bars(result, price.get()));
    }

    /** The minutes of the day of {@code price}, in its unit; minutes without a trade are left out. */
    private static List<Quote.Bar> bars(JsonNode result, LatestSecurityPrice price) {
        JsonNode meta = result.path("meta");
        JsonNode times = result.path("timestamp");
        JsonNode closes = result.path("indicators").path("quote").path(0).path("close");
        double stated = meta.path("regularMarketPrice").asDouble();
        if (stated <= 0) return List.of();
        // PP converted the price between pounds and pence if the security needs it; the minutes follow.
        double factor = price.getValue() / (double) Values.Quote.factorize(stated);
        double unit = factor > 10 ? 100 : factor < 0.1 ? 0.01 : 1;
        ZoneId zone = zone(meta.path("exchangeTimezoneName").asText());
        List<Quote.Bar> bars = new ArrayList<>();
        for (int i = 0; i < Math.min(times.size(), closes.size()); i++) {
            Instant time = instant(times.get(i));
            double close = closes.get(i).asDouble();
            if (time == null || close <= 0 || !time.atZone(zone).toLocalDate().equals(price.getDate())) continue;
            bars.add(new Quote.Bar(time, Values.Quote.factorize(close * unit)));
        }
        return List.copyOf(bars);
    }

    private static ZoneId zone(String name) {
        try {
            return ZoneId.of(name);
        } catch (DateTimeException e) {
            return ZoneOffset.UTC;
        }
    }

    private static @Nullable Instant instant(JsonNode epochSeconds) {
        return epochSeconds.isIntegralNumber() ? Instant.ofEpochSecond(epochSeconds.asLong()) : null;
    }
}
