package dev.folio.core.model;

import dev.folio.core.PriceRange;
import dev.folio.core.QuoteCompleteness;
import dev.folio.core.ops.Doc;
import dev.folio.core.ops.PlanOps.PlanState;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * Immutable Java 21 domain records returned by the Portfolio Performance core adapter.
 * Zero HTTP or Javalin dependencies.
 */
public final class CoreModels {

    private CoreModels() {}

    public record AccountsSummary(
        String fileId,
        String currency,
        LocalDate asOf,
        double cashTotal,
        double securitiesTotal,
        @Doc("cashTotal over active (not retired) accounts only") double activeCashTotal,
        @Doc("securitiesTotal over active (not retired) depots only") double activeSecuritiesTotal,
        List<PortfolioItem> portfolios,
        List<AccountItem> accounts
    ) {}

    /**
     * Statement of a single cash account or depot ("Konto"/"Depot"), as Portfolio Performance shows it.
     * kind = ACCOUNT: entries carry a signed amount and the running balance in the account currency.
     * kind = PORTFOLIO: positions hold the current depot content; entries carry signed share deltas.
     */
    public record LedgerReport(
        String fileId,
        String uuid,
        @Doc(allowed = {"ACCOUNT", "PORTFOLIO"}) String kind,
        String name,
        String currency,
        String reportingCurrency,
        LocalDate asOf,
        boolean retired,
        @Nullable String note,
        double balance,
        double balanceInReportingCurrency,
        @Nullable String referenceAccountUuid,
        @Nullable String referenceAccountName,
        List<LedgerPosition> positions,
        int totalCount,
        int limit,
        int offset,
        List<LedgerEntry> entries
    ) {}

    public record LedgerPosition(
        String securityUuid,
        String name,
        @Nullable String isin,
        String securityCurrency,
        double shares,
        /** Latest quote; null when the security has no quote. */
        Double price,
        @Nullable LocalDate priceDate,
        double marketValue,
        /** Share of the depot value; null while the depot value is not positive. */
        Double weight
    ) {}

    public record LedgerEntry(
        String uuid,
        LocalDate date,
        String dateTime,
        String type,
        double amount,
        String currency,
        Double balance,
        double shares,
        double fees,
        double taxes,
        @Nullable String securityUuid,
        @Nullable String securityName,
        @Nullable String counterpartyUuid,
        @Nullable String counterpartyName,
        @Nullable String note,
        @Nullable String externalId,
        @Doc("Ex-dividend date of a dividend.") @Nullable LocalDate exDate,
        @Doc("Where the booking comes from, e.g. the imported file (PP's 'source').") @Nullable String bookingSource
    ) {}

    public record PortfolioItem(
        String uuid,
        String name,
        @Nullable String referenceAccountUuid,
        boolean retired,
        double marketValue,
        int positionsCount,
        @Nullable String note,
        int transactionCount
    ) {}

    public record AccountItem(
        String uuid,
        String name,
        String currency,
        boolean retired,
        double balance,
        double balanceInReportingCurrency,
        @Nullable String note,
        int transactionCount
    ) {}

    public record OverviewReport(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        OverviewKpis kpis,
        AllocationSummary allocation
    ) {}

    public record OverviewKpis(
        double totalValue,
        double securitiesValue,
        double cashValue,
        double investedCapital,
        /** Final less initial total value of the period, deposits and removals included. */
        double absoluteChange,
        /** Deposits less removals of the period, transfers of securities included. */
        double netTransfers,
        double absoluteGain,
        double unrealizedGain,
        double realizedGain,
        double dividends,
        double interest,
        double taxes,
        double fees,
        Double ttwror,
        Double ttwrorAnnualized,
        Double irr,
        Double maxDrawdown,
        Double volatility,
        /** The smaller one of purchases and sales, divided by the average total value; null without a value. */
        Double turnoverRate,
        double dayChange,
        Double dayChangePct,
        /** The day dayChange belongs to: the last one with a price of a held security; null without one. */
        @Nullable LocalDate dayChangeDate
    ) {}

    public record AllocationSummary(
        @Nullable String taxonomyId,
        String taxonomyName,
        List<AllocationSlice> slices
    ) {}

    public record AllocationSlice(
        String id,
        String name,
        @Nullable String color,
        double value,
        /** Share of the total; null while the total is not positive. */
        Double weight
    ) {}

    public record HoldingsReport(
        String fileId,
        String filter,
        String currency,
        LocalDate asOf,
        double totalValue,
        double securitiesValue,
        double cashValue,
        /** Share of cash in the total value; null while the total is not positive. */
        Double cashWeight,
        List<HoldingItem> holdings,
        List<CashHoldingItem> cashAccounts,
        @Doc("The same positions by category; only with `groupBy`.") @Nullable HoldingsGrouping grouping
    ) {}

