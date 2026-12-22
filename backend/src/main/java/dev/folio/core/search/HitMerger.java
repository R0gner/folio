package dev.folio.core.search;

import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.Nullable;
import dev.folio.core.model.SearchModels.QuoteOffer;
import dev.folio.core.model.SearchModels.SecurityHit;
import dev.folio.core.model.SearchModels.SecurityListing;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

/**
 * Turns the answers of all sources into one ranked list with one hit per security.
 *
 * <p>Hits are the same security when they share the ISIN. A hit without one (Yahoo, Twelve Data) joins the one that
 * lists the same ticker. Coins only ever match by coin id.
 */
public final class HitMerger {

    /** PP writes London quotes in pence as a currency of its own; a pound file wants those listings first too. */
    private static final Map<String, String> SUBUNITS = Map.of("GBP", "GBX", "ILS", "ILA", "ZAR", "ZAC");

    private final FileView file;
    private final FeedState.Lookup feeds;
    private final List<String> sourceOrder;

    public HitMerger(FileView file, FeedState.Lookup feeds, List<String> sourceOrder) {
        this.file = file;
        this.feeds = feeds;
        this.sourceOrder = sourceOrder;
    }

    /** One security in the making. */
    private static final class Group {
        final int arrival;
        final List<SourceHit> hits = new ArrayList<>();
        @Nullable String isin;
        @Nullable String coin;
        FileView.@Nullable Known known;

        Group(int arrival) {
            this.arrival = arrival;
        }
    }

    /** One venue in the making. */
    private static final class Venue {
        final @Nullable String ticker;
        final @Nullable String currency;
        final int position;
        @Nullable String exchange;
        @Nullable String exchangeName;
        final Map<String, Offered> offers = new LinkedHashMap<>();

        Venue(@Nullable String ticker, @Nullable String currency, int position) {
            this.ticker = ticker;
            this.currency = currency;
            this.position = position;
        }
    }

    private record Offered(SourceHit hit, SourceHit.Listing listing) {}

    /** @param hits in the order the sources answered, each source's hits best first */
    public List<SecurityHit> merge(String query, List<SourceHit> hits) {
        List<Group> groups = group(hits);
        // What a hit says must not depend on which source was faster.
        for (Group g : groups) g.hits.sort(Comparator.comparingInt(h -> sourceOrder.indexOf(h.sourceId())));
        for (Group g : groups) g.known = file.find(g.isin, g.coin, quoted(g));
        addMatchesOfTheFile(query, groups);

        record Ranked(Group group, SearchRanking ranking) {}
        return groups.stream().map(g -> new Ranked(g, rank(query, g)))
            .sorted(Comparator.comparing((Ranked r) -> r.group().known == null)
                .thenComparing(Ranked::ranking)
                .thenComparing(r -> r.group().isin == null && r.group().coin == null)
                .thenComparingInt(r -> r.group().arrival))
            .map(r -> toHit(query, r.group())).toList();
    }

    // ---- one hit per security -------------------------------------------------------------------

    private List<Group> group(List<SourceHit> hits) {
        Map<String, Group> byId = new LinkedHashMap<>();
        Map<String, Group> byVenue = new HashMap<>();
        // ISINs first, whoever answered first: only then a hit without one finds its security.
        for (int i = 0; i < hits.size(); i++) {
            SourceHit h = hits.get(i);
            String isin = h.knownIsin();
            if (isin == null && h.coin() == null) continue;
            int arrival = i;
            Group g = byId.computeIfAbsent(isin != null ? isin : "coin " + h.coin(), k -> new Group(arrival));
            g.isin = isin;
            g.coin = h.coin();
            g.hits.add(h);
            if (h.coin() == null) venues(h).forEach(v -> byVenue.putIfAbsent(v, g));
        }
        List<Group> groups = new ArrayList<>(byId.values());
        for (int i = 0; i < hits.size(); i++) {
            SourceHit h = hits.get(i);
            if (h.knownIsin() != null || h.coin() != null) continue;
            Group g = venues(h).stream().map(byVenue::get).filter(Objects::nonNull).findFirst().orElse(null);
            if (g == null) {
                g = new Group(i);
                groups.add(g);
            }
            g.hits.add(h);
            for (String v : venues(h)) byVenue.putIfAbsent(v, g);
        }
        return groups;
    }

