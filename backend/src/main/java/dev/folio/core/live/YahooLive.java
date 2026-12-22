package dev.folio.core.live;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.MathContext;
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
            previousClose(result, price.get()), instant(hours.path("start")), instant(hours.path("end")), bars(result, price.get()));
    }

    /** The minutes of the day of {@code price}, in its unit; minutes without a trade are left out. */
    private static List<Quote.Bar> bars(JsonNode result, LatestSecurityPrice price) {
        JsonNode meta = result.path("meta");
        // One price a day, which is no course.
        if ("MUTUALFUND".equals(meta.path("instrumentType").asText())) return List.of();
        JsonNode times = result.path("timestamp");
        JsonNode closes = result.path("indicators").path("quote").path(0).path("close");
        double unit = unit(meta, price);
        ZoneId zone = zone(meta.path("exchangeTimezoneName").asText());
        List<Quote.Bar> bars = new ArrayList<>();
        for (int i = 0; i < Math.min(times.size(), closes.size()); i++) {
            Instant time = instant(times.get(i));
            double close = closes.get(i).asDouble();
            if (time == null || close <= 0 || !time.atZone(zone).toLocalDate().equals(price.getDate())) continue;
            bars.add(new Quote.Bar(time, Values.Quote.factorize(rounded(close) * unit)));
        }
        return List.copyOf(bars);
    }

    /** Yahoo's daily prices often lack the last day until late the next morning; this one is there from the start. */
    private static @Nullable Long previousClose(JsonNode result, LatestSecurityPrice price) {
        // From the opening to the first trade the price is still the last day's, but this close already the one before today.
        if (result.path("timestamp").isEmpty()) return null;
        JsonNode meta = result.path("meta");
        // A fund with one price a day only has the second one: the close before the day the answer covers.
        double close = meta.path("previousClose").asDouble(meta.path("chartPreviousClose").asDouble());
        return close > 0 ? Values.Quote.factorize(close * unit(meta, price)) : null;
    }

    /** The minutes come as 32-bit numbers written out in full: 42898.26953125 for 42898.27. */
    private static double rounded(double close) {
        return new BigDecimal(close).round(new MathContext(7)).doubleValue();
    }

    /** PP converted the price between pounds and pence if the security needs it; the other figures follow. */
    private static double unit(JsonNode meta, LatestSecurityPrice price) {
        double stated = meta.path("regularMarketPrice").asDouble();
        if (stated <= 0) return 1;
        double factor = price.getValue() / (double) Values.Quote.factorize(stated);
        return factor > 10 ? 100 : factor < 0.1 ? 0.01 : 1;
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