    /** Holdings by the top-level categories of a classification, like PP's statement of assets. */
    public record HoldingsGrouping(
        String taxonomyId,
        String taxonomyName,
        @Doc("Names of the positions assigned to more than 100 %: they count with more than their value, so the categories do not add up to the total.")
        List<String> overAssigned,
        @Doc("In the order of the classification, `$unassigned$` last; categories without a position are left out.")
        List<HoldingGroup> groups
    ) {}

    public record HoldingGroup(
        String id,
        String name,
        String color,
        @Doc("Securities and cash of the category.") double value,
        @Doc("Share of the total value; null while the total is not positive.") Double weight,
        @Doc("Purchase value of the securities.") double costBasis,
        double unrealizedGain,
        @Doc("Null without a cost basis or without any quote.") Double unrealizedGainPct,
        double cashValue,
        Double cashWeight,
        @Doc("Shares and amounts are the part that belongs to this category; prices and returns are those of the whole position.")
        List<HoldingItem> holdings,
        List<CashHoldingItem> cashAccounts,
        @Doc("Securities and accounts divided among categories, by uuid: the part in this one (0.6 = 60 %).")
        Map<String, Double> parts
    ) {}

    public record HoldingItem(
        String securityUuid,
        String name,
        @Nullable String isin,
        @Nullable String wkn,
        @Nullable String ticker,
        String securityCurrency,
        /** Negative while a depot holds more sold than bought shares (PP's consistency check). */
        double shares,
        /** Latest quote; null when the security has no quote (PP then values it from its bookings). */
        Double currentPrice,
        @Nullable LocalDate currentPriceDate,
        double marketValue,
        double costBasis,
        double averagePurchasePrice,
        double unrealizedGain,
        Double unrealizedGainPct,
        double realizedGain,
        double totalGain,
        Double totalGainPct,
        Double ttwror,
        Double irr,
        boolean closed,
        /** Share of the total value; null while the total is not positive. */
        Double weight,
        double dividendsTotal,
        boolean retired,
        /** A depot holds a negative number of shares of this security (sold more than it held). */
        boolean negativeShares,
        /** Since the first booking, like {@code ttwror}; null without a quote. */
        @Nullable SecurityRisk risk
    ) {}

    public record CashHoldingItem(
        String accountUuid,
        String name,
        String accountCurrency,
        double balance,
        double valueInReportingCurrency,
        /** Share of the total value; null while the total is not positive. */
        Double weight
    ) {}

    public record PerformanceReport(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        PerformanceKpis kpis,
        List<PerformancePoint> series,
        List<CashflowDay> cashflows,
        @Doc("One per id in `benchmarks`, in that order.") List<BenchmarkSeries> benchmarks
    ) {}

    /** A comparison line in the report currency: a security (buy and hold), or a part of the portfolio whatever the `filter`. */
    public record BenchmarkSeries(
        String id,
        @Doc(allowed = {"SECURITY", "PORTFOLIO", "DEPOT", "DEPOT_WITH_ACCOUNT", "ACCOUNT", "GROUP", "CATEGORY"}) String kind,
        @Doc("Empty for the whole portfolio.") String name,
        @Doc("Day of the last value; null without prices or holdings in the period.") @Nullable LocalDate lastDate,
        @Doc("Accumulated return per point of `series`; null before the first and after the last price or holding.")
        List<@Nullable Double> values
    ) {}

    public record Benchmark(
        String id,
        @Doc(allowed = {"SECURITY", "PORTFOLIO", "DEPOT", "DEPOT_WITH_ACCOUNT", "ACCOUNT", "GROUP", "CATEGORY"}) String kind,
        @Doc("Empty for the whole portfolio.") String name
    ) {}

    /** What a file's performance is compared with. */
    public record BenchmarksResponse(String fileId, @Doc("In the order chosen.") List<Benchmark> benchmarks) {}

    public record SaveBenchmarksRequest(
        @Doc(value = "Up to 3 ids as in the `benchmarks` parameter of the performance; replaces the stored choice.", required = true)
        List<String> ids
    ) {}

    /** Returns per calendar month: one row per year from the first holding on, newest year last. */
    public record MonthlyReturnsReport(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        List<YearReturns> years
    ) {}

    /** {@code months} always has 12 entries, January first; null = outside the period or before the first holding. */
    public record YearReturns(
        int year,
        List<@Nullable Double> months,
        double total
    ) {}

