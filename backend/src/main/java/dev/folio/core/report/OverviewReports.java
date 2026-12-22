package dev.folio.core.report;

import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.AllocationSlice;
import dev.folio.core.model.CoreModels.AllocationSummary;
import dev.folio.core.model.CoreModels.OverviewKpis;
import dev.folio.core.model.CoreModels.OverviewReport;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.stream.LongStream;
import name.abuchen.portfolio.math.Risk;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.snapshot.AssetCategory;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.CategoryType;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.GroupByTaxonomy;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.util.Interval;

/** Overview KPIs and the default allocation donut. */
final class OverviewReports {

    /** Equal values by id: PP's own order differs from load to load. */
    private static final Comparator<AllocationSlice> BY_VALUE =
        Comparator.comparingDouble(AllocationSlice::value).reversed().thenComparing(AllocationSlice::id);

    private static final List<String> PREFERRED_OVERVIEW_TAXONOMY_KEYWORDS = List.of(
        "wertpapierart", "asset", "anlagekategorien"
    );

    private OverviewReports() {}

    /** PP's dashboard widget "Turnover rate". PP answers 0 % where there is no value to compare with. */
    private static Double turnoverRate(PerformanceIndex index) {
        double averageValue = LongStream.of(index.getTotals()).average().orElse(0);
        if (averageValue <= 0) return null;
        long bought = LongStream.of(index.getBuys()).sum();
        long sold = LongStream.of(index.getSells()).sum();
        return PpNumberUtil.rate(Math.min(bought, sold) / averageValue);
    }

    static OverviewReport overview(ReportScope scope, PerformanceIndex index) {
        Interval interval = index.getReportInterval();
        ClientSnapshot endSnapshot = ClientSnapshot.create(scope.client(), scope.converter(), interval.getEnd());

        double totalValue = PpNumberUtil.money(endSnapshot.getMonetaryAssets());
        double securitiesValue = PpNumberUtil.money(endSnapshot.getJointPortfolio().getValue());
        double cashValue = ReportSupport.cashValue(endSnapshot);

        long[] investedArr = index.calculateAbsoluteInvestedCapital();
        double investedCapital = investedArr.length > 0
            ? PpNumberUtil.amount(investedArr[investedArr.length - 1])
            : 0.0;

        // As in PP's widgets "Absolute change" and "Performance neutral transfers"; the first entry is the day before.
        long[] totals = index.getTotals();
        long transfers = Arrays.stream(index.getTransferals()).skip(1).sum();

        Optional<ClientPerformanceSnapshot> perfSnapOpt = index.getClientPerformanceSnapshot();
        double absoluteGain = 0.0;
        double realizedGain = 0.0;
        double unrealizedGain = 0.0;
        double dividends = 0.0;
        double interest = 0.0;
        double taxes = 0.0;
        double fees = 0.0;

        if (perfSnapOpt.isPresent()) {
            ClientPerformanceSnapshot ps = perfSnapOpt.get();
            absoluteGain = PpNumberUtil.money(ps.getAbsoluteDelta());
            realizedGain = PpNumberUtil.money(ps.getValue(CategoryType.REALIZED_CAPITAL_GAINS));
            unrealizedGain = PpNumberUtil.money(ps.getValue(CategoryType.CAPITAL_GAINS));
            taxes = PpNumberUtil.money(ps.getValue(CategoryType.TAXES));
            fees = PpNumberUtil.money(ps.getValue(CategoryType.FEES));

            // Gross per booking (like GroupEarningsByAccount), but converted into the reporting currency:
            // GroupEarningsByAccount sums in each account's own currency.
            for (TransactionPair<?> pair : ps.getEarnings()) {
                if (!(pair.getTransaction() instanceof AccountTransaction tx)) continue;
                double gross = PpNumberUtil.money(
                    scope.converter().convert(tx.getDateTime().toLocalDate(), tx.getGrossValue()));
                switch (tx.getType()) {
                    case DIVIDENDS -> dividends += gross;
                    case INTEREST -> interest += gross;
                    case INTEREST_CHARGE -> interest -= gross;
                    default -> { }
                }
            }
        }

        DayChange dayChange = DayChange.upTo(scope, interval.getEnd());

        Risk.Drawdown drawdown = index.getDrawdown();
        Risk.Volatility volatility = index.getVolatility();

        OverviewKpis kpis = new OverviewKpis(
            round2(totalValue),
            round2(securitiesValue),
            round2(cashValue),
            round2(investedCapital),
            round2(PpNumberUtil.amount(totals[totals.length - 1] - totals[0])),
            round2(PpNumberUtil.amount(transfers)),
            round2(absoluteGain),
            round2(unrealizedGain),
            round2(realizedGain),
            round2(dividends),
            round2(interest),
            round2(taxes),
            round2(fees),
            PpNumberUtil.rate(index.getFinalAccumulatedPercentage()),
            PpNumberUtil.rate(index.getFinalAccumulatedAnnualizedPercentage()),
            PpNumberUtil.rate(index.getPerformanceIRR()),
            drawdown != null ? PpNumberUtil.rate(-Math.abs(drawdown.getMaxDrawdown())) : null,
            volatility != null ? PpNumberUtil.rate(volatility.getStandardDeviation()) : null,
            turnoverRate(index),
            round2(dayChange.amount()),
            dayChange.pct(),
            dayChange.date()
        );

        AllocationSummary allocation = buildAllocation(scope.rawClient(), endSnapshot, totalValue);

        return new OverviewReport(
            scope.fileId(),
            scope.filter(),
            scope.currency(),
            interval.getStart(),
            interval.getEnd(),
            kpis,
            allocation
        );
    }