    /** What a listing is recognized by: its ticker, or its symbol at an exchange both sources name alike (XETR). */
    private static Set<String> venues(SourceHit hit) {
        Set<String> out = new LinkedHashSet<>();
        for (SourceHit.Listing l : hit.listings()) {
            if (l.ticker() == null) continue;
            out.add(l.ticker().toUpperCase(Locale.ROOT));
            if (l.exchange() != null) out.add(symbolAt(l.ticker(), l.exchange()));
        }
        return out;
    }

    private static String symbolAt(String ticker, String exchange) {
        return (SearchText.baseSymbol(ticker) + " at " + exchange).toUpperCase(Locale.ROOT);
    }

    private static List<FileView.Quoted> quoted(Group g) {
        return g.hits.stream().flatMap(h -> h.listings().stream()).filter(l -> l.ticker() != null)
            .map(l -> new FileView.Quoted(l.ticker(), l.currencies().size() == 1 ? l.currencies().get(0) : null)).toList();
    }

    /** Securities of the file that match but that no source has named (yet). */
    private void addMatchesOfTheFile(String query, List<Group> groups) {
        Set<String> present = new HashSet<>();
        groups.forEach(g -> {
            if (g.known != null) present.add(g.known.uuid());
        });
        for (FileView.Known k : file.securities()) {
            if (present.contains(k.uuid())) continue;
            boolean inText = contains(k.name(), query) || contains(k.isin(), query) || contains(k.wkn(), query);
            Group g = new Group(groups.size());
            g.isin = k.isin();
            g.coin = k.coin();
            g.known = k;
            if (inText || rank(query, g).tier() < SearchRanking.REST) groups.add(g);
        }
    }

    private static boolean contains(@Nullable String text, String query) {
        return text != null && !SearchText.fold(query).isEmpty() && SearchText.fold(text).contains(SearchText.fold(query));
    }

    private static SearchRanking rank(String query, Group g) {
        Set<String> names = new LinkedHashSet<>();
        Set<String> tickers = new LinkedHashSet<>();
        g.hits.forEach(h -> {
            names.add(h.name());
            h.listings().forEach(l -> {
                if (l.ticker() != null) tickers.add(l.ticker());
            });
        });
        if (g.known != null) {
            names.add(g.known.name());
            if (g.known.ticker() != null) tickers.add(g.known.ticker());
        }
        return SearchRanking.of(query, names, g.isin, wkn(g), tickers, type(g), g.coin);
    }

    // ---- one hit --------------------------------------------------------------------------------

    /**
     * Exchanges abbreviate in capitals ("VANG FTSE AW USDA") and Yahoo cuts some names off ("Vanguard FTSE
     * All-World UCITS E"); another hit may have the whole one.
     */
    private static String name(List<SourceHit> hits) {
        List<String> names = hits.stream().map(SourceHit::name).toList();
        String name = names.stream().filter(n -> !n.equals(n.toUpperCase(Locale.ROOT))).findFirst().orElse(names.get(0));
        return names.stream().filter(n -> n.startsWith(name)).max(Comparator.comparingInt(String::length)).orElse(name);
    }

    private static @Nullable String wkn(Group g) {
        if (g.known != null && g.known.wkn() != null) return g.known.wkn();
        return g.hits.stream().map(SourceHit::wkn).filter(Objects::nonNull).findFirst().orElse(null);
    }

    private static String type(Group g) {
        return g.hits.stream().map(SourceHit::type).filter(t -> !SecurityTypes.OTHER.equals(t)).findFirst()
            .orElse(g.coin != null ? SecurityTypes.CRYPTO : SecurityTypes.OTHER);
    }

    private SecurityHit toHit(String query, Group g) {
        List<SourceHit> hits = g.hits;
        String wkn = wkn(g);
        List<SecurityListing> listings = venues(query, g, hits).stream().map(v -> listing(g, wkn, v)).toList();
        String ticker = listings.stream().map(SecurityListing::ticker).filter(Objects::nonNull).findFirst().orElse(null);
        HitKey key = g.isin != null ? new HitKey(HitKey.Kind.ISIN, g.isin)
            : g.coin != null ? new HitKey(HitKey.Kind.COIN, g.coin)
            : ticker != null ? new HitKey(HitKey.Kind.TICKER, ticker)
            : g.known != null ? new HitKey(HitKey.Kind.SECURITY, g.known.uuid())
            : new HitKey(HitKey.Kind.TICKER, hits.get(0).name());
        return new SecurityHit(key.toString(), g.known == null ? null : g.known.uuid(),
            g.known != null ? g.known.name() : name(hits), g.isin, wkn, type(g), listings);
    }

