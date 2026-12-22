package dev.folio.core;

import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.QuoteSourceCatalog.Kind;
import dev.folio.core.model.Nullable;
import dev.folio.core.ops.Doc;
import dev.folio.core.report.PlanReports;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
import java.util.stream.IntStream;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.online.QuoteFeed;

/** Whether the closing prices of a security arrive, and if not, why. */
public final class QuoteStatus {

    private QuoteStatus() {}

    /** Weekend plus public holidays: a daily source that is silent for longer has stopped. */
    private static final int STALE_DAYS = 7;
    /** A long weekend: one failed download is nobody's business while the prices are this fresh. */
    private static final int FRESH_DAYS = 4;
    /** Prices kept by hand have no rhythm to go by; a monthly statement is recent enough. */
    private static final int MANUAL_OLD_DAYS = 30;
    private static final int RECENT_PRICES = 12;

    public record SecurityQuoteStatus(
        String uuid,
        @Doc("Feed of the closing prices; null when none was ever set.") @Nullable String feed,
        @Doc("PP's name of that feed.") @Nullable String feedName,
        @Doc("Day of the last closing price.") @Nullable LocalDate lastDate,
        @Doc(value = "`current`; `stale`: the source answers, but its last price is old (more than 7 days, for a source "
            + "with rarer prices three times their usual distance); `error`: the last download failed and the prices are more than 4 days old; `needs-login` / "
            + "`needs-key`: not asked without it; `manual`: prices are entered by hand; `manual-old`: so, and the last one is 30 days old or more; `no-source`: neither a source nor prices.",
            allowed = {"current", "stale", "error", "needs-login", "needs-key", "manual", "manual-old", "no-source"}) String state,
        @Doc("What the source answered (`error` only).") @Nullable String error,
        @Doc("No new prices arrive although somebody needs them: the security is held, on a watchlist, in an active savings plan or an exchange rate.") boolean needsAttention
    ) {}

    /** A download of every security; {@code at} is when it ended. */
    public record LastRefresh(Instant at, int updated, int failed) {}

    public record QuoteStatusReport(
        String fileId,
        @Doc("The last download of all closing prices, nightly or by hand; null when there was none yet.") @Nullable LastRefresh lastRefresh,
        @Doc("When the nightly download runs next; null when it is off (`FOLIO_QUOTE_REFRESH_ENABLED`) or Folio is read-only.") @Nullable Instant nextRefresh,
        @Doc("Every security that is not retired.") List<SecurityQuoteStatus> securities
    ) {}

    /**
     * Securities whose prices count today: held, on a watchlist, in an active savings plan, or an exchange rate (PP
     * converts with those). Files are full of sold ones that nobody ever set to inactive.
     */
    public static Set<Security> used(Client client, LocalDate today) {
        Map<Security, Long> shares = new HashMap<>();
        client.getPortfolios().stream().flatMap(p -> p.getTransactions().stream())
            .filter(t -> !t.getDateTime().toLocalDate().isAfter(today))
            .forEach(t -> shares.merge(t.getSecurity(), t.getType().isPurchase() ? t.getShares() : -t.getShares(), Long::sum));
        Set<Security> used = new HashSet<>();
        shares.forEach((security, held) -> {
            if (held != 0) used.add(security);
        });
        client.getWatchlists().forEach(w -> used.addAll(w.getSecurities()));
        client.getPlans().stream().filter(p -> p.getSecurity() != null && PlanReports.isActive(p, today))
            .forEach(p -> used.add(p.getSecurity()));
        client.getSecurities().stream().filter(Security::isExchangeRate).forEach(used::add);
        return used;
    }

    /**
     * @param used  whether somebody needs the prices, see {@link #used}
     * @param error what the feed answered in the last download, null when that worked
     */
    public static SecurityQuoteStatus of(Security security, boolean used, Predicate<String> feedReady, @Nullable String error, LocalDate today) {
        String feed = trimToNull(security.getFeed());
        List<SecurityPrice> prices = security.getPrices();
        LocalDate last = prices.isEmpty() ? null : prices.get(prices.size() - 1).getDate();
        // Like the download: PP's sample tickers work without a login.
        boolean ready = feed == null || feedReady.test(feed)
            || QuoteSourceCatalog.PP.equals(feed) && !QuoteSourceCatalog.ppNeedsLogin(security.getTickerSymbol());
        String state = state(feed, prices, last, ready, error, today);
        return new SecurityQuoteStatus(security.getUUID(), feed, feed == null ? null : QuoteSourceCatalog.feedName(feed), last, state,
            "error".equals(state) ? error : null, used && !"current".equals(state) && !"manual".equals(state));
    }

    private static String state(@Nullable String feed, List<SecurityPrice> prices, @Nullable LocalDate last,
                                boolean ready, @Nullable String error, LocalDate today) {
        long age = last == null ? Long.MAX_VALUE : ChronoUnit.DAYS.between(last, today);
        if (feed == null || QuoteFeed.MANUAL.equals(feed)) {
            if (last == null) return "no-source";
            return age >= MANUAL_OLD_DAYS ? "manual-old" : "manual";
        }
        if (!ready) {
            boolean login = QuoteSourceCatalog.forFeed(feed).filter(s -> s.kind() == Kind.ACCOUNT).isPresent();
            return login ? "needs-login" : "needs-key";
        }
        if (error != null && age > FRESH_DAYS) return "error";
        return age > staleAfter(prices) ? "stale" : "current";
    }

    /** Funds and price indices are quoted weekly or monthly, so their own rhythm counts. */
    private static long staleAfter(List<SecurityPrice> prices) {
        List<SecurityPrice> recent = prices.subList(Math.max(0, prices.size() - RECENT_PRICES), prices.size());
        long[] gaps = IntStream.range(1, recent.size())
            .mapToLong(i -> ChronoUnit.DAYS.between(recent.get(i - 1).getDate(), recent.get(i).getDate())).sorted().toArray();
        return gaps.length < 3 ? STALE_DAYS : Math.max(STALE_DAYS, 3 * gaps[gaps.length / 2]);
    }
}