    /**
     * How the initial value became the final value, like PP's "Performance calculation". Every amount is signed
     * by what it does to the value (fees and taxes are negative), so all lines before FINAL_VALUE add up to it.
     * DIFFERENCE is only there when PP's own figures leave a gap.
     */
    public record PerformanceCalculation(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        double absoluteGain,
        List<CalculationLine> lines
    ) {}

    public record CalculationLine(
        @Doc(value = "Line, in display order", allowed = {"INITIAL_VALUE", "CAPITAL_GAINS", "REALIZED_CAPITAL_GAINS",
            "EARNINGS", "FEES", "TAXES", "CURRENCY_GAINS", "TRANSFERS", "DIFFERENCE", "FINAL_VALUE"}) String type,
        double amount,
        List<CalculationItem> items
    ) {}

    /** One part of a line. {@code bookings} is filled for parts that belong to no security. */
    public record CalculationItem(
        @Doc(value = "What the part stands for", allowed = {"SECURITY", "ACCOUNT", "INTEREST", "OTHER", "CURRENCY",
            "DEPOSITS", "REMOVALS"}) String kind,
        @Nullable String uuid,
        @Nullable String name,
        double amount,
        Double currencyGain,
        List<CalculationBooking> bookings
    ) {}

    public record CalculationBooking(
        LocalDate date,
        String type,
        @Nullable String accountName,
        @Nullable String securityName,
        double amount
    ) {}

    /** What each security added to the gain of a period, best first. */
    public record ContributorsReport(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        double totalGain,
        double securitiesGain,
        double otherGain,
        List<Contributor> contributors
    ) {}

    public record Contributor(
        String securityUuid,
        String name,
        double gain,
        Double ttwror,
        boolean closed
    ) {}

    /**
     * Risk of a period, measured on the accumulated return (deposits and removals do not count).
     * Without any holding every figure is null and {@code series} is empty.
     */
    public record RiskReport(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        RiskFigures figures,
        List<DrawdownPoint> series
    ) {}

    public record RiskFigures(
        /** Largest loss from a high to a later low, as a negative fraction; 0 without a loss. */
        Double maxDrawdown,
        @Nullable LocalDate maxDrawdownHigh,
        @Nullable LocalDate maxDrawdownLow,
        /** First day back at the high before the largest loss; null while that has not happened. */
        @Nullable LocalDate maxDrawdownRecovered,
        /** Longest time below a high; null without a loss. */
        @Nullable RiskSpan longestDrawdown,
        /** Longest time from a low to the next high; null without a loss. */
        @Nullable RiskSpan longestRecovery,
        Double currentDrawdown,
        @Nullable LocalDate lastHigh,
        /** Accumulated return on {@code lastHigh}. */
        Double lastHighReturn,
        /** Largest total value, deposits included; PP calls it the all-time high. */
        Double highestValue,
        @Nullable LocalDate highestValueDate,
        /** How far the last total value is below {@code highestValue}, as a negative fraction; null without a value above 0. */
        Double belowHighestValue,
        /** Over the length of the period, like PP's "Volatility"; null with fewer than two trading days. */
        Double volatility,
        Double volatilityAnnualized,
        Double semiVolatility,
        /** (IRR - risk-free rate) / annualized volatility; null when one of them is undefined. */
        Double sharpeRatio,
        /** Of the portfolio file (PP: "Risk free rate of return"), 0 when it sets none. */
        Double riskFreeRate
    ) {}

    /** The figures of {@link RiskFigures} that PP also has per security, measured on the return of its holding. */
    public record SecurityRisk(
        Double maxDrawdown,
        @Nullable LocalDate maxDrawdownHigh,
        @Nullable LocalDate maxDrawdownLow,
        @Nullable LocalDate maxDrawdownRecovered,
        @Nullable RiskSpan longestDrawdown,
        Double volatility,
        Double volatilityAnnualized,
        Double semiVolatility
    ) {}

    /** {@code open}: still going on at the end of the period. */
    public record RiskSpan(LocalDate from, LocalDate to, long days, boolean open) {}

    /** {@code drawdown}: distance to the highest return so far, as a negative fraction; 0 at a high. */
    public record DrawdownPoint(LocalDate date, double drawdown) {}

    /**
     * Series of PP's statement of assets chart, one entry per day of {@code dates}; empty without any holding.
     * {@code earnings}, {@code fees} and {@code taxes} are running totals from the start of the period.
     */
    public record WealthReport(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        List<LocalDate> dates,
        List<Double> totalValue,
        /** Value at the start of the period plus deposits, minus removals since. */
        List<Double> investedCapital,
        /** PP's delta: {@code totalValue} minus {@code investedCapital}. */
        List<Double> gain,
        /** Dividends and interest before taxes, interest charges subtracted. */
        List<Double> earnings,
        /** Fees paid, refunds subtracted. */
        List<Double> fees,
        /** Taxes paid, refunds subtracted. */
        List<Double> taxes
    ) {}

