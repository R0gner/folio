package dev.folio.core.report;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.BenchmarkSeries;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.snapshot.PerformanceIndex;

/** Securities as comparison lines of a performance index: PP's own series, buy and hold in the report currency. */
public final class BenchmarkReports {

    /** More lines cannot be told apart on a phone. */
    public static final int MAX = 3;

    private BenchmarkReports() {}

    /** The securities in the order given; fails on an unknown one and on more than {@link #MAX}. */
    public static List<Security> resolve(Client client, List<String> securityUuids) {
        if (securityUuids.size() > MAX) {
            throw new CoreValidationException("At most " + MAX + " benchmarks at a time, not " + securityUuids.size() + ".");
        }
        return securityUuids.stream()
            .map(uuid -> client.getSecurities().stream()
                .filter(s -> s.getUUID().equals(uuid))
                .findFirst()
                .orElseThrow(() -> new CoreValidationException(ErrorCode.INSTRUMENT_NOT_FOUND,
                    Map.of("uuid", String.valueOf(uuid)), "No instrument with uuid '" + uuid + "' to compare with.")))
            .toList();
    }

    static List<BenchmarkSeries> series(PerformanceIndex index, List<Security> securities) {
        return securities.stream().map(security -> series(index, security)).toList();
    }

    private static BenchmarkSeries series(PerformanceIndex index, Security security) {
        LocalDate[] days = index.getDates();
        List<Double> values = new ArrayList<>(Collections.nCopies(days.length, null));
        PerformanceIndex benchmark = PerformanceIndex.forSecurity(index, security);
        LocalDate[] dates = benchmark.getDates();
        LocalDate lastDate = null;
        // PP answers with a single point when the security has no prices in the period.
        if (dates.length > 1 && days.length > 0) {
            double[] accumulated = benchmark.getAccumulatedPercentage();
            int offset = (int) ChronoUnit.DAYS.between(days[0], dates[0]);
            for (int i = 0; i < dates.length; i++) {
                int day = offset + i;
                if (day >= 0 && day < days.length) values.set(day, PpNumberUtil.rate(accumulated[i]));
            }
            lastDate = dates[dates.length - 1];
        }
        return new BenchmarkSeries(security.getUUID(), security.getName(), lastDate, Collections.unmodifiableList(values));
    }
}
