package dev.folio.core.report;

import dev.folio.core.ClientFilters;
import dev.folio.core.ClientViews;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.Benchmark;
import dev.folio.core.model.CoreModels.BenchmarkSeries;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.snapshot.PerformanceIndex;

/**
 * Comparison lines of a performance index, all of them PP's own series in the report currency: a security (buy and
 * hold), or a part of the portfolio, which like in PP does not depend on the filter of the line it is compared with.
 */
public final class BenchmarkReports {

    /** More lines cannot be told apart on a phone. */
    public static final int MAX = 3;

    /** The unfiltered portfolio. */
    private static final String WHOLE_PORTFOLIO = "all";
    /** After a depot's uuid: together with its reference account. */
    private static final String WITH_ACCOUNT = ":with-account";

    private BenchmarkReports() {}

    /** One line: what it is, and PP's index for it over the days and in the currency of the main one. */
    public record Resolved(Benchmark benchmark, Function<PerformanceIndex, PerformanceIndex> index) {}

    /** What the ids stand for, in the order given; fails on an unknown one and on more than {@link #MAX}. */
    public static List<Resolved> resolve(Client client, List<String> ids) {
        if (ids.size() > MAX) {
            throw new CoreValidationException("At most " + MAX + " benchmarks at a time, not " + ids.size() + ".");
        }
        return ids.stream()
            .map(id -> find(client, id).orElseThrow(() -> new CoreValidationException(ErrorCode.BENCHMARK_NOT_FOUND,
                Map.of("id", String.valueOf(id)), "Nothing with id '" + id + "' to compare with.")))
            .toList();
    }

    /** Empty when the file has it no longer. */
    public static Optional<Resolved> find(Client client, String id) {
        if (WHOLE_PORTFOLIO.equals(id)) {
            return part(id, "PORTFOLIO", "", main -> PerformanceIndex.forClient(client, main.getCurrencyConverter(),
                main.getReportInterval(), new ArrayList<>()));
        }
        if (id.contains(":")) {
            return id.endsWith(WITH_ACCOUNT)
                ? depotWithAccount(client, id, id.substring(0, id.length() - WITH_ACCOUNT.length()))
                : category(client, id);
        }
        for (Security security : client.getSecurities()) {
            if (id.equals(security.getUUID())) {
                return part(id, "SECURITY", security.getName(), main -> PerformanceIndex.forSecurity(main, security));
            }
        }
        for (Portfolio depot : client.getPortfolios()) {
            if (id.equals(depot.getUUID())) {
                return part(id, "DEPOT", depot.getName(), main -> PerformanceIndex.forPortfolio(client,
                    main.getCurrencyConverter(), depot, main.getReportInterval(), new ArrayList<>()));
            }
        }
        for (Account account : client.getAccounts()) {
            if (id.equals(account.getUUID())) {
                return part(id, "ACCOUNT", account.getName(), main -> PerformanceIndex.forAccount(client,
                    main.getCurrencyConverter(), account, main.getReportInterval(), new ArrayList<>()));
            }
        }
        return ClientFilters.list(client).stream().filter(g -> id.equals(g.uuid()) && g.usable()).findFirst()
            .flatMap(group -> part(id, "GROUP", group.name(), main -> PerformanceIndex.forClient(
                ClientViews.applyFilter(client, id), main.getCurrencyConverter(), main.getReportInterval(), new ArrayList<>())));
    }

    private static Optional<Resolved> depotWithAccount(Client client, String id, String uuid) {
        return client.getPortfolios().stream()
            .filter(p -> uuid.equals(p.getUUID()) && p.getReferenceAccount() != null).findFirst()
            .flatMap(depot -> part(id, "DEPOT_WITH_ACCOUNT", depot.getName() + " + " + depot.getReferenceAccount().getName(),
                main -> PerformanceIndex.forPortfolioPlusAccount(client, main.getCurrencyConverter(), depot,
                    main.getReportInterval(), new ArrayList<>())));
    }

    private static Optional<Resolved> category(Client client, String id) {
        int separator = id.indexOf(':');
        Taxonomy taxonomy = client.getTaxonomy(id.substring(0, separator));
        Classification category = taxonomy == null ? null : taxonomy.getClassificationById(id.substring(separator + 1));
        if (category == null || category.getParent() == null) return Optional.empty();
        return part(id, "CATEGORY", category.getName(), main -> PerformanceIndex.forClassification(client,
            main.getCurrencyConverter(), category, main.getReportInterval(), new ArrayList<>()));
    }

    private static Optional<Resolved> part(String id, String kind, String name,
                                           Function<PerformanceIndex, PerformanceIndex> index) {
        return Optional.of(new Resolved(new Benchmark(id, kind, name == null ? "" : name), index));
    }

    static List<BenchmarkSeries> series(PerformanceIndex main, List<Resolved> benchmarks) {
        return benchmarks.stream().map(b -> series(main, b)).toList();
    }

    private static BenchmarkSeries series(PerformanceIndex main, Resolved resolved) {
        Benchmark benchmark = resolved.benchmark();
        LocalDate[] days = main.getDates();
        List<Double> values = new ArrayList<>(Collections.nCopies(days.length, null));
        PerformanceIndex index = resolved.index().apply(main);
        LocalDate[] dates = index.getDates();
        boolean security = "SECURITY".equals(benchmark.kind());
        // PP answers with a single point when a security has no prices in the period.
        int from = security ? (dates.length > 1 ? 0 : dates.length) : firstDay(index);
        int to = security ? dates.length - 1 : lastDay(index);
        LocalDate lastDate = null;
        if (from <= to && days.length > 0) {
            double[] accumulated = index.getAccumulatedPercentage();
            int offset = (int) ChronoUnit.DAYS.between(days[0], dates[0]);
            for (int i = from; i <= to; i++) {
                int day = offset + i;
                if (day >= 0 && day < days.length) values.set(day, PpNumberUtil.rate(accumulated[i]));
            }
            lastDate = dates[to];
        }
        return new BenchmarkSeries(benchmark.id(), benchmark.kind(), benchmark.name(), lastDate,
            Collections.unmodifiableList(values));
    }

    /** PP's index covers the whole period: before its first booking and once it is empty a part stands still. */
    private static int firstDay(PerformanceIndex index) {
        int day = 0;
        while (day < index.getDates().length && isEmpty(index, day)) day++;
        return day;
    }

    private static int lastDay(PerformanceIndex index) {
        int day = index.getDates().length - 1;
        while (day >= 0 && isEmpty(index, day)) day--;
        return day;
    }

    private static boolean isEmpty(PerformanceIndex index, int day) {
        return index.getTotals()[day] == 0
            && index.getInboundTransferals()[day] == 0 && index.getOutboundTransferals()[day] == 0;
    }
}
