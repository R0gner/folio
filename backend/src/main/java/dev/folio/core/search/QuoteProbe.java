package dev.folio.core.search;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.CoreModels.PricePoint;
import dev.folio.core.model.Nullable;
import dev.folio.core.model.SearchModels.QuotePreview;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.impl.YahooFinanceQuoteFeed;

/** Downloads the recent quotes of an offer through the feed the security would get; saves nothing. */
public final class QuoteProbe {

    static final int MONTHS = 3;

    /** Further apart than any security moves in {@link #RECENT_DAYS}, splits aside. */
    private static final double LARGEST_FACTOR = 2;
    private static final int RECENT_DAYS = 30;

    /** Downloads the quotes of a listing; replaceable, so tests need no network. */
    @FunctionalInterface
    public interface Download {
        QuotePreview fetch(String offerId, OfferId offer, SourceHit.Listing listing) throws Exception;
    }

    /** The only currencies PP's Yahoo feed converts into each other, to the one of the security. */
    private static final Set<String> CONVERTED = Set.of("GBP", "GBX");

    /** Yahoo's chart answer names the unit of its prices, its search does not. */
    private static final Pattern CHART_CURRENCY = Pattern.compile("\"currency\"\\s*:\\s*\"([A-Za-z]{3})\"");

    private QuoteProbe() {}

    /** @throws Exception when the feed refuses the request; errors it reports itself are in the preview */
    public static QuotePreview fetch(String offerId, OfferId offer, SourceHit.Listing listing) throws Exception {
        Client scratch = new Client();
        Security security = listing.item().create(scratch);
        // Without a stated currency the feed must not convert anything: the raw unit is what is looked for.
        security.setCurrencyCode(offer.currency());
        LocalDate from = LocalDate.now().minusMonths(MONTHS);
        // PP's feeds load from the last known price on; without one they download ten years.
        security.addPrice(new SecurityPrice(from, Values.Quote.factorize(1)));
        QuoteFeed feed = Factory.getQuoteFeedProvider(security.getFeed());
        QuoteFeedData data = feed.getHistoricalQuotes(security, true);

        List<PricePoint> prices = new ArrayList<>();
        data.getLatestPrices().stream().filter(p -> !p.getDate().isBefore(from))
            .sorted(Comparator.comparing(SecurityPrice::getDate))
            .forEach(p -> prices.add(new PricePoint(p.getDate(), PpNumberUtil.quoteValue(p.getValue()))));
        List<String> errors = data.getErrors().stream().map(QuoteProbe::message).toList();
        return new QuotePreview(offerId, security.getFeed(), unit(offer.currency(), statedBy(security.getFeed(), data)), prices.size(),
            prices.isEmpty() ? null : prices.get(0).date(), prices.isEmpty() ? null : prices.get(prices.size() - 1).date(),
            prices, errors);
    }

    /** Whether the feed says which unit its quotes are in; all others deliver what the listing states. */
    public static boolean statesUnit(@Nullable String feed) {
        return YahooFinanceQuoteFeed.ID.equals(feed);
    }

    /**
     * The currency a security must have so that its quotes mean what they say. Where listing and feed disagree the
     * feed decides: its numbers are stored as they come (ZAR against ZAc is a factor of 100). Only between pounds
     * and pence PP converts them to the currency of the listing.
     */
    public static @Nullable String unit(@Nullable String listed, @Nullable String byFeed) {
        if (byFeed == null) return listed;
        return listed != null && CONVERTED.contains(listed) && CONVERTED.contains(byFeed) ? listed : byFeed;
    }

    /** Whether prices the feed states in {@code stated} mean what they say for a security in {@code listed}. */
    public static boolean fits(@Nullable String listed, @Nullable String stated) {
        return listed != null && listed.equals(unit(listed, SearchText.currency(stated)));
    }

    /**
     * Whether {@code quoted} can be a price of the security whose close {@code stored} is. Far apart in time nothing
     * can be said, so that passes.
     */
    public static boolean plausible(SecurityPrice stored, LocalDate day, double quoted) {
        if (stored.getValue() <= 0 || Math.abs(ChronoUnit.DAYS.between(stored.getDate(), day)) > RECENT_DAYS) return true;
        double factor = quoted / PpNumberUtil.quoteValue(stored.getValue());
        return factor <= LARGEST_FACTOR && factor >= 1 / LARGEST_FACTOR;
    }

    public static QuotePreview failed(String offerId, OfferId offer, String feed, String error) {
        return new QuotePreview(offerId, feed, offer.currency(), 0, null, null, List.of(), List.of(error));
    }

    /** PP's message without credentials; several of its feed errors have none. */
    public static String message(Throwable e) {
        String text = e.getMessage() != null && !e.getMessage().isBlank() ? e.getMessage() : e.getClass().getSimpleName();
        return QuoteSourceCatalog.redact(text);
    }

    private static @Nullable String statedBy(String feed, QuoteFeedData data) {
        if (!statesUnit(feed)) return null;
        return data.getResponses().stream().map(r -> chartCurrency(r.getContent())).filter(Objects::nonNull)
            .findFirst().orElse(null);
    }

    static @Nullable String chartCurrency(@Nullable String json) {
        Matcher m = json == null ? null : CHART_CURRENCY.matcher(json);
        return m != null && m.find() ? SearchText.currency(m.group(1)) : null;
    }
}