    private static AllocationSummary buildAllocation(Client rawClient, ClientSnapshot snapshot, double totalValue) {
        if (!rawClient.getTaxonomies().isEmpty()) {
            Taxonomy selected = selectDefaultTaxonomy(rawClient.getTaxonomies(), snapshot);
            GroupByTaxonomy grouped = snapshot.groupByTaxonomy(selected);
            List<AllocationSlice> slices = new ArrayList<>();
            for (AssetCategory cat : grouped.asList()) {
                double val = PpNumberUtil.money(cat.getValuation());
                if (val <= 0.0) continue;
                Classification cls = cat.getClassification();
                // PP builds the unassigned bucket with a random color and its own label on every call;
                // use the same fixed name and color as GET /taxonomies.
                boolean unassigned = Classification.UNASSIGNED_ID.equals(cls.getId());
                slices.add(new AllocationSlice(
                    cls.getId(),
                    unassigned ? ReportSupport.UNASSIGNED_NAME : cls.getName(),
                    unassigned ? ReportSupport.UNASSIGNED_COLOR : ReportSupport.colorOf(cls),
                    round2(val),
                    totalValue > 0.0 ? PpNumberUtil.weight(cat.getShare()) : null
                ));
            }
            slices.sort(BY_VALUE);
            return new AllocationSummary(selected.getId(), selected.getName(), slices);
        }

        // Fallback: group by top holdings + Cash
        List<AllocationSlice> positions = new ArrayList<>();
        for (AssetPosition pos : snapshot.getAssetPositions().toList()) {
            double val = PpNumberUtil.money(pos.getValuation());
            if (val <= 0.0) continue;
            String id = pos.getSecurity() != null
                ? pos.getSecurity().getUUID()
                : pos.getInvestmentVehicle().getUUID();
            positions.add(new AllocationSlice(
                id,
                pos.getDescription(),
                null,
                round2(val),
                ReportSupport.share(val, totalValue)
            ));
        }
        positions.sort(BY_VALUE);
        List<AllocationSlice> slices = new ArrayList<>();
        for (AllocationSlice p : positions) {
            slices.add(new AllocationSlice(p.id(), p.name(), ReportSupport.fallbackColor(slices.size()), p.value(), p.weight()));
        }
        return new AllocationSummary(null, "Holdings", slices);
    }

    /**
     * Picks the best default taxonomy for the Overview donut:
     * 1. Prefer a populated taxonomy whose name matches Wertpapierart / Asset / Anlagekategorien.
     * 2. Otherwise pick the taxonomy with the highest classified (non-unassigned) value.
     */
    static Taxonomy selectDefaultTaxonomy(List<Taxonomy> taxonomies, ClientSnapshot snapshot) {
        Taxonomy bestPreferred = null;
        double bestPreferredVal = -1.0;
        Taxonomy bestOverall = taxonomies.get(0);
        double bestOverallVal = -1.0;

        for (Taxonomy tax : taxonomies) {
            double classifiedVal = classifiedValue(snapshot.groupByTaxonomy(tax));
            if (classifiedVal > bestOverallVal) {
                bestOverallVal = classifiedVal;
                bestOverall = tax;
            }
            String lowerName = tax.getName() != null ? tax.getName().toLowerCase(Locale.ROOT) : "";
            boolean isPreferred = PREFERRED_OVERVIEW_TAXONOMY_KEYWORDS.stream().anyMatch(lowerName::contains);
            if (isPreferred && classifiedVal > 0.0 && classifiedVal > bestPreferredVal) {
                bestPreferredVal = classifiedVal;
                bestPreferred = tax;
            }
        }
        return bestPreferred != null ? bestPreferred : bestOverall;
    }

    private static double classifiedValue(GroupByTaxonomy grouped) {
        double sum = 0.0;
        for (AssetCategory cat : grouped.asList()) {
            if (Classification.UNASSIGNED_ID.equals(cat.getClassification().getId())) {
                continue;
            }
            double val = PpNumberUtil.money(cat.getValuation());
            if (val > 0.0) {
                sum += val;
            }
        }
        return sum;
    }
}