    private List<Venue> venues(String query, Group g, List<SourceHit> hits) {
        List<Offered> all = new ArrayList<>();
        hits.forEach(h -> h.listings().forEach(l -> all.add(new Offered(h, l))));
        List<Venue> venues = new ArrayList<>();
        // Listings that state their currency first, so one that does not can take it over from its ticker.
        for (int i = 0; i < all.size(); i++) {
            for (String currency : choices(all.get(i).listing().currencies())) add(venues, all.get(i), currency, i);
        }
        for (int i = 0; i < all.size(); i++) {
            if (all.get(i).listing().currencies().isEmpty()) add(venues, all.get(i), null, i);
        }
        FileView.Known k = g.known;
        if (k != null && k.ticker() != null && venues.stream().noneMatch(v -> k.ticker().equalsIgnoreCase(v.ticker))) {
            venues.add(new Venue(k.ticker(), k.currency(), all.size()));
        }
        String typed = query.trim();
        venues.sort(Comparator.comparing((Venue v) -> !typed.equalsIgnoreCase(v.ticker))
            .thenComparingInt(v -> currencyRank(v.currency)).thenComparingInt(v -> v.position));
        return venues;
    }

    /** CoinGecko quotes a coin in some 50 currencies; the useful ones are the file's own, euro and dollar. */
    private List<String> choices(List<String> stated) {
        if (stated.size() < 2) return stated;
        Set<String> useful = new LinkedHashSet<>();
        if (file.baseCurrency() != null) useful.add(file.baseCurrency());
        useful.add("EUR");
        useful.add("USD");
        useful.retainAll(stated);
        return useful.isEmpty() ? stated.subList(0, 1) : List.copyOf(useful);
    }

    private void add(List<Venue> venues, Offered offered, @Nullable String currency, int position) {
        SourceHit.Listing l = offered.listing();
        List<Venue> same = l.ticker() == null ? List.of() : venues.stream().filter(v -> sameVenue(v, l)
            && (currency == null || currency.equals(v.currency))).toList();
        // With the same ticker in two currencies nobody can tell which one an unstated currency means.
        Venue venue = same.size() == 1 || (!same.isEmpty() && currency != null) ? same.get(0) : null;
        if (venue == null) {
            venue = new Venue(l.ticker(), currency, position);
            venues.add(venue);
        }
        if (venue.exchange == null) {
            venue.exchange = l.exchange();
            venue.exchangeName = l.exchangeName();
        }
        if (l.feed() != null) venue.offers.putIfAbsent(l.feed(), offered);
    }

    private static boolean sameVenue(Venue v, SourceHit.Listing l) {
        if (v.ticker == null || l.ticker() == null) return false;
        return v.ticker.equalsIgnoreCase(l.ticker()) || (v.exchange != null && l.exchange() != null
            && symbolAt(v.ticker, v.exchange).equals(symbolAt(l.ticker(), l.exchange())));
    }

    private int currencyRank(@Nullable String currency) {
        String base = file.baseCurrency();
        if (currency == null) return 3;
        if (currency.equals(base)) return 0;
        return base != null && currency.equals(SUBUNITS.get(base)) ? 1 : 2;
    }

    private SecurityListing listing(Group g, @Nullable String wkn, Venue v) {
        record RankedOffer(QuoteOffer offer, int rank) {}
        List<QuoteOffer> offers = v.offers.entrySet().stream().map(e -> {
            SourceHit.Listing l = e.getValue().listing();
            FeedState state = feeds.of(e.getKey(), l.ticker());
            OfferId id = new OfferId(e.getValue().hit().sourceId(), e.getValue().hit().lookup(), l.ticker(), l.exchange(),
                v.currency, g.isin, wkn);
            return new RankedOffer(new QuoteOffer(id.encode(), e.getKey(), QuoteSourceCatalog.feedName(e.getKey()),
                state.state(), QuoteSourceCatalog.isLive(e.getKey(), l.ticker())), state.rank());
        }).sorted(Comparator.comparingInt(RankedOffer::rank)).map(RankedOffer::offer).toList();
        return new SecurityListing(v.ticker, v.currency, v.exchange, v.exchangeName, offers);
    }
}
