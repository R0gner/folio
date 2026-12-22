package dev.folio.core.report;

import dev.folio.core.model.CoreModels.OverviewReport;
import dev.folio.core.model.CoreModels.PerformanceReport;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.snapshot.PerformanceIndex;

/**
 * The reports built on PP's {@link PerformanceIndex} of one selection. The index is nearly all of their cost, so
 * they are computed together from one. Only these finished DTOs may be kept: the index fills in values lazily
 * without synchronization and references the whole {@code Client}.
 */
public record PeriodReports(OverviewReport overview, PerformanceReport performance) {

    public static PeriodReports of(String fileId, Client rawClient, String filter,
                                   LocalDate from, LocalDate to, String requestedCurrency,
                                   List<String> benchmarks) {
        List<Security> compared = BenchmarkReports.resolve(rawClient, benchmarks);
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        PerformanceIndex index = PerformanceIndex.forClient(
            scope.client(), scope.converter(), scope.interval(from, to), new ArrayList<>());
        return new PeriodReports(OverviewReports.overview(scope, index),
            PerformanceReports.performance(scope, index, compared));
    }
}
