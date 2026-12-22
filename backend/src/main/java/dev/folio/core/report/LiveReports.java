package dev.folio.core.report;

import static dev.folio.core.PpNumberUtil.quoteValue;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.PriceChange;
import dev.folio.core.live.LiveClient;
import dev.folio.core.live.Quote;
import dev.folio.core.live.Quote.Bar;
import dev.folio.core.model.LiveModels.LiveBar;
import dev.folio.core.model.LiveModels.LiveDay;
import dev.folio.core.model.LiveModels.LivePoint;
import dev.folio.core.model.LiveModels.LiveQuote;
import dev.folio.core.model.LiveModels.LiveSecurityDay;
import dev.folio.core.model.LiveModels.SecurityName;
import dev.folio.core.model.Nullable;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;
import java.util.stream.LongStream;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.snapshot.ClientSnapshot;

/** What the last trading day did to a selection. {@link ContributorReports} says which securities did it. */
public final class LiveReports {

    /** Minutes between two points: five for a trading day, more for one around the clock. */
    private static final List<Integer> STEPS = List.of(5, 10, 15, 30);
    private static final int MOST_POINTS = 150;

    /** @param held uuids of the securities the selection holds today */
    public record Day(String filter, String currency, LocalDate day, double totalValue, double change, Double changePct,
                      Set<String> held) {}

    private LiveReports() {}

    public static Day day(String fileId, Client rawClient, String filter, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        LocalDate today = LocalDate.now();
        ClientSnapshot snapshot = ClientSnapshot.create(scope.client(), scope.converter(), today);
        DayChange change = DayChange.upTo(scope, today);
        return new Day(scope.filter(), scope.currency(), change.date(),
            round2(PpNumberUtil.money(snapshot.getMonetaryAssets())), round2(change.amount()), change.pct(),
            uuids(snapshot));
    }

    /**
     * How the selection got to its change of the day. PP values every moment, with the price each security had then;
     * before its first trade that is the close of the day before.
     *
     * @param quotes the live quotes by uuid
     */
    public static LiveDay curve(String fileId, long version, LiveClient live, Map<String, Quote> quotes, String filter,
                                String requestedCurrency) {
        Day day = live.read(client -> day(fileId, client, filter, requestedCurrency));
        Map<String, List<Bar>> bars = new TreeMap<>();
        Set<String> without = new HashSet<>();
        quotes.forEach((uuid, quote) -> {
            if (!day.held().contains(uuid) || !quote.price().getDate().equals(day.day())) return;
            if (quote.bars().isEmpty()) without.add(uuid);
            else bars.put(uuid, quote.bars());
        });
        if (bars.isEmpty()) {
            return new LiveDay(fileId, day.filter(), day.currency(), version, day.day(), null, List.of(), List.of());
        }

        List<Instant> times = times(bars.values());
        List<Map<String, Long>> moments = moments(bars, times);
        // Until its first trade a security counts with the close before.
        live.read(client -> {
            for (Security s : client.getSecurities()) {
                if (bars.containsKey(s.getUUID())) moments.get(0).computeIfAbsent(s.getUUID(), uuid -> closeBefore(s, day.day()));
            }
            return null;
        });
        List<DayChange> changes = live.replay(day.day(), moments, client -> {
            ReportScope scope = ReportScope.of(fileId, client, filter, requestedCurrency);
            return () -> DayChange.on(scope, day.day());
        });
        List<LivePoint> points = new ArrayList<>();
        for (int i = 0; i < changes.size(); i++) {
            DayChange c = changes.get(i);
            points.add(new LivePoint(i < times.size() ? times.get(i) : end(bars.keySet(), quotes),
                round2(c.total()), round2(c.amount()), c.pct()));
        }
        DayChange now = changes.get(changes.size() - 1);
        return new LiveDay(fileId, day.filter(), day.currency(), version, day.day(), round2(now.total() - now.amount()), points,
            live.read(client -> client.getSecurities().stream().filter(s -> without.contains(s.getUUID()))
                .map(s -> new SecurityName(s.getUUID(), s.getName())).toList()));
    }