    /** Performance and dividend metrics per security in a period, like PP's "Performance → Securities". */
    public record SecurityPerformanceReport(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        @Doc(value = "Cost method used for cost basis, gains and dividend yield on cost", allowed = {"fifo", "moving_average"})
        String costMethod,
        List<SecurityPerformanceItem> securities
    ) {}

    public record SecurityPerformanceItem(
        String securityUuid,
        String name,
        @Nullable String isin,
        @Nullable String ticker,
        @Nullable String securityCurrency,
        boolean retired,
        boolean closed,
        double shares,
        /** Latest quote as of {@code to}; null when the security has no quote. */
        Double currentPrice,
        @Nullable LocalDate currentPriceDate,
        /** Highest and lowest price ever, up to {@code to}, in {@code securityCurrency}; null without prices. */
        @Nullable PriceRange allTimeRange,
        /** Highest and lowest price of the period, in {@code securityCurrency}; null without prices in it. */
        @Nullable PriceRange periodRange,
        double marketValue,
        /** Cost basis of shares held at {@code to} (taxes and fees included) under {@code costMethod}. */
        double costBasis,
        /** Average purchase price per held share in report currency under {@code costMethod}; null when closed. */
        Double averagePurchasePrice,
        /** Total absolute gain (delta) in the period. */
        double totalGain,
        /** Relative total gain (delta percent) in the period; null when undefined. */
        Double totalGainPct,
        /** Time-weighted rate of return in the period; null when undefined. */
        Double ttwror,
        /** Annualized time-weighted rate of return; null when undefined. */
        Double ttwrorAnnualized,
        /** Internal rate of return in the period; null when undefined. */
        Double irr,
        /** Unrealized capital gains in the period under {@code costMethod}. */
        double unrealizedGain,
        /** Realized capital gains in the period under {@code costMethod}. */
        double realizedGain,
        /** Cumulative gain/loss on current holdings (marketValue - costBasis) under {@code costMethod}. */
        double holdingsGain,
        /** Cumulative gain/loss % on current holdings; null when closed, costBasis is 0, or no quote. */
        Double holdingsGainPct,
        /** Gross dividends / earnings in the period. */
        double dividends,
        /** Fees paid on this security in the period. */
        double fees,
        /** Taxes paid on this security in the period. */
        double taxes,
        /** Dividend yield on cost (Div %: dividends / costBasis) under {@code costMethod}; null when closed or costBasis <= 0. */
        Double dividendYieldOnCost,
        /** Dividend yield on market value (dividends / marketValue); null when closed or marketValue <= 0. */
        Double dividendYieldOnMarketValue,
        /** Annualized dividend yield (Div %/year) from PP's DividendCalculation; null when no payments or undefined. */
        Double dividendYieldPerYear,
        /** Number of dividend payments in the period. */
        int dividendPaymentsCount,
        /** Date of the last dividend payment in the period; null when none. */
        @Nullable LocalDate lastDividendDate,
        @Doc(value = "Payment periodicity detected by PP",
            allowed = {"NONE", "ANNUAL", "SEMIANNUAL", "QUARTERLY", "MONTHLY", "IRREGULAR", "INDEFINITE", "UNKNOWN"})
        String dividendPeriodicity
    ) {}

    public record CashflowDay(
        LocalDate date,
        double netAmount,
        List<CashflowItem> items
    ) {}

    public record CashflowItem(
        String type,
        String label,
        double amount
    ) {}

    public record PerformanceKpis(
        double startValue,
        double endValue,
        double netTransfers,
        double absoluteGain,
        Double ttwror,
        Double ttwrorAnnualized,
        Double irr,
        Double volatility,
        Double maxDrawdown,
        @Nullable LocalDate maxDrawdownFrom,
        @Nullable LocalDate maxDrawdownTo
    ) {}

    public record PerformancePoint(
        LocalDate date,
        double totalValue,
        double investedCapital,
        Double accumulatedReturn,
        double delta,
        double netTransfer
    ) {}

