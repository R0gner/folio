package dev.folio.service;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.PriceChange;
import dev.folio.core.live.FeedRequest;
import dev.folio.core.live.GapReason;
import dev.folio.core.live.LiveClient;
import dev.folio.core.live.LiveQuoteSource;
import dev.folio.core.live.LiveQuoteSource.Lookup;
import dev.folio.core.live.Quote;
import dev.folio.core.model.LiveModels.LiveGap;
import dev.folio.core.model.LiveModels.LiveQuote;
import dev.folio.core.model.Nullable;
import dev.folio.core.report.LiveReports;
import dev.folio.service.LiveQuoteService.Answer;
import dev.folio.service.ServiceExceptions.OptimisticLockConflictException;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.Lock;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.BooleanSupplier;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Per portfolio a second copy in memory that carries the live quotes ({@link LiveClient}). The loaded portfolio and
 * its file are never touched, so live quotes cause no revision, no save and no conflict with an open form (ADR 0008).
 */
public final class LivePortfolios {

    private static final Logger log = LoggerFactory.getLogger(LivePortfolios.class);

    /** How often a quote is asked for while somebody looks, and on the page of a single security. */
    static final Duration PACE = Duration.ofMinutes(5);
    static final Duration FOCUS_PACE = Duration.ofMinutes(1);
    /** Quotes that arrive one by one are taken over together, so the reports are not computed for each of them. */
    private static final Duration COLLECT = Duration.ofSeconds(4);

    /**
     * What is known about the quotes of some securities, by uuid.
     *
     * @param version 0 without a live quote
     * @param pending uuids still waiting for an answer
     * @param open    uuids of quotes from a market that is not known to be closed
     * @param idle    how long no source has to be asked
     */
    public record State(long version, Map<String, LiveQuote> quotes, Map<String, LiveGap> gaps, Set<String> pending,
                        Set<String> open, Duration idle) {}

    /**
     * The copy to compute a report on; {@code version} changes with its quotes.
     *
     * @param quotes the quotes it carries as their sources answered them, by uuid
     */
    public record View(long version, LiveClient client, Map<String, Quote> quotes) {}

    /** A security of the file as a copy of its own, so nothing here needs the lock of the file. */
    private record Listed(String uuid, String name, Security security) {}

    /** Where the quote of one security stands; {@code update} once it can be shown. */
    private record Progress(Listed listed, @Nullable FeedRequest<Quote> quote,
                            @Nullable FeedRequest<List<SecurityPrice>> closes, @Nullable GapReason gap,
                            @Nullable Quote answer, LiveClient.@Nullable Update update) {

        /** For the quote, or for the closing prices it needs. */
        boolean waiting() {
            return gap == null && update == null && ((quote != null && answer == null) || closes != null);
        }
    }

    private static final class FileState {
        final long revision;
        final LocalDate today;
        final Set<String> held;
        final Map<String, Listed> listed = new LinkedHashMap<>();
        LiveClient client;
        final Map<String, LiveQuote> shown = new HashMap<>();
        final Map<String, Quote> quotes = new HashMap<>();
        long version;
        Instant takenOver;

        FileState(long revision, LocalDate today, Set<String> held, Instant takenOver) {
            this.revision = revision;
            this.today = today;
            this.held = held;
            this.takenOver = takenOver;
        }
    }

    private final PortfolioRegistry registry;
    private final WorkingCopies copies;
    private final LiveQuoteService quotes;
    private final LiveQuoteSource source;
    private final BooleanSupplier enabled;
    private final Clock clock;
    private final Cache<String, FileState> states = Caffeine.newBuilder().expireAfterAccess(LiveQuoteService.FORGET_AFTER).build();
    /** Never {@code synchronized}: whoever holds one waits for the file, see {@link PortfolioRegistry#readLocked}. */
    private final Map<String, Lock> locks = new ConcurrentHashMap<>();
    /** Never repeats, also after a restart: browsers keep reports by version. */
    private final AtomicLong lastVersion = new AtomicLong();

    public LivePortfolios(PortfolioRegistry registry, PortfolioClientAdapter adapter, LiveQuoteService quotes,
                          LiveQuoteSource source, BooleanSupplier enabled, Clock clock) {
        this.registry = registry;
        this.copies = new WorkingCopies(adapter);
        this.quotes = quotes;
        this.source = source;
        this.enabled = enabled;
        this.clock = clock;
    }

