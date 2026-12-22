package dev.folio.service;

import dev.folio.core.model.LiveModels.LiveReport;
import dev.folio.core.model.Nullable;
import dev.folio.core.report.LiveReports;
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

    public LiveService(LivePortfolios portfolios, CalculationService calculations) {
        this.portfolios = portfolios;
        this.calculations = calculations.with(CalculationService.Prices.LIVE);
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
        Instant quotedAt = state.quotes().values().stream().filter(q -> day.held().contains(q.securityUuid()))
            .map(q -> q.quotedAt()).filter(Objects::nonNull).max(Instant::compareTo).orElse(null);
        String status = status(state, asked);
        return new LiveReport(fileId, day.filter(), day.currency(), state.version(), status,
            nextPoll(state, status, focus != null), day.day(), quotedAt, day.totalValue(), day.change(), day.changePct(),
            state.quotes().values().stream().filter(q -> asked.contains(q.securityUuid())).toList(),
            state.gaps().values().stream().filter(g -> asked.contains(g.securityUuid())).toList());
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