    public record InstrumentDetail(
        String fileId,
        String currency,
        SecurityInfo security,
        InstrumentPosition position,
        List<PricePoint> prices,
        List<InstrumentTransaction> transactions,
        List<SecurityEventInfo> events,
        /** Highest and lowest price ever, up to the end of the period; null without prices. */
        @Nullable PriceRange allTimeRange,
        /** Highest and lowest price of the period; null without prices in it. */
        @Nullable PriceRange periodRange,
        /** Risk of the holding in the period; null when it was not held then or has no quote. */
        @Nullable SecurityRisk risk,
        /** Whether trading days are missing in the stored quotes, whatever the period; null without stored quotes. */
        @Nullable QuoteCompleteness quoteCompleteness
    ) {}

    public record SecurityEventInfo(
        LocalDate date,
        String type,
        @Nullable String details
    ) {}

    public record SecurityInfo(
        String uuid,
        String name,
        @Nullable String isin,
        @Nullable String wkn,
        @Nullable String ticker,
        @Nullable String currency,
        @Nullable String feed,
        @Nullable String feedName,
        @Nullable String latestFeed,
        @Nullable String latestFeedName,
        @Nullable String targetCurrency,
        @Nullable String calendar,
        @Nullable String note,
        boolean retired,
        Double latestPrice,
        @Nullable LocalDate latestPriceDate,
        /** Change of the latest price against the one before it (ratio). */
        Double changePct,
        @Nullable LocalDate previousPriceDate
    ) {}

    public record InstrumentsListReport(
        String fileId,
        List<InstrumentMetadata> instruments
    ) {}

    public record InstrumentMetadata(
        String uuid,
        String name,
        @Nullable String isin,
        @Nullable String wkn,
        @Nullable String ticker,
        @Nullable String currency,
        @Nullable String feed,
        @Nullable String feedUrl,
        @Nullable String latestFeed,
        @Nullable String latestFeedUrl,
        Map<String, String> feedProperties,
        boolean retired,
        @Nullable String note,
        int priceCount,
        @Nullable LocalDate latestPriceDate,
        List<InstrumentTaxonomyRef> taxonomies,
        @Nullable String targetCurrency,
        @Nullable String calendar
    ) {}

    public record InstrumentTaxonomyRef(
        String taxonomyName,
        String categoryPath
    ) {}

    public record InstrumentPosition(
        double shares,
        double marketValue,
        double costBasis,
        double averagePurchasePrice,
        /** Same in the security's quote currency (the price chart's axis); null without shares held or for a security without currency. */
        Double averagePurchasePriceInSecurityCurrency,
        double unrealizedGain,
        Double unrealizedGainPct,
        double realizedGain,
        double dividendsTotal,
        Double irr,
        Double ttwror
    ) {}

    public record PricePoint(
        LocalDate date,
        double close
    ) {}

    public record InstrumentTransaction(
        String uuid,
        LocalDate date,
        String dateTime,
        String type,
        double amount,
        String currency,
        double shares,
        @Doc("Price per share in the booking currency, before fees and taxes.") Double price,
        @Doc("Price per share before fees and taxes in the currency it was paid in.") Double paidPrice,
        @Doc("Currency of `paidPrice`: the original one of a converted booking, else the booking's; null without a price.")
            @Nullable String paidPriceCurrency,
        @Doc("Exchange rate of a converted booking: booking currency per unit of `paidPriceCurrency`.") Double fxRate,
        Double grossPricePerShare,
        double fees,
        double taxes,
        @Nullable String portfolioName,
        @Nullable String accountName,
        @Doc("The other side of a transfer: the target of TRANSFER_OUT, the source of TRANSFER_IN.") @Nullable String counterpartyName,
        @Nullable String note,
        @Doc("Ex-dividend date of a dividend.") @Nullable LocalDate exDate,
        @Doc("Where the booking comes from, e.g. the imported file (PP's 'source').") @Nullable String bookingSource
    ) {}

    public record DividendsReport(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        double totalDividends,
        double totalInterest,
        double totalTaxes,
        double netEarnings,
        List<MonthlyEarnings> byMonth,
        List<QuarterlyEarnings> byQuarter,
        List<YearlyEarnings> byYear,
        EarningsCalendar calendar,
        List<SecurityDividends> bySecurity,
        List<AccountEarnings> byAccount,
        List<DividendPayment> payments
    ) {}

    public record MonthlyEarnings(
        int year,
        int month,
        String yearMonth,
        double dividends,
        double interest,
        double taxes,
        double net,
        int paymentsCount
    ) {}

    public record QuarterlyEarnings(
        int year,
        int quarter,
        String yearQuarter,
        double dividends,
        double interest,
        double taxes,
        double net,
        int paymentsCount
    ) {}

    public record YearlyEarnings(
        int year,
        double dividends,
        double interest,
        double taxes,
        double net,
        int paymentsCount
    ) {}

