package dev.folio.core.live;

import dev.folio.core.QuoteRequests;
import dev.folio.core.search.QuoteProbe;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Future;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.online.impl.YahooFinanceQuoteFeed;

/**
 * Whether Yahoo's quote for the ticker of a security belongs to that security. The ticker was entered for another
 * source: Yahoo may not know it, or know it as another security.
 */
public final class YahooCheck {

    public static final String NO_QUOTE = GapReason.NO_QUOTE.id();
    public static final String OTHER_CURRENCY = "other-currency";
    public static final String PRICE_DIFFERS = "price-differs";

    /** Further apart than any security moves in {@link #RECENT_DAYS}, splits aside. */
    private static final double LARGEST_FACTOR = 2;
    private static final int RECENT_DAYS = 30;

    private YahooCheck() {}

    /** Asks Yahoo once per security; by uuid the reasons why some must not be switched. {@code copies} are by uuid too: PP gives a copy a new one. */
    public static Map<String, String> refusals(LiveQuoteSource source, Map<String, Security> copies) {
        QuoteRequests requests = new QuoteRequests();
        Map<String, Future<Quote>> answers = new HashMap<>();
        copies.forEach((uuid, security) -> {
            security.setLatestFeed(YahooFinanceQuoteFeed.ID);
            FeedRequest<Quote> request = source.quoteOf(security).request();
            if (request != null) answers.put(uuid, requests.add(request.source(), request.call()));
        });
        requests.send();

        Map<String, String> refusals = new HashMap<>();
        copies.forEach((uuid, security) -> {
            Future<Quote> answer = answers.get(uuid);
            String reason = answer == null ? NO_QUOTE : switch (answer.state()) {
                case SUCCESS -> refusal(security, answer.resultNow());
                case FAILED -> LiveQuoteSource.reason(answer.exceptionNow()).id();
                default -> GapReason.RATE_LIMITED.id();
            };
            if (reason != null) refusals.put(uuid, reason);
        });
        return refusals;
    }

    private static String refusal(Security security, Quote quote) {
        if (quote == null) return NO_QUOTE;
        if (!QuoteProbe.fits(security.getCurrencyCode(), quote.currency())) return OTHER_CURRENCY;
        List<SecurityPrice> closes = security.getPrices();
        if (closes.isEmpty()) return null;
        SecurityPrice last = closes.get(closes.size() - 1);
        if (last.getValue() <= 0 || ChronoUnit.DAYS.between(last.getDate(), quote.price().getDate()) > RECENT_DAYS) return null;
        double factor = quote.price().getValue() / (double) last.getValue();
        return factor > LARGEST_FACTOR || factor < 1 / LARGEST_FACTOR ? PRICE_DIFFERS : null;
    }
}
