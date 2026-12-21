package dev.folio.core.report;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.Contributor;
import dev.folio.core.model.CoreModels.ContributorsReport;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.List;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.MoneyCollectors;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceRecord;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import name.abuchen.portfolio.util.Interval;

/** Gain and return of every security in a period: who made the result. */
public final class ContributorReports {

    private ContributorReports() {}

    public static ContributorsReport contributors(String fileId, Client rawClient, String filter,
                                                  LocalDate from, LocalDate to, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Interval interval = scope.interval(from, to);
        Money total = new ClientPerformanceSnapshot(scope.client(), scope.converter(), interval).getAbsoluteDelta();
        List<LazySecurityPerformanceRecord> records =
            LazySecurityPerformanceSnapshot.create(scope.client(), scope.converter(), interval).getRecords();
        Money securities = records.stream().map(LazySecurityPerformanceRecord::getDelta)
            .collect(MoneyCollectors.sum(scope.currency()));

        List<Contributor> contributors = records.stream()
            .sorted(Comparator.comparingLong((LazySecurityPerformanceRecord r) -> r.getDelta().getAmount()).reversed()
                .thenComparing(LazySecurityPerformanceRecord::getSecurityName))
            .map(r -> new Contributor(
                r.getSecurity().getUUID(),
                r.getSecurityName(),
                PpNumberUtil.money(r.getDelta()),
                PpNumberUtil.rate(r.getTrueTimeWeightedRateOfReturn()),
                r.getSharesHeld() == 0L))
            .toList();

        return new ContributorsReport(fileId, scope.filter(), scope.currency(), interval.getStart(), interval.getEnd(),
            PpNumberUtil.money(total),
            PpNumberUtil.money(securities),
            PpNumberUtil.money(total.subtract(securities)),
            contributors);
    }
}