    public record EarningsCalendar(
        List<EarningsCalendarRow> years,
        List<EarningsCalendarCell> monthTotals,
        double grandGross,
        double grandNet,
        int grandCount
    ) {}

    public record EarningsCalendarRow(
        int year,
        List<EarningsCalendarCell> months,
        double gross,
        double net,
        int paymentsCount,
        @Doc("Gross earnings from January to the end of each month (12 values); null for months after `to`.")
        List<@Nullable Double> cumulative
    ) {}

    public record EarningsCalendarCell(
        int month,
        double gross,
        double dividends,
        double interest,
        double taxes,
        double net,
        int paymentsCount
    ) {}

    public record SecurityDividends(
        String securityUuid,
        String name,
        @Nullable String isin,
        double totalAmount,
        int paymentsCount,
        @Nullable LocalDate lastPaymentDate,
        @Doc("Years with a payment, newest first.") List<SecurityEarningsYear> years
    ) {}

    public record SecurityEarningsYear(
        int year,
        double gross,
        @Doc("Gross amount per month (12 values); null without a payment.") List<@Nullable Double> months
    ) {}

    public record AccountEarnings(
        String accountUuid,
        String name,
        double dividends,
        double interest,
        double totalAmount,
        double taxes,
        double netAmount,
        int paymentsCount,
        @Nullable LocalDate lastPaymentDate
    ) {}

    public record DividendPayment(
        String uuid,
        LocalDate date,
        @Nullable String securityUuid,
        @Nullable String securityName,
        @Nullable String accountUuid,
        @Nullable String accountName,
        String type,
        double grossAmount,
        double taxes,
        double netAmount,
        String currency,
        double shares
    ) {}

    public record CostReport(
        String fileId,
        String filter,
        String currency,
        @Doc(allowed = {"FEES", "TAXES"}) String kind,
        LocalDate from,
        LocalDate to,
        double totalPaid,
        double totalRefunds,
        double netTotal,
        List<MonthlyCost> byMonth,
        List<QuarterlyCost> byQuarter,
        List<YearlyCost> byYear,
        CostCalendar calendar,
        List<SecurityCost> bySecurity,
        List<AccountCost> byAccount
    ) {}

    public record MonthlyCost(
        int year,
        int month,
        String yearMonth,
        double paid,
        double refunds,
        double net,
        int count
    ) {}

    public record QuarterlyCost(
        int year,
        int quarter,
        String yearQuarter,
        double paid,
        double refunds,
        double net,
        int count
    ) {}

    public record YearlyCost(
        int year,
        double paid,
        double refunds,
        double net,
        int count
    ) {}

    public record CostCalendar(
        List<CostCalendarRow> years,
        List<CostCalendarCell> monthTotals,
        double grandPaid,
        double grandRefunds,
        double grandNet,
        int grandCount
    ) {}

    public record CostCalendarRow(
        int year,
        List<CostCalendarCell> months,
        double paid,
        double refunds,
        double net,
        int count
    ) {}

    public record CostCalendarCell(
        int month,
        double paid,
        double refunds,
        double net,
        int count
    ) {}

    public record SecurityCost(
        String securityUuid,
        String name,
        @Nullable String isin,
        double paid,
        double refunds,
        double net,
        int count,
        @Nullable LocalDate lastDate
    ) {}

    public record AccountCost(
        String accountUuid,
        @Doc(allowed = {"ACCOUNT", "PORTFOLIO"}) String kind,
        String name,
        double paid,
        double refunds,
        double net,
        int count,
        @Nullable LocalDate lastDate
    ) {}

    public record TaxonomiesReport(
        String fileId,
        String filter,
        String currency,
        LocalDate asOf,
        List<TaxonomyTree> taxonomies
    ) {}

    public record TaxonomyTree(
        String id,
        String name,
        double totalValue,
        double unassignedValue,
        @Doc("Names of the positions assigned to more than 100 %: they count with more than their value, so the categories do not add up to the total.")
        List<String> overAssigned,
        List<TaxonomyCategoryNode> categories
    ) {}

    public record TaxonomyCategoryNode(
        String id,
        String name,
        @Nullable String color,
        Double targetWeight,
        double actualValue,
        /** Share of the taxonomy total; null while the total is not positive. */
        Double actualWeight,
        List<TaxonomyCategoryNode> children,
        List<TaxonomyLeafItem> items,
        List<TaxonomyPositionItem> positions
    ) {}

    public record TaxonomyLeafItem(
        String kind,
        String uuid,
        String name,
        double value,
        Double weight
    ) {}

