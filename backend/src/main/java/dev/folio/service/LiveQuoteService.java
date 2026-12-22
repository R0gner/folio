package dev.folio.service;

import dev.folio.core.QuoteRequests;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.live.FeedRequest;
import dev.folio.core.live.GapReason;
import dev.folio.core.live.LiveQuoteSource;
import dev.folio.core.live.Quote;
import dev.folio.core.model.Nullable;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Future;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import name.abuchen.portfolio.online.RateLimitExceededException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Asks quote feeds in the background and remembers the answers in memory, for all files and browser tabs together.
 * It has no schedule: a feed is only asked while somebody calls {@link #ask}, and not before its answer can be a new
 * one. A source that reports its rate limit gets a pause; the others are not affected.
 */
public final class LiveQuoteService implements AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(LiveQuoteService.class);

    private static final Duration LONGEST_WAIT = Duration.ofMinutes(30);
    /** Longer than the longest pause between two calls of a client that keeps looking. */
    static final Duration FORGET_AFTER = Duration.ofMinutes(45);
    /** The last price of a day arrives this long after the close at the latest: exchanges delay quotes by 15 minutes. */
    private static final Duration DELAY_OF_LAST_PRICE = Duration.ofMinutes(20);
    /** A client that asks every five minutes is never exactly on time. */
    private static final Duration TOLERANCE = Duration.ofSeconds(3);
    /** After this many equal answers of a source without trading hours the market is taken to be closed. */
    private static final int SAME_ANSWERS = 3;

    /** @param failure why the last request brought nothing; an older {@code value} stays */
    public record Answer<T>(@Nullable T value, @Nullable GapReason failure) {}

    private static final class Entry {
        Object value;
        GapReason failure;
        Instant askedAt;
        Instant usedAt;
        boolean running;
        int failures;
        int unchanged;
    }

    private static final class Source {
        boolean busy;
        int limitHits;
        Instant pausedUntil = Instant.MIN;
    }

    private final Clock clock;
    private final Map<String, Entry> entries = new HashMap<>();
    private final Map<String, Source> sources = new HashMap<>();
    private final ExecutorService workers;

    public LiveQuoteService(Clock clock) {
        this.clock = clock;
        ThreadPoolExecutor pool = new ThreadPoolExecutor(QuoteRequests.MAX_SOURCES, QuoteRequests.MAX_SOURCES, 30,
            TimeUnit.SECONDS, new LinkedBlockingQueue<>(), work -> {
                Thread thread = new Thread(work, "folio-live-quotes");
                thread.setDaemon(true);
                return thread;
            });
        pool.allowCoreThreadTimeOut(true);
        this.workers = pool;
    }

    /** Sends those of the {@code wanted} requests that are due, each at its own pace; returns at once. */
    public synchronized void ask(Map<FeedRequest<?>, Duration> wanted) {
        Instant now = clock.instant();
        entries.values().removeIf(e -> !e.running && e.usedAt.plus(FORGET_AFTER).isBefore(now));
        Map<String, Map<String, FeedRequest<?>>> due = new LinkedHashMap<>();
        wanted.forEach((request, pace) -> {
            Entry entry = entries.computeIfAbsent(request.key(), k -> new Entry());
            entry.usedAt = now;
            Source source = sources.computeIfAbsent(request.source(), s -> new Source());
            if (!source.busy && isDue(request, pace, now)) {
                due.computeIfAbsent(request.source(), s -> new LinkedHashMap<>()).putIfAbsent(request.key(), request);
            }
        });
        due.forEach((name, requests) -> {
            sources.get(name).busy = true;
            requests.keySet().forEach(key -> entries.get(key).running = true);
            workers.execute(() -> run(name, List.copyOf(requests.values())));
        });
    }

    @SuppressWarnings("unchecked")
    public synchronized <T> Answer<T> answer(FeedRequest<T> request) {
        Entry entry = entries.get(request.key());
        return entry == null ? new Answer<>(null, null) : new Answer<>((T) entry.value, entry.failure);
    }

    /** Whether an answer is on its way, or will be with the next {@link #ask}. */
    public synchronized boolean isPending(FeedRequest<?> request, Duration pace) {
        Entry entry = entries.get(request.key());
        return entry == null || entry.running || isDue(request, pace, clock.instant());
    }

    /** Whether the source of this request is being asked, for this or another request. */
    public synchronized boolean isBusy(FeedRequest<?> request) {
        Source source = sources.get(request.source());
        return source != null && source.busy;
    }

    /** How long there is nothing to ask for this request. */
    public synchronized Duration idle(FeedRequest<?> request, Duration pace) {
        Instant now = clock.instant();
        Entry entry = entries.get(request.key());
        Instant next = entry == null || entry.askedAt == null ? now : next(entry, request, pace);
        Source source = sources.get(request.source());
        if (source != null && source.pausedUntil.isAfter(next)) next = source.pausedUntil;
        return next.isAfter(now) ? Duration.between(now, next) : Duration.ZERO;
    }

    private boolean isDue(FeedRequest<?> request, Duration pace, Instant now) {
        Entry entry = entries.get(request.key());
        if (entry.running || sources.get(request.source()).pausedUntil.isAfter(now)) return false;
        return entry.askedAt == null || !next(entry, request, pace).minus(TOLERANCE).isAfter(now);
    }

    private static Instant next(Entry entry, FeedRequest<?> request, Duration pace) {
        Duration wait = pace.compareTo(request.pace()) > 0 ? pace : request.pace();
        if (entry.failures > 0) return entry.askedAt.plus(doubled(wait, entry.failures - 1));
        if (entry.value instanceof Quote quote && quote.opensAt() != null && quote.closesAt() != null) {
            if (entry.askedAt.isBefore(quote.opensAt())) return quote.opensAt();
            if (!entry.askedAt.isBefore(quote.closesAt().plus(DELAY_OF_LAST_PRICE))) return sameTimeAfter(quote.opensAt(), entry.askedAt);
        } else if (entry.unchanged >= SAME_ANSWERS) {
            return entry.askedAt.plus(doubled(wait, entry.unchanged - SAME_ANSWERS + 1));
        }
        return entry.askedAt.plus(wait);
    }

    /** At the weekend the answer then still shows Friday's hours, and the next request follows a day later. */
    private static Instant sameTimeAfter(Instant opening, Instant after) {
        long days = Duration.between(opening, after).toDays() + 1;
        return opening.plus(Duration.ofDays(days));
    }

    private static Duration doubled(Duration wait, int times) {
        Duration longer = wait.multipliedBy(1L << Math.min(times, 10));
        if (longer.compareTo(LONGEST_WAIT) <= 0) return longer;
        return wait.compareTo(LONGEST_WAIT) > 0 ? wait : LONGEST_WAIT;
    }

    private void run(String name, List<FeedRequest<?>> asked) {
        QuoteRequests requests = new QuoteRequests();
        List<Future<?>> answers = new ArrayList<>();
        for (FeedRequest<?> request : asked) {
            answers.add(requests.add(request.source(), () -> {
                Object value = request.call().call();
                // At once, not with the last answer: a source with a tight limit can take minutes for all of them.
                store(request, value);
                return value;
            }));
        }
        try {
            requests.send();
        } finally {
            finish(name, asked, answers);
        }
    }

    private synchronized void store(FeedRequest<?> request, @Nullable Object value) {
        Entry entry = entries.get(request.key());
        entry.askedAt = clock.instant();
        entry.running = false;
        if (value == null) {
            entry.failure = GapReason.NO_QUOTE;
            entry.failures++;
            return;
        }
        entry.failure = null;
        entry.failures = 0;
        entry.unchanged = value instanceof Quote now && entry.value instanceof Quote before && now.price().equals(before.price())
            ? entry.unchanged + 1 : 0;
        entry.value = value instanceof Quote now && entry.value instanceof Quote before ? now.keepingCourse(before) : value;
    }

    private synchronized void finish(String name, List<FeedRequest<?>> asked, List<Future<?>> answers) {
        Source source = sources.get(name);
        source.busy = false;
        Throwable limit = null;
        for (int i = 0; i < asked.size(); i++) {
            Entry entry = entries.get(asked.get(i).key());
            Throwable failure = answers.get(i).state() == Future.State.FAILED ? answers.get(i).exceptionNow() : null;
            boolean refused = failure != null && QuoteSourceCatalog.isRateLimit(failure);
            if (refused) limit = failure;
            entry.running = false;
            if (refused || answers.get(i).state() == Future.State.CANCELLED) {
                // Not the fault of this request: the source has its pause, then this one is due again.
                entry.failure = GapReason.RATE_LIMITED;
            } else if (failure != null) {
                log.info("Live quote failed ({}): {}", name, QuoteSourceCatalog.redact(String.valueOf(failure.getMessage())));
                entry.failure = LiveQuoteSource.reason(failure);
                entry.failures++;
                entry.askedAt = clock.instant();
            }
        }
        if (limit == null) {
            source.limitHits = 0;
            return;
        }
        source.limitHits++;
        source.pausedUntil = clock.instant().plus(pause(limit, source.limitHits));
        log.info("{} reported its rate limit; no live quotes from it until {}", name, source.pausedUntil);
    }

    private static Duration pause(Throwable limit, int hits) {
        for (Throwable t = limit; t != null; t = t.getCause()) {
            if (t instanceof RateLimitExceededException e && e.getRetryAfter() != null && e.getRetryAfter().isPositive()) {
                return e.getRetryAfter();
            }
        }
        return doubled(Duration.ofMinutes(1), hits - 1);
    }

    @Override
    public void close() {
        workers.shutdownNow();
    }
}