    /**
     * Asks for the quotes of everything the file holds and of {@code extra} securities as far as they are due, and
     * returns what is there now; nothing while live quotes are off. {@code focus} is one security to ask for more often. Unknown uuids are ignored.
     */
    public State refresh(String fileId, Collection<String> extra, @Nullable String focus) {
        if (!enabled.getAsBoolean()) {
            registry.require(fileId);
            return new State(0, Map.of(), Map.of(), Set.of(), Set.of(), Duration.ofDays(1));
        }
        Lock lock = lock(fileId);
        lock.lock();
        try {
            Set<String> wanted = new HashSet<>(extra);
            if (focus != null) wanted.add(focus);
            FileState state = state(fileId, wanted, true);
            wanted.addAll(state.held);

            List<Progress> progress = progress(state).stream().filter(p -> wanted.contains(p.listed().uuid())).toList();
            Map<FeedRequest<?>, Duration> paces = new LinkedHashMap<>();
            for (Progress p : progress) {
                Duration pace = p.listed().uuid().equals(focus) ? FOCUS_PACE : PACE;
                requests(p).forEach(request -> paces.put(request, pace));
            }
            quotes.ask(paces);

            Set<String> pending = new HashSet<>();
            Duration idle = Duration.ofDays(1);
            for (Progress p : progress) {
                for (FeedRequest<?> request : requests(p)) {
                    Duration pace = paces.get(request);
                    if (quotes.isPending(request, pace)) pending.add(p.listed().uuid());
                    Duration wait = quotes.idle(request, pace);
                    if (wait.compareTo(idle) < 0) idle = wait;
                }
            }
            if (pending.isEmpty() || collected(state)) takeOver(fileId, state);

            Map<String, LiveGap> gaps = new LinkedHashMap<>();
            Set<String> open = new HashSet<>();
            Instant now = clock.instant();
            for (Progress p : progress(state)) {
                String uuid = p.listed().uuid();
                if (!wanted.contains(uuid)) continue;
                if (state.shown.containsKey(uuid)) {
                    // Not every feed states trading hours, but a quote of yesterday is never one of an open market.
                    if (!state.shown.get(uuid).date().isBefore(state.today)
                        && (p.answer() == null || !p.answer().closedAt(now))) open.add(uuid);
                } else if (p.waiting() || (p.update() != null && state.client != null)) {
                    pending.add(uuid);
                } else if (p.gap() != null && !pending.contains(uuid)) {
                    gaps.put(uuid, new LiveGap(uuid, p.listed().name(), p.gap().id()));
                }
            }
            Map<String, LiveQuote> shown = new LinkedHashMap<>(state.shown);
            shown.keySet().retainAll(wanted);
            return new State(state.version, shown, gaps, pending, open, idle);
        } finally {
            lock.unlock();
        }
    }

    /** The copy with the quotes loaded so far, without asking for new ones; null while there are none or they are off. */
    public @Nullable View current(String fileId) {
        if (!enabled.getAsBoolean()) return null;
        Lock lock = lock(fileId);
        lock.lock();
        try {
            FileState state = state(fileId, Set.of(), false);
            if (state == null) return null;
            // As in refresh: a report and the answer of /live asked for together have the same quotes.
            if (state.client == null || collected(state)) takeOver(fileId, state);
            return state.client == null ? null : new View(state.version, state.client, Map.copyOf(state.quotes));
        } finally {
            lock.unlock();
        }
    }

    private Lock lock(String fileId) {
        registry.require(fileId);
        return locks.computeIfAbsent(fileId, id -> new ReentrantLock());
    }

    /** The state of the loaded revision; with {@code create} false only if somebody asked for quotes before. */
    private @Nullable FileState state(String fileId, Set<String> wanted, boolean create) {
        FileState before = states.getIfPresent(fileId);
        if (before == null && !create) return null;
        LocalDate today = LocalDate.now(clock);
        return registry.readLocked(fileId, managed -> {
            FileState state = before;
            if (state == null || state.revision != managed.revision() || !state.today.equals(today)) {
                // After a write the quotes are known already: show them at once instead of collecting again.
                state = new FileState(managed.revision(), today, LiveReports.held(managed.client()),
                    before == null ? clock.instant() : Instant.EPOCH);
                states.put(fileId, state);
            }
            Set<String> missing = new HashSet<>(wanted);
            missing.addAll(state.held);
            if (before != null) missing.addAll(before.listed.keySet());
            missing.removeAll(state.listed.keySet());
            if (!missing.isEmpty()) {
                for (Security s : managed.client().getSecurities()) {
                    if (missing.contains(s.getUUID())) state.listed.put(s.getUUID(), new Listed(s.getUUID(), s.getName(), s.deepCopy()));
                }
            }
            return state;
        });
    }

    private List<Progress> progress(FileState state) {
        return state.listed.values().stream().map(l -> progress(state, l)).toList();
    }