    public record TaxonomyPositionItem(
        String id,
        String uuid,
        String name,
        @Nullable String ticker,
        String type,
        double marketValue,
        Double weight
    ) {}

    public record RebalancingReport(
        String fileId,
        String filter,
        String currency,
        LocalDate asOf,
        String taxonomyId,
        String taxonomyName,
        /** Value of everything assigned in the taxonomy: what the target weights distribute. */
        double totalValue,
        double unassignedValue,
        @Doc("Names of the positions assigned to more than 100 %: they count in `totalValue` with more than their value.")
        List<String> overAssigned,
        /** Spread over the positions on top, as asked for (negative: withdrawn); the categories do not include it. */
        double amountToInvest,
        /** Whether the weights of the top-level categories add up to 100 %. */
        boolean weightsComplete,
        @Doc("The changes do not add up to `amountToInvest` and one of them is for a position assigned to less or more than 100 %: "
            + "a change is for the whole position, but only its assigned part counts for the categories.")
        boolean partlyAssigned,
        List<RebalancingCategory> categories,
        List<RebalancingPosition> positions
    ) {}

    public record RebalancingCategory(
        String id,
        String name,
        @Nullable String color,
        /** Target share of the parent category. */
        double targetWeight,
        /** Actual share of the parent category; null while the parent is worth nothing. */
        Double actualWeight,
        double targetValue,
        double actualValue,
        /** Target minus actual value: positive = too little of it. */
        double change,
        /** Whether the weights of the sub-categories add up to 100 %. */
        boolean weightsComplete,
        List<RebalancingCategory> children
    ) {}

    public record RebalancingPosition(
        @Doc(allowed = {"SECURITY", "ACCOUNT"}) String kind,
        String uuid,
        String name,
        /** Names of its categories; empty when it is assigned to the taxonomy itself. */
        List<String> categories,
        double value,
        /** False when PP's "used for rebalancing" is off for it: it keeps its value. */
        boolean included,
        /** Amount to buy (positive) or sell (negative); null when not included. */
        Double change,
        /** The same in shares at the price of the day; null without a price and for accounts. */
        Double changeShares,
        /** True when more would have to go than there is: PP's solver knows no limits. */
        boolean moreThanHeld,
        /** False when the targets cannot all be met; the amount is then the closest solution. */
        boolean exact,
        /** True when other amounts would meet the targets just as well. */
        boolean ambiguous
    ) {}

    public record TaxonomyHistoryReport(
        String fileId,
        String filter,
        String taxonomyId,
        String taxonomyName,
        String currency,
        LocalDate from,
        LocalDate to,
        List<LocalDate> dates,
        List<TaxonomyHistoryCategory> categories
    ) {}

    public record TaxonomyHistoryCategory(
        String id,
        String name,
        @Nullable String color,
        List<Double> values,
        @Doc("Share of the total value on each date as a ratio; null while the total is zero or negative.")
        List<@Nullable Double> weights
    ) {}

    public record PlansOverview(
        String fileId,
        String filter,
        String currency,
        @Doc("Per plan type that has any, without dormant plans. Types are not added up: a deposit usually pays for a purchase.")
        List<PlanMonthlyTotal> totals,
        @Doc("By next execution, dormant plans last.") List<PlanOverviewItem> plans
    ) {}

    public record PlanMonthlyTotal(
        @Doc(allowed = {"PURCHASE_OR_DELIVERY", "DEPOSIT", "REMOVAL", "INTEREST"}) String type,
        @Doc("Sum of the plans' monthlyAmount.") double monthlyAmount,
        int planCount
    ) {}

    public record PlanOverviewItem(
        PlanState plan,
        @Nullable String portfolioName,
        @Nullable String accountName,
        @Doc(value = "UPCOMING: the next execution is ahead. DUE: it is today or up to one interval ago. DORMANT: more "
            + "than one interval overdue; PP cannot pause a plan.", allowed = {"UPCOMING", "DUE", "DORMANT"})
        String status,
        @Doc("Amount per execution spread over an average month, at today's rate. Calculated by Folio, PP has no such figure.")
        @Nullable Double monthlyAmount,
        @Doc("Sum of the plan's bookings in the plan's currency; sales and deleted bookings are not taken into account.")
        @Nullable Double bookedTotal,
        @Doc("bookedTotal in the reporting currency, each booking at the rate of its day.")
        double bookedTotalInReportingCurrency
    ) {}

    public record TransactionsPage(
        String fileId,
        String filter,
        String currency,
        int totalCount,
        int limit,
        int offset,
        List<TransactionItem> transactions
    ) {}

