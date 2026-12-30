package dev.folio.service;

import com.github.benmanes.caffeine.cache.Ticker;
import dev.folio.core.ErrorCode;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.Nullable;
import dev.folio.core.model.SearchModels.QuoteOffer;
import dev.folio.core.model.SearchModels.QuotePreview;
import dev.folio.core.model.SearchModels.SearchSource;
import dev.folio.core.model.SearchModels.SecurityHit;
import dev.folio.core.model.SearchModels.SecurityHitReport;
import dev.folio.core.model.SearchModels.SecurityListing;
import dev.folio.core.model.SearchModels.SecuritySearchReport;
import dev.folio.core.model.WriteModels.SecurityMarket;
import dev.folio.core.model.WriteModels.SecuritySearchCandidate;
import dev.folio.core.model.WriteModels.SecuritySearchResponse;
import dev.folio.core.search.FeedState;
import dev.folio.core.search.FileView;
import dev.folio.core.search.HitKey;
import dev.folio.core.search.HitMerger;
import dev.folio.core.search.Lookup;
import dev.folio.core.search.OfferId;
import dev.folio.core.search.OfferResolver;
import dev.folio.core.search.QuoteProbe;
import dev.folio.core.search.ResolvedOffer;
import dev.folio.core.search.SecuritySource;
import dev.folio.core.search.SourceHit;
import dev.folio.service.LookupPool.Entry;
import dev.folio.service.LookupPool.State;
import dev.folio.service.ServiceExceptions.PortfolioNotFoundException;
import dev.folio.service.ServiceExceptions.ServiceUnavailableException;
import dev.folio.service.ServiceExceptions.ValidationException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.stream.Collectors;
import name.abuchen.portfolio.util.Isin;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The global security search: asks all of PP's search providers at the same time, each with its own few threads,
 * time limit and cache, so a slow or failing one never delays the others. Merging and ranking is
 * {@link HitMerger}'s job. No portfolio lock is held while anything waits for the network.
 */
public class SecuritySearchService implements OfferResolver, AutoCloseable {

    private static final Logger log = LoggerFactory.getLogger(SecuritySearchService.class);

    /** @param source limit per source and lookup; {@code preview} limit of a quote download */
    public record Timing(Duration source, Duration preview) {
        public static final Timing DEFAULT = new Timing(Duration.ofSeconds(5), Duration.ofSeconds(10));
    }

    /** A source with a stored key that keeps failing, for the notices. */
    public record FailingSource(String id, String name, int failures, String error) {}

    private static final int MAX_QUERY = 200;
    /** One bad answer is no problem worth a notice. */
    private static final int FAILURES_FOR_NOTICE = 3;
    /** Tickers asked for when a source does not know an ISIN; a share has rarely more symbols than this. */
    private static final int MAX_SYMBOLS = 4;
    /** Room for the tickers of two hits opened at once; older lookups than these are typed over and dropped. */
    private static final int WAITING = 2 * MAX_SYMBOLS;
    private static final Duration PAUSE = Duration.ofSeconds(60);

    private final PortfolioRegistry registry;
    private final QuoteSourceService keys;
    private final Timing timing;
    private final Map<String, Lane> lanes = new LinkedHashMap<>();
    private final LookupPool<String, QuotePreview> previews;
    private final ScheduledThreadPoolExecutor timer;

    /** A source and its lookups. */
    private static final class Lane {
        final SecuritySource source;
        final LookupPool<Lookup, List<SourceHit>> pool;
        String keyVersion;

        Lane(SecuritySource source, LookupPool<Lookup, List<SourceHit>> pool, String keyVersion) {
            this.source = source;
            this.pool = pool;
            this.keyVersion = keyVersion;
        }
    }

    /** A source's part in one search; {@code entry} is null when it was not asked. */
    private record Asked(SecuritySource source, @Nullable Entry<List<SourceHit>> entry) {
        boolean pending() {
            return entry != null && entry.pending();
        }

        String state() {
            return entry == null ? "SKIPPED" : entry.answer().state().name();
        }

        List<SourceHit> hits() {
            LookupPool.Answer<List<SourceHit>> a = entry == null ? null : entry.answer();
            return a == null || a.value() == null ? List.of() : a.value();
        }