    private Progress progress(FileState state, Listed listed) {
        Lookup<Quote> lookup = source.quoteOf(listed.security());
        if (lookup.request() == null) return new Progress(listed, null, null, lookup.gap(), null, null);
        Answer<Quote> answer = quotes.answer(lookup.request());
        Quote quote = answer.value();
        if (quote == null) return new Progress(listed, lookup.request(), null, answer.failure(), null, null);
        LocalDate day = quote.price().getDate();
        Security security = listed.security();
        // A market east of the server can be a day ahead; PP values nothing beyond today.
        boolean usable = !day.isAfter(state.today)
            && (security.getLatest() == null || !day.isBefore(security.getLatest().getDate()));
        if (!usable) return new Progress(listed, lookup.request(), null, GapReason.NO_QUOTE, quote, null);

        if (!LiveQuoteSource.lacksCloseBefore(security, day)) return ready(listed, lookup.request(), null, quote, List.of());
        Lookup<List<SecurityPrice>> closes = source.closesOf(security);
        if (closes.request() == null) {
            return closes.gap() == null ? ready(listed, lookup.request(), null, quote, List.of())
                : new Progress(listed, lookup.request(), null, GapReason.CLOSES_MISSING, quote, null);
        }
        Answer<List<SecurityPrice>> loaded = quotes.answer(closes.request());
        if (loaded.value() != null) return ready(listed, lookup.request(), closes.request(), quote, loaded.value());
        // That source does not answer, but the quote itself says what the day is measured against.
        if (loaded.failure() != null && quote.previousClose() != null) return ready(listed, lookup.request(), closes.request(), quote, List.of());
        return new Progress(listed, lookup.request(), closes.request(),
            loaded.failure() == null ? null : GapReason.CLOSES_MISSING, quote, null);
    }

    private static Progress ready(Listed listed, FeedRequest<Quote> request,
                                  @Nullable FeedRequest<List<SecurityPrice>> closesRequest, Quote quote, List<SecurityPrice> closes) {
        return new Progress(listed, request, closesRequest, null, quote,
            new LiveClient.Update(listed.uuid(), quote.price(), LiveQuoteSource.withCloseBefore(listed.security(), quote, closes)));
    }

    private static List<FeedRequest<?>> requests(Progress p) {
        List<FeedRequest<?>> requests = new ArrayList<>();
        if (p.quote() != null) requests.add(p.quote());
        if (p.closes() != null) requests.add(p.closes());
        return requests;
    }

    /** New quotes are held back while reports of the last ones may still be computed (like PP's RecalculationThrottle). */
    private boolean collected(FileState state) {
        Duration wait = state.client == null ? COLLECT : Duration.ofMillis(2 * state.client.slowestReadMs());
        return !clock.instant().isBefore(state.takenOver.plus(wait.compareTo(COLLECT) > 0 ? wait : COLLECT));
    }

    private void takeOver(String fileId, FileState state) {
        List<Progress> ready = progress(state).stream().filter(p -> p.update() != null).toList();
        if (ready.isEmpty()) return;
        if (state.client == null) {
            state.client = copy(fileId, state.revision);
            if (state.client == null) return;
        }
        state.takenOver = clock.instant();
        boolean changed = state.client.apply(ready.stream().map(Progress::update).toList());
        if (changed || state.version == 0) {
            state.version = lastVersion.updateAndGet(last -> Math.max(last + 1, clock.millis()));
        }
        state.client.read(client -> {
            Map<String, Security> byUuid = new HashMap<>();
            client.getSecurities().forEach(s -> byUuid.put(s.getUUID(), s));
            for (Progress p : ready) {
                Security security = byUuid.get(p.listed().uuid());
                Quote quote = p.answer();
                state.quotes.put(p.listed().uuid(), quote);
                state.shown.put(p.listed().uuid(), new LiveQuote(p.listed().uuid(),
                    PpNumberUtil.quoteValue(quote.price().getValue()), security.getCurrencyCode(),
                    PpNumberUtil.rate(PriceChange.of(security, state.today).pct()), quote.price().getDate(), quote.quotedAt(), quote.feedId(),
                    !quote.bars().isEmpty()));
            }
            return null;
        });
    }

    /** Null when the file on disk is not the loaded one; it is about to be reloaded, or shown as unreadable. */
    private @Nullable LiveClient copy(String fileId, long revision) {
        try {
            return registry.readLocked(fileId, managed -> {
                if (managed.revision() != revision) return null;
                try {
                    return new LiveClient(copies.load(managed));
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
            });
        } catch (OptimisticLockConflictException | UncheckedIOException e) {
            log.info("No live quotes for '{}' yet: {}", fileId, e.getMessage());
            return null;
        }
    }
}