    /** {@code answer} is what the source sent for {@code quote}; both null without a live quote. Empty for an unknown uuid. */
    public static Optional<LiveSecurityDay> security(String fileId, Client client, String uuid, long version,
                                                     @Nullable LiveQuote quote, @Nullable Quote answer) {
        return client.getSecurities().stream().filter(s -> s.getUUID().equals(uuid)).findFirst().map(s -> {
            if (quote == null || answer == null) {
                return new LiveSecurityDay(fileId, uuid, version, null, null, null, null, null, null, List.of());
            }
            SecurityPrice close = PriceChange.of(s, quote.date()).previous();
            return new LiveSecurityDay(fileId, uuid, version, quote, close == null ? null : quoteValue(close.getValue()),
                edge(answer, answer.price().getHigh(), true), edge(answer, answer.price().getLow(), false), answer.opensAt(), answer.closesAt(),
                answer.bars().stream().map(b -> new LiveBar(b.time(), quoteValue(b.price()))).toList());
        });
    }

    /**
     * Highest or lowest price of the day: what the source states, widened by the course and the price itself, since
     * the source may update them at different times. Null when it has neither a figure nor a course.
     */
    private static @Nullable Double edge(Quote answer, long stated, boolean highest) {
        if (stated <= 0 && answer.bars().isEmpty()) return null;
        LongStream course = answer.bars().stream().mapToLong(Bar::price);
        LongStream prices = LongStream.concat(course, LongStream.of(stated, answer.price().getValue())).filter(p -> p > 0);
        return quoteValue((highest ? prices.max() : prices.min()).orElseThrow());
    }

    /** Even steps from the first trade until just before the last one; the newest quotes follow as a point of their own. */
    private static List<Instant> times(Collection<List<Bar>> bars) {
        Instant first = bars.stream().map(b -> b.get(0).time()).min(Instant::compareTo).orElseThrow();
        Instant last = bars.stream().map(b -> b.get(b.size() - 1).time()).max(Instant::compareTo).orElseThrow();
        long minutes = STEPS.stream().filter(m -> Duration.between(first, last).toMinutes() / m <= MOST_POINTS).findFirst()
            .orElse(STEPS.get(STEPS.size() - 1));
        long step = Duration.ofMinutes(minutes).toSeconds();
        List<Instant> times = new ArrayList<>();
        for (long t = Math.floorDiv(first.getEpochSecond(), step) * step; times.isEmpty() || t < last.getEpochSecond(); t += step) {
            times.add(Instant.ofEpochSecond(t));
        }
        return times;
    }

    private static List<Map<String, Long>> moments(Map<String, List<Bar>> bars, List<Instant> times) {
        List<Map<String, Long>> moments = new ArrayList<>();
        times.forEach(t -> moments.add(new HashMap<>()));
        bars.forEach((uuid, course) -> {
            int next = 0;
            Long before = null;
            for (int i = 0; i < times.size(); i++) {
                Long price = before;
                while (next < course.size() && !course.get(next).time().isAfter(times.get(i))) price = course.get(next++).price();
                if (price != null && !price.equals(before)) moments.get(i).put(uuid, price);
                before = price;
            }
        });
        return moments;
    }

    private static @Nullable Long closeBefore(Security security, LocalDate day) {
        SecurityPrice close = security.getSecurityPrice(day.minusDays(1));
        return close.getValue() > 0 && close.getDate().isBefore(day) ? close.getValue() : null;
    }

    private static Instant end(Set<String> uuids, Map<String, Quote> quotes) {
        return uuids.stream().map(quotes::get).map(q -> {
            Instant bar = q.bars().get(q.bars().size() - 1).time();
            return q.quotedAt() != null && q.quotedAt().isAfter(bar) ? q.quotedAt() : bar;
        }).max(Instant::compareTo).orElseThrow();
    }

    /** Uuids of the securities the whole file holds today. */
    public static Set<String> held(Client client) {
        ReportScope scope = ReportScope.of("", client, null, null);
        return uuids(ClientSnapshot.create(scope.client(), scope.converter(), LocalDate.now()));
    }

    private static Set<String> uuids(ClientSnapshot snapshot) {
        return snapshot.getJointPortfolio().getPositionsBySecurity().keySet().stream().map(Security::getUUID)
            .collect(Collectors.toUnmodifiableSet());
    }
}