        long order() {
            return entry == null ? 0 : entry.answer().order();
        }
    }

    public SecuritySearchService(PortfolioRegistry registry, QuoteSourceService keys) {
        this(registry, keys, SecuritySource.ofPortfolioPerformance(), Timing.DEFAULT, Ticker.systemTicker(), QuoteProbe::fetch);
    }

    public SecuritySearchService(PortfolioRegistry registry, QuoteSourceService keys, List<SecuritySource> sources,
                                 Timing timing, Ticker ticker, QuoteProbe.Download quotes) {
        this.registry = registry;
        this.keys = keys;
        this.timing = timing;
        this.timer = new ScheduledThreadPoolExecutor(1, r -> {
            Thread t = new Thread(r, "folio-search-timer");
            t.setDaemon(true);
            return t;
        });
        timer.setRemoveOnCancelPolicy(true);
        for (SecuritySource s : sources) {
            lanes.put(s.id(), new Lane(s, new LookupPool<>(s.name(), new LookupPool.Limits(2, WAITING, timing.source(),
                Duration.ofMinutes(10), Duration.ofSeconds(30), PAUSE, 200), timer, ticker,
                lookup -> ask(s, lookup), QuoteProbe::message, SecuritySource::isRateLimit), keys.keyVersion(s.id())));
        }
        this.previews = new LookupPool<>("Quotes", new LookupPool.Limits(4, 16, timing.preview(), Duration.ofMinutes(5),
            Duration.ofSeconds(30), PAUSE, 200), timer, ticker, id -> download(id, quotes), QuoteProbe::message,
            // One feed's rate limit must not stop the previews of the others.
            e -> false);
    }

    private static List<SourceHit> ask(SecuritySource source, Lookup lookup) throws Exception {
        try {
            return source.search(lookup);
        } catch (Exception e) {
            log.warn("Search source {} failed: {}", source.name(), QuoteProbe.message(e));
            throw e;
        }
    }

    // ---- search -----------------------------------------------------------------------------------

    /**
     * What the sources know about {@code query} so far.
     *
     * @param answered waits until more than this many sources have finished
     */
    public SecuritySearchReport search(String fileId, String query, int answered, int limit) {
        String q = requireQuery(query);
        registry.require(fileId);
        List<Asked> asked = askAll(lookupFor(q));
        await(asked, answered);
        FileView file = view(fileId);
        List<SecurityHit> hits = merge(file, q, asked);
        return new SecuritySearchReport(fileId, q, asked.stream().noneMatch(Asked::pending), finished(asked),
            sources(asked), page(hits, limit), hits.size());
    }

    /** One entry per source; of several lookups the one that is not done counts. */
    private static List<SearchSource> sources(List<Asked> asked) {
        Map<SecuritySource, List<Asked>> bySource = asked.stream()
            .collect(Collectors.groupingBy(Asked::source, LinkedHashMap::new, Collectors.toList()));
        return bySource.entrySet().stream().map(e -> new SearchSource(e.getKey().id(), e.getKey().name(),
            e.getValue().stream().map(Asked::state).filter(s -> !State.DONE.name().equals(s)).findFirst().orElse(State.DONE.name()),
            e.getValue().stream().mapToInt(a -> a.hits().size()).sum())).toList();
    }

    /** All sources at once in the older, file-independent shape; waits until every source has finished. */
    public SecuritySearchResponse searchAll(String query, int limit) {
        String q = requireQuery(query);
        List<Asked> asked = askAll(lookupFor(q));
        await(asked, asked.size());
        List<SecuritySearchCandidate> all = merge(FileView.NONE, q, asked).stream().map(SecuritySearchService::candidate).toList();
        return new SecuritySearchResponse(q, page(all, limit), all.size());
    }

