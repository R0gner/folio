package dev.folio.core;

import java.text.MessageFormat;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.Future;
import java.util.function.BiFunction;
import java.util.function.BiPredicate;
import java.util.function.Predicate;
import name.abuchen.portfolio.Messages;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeed.HistoricalUpdatePolicy;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.QuoteFeedException;
import name.abuchen.portfolio.online.RateLimitExceededException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Downloads quotes and stores them like PP desktop's price update. That logic lives in PP's UI bundle
 * (UpdatePricesJob, Task.HistoricalTask, Task.LatestTask), which Folio does not ship, so it is mirrored here for
 * every way to refresh quotes. PP always loads both: PP core values with the latest quote when it is as recent as
 * the last close, so a stored intraday price would otherwise hide the close of its day.
 *
 * <p>The feeds are asked on several threads ({@link QuoteRequests}). PP's model is not thread-safe, so they only see
 * copies of the securities; the calling thread stores the answers once all of them are there. So a download has three
 * steps: {@link #plan} and {@link #store} need the file's lock, {@link Batch#send} in between does not.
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
     * @param difference         the feed's closes clearly differ from stored ones that stayed
     */
    public record Result(boolean asked, boolean missingCredentials, boolean changed, boolean seriesReplaced,
                         Optional<HistoryDifference> difference, List<Failure> failures) {}

    /** One feed and its answer. */
    private record Request<T>(QuoteFeed feed, Future<T> answer) {}

    private final List<Object> source;
    private final boolean reload;
    private final Request<QuoteFeedData> closes;
    private final Request<Optional<LatestSecurityPrice>> latest;
    private boolean missingCredentials;

    /** The downloads of several securities, in their order. */
    public record Batch(QuoteRequests requests, List<QuoteDownload> downloads) implements Download {
        @Override
        public void send() {
            requests.send();
        }
    }

    /**
     * Copies what the feeds need to know, so {@link Batch#send} runs without the file's lock. {@code feedReady} is
     * false for a feed id whose credentials are missing; such a feed is not asked.
     */
    public static Batch plan(List<Security> securities, BiPredicate<Security, String> feedReady) {
        QuoteRequests requests = new QuoteRequests();
        return new Batch(requests, securities.stream()
            .map(s -> new QuoteDownload(s, feedId -> feedReady.test(s, feedId), requests, false)).toList());
    }

    /** Asks for the whole history of one security, to store it in place of the closes it has. */
    public static Batch planReload(Security security) {
        QuoteRequests requests = new QuoteRequests();
        return new Batch(requests, List.of(new QuoteDownload(security, feedId -> true, requests, true)));
    }

    private QuoteDownload(Security security, Predicate<String> feedReady, QuoteRequests requests, boolean reload) {
        source = source(security);
        this.reload = reload;
        Security history = security;
        if (reload) {
            // Feeds ask for the days after the last close.
            history = security.deepCopy();
            history.removeAllPrices();
        }
        closes = request(history, security.getFeed(), feedReady, (feed, asked) -> requests.add(
            feed.getGroupingCriterion(asked), () -> feed.getHistoricalQuotes(asked, false)));
        latest = request(security, latestFeed(security), feedReady, (feed, copy) -> {
            Security asked = copyForLatest(copy);
            return requests.add(feed.getLatestGroupingCriterion(asked), () -> feed.getLatestQuote(asked));
        });
    }

    /** PP: the feed of the closing prices also serves the latest quote unless another one is set. */
    public static String latestFeed(Security security) {
        return security.getLatestFeed() != null ? security.getLatestFeed() : security.getFeed();
    }

    /** A copy to ask {@link #latestFeed} with: it may know the security under another ticker. */
    public static Security copyForLatest(Security security) {
        Security copy = security.deepCopy();
        copy.setTickerSymbol(latestTicker(security));
        return copy;
    }

    public static String latestTicker(Security security) {
        return security.getPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.TICKER_SYMBOL_LATEST)
            .orElse(security.getTickerSymbol());
    }

    /** Null when there is no feed to ask. Every request gets a copy of its own. */
    private <T> Request<T> request(Security security, String feedId, Predicate<String> feedReady,
                                   BiFunction<QuoteFeed, Security, Future<T>> send) {
        QuoteFeed feed = feedId == null || QuoteFeed.MANUAL.equals(feedId) ? null : Factory.getQuoteFeedProvider(feedId);
        if (feed == null) return null;
        if (!feedReady.test(feed.getId())) {
            missingCredentials = true;
            return null;
        }
        return new Request<>(feed, send.apply(feed, security.deepCopy()));
    }

    /**
     * Stores the answers in {@code live}, the security as it is after the download. Empty, and nothing stored, when
     * its quote settings or prices changed since {@link #plan}: the feeds were asked for something else, e.g. only
     * for the days after a close that is gone.
     */
    public Optional<Result> store(Security live) {
        return source.equals(source(live)) ? Optional.of(new Storing(live).run()) : Optional.empty();
    }

    /** What the feed returned or threw; a request its source got no more fails with the limit, in PP's own words. */
    private static <T> T answer(Request<T> request) throws QuoteFeedException {
        if (request.answer().isCancelled()) {
            throw new RateLimitExceededException(Duration.ZERO,
                MessageFormat.format(Messages.MsgRateLimitExceeded, request.feed().getName()));
        }
        if (request.answer().state() == Future.State.SUCCESS) return request.answer().resultNow();
        Throwable failure = request.answer().exceptionNow();
        if (failure instanceof QuoteFeedException e) throw e;
        if (failure instanceof Error e) throw e;
        throw (RuntimeException) failure;
    }

    /** Everything the answers of the feeds depend on. */
    private static List<Object> source(Security s) {
        return Arrays.asList(s.getFeed(), s.getFeedURL(), s.getLatestFeed(), s.getLatestFeedURL(), s.getTickerSymbol(),
            s.getCurrencyCode(), FeedSettings.read(s), s.getPrices().size(), s.getPrices().hashCode());
    }

    private interface Step {
        void run() throws QuoteFeedException;
    }

    private final class Storing {

        private final Security security;
        private final List<Failure> failures = new ArrayList<>();
        private boolean changed;
        private boolean seriesReplaced;
        private Optional<HistoryDifference> difference = Optional.empty();

        Storing(Security security) {
            this.security = security;
        }

        Result run() {
            if (closes != null) guarded(closes.feed(), () -> storeCloses(closes.feed(), answer(closes)));
            if (latest != null) guarded(latest.feed(), () -> storeLatest(answer(latest)));
            return new Result(closes != null || latest != null, missingCredentials, changed, seriesReplaced,
                difference, failures.stream().distinct().toList());
        }

        /** Task.HistoricalTask */
        private void storeCloses(QuoteFeed feed, QuoteFeedData data) {
            data.getErrors().stream().findFirst().ifPresent(e -> fail(feed, e));

            HistoricalUpdatePolicy policy = feed.getHistoricalUpdatePolicy(security);
            Optional<String> source = feed.getHistoricalDataIdentity(security);
            if (policy == HistoricalUpdatePolicy.REPLACE) {
                replaceCloses(data, null);
            } else if (policy == HistoricalUpdatePolicy.REPLACE_IF_SOURCE_CHANGED && source.isPresent()
                    && !source.equals(security.getPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.HISTORICAL_DATA_IDENTITY))) {
                replaceCloses(data, source.get());
            } else if (reload) {
                replaceCloses(data, policy == HistoricalUpdatePolicy.REPLACE_IF_SOURCE_CHANGED ? source.orElse(null) : null);
            } else {
                difference = HistoryDifference.between(security.getPrices(), data.getPrices());
                if (security.addAllPrices(data.getPrices())) changed = true;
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
        private void storeLatest(Optional<LatestSecurityPrice> answer) {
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

        /** A feed that fails leaves what is stored alone and does not hold back the answer of the other feed. */
        private void guarded(QuoteFeed feed, Step step) {
            try {
                step.run();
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
    }

    private static String message(Exception e) {
        return e.getMessage() != null ? QuoteSourceCatalog.redact(e.getMessage()) : e.getClass().getSimpleName();
    }
}
