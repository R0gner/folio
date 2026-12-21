package dev.folio.core;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.function.Predicate;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeed.HistoricalUpdatePolicy;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.QuoteFeedException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Downloads the quotes of one security and stores them like PP desktop's price update. That logic lives in PP's
 * UI bundle (UpdatePricesJob, Task.HistoricalTask, Task.LatestTask), which Folio does not ship, so it is mirrored
 * here for every way to refresh quotes. PP always loads both: PP core values with the latest quote when it is as
 * recent as the last close, so a stored intraday price would otherwise hide the close of its day.
 */
public final class QuoteDownload {

    private static final Logger log = LoggerFactory.getLogger(QuoteDownload.class);

    /** One feed that did not (completely) answer; {@code message} carries no credentials. */
    public record Failure(String feedId, String message) {}

    /**
     * @param asked              at least one feed was asked
     * @param missingCredentials at least one feed was not asked because it lacks credentials
     * @param changed            the security changed; when false it is untouched
     * @param seriesReplaced     stored closing prices were changed or dropped because the feed replaced the series
     */
    public record Result(boolean asked, boolean missingCredentials, boolean changed, boolean seriesReplaced,
                         List<Failure> failures) {}

    private final Security security;
    private boolean changed;
    private boolean seriesReplaced;
    private final List<Failure> failures = new ArrayList<>();

    private QuoteDownload(Security security) {
        this.security = security;
    }

    /** {@code feedReady} is false for a feed id whose credentials are missing; such a feed is not asked. */
    public static Result run(Security security, Predicate<String> feedReady) {
        QuoteDownload download = new QuoteDownload(security);
        // PP: the feed of the closing prices also serves the latest quote unless another one is set
        String latestFeedId = security.getLatestFeed() != null ? security.getLatestFeed() : security.getFeed();
        QuoteFeed closes = feed(security.getFeed());
        QuoteFeed latest = feed(latestFeedId);
        boolean askCloses = closes != null && feedReady.test(closes.getId());
        boolean askLatest = latest != null && feedReady.test(latest.getId());
        if (askCloses) download.guarded(closes, () -> download.storeCloses(closes));
        if (askLatest) download.guarded(latest, () -> download.storeLatest(latest));
        return new Result(askCloses || askLatest, (closes != null && !askCloses) || (latest != null && !askLatest),
            download.changed, download.seriesReplaced, download.failures.stream().distinct().toList());
    }