    private static SecuritySearchCandidate candidate(SecurityHit hit) {
        SecurityListing primary = hit.listings().isEmpty() ? null : hit.listings().get(0);
        // Feeds write tickers differently (BAYN.DE, BAYN.XETR); ticker and feed of a candidate must belong together.
        String feed = primary == null ? null : primary.offers().stream()
            .filter(o -> Objects.equals(OfferId.decode(o.id()).ticker(), primary.ticker())).map(QuoteOffer::feed)
            .findFirst().orElse(null);
        return new SecuritySearchCandidate(hit.key(), hit.name(), hit.isin(), hit.wkn(),
            primary == null ? null : primary.ticker(), primary == null ? null : primary.currency(), feed, null,
            primary == null ? null : primary.exchange(), QuoteSourceCatalog.feedName(feed),
            hit.listings().stream().map(l -> new SecurityMarket(l.ticker(), l.currency(), l.exchange())).toList());
    }

    private static <T> List<T> page(List<T> all, int limit) {
        return List.copyOf(all.subList(0, Math.min(limit, all.size())));
    }

    private static String requireQuery(@Nullable String query) {
        // trim() also drops control characters such as NUL, which isBlank() keeps
        String q = query == null ? "" : query.trim().replaceAll("\\s+", " ");
        if (q.isEmpty()) throw new ValidationException("Query parameter 'q' must not be empty.");
        if (q.length() > MAX_QUERY) {
            throw new ValidationException("Query parameter 'q' must not be longer than " + MAX_QUERY + " characters.");
        }
        // Bank documents print an ISIN in groups: "DE00 0710 0000".
        String isin = q.replace(" ", "").toUpperCase(Locale.ROOT);
        return Isin.isValid(isin) ? isin : q;
    }

    private static Lookup lookupFor(String query) {
        String id = query.toUpperCase(Locale.ROOT);
        return Isin.isValid(id) ? Lookup.isin(id) : Lookup.text(query);
    }

    private List<Asked> askAll(Lookup lookup) {
        return lanes.values().stream().map(lane -> ask(lane, lookup)).toList();
    }

    private Asked ask(Lane lane, Lookup lookup) {
        SecuritySource source = lane.source;
        if (source.needsKey() && !keys.hasKey(source.id())) return new Asked(source, null);
        synchronized (lane) {
            String version = keys.keyVersion(source.id());
            if (!version.equals(lane.keyVersion)) {
                lane.keyVersion = version;
                lane.pool.forgetFailures();
            }
        }
        return new Asked(source, lane.pool.ask(lookup));
    }

    /** Every source that needs no more waiting for; one without a key never takes part. */
    private static int finished(List<Asked> asked) {
        return (int) asked.stream().filter(a -> a.entry() != null && !a.pending()).count();
    }

    private void await(List<Asked> asked, int answered) {
        while (finished(asked) <= answered) {
            List<Entry<List<SourceHit>>> pending = asked.stream().filter(Asked::pending).map(Asked::entry).toList();
            // Every lookup settles within its limit; the margin only covers a stalled machine.
            if (pending.isEmpty() || !LookupPool.awaitAny(pending, timing.source().multipliedBy(2))) return;
        }
    }

    private FileView view(String fileId) {
        return registry.readLocked(fileId, m -> FileView.of(m.client()));
    }

    private List<SecurityHit> merge(FileView file, String query, Collection<Asked> asked) {
        List<SourceHit> hits = asked.stream().sorted(Comparator.comparingLong(Asked::order))
            .flatMap(a -> a.hits().stream()).toList();
        return new HitMerger(file, this::feedState, List.copyOf(lanes.keySet())).merge(query, hits);
    }

    /** PP's own service when signed in, then feeds that need nothing, then feeds with a key; blocked ones last. */
    private FeedState feedState(String feed, @Nullable String ticker) {
        if (QuoteSourceCatalog.PP.equals(feed)) {
            if (keys.feedReady(feed)) return new FeedState(FeedState.READY, 0);
            return ticker != null && !QuoteSourceCatalog.ppNeedsLogin(ticker) ? new FeedState(FeedState.READY, 1)
                : new FeedState(FeedState.NEEDS_LOGIN, 3);
        }
        boolean keyed = QuoteSourceCatalog.forFeed(feed).map(QuoteSourceCatalog.Source::required).orElse(false);
        if (!keyed) return new FeedState(FeedState.READY, 1);
        return keys.feedReady(feed) ? new FeedState(FeedState.READY, 2) : new FeedState(FeedState.NEEDS_KEY, 3);
    }

