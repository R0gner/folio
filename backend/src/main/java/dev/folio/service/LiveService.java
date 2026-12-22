package dev.folio.service;

import dev.folio.core.model.LiveModels.LiveDay;
import dev.folio.core.model.LiveModels.LiveQuote;
import dev.folio.core.model.LiveModels.LiveReport;
import dev.folio.core.model.LiveModels.LiveSecurityDay;
import dev.folio.core.model.LiveModels.LiveSettings;
import dev.folio.core.model.LiveModels.YahooAnswer;
import dev.folio.core.model.LiveModels.YahooOffer;
import dev.folio.core.model.Nullable;
import dev.folio.core.report.LiveReports;
import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/** The live state of a portfolio as the web UI and agents ask for it; asking is what makes Folio load quotes. */
public final class LiveService {

    private static final int REFRESHING_SECONDS = 2;
    /** Also while every market is closed: the file or its sources can change meanwhile. */
    private static final Duration LONGEST_POLL = Duration.ofMinutes(30);

    private final LivePortfolios portfolios;
    private final CalculationService calculations;
    private final LiveSettingsService settings;
    private final YahooOfferService yahoo;

    public LiveService(LivePortfolios portfolios, CalculationService calculations, LiveSettingsService settings,
                       YahooOfferService yahoo) {
        this.portfolios = portfolios;
        this.calculations = calculations.with(CalculationService.Prices.LIVE);
        this.settings = settings;
        this.yahoo = yahoo;
    }

    /**
     * Answers at once with the quotes there are. {@code securities} are uuids to load besides the held ones (e.g. of a
     * watchlist), {@code focus} the one whose page is open.
     */
    public LiveReport report(String fileId, String filter, String currency, Collection<String> securities,
                             @Nullable String focus) {
        LivePortfolios.State state = portfolios.refresh(fileId, securities, focus);
        LiveReports.Day day = calculations.getLiveDay(fileId, filter, currency);

        Set<String> asked = new HashSet<>(securities);
        if (focus != null) asked.add(focus);
        asked.addAll(day.held());
        Instant quotedAt = newestQuote(state.quotes().values(), day);
        String status = settings.enabled() ? status(state, asked) : "off";
        return new LiveReport(fileId, day.filter(), day.currency(), state.version(), status,
            nextPoll(state, status, focus != null), day.day(), quotedAt, day.totalValue(), day.change(), day.changePct(),
            state.quotes().values().stream().anyMatch(q -> q.hasCurve() && q.date().equals(day.day()) && day.held().contains(q.securityUuid())),
            state.quotes().values().stream().filter(q -> asked.contains(q.securityUuid())).toList(),
            state.gaps().values().stream().filter(g -> asked.contains(g.securityUuid())).toList());
    }

    /** The course of the day with the quotes loaded so far; {@link #report} is what loads them. */
    public LiveDay day(String fileId, String filter, String currency) {
        return calculations.getLiveCurve(fileId, filter, currency);
    }

    /** The course of the day of one security; like {@link #report} with it as {@code focus}. */
    public LiveSecurityDay security(String fileId, String uuid) {
        LiveQuote quote = portfolios.refresh(fileId, List.of(), uuid).quotes().get(uuid);
        return calculations.getLiveSecurity(fileId, uuid, quote);
    }

    public LiveSettings settings() {
        return settings.get();
    }

    public LiveSettings setEnabled(boolean enabled) throws IOException {
        return settings.setEnabled(enabled);
    }

    public YahooOffer yahooOffer(String fileId) throws IOException {
        return yahoo.offer(fileId);
    }

    public YahooAnswer answerYahooOffer(String fileId, List<String> securityUuids) throws IOException {
        return yahoo.answer(fileId, securityUuids);
    }

    /** Only of the day itself: a fund's price of yesterday can be published today. */
    static @Nullable Instant newestQuote(Collection<LiveQuote> quotes, LiveReports.Day day) {
        return quotes.stream().filter(q -> day.held().contains(q.securityUuid()) && q.date().equals(day.day()))
            .map(LiveQuote::quotedAt).filter(Objects::nonNull).max(Instant::compareTo).orElse(null);
    }

    private static String status(LivePortfolios.State state, Set<String> asked) {
        if (state.pending().stream().anyMatch(asked::contains)) return "refreshing";
        if (state.quotes().keySet().stream().noneMatch(asked::contains)) return "unavailable";
        return state.open().stream().anyMatch(asked::contains) ? "live" : "closed";
    }

    private static int nextPoll(LivePortfolios.State state, String status, boolean focused) {
        if ("refreshing".equals(status)) return REFRESHING_SECONDS;
        Duration pace = focused ? LivePortfolios.FOCUS_PACE : LivePortfolios.PACE;
        Duration wait = state.idle().compareTo(pace) < 0 ? pace : state.idle();
        return (int) (wait.compareTo(LONGEST_POLL) > 0 ? LONGEST_POLL : wait).toSeconds();
    }
}