    /**
     * Stores in {@code live} what {@link #run} loaded into {@code copy}, a copy of the same security made before the
     * download; false when that changes nothing or the security got another feed in the meantime.
     */
    public static boolean adopt(Security copy, Security live) {
        if (!source(copy).equals(source(live))) return false;
        boolean first = live.getPrices().isEmpty();
        boolean changed = live.addAllPrices(copy.getPrices());
        LatestSecurityPrice latest = copy.getLatest();
        if (latest != null && (live.getLatest() == null || !latest.getDate().isBefore(live.getLatest().getDate()))
            && live.setLatest(latest)) changed = true;
        // Only a series that is the feed's own from start to end counts as loaded; else the next refresh replaces it.
        Optional<String> identity = copy.getPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.HISTORICAL_DATA_IDENTITY);
        if (first && identity.isPresent() && live.setPropertyValue(SecurityProperty.Type.FEED,
                QuoteFeed.HISTORICAL_DATA_IDENTITY, identity.get())) changed = true;
        return changed;
    }

    /** Everything the quotes of a security depend on. */
    private static List<String> source(Security s) {
        return Arrays.asList(s.getFeed(), s.getFeedURL(), s.getLatestFeed(), s.getLatestFeedURL(), s.getTickerSymbol(),
            s.getCurrencyCode());
    }

    private static QuoteFeed feed(String id) {
        return id == null || QuoteFeed.MANUAL.equals(id) ? null : Factory.getQuoteFeedProvider(id);
    }

    /** Task.HistoricalTask */
    private void storeCloses(QuoteFeed feed) throws QuoteFeedException {
        QuoteFeedData data = feed.getHistoricalQuotes(security, false);
        data.getErrors().stream().findFirst().ifPresent(e -> fail(feed, e));

        HistoricalUpdatePolicy policy = feed.getHistoricalUpdatePolicy(security);
        Optional<String> source = feed.getHistoricalDataIdentity(security);
        if (policy == HistoricalUpdatePolicy.REPLACE) {
            replaceCloses(data, null);
        } else if (policy == HistoricalUpdatePolicy.REPLACE_IF_SOURCE_CHANGED && source.isPresent()
                && !source.equals(security.getPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.HISTORICAL_DATA_IDENTITY))) {
            replaceCloses(data, source.get());
        } else if (security.addAllPrices(data.getPrices())) {
            changed = true;
        }
    }

    /**
     * Unlike PP, a series replaced by the same prices is no change (nothing to save), and an answer PP would store
     * nothing of (future prices only) counts as empty instead of leaving the security without prices.
     */
    private void replaceCloses(QuoteFeedData data, String source) {
        // Built aside, so an answer PP core chokes on cannot cost the stored series.
        Security aside = new Security();
        aside.addAllPrices(data.getPrices());
        List<SecurityPrice> series = List.copyOf(aside.getPrices());
        if (!data.getErrors().isEmpty() || series.isEmpty()) return;

        List<SecurityPrice> before = List.copyOf(security.getPrices());
        if (!series.equals(before)) {
            security.removeAllPrices();
            security.addAllPrices(series);
            changed = true;
            seriesReplaced = !new HashSet<>(series).containsAll(before);
        }
        if (security.setPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.HISTORICAL_DATA_IDENTITY, source)) {
            changed = true;
        }
    }

    /** Task.LatestTask */
    private void storeLatest(QuoteFeed feed) throws QuoteFeedException {
        Security asked = security;
        Optional<String> ticker = security.getPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.TICKER_SYMBOL_LATEST);
        if (ticker.isPresent()) {
            asked = security.deepCopy();
            asked.setTickerSymbol(ticker.get());
        }
        Optional<LatestSecurityPrice> answer = feed.getLatestQuote(asked);
        if (answer.isEmpty() || losesNewerQuote(answer.get())) return;
        if (security.setLatest(answer.get())) changed = true;
    }

    /** Unlike PP, a feed that lags behind never takes away a stored quote that is newer than the last close. */
    private boolean losesNewerQuote(LatestSecurityPrice answer) {
        LatestSecurityPrice stored = security.getLatest();
        if (stored == null || !answer.getDate().isBefore(stored.getDate())) return false;
        List<SecurityPrice> closes = security.getPrices();
        return closes.isEmpty() || closes.get(closes.size() - 1).getDate().isBefore(stored.getDate());
    }

    private interface FeedCall {
        void run() throws QuoteFeedException;
    }

    /** A feed that fails leaves what is stored alone and does not keep the other feed from being asked. */
    private void guarded(QuoteFeed feed, FeedCall call) {
        try {
            call.run();
        } catch (QuoteFeedException e) {
            fail(feed, e);
        } catch (RuntimeException e) {
            // A crash inside PP core (not a provider answer): keep the stack trace.
            log.warn("Quote fetch crashed for '{}' (feed {})", security.getName(), feed.getId(), e);
            ErrorReporter.report("Quote fetch (feed " + feed.getId() + ")", e);
            failures.add(new Failure(feed.getId(), message(e)));
        }
    }

    private void fail(QuoteFeed feed, Exception e) {
        log.warn("Quote fetch failed for '{}' (feed {}): {}", security.getName(), feed.getId(), message(e));
        failures.add(new Failure(feed.getId(), message(e)));
    }

    private static String message(Exception e) {
        return e.getMessage() != null ? QuoteSourceCatalog.redact(e.getMessage()) : e.getClass().getSimpleName();
    }
}