    // ---- one hit ------------------------------------------------------------------------------------

    /** One security with every source asked specifically for it, so its listings and offers are complete if all answered. */
    public SecurityHitReport describe(String fileId, String rawKey) {
        FileView file = view(fileId);
        HitKey key = HitKey.parse(rawKey);
        if (key == null) throw hitNotFound(rawKey);
        FileView.Known known = key.kind() != HitKey.Kind.SECURITY ? null
            : file.securities().stream().filter(k -> k.uuid().equals(key.value())).findFirst().orElseThrow(() -> hitNotFound(rawKey));
        String isin = key.kind() == HitKey.Kind.ISIN ? key.value() : known == null ? null : known.isin();
        String ticker = key.kind() == HitKey.Kind.TICKER ? key.value() : known == null ? null : known.ticker();

        List<Asked> asked = new ArrayList<>();
        if (key.kind() == HitKey.Kind.COIN) {
            asked.addAll(askAll(Lookup.coin(key.value())));
        } else if (isin != null) {
            asked.addAll(askByIsin(isin));
        } else if (ticker != null) {
            asked.addAll(askAll(Lookup.symbol(ticker)));
            await(asked, asked.size());
            isin = isinOf(ticker, asked);
            // The ticker led to an ISIN: now every source can be asked for the whole security.
            if (isin != null) asked.addAll(askByIsin(isin));
        }
        await(asked, asked.size());

        String id = isin != null ? isin : key.value();
        SecurityHit hit = merge(file, id, asked).stream().filter(h -> matches(h, key, id)).findFirst().orElseThrow(() -> {
            List<String> silent = asked.stream().filter(a -> a.entry() != null && a.entry().answer().state() != State.DONE)
                .map(a -> a.source().name()).distinct().toList();
            return silent.isEmpty() ? hitNotFound(rawKey) : unavailable(String.join(", ", silent));
        });
        return new SecurityHitReport(fileId, hit, sources(asked));
    }

    /**
     * Everything the sources have under an ISIN, then the sources that do not know ISINs by the tickers found so:
     * Yahoo does not find IE00BK5BQT80, but it does find VWCE.
     */
    private List<Asked> askByIsin(String isin) {
        List<Asked> asked = new ArrayList<>(askAll(Lookup.isin(isin)));
        await(asked, asked.size());
        Set<String> symbols = new LinkedHashSet<>();
        asked.stream().flatMap(a -> a.hits().stream()).filter(h -> isin.equals(h.isin())).flatMap(h -> h.listings().stream())
            .map(SourceHit.Listing::ticker).filter(Objects::nonNull)
            .forEach(t -> symbols.add(t.indexOf('.') > 0 ? t.substring(0, t.indexOf('.')) : t));
        for (Asked a : List.copyOf(asked)) {
            boolean knowsIsin = a.hits().stream().anyMatch(h -> isin.equals(h.isin()));
            if (a.entry() == null || knowsIsin || a.entry().answer().state() != State.DONE
                || QuoteSourceCatalog.COINGECKO.equals(a.source().id())) continue;
            symbols.stream().limit(MAX_SYMBOLS).forEach(s -> asked.add(ask(lanes.get(a.source().id()), Lookup.symbol(s))));
        }
        return asked;
    }

    private static @Nullable String isinOf(String ticker, List<Asked> asked) {
        return asked.stream().flatMap(a -> a.hits().stream()).filter(h -> h.knownIsin() != null && h.listings().stream()
            .anyMatch(l -> ticker.equalsIgnoreCase(l.ticker()))).map(SourceHit::knownIsin).findFirst().orElse(null);
    }

    private static boolean matches(SecurityHit hit, HitKey key, String id) {
        return switch (key.kind()) {
            case SECURITY -> key.value().equals(hit.securityUuid());
            case COIN -> key.toString().equals(hit.key());
            case ISIN, TICKER -> id.equals(hit.isin())
                || hit.listings().stream().anyMatch(l -> id.equalsIgnoreCase(l.ticker()));
        };
    }