    public record TransactionItem(
        String uuid,
        LocalDate date,
        String dateTime,
        String source,
        @Doc(value = "Transaction type (PP's own).", allowed = {"BUY", "SELL", "DELIVERY_INBOUND", "DELIVERY_OUTBOUND",
            "DEPOSIT", "REMOVAL", "DIVIDENDS", "INTEREST", "INTEREST_CHARGE", "FEES", "FEES_REFUND", "TAXES",
            "TAX_REFUND", "TRANSFER_IN", "TRANSFER_OUT"}) String type,
        double amount,
        String currency,
        double amountInReportingCurrency,
        double shares,
        @Doc("Price per share in the booking currency, before fees and taxes.") Double price,
        @Doc("Price per share before fees and taxes in the currency it was paid in.") Double paidPrice,
        @Doc("Currency of `paidPrice`: the original one of a converted booking, else the booking's; null without a price.")
            @Nullable String paidPriceCurrency,
        double fees,
        double taxes,
        @Nullable String securityUuid,
        @Nullable String securityName,
        @Nullable String securityIsin,
        @Nullable String portfolioUuid,
        @Nullable String portfolioName,
        @Nullable String accountUuid,
        @Nullable String accountName,
        @Nullable String note,
        @Nullable String externalId,
        Double fxRate,
        @Nullable String crossTransactionUuid,
        @Nullable String counterpartyUuid,
        @Nullable String counterpartyName,
        @Doc("Ex-dividend date of a dividend.") @Nullable LocalDate exDate,
        @Doc("Where the booking comes from, e.g. the imported file (PP's 'source').") @Nullable String bookingSource
    ) {}

    public record QuoteRefreshCoreResult(
        int updatedSecurities,
        int failedSecurities,
        int skippedSecurities,
        List<String> errors,
        /** Failed securities with the feed that failed, for per-source notices. */
        List<QuoteFailure> failures,
        /** Held or otherwise used securities whose quote source was not asked because it has no credentials in Folio yet. */
        int missingCredentials,
        /** Names of securities whose stored closing prices gave way to the feed's new series. */
        List<String> replacedSeries
    ) {}

    public record QuoteFailure(String securityUuid, String securityName, String feedId, String message) {}

    public record TradesReport(
        String fileId,
        String filter,
        String currency,
        @Doc(allowed = {"all", "open", "closed"}) String status,
        TradesSummary summary,
        /** Trades before {@code status}, {@code result} and {@code search}. */
        int unfilteredTrades,
        List<TradeItem> trades,
        /** The trades by {@code groupBy}, in the order of {@code sortBy}; null without it. */
        @Nullable List<TradeGroup> groups,
        /** Securities PP's TradeCollector could not turn into trades; they are missing from the list. */
        List<TradeWarning> warnings
    ) {}

    /** PP's TradeCategory: the sums of its trades, each counted with its weight. */
    public record TradeGroup(
        /** UUID of the security or id of the category ({@code $unassigned$} for the rest). */
        String id,
        String name,
        /** Categories above this one, outermost first. */
        List<String> path,
        double entryValue,
        double exitValue,
        double profitLoss,
        /** Profit or loss divided by the entry value. */
        Double returnPct,
        /** Over the cash flows of all trades together. */
        Double irr,
        long averageHoldingPeriodDays,
        List<TradeGroupMember> trades
    ) {}

    public record TradeGroupMember(
        String tradeId,
        /** Share of the trade that belongs to the group, 1 = all of it. */
        double weight
    ) {}

    public record TradeWarning(
        String securityUuid,
        String securityName,
        /** PP's TradeCollectorException reason: a sale or transfer out without (enough) shares in the depot. */
        @Doc(allowed = {"NO_HOLDINGS_FOR_SELL", "MISSING_HOLDINGS_FOR_SELL", "NO_HOLDINGS_FOR_TRANSFER",
            "MISSING_HOLDINGS_FOR_TRANSFER"}) String reason
    ) {}

    public record TradesSummary(
        int totalTrades,
        int openTrades,
        int closedTrades,
        int winningTrades,
        int losingTrades,
        Double winRate,
        double totalProfitLoss,
        Double averageReturnPct,
        Double averageHoldingPeriodDays
    ) {}

    public record TradeItem(
        String id,
        String securityUuid,
        String securityName,
        @Nullable String ticker,
        @Nullable String portfolioName,
        @Doc(allowed = {"OPEN", "CLOSED"}) String status,
        double shares,
        LocalDate entryDate,
        @Nullable LocalDate exitDate,
        long holdingPeriodDays,
        double entryValue,
        double exitValue,
        double profitLoss,
        Double returnPct,
        Double irr,
        String currency
    ) {}
}