    private static PortfolioNotFoundException hitNotFound(@Nullable String key) {
        return new PortfolioNotFoundException(ErrorCode.SEARCH_HIT_NOT_FOUND, Map.of("key", String.valueOf(key)),
            "No source knows a security '" + key + "'.");
    }

    private static ServiceUnavailableException unavailable(String source) {
        return new ServiceUnavailableException(ErrorCode.SEARCH_SOURCE_UNAVAILABLE, Map.of("source", source),
            source + " did not answer; try again in a moment.");
    }

    // ---- one offer ----------------------------------------------------------------------------------

    private record Found(OfferId offer, SourceHit hit, SourceHit.Listing listing) {}

    private Found find(String offerId) {
        OfferId offer = OfferId.decode(offerId);
        Lane lane = lanes.get(offer.sourceId());
        if (lane == null) throw OfferId.invalid();
        Asked asked = ask(lane, offer.lookup());
        await(List.of(asked), 0);
        for (SourceHit hit : asked.hits()) {
            for (SourceHit.Listing l : hit.listings()) {
                if (l.feed() != null && Objects.equals(l.ticker(), offer.ticker()) && Objects.equals(l.exchange(), offer.exchange())) {
                    return new Found(offer, hit, l);
                }
            }
        }
        if (asked.entry() == null || asked.entry().answer().state() != State.DONE) throw unavailable(lane.source.name());
        throw new PortfolioNotFoundException(ErrorCode.SEARCH_OFFER_GONE, Map.of("source", lane.source.name()),
            lane.source.name() + " no longer lists this security. Search again.");
    }

    /** Recent quotes of an offer; what goes wrong at the feed is reported in {@code errors}. */
    public QuotePreview preview(String fileId, String offerId) {
        registry.require(fileId);
        return quotes(offerId);
    }

    @Override
    public QuotePreview quotes(String offerId) {
        return preview(find(offerId), offerId.trim());
    }

    private QuotePreview preview(Found found, String offerId) {
        String feed = found.listing().feed();
        String state = feedState(feed, found.listing().ticker()).state();
        if (!FeedState.READY.equals(state)) {
            return QuoteProbe.failed(offerId, found.offer(), feed, QuoteSourceCatalog.feedName(feed) + " needs "
                + (FeedState.NEEDS_LOGIN.equals(state) ? "a login" : "an API key") + ". Add it under Quote sources.");
        }
        Entry<QuotePreview> entry = previews.ask(offerId);
        if (entry.pending()) LookupPool.awaitAny(List.of(entry), timing.preview().multipliedBy(2));
        LookupPool.Answer<QuotePreview> answer = entry.answer();
        return answer.value() != null ? answer.value()
            : QuoteProbe.failed(offerId, found.offer(), feed, answer.error() == null ? "No answer" : answer.error());
    }

    private QuotePreview download(String offerId, QuoteProbe.Download quotes) throws Exception {
        Found found = find(offerId);
        return quotes.fetch(offerId, found.offer(), found.listing());
    }

    @Override
    public ResolvedOffer resolve(String offerId, boolean manualQuotes) {
        Found found = find(offerId);
        String listed = found.offer().currency();
        boolean askFeed = !manualQuotes && (listed == null || QuoteProbe.statesUnit(found.listing().feed()));
        return new ResolvedOffer(found.offer(), found.listing().item(), found.hit().name(),
            askFeed ? preview(found, offerId.trim()).currency() : listed);
    }

    // ---- notices --------------------------------------------------------------------------------------

    /** Sources the user stored a key for whose searches keep failing. */
    public List<FailingSource> failingSources() {
        List<FailingSource> out = new ArrayList<>();
        for (Lane lane : lanes.values()) {
            String id = lane.source.id();
            int failures = lane.pool.failuresInARow();
            String error = lane.pool.lastError();
            boolean current;
            synchronized (lane) {
                current = keys.keyVersion(id).equals(lane.keyVersion);
            }
            if (failures >= FAILURES_FOR_NOTICE && error != null && current && keys.hasKey(id)) {
                out.add(new FailingSource(id, lane.source.name(), failures, error));
            }
        }
        return out;
    }

    @Override
    public void close() {
        lanes.values().forEach(l -> l.pool.close());
        previews.close();
        timer.shutdownNow();
    }
}
