package dev.folio.core.model;

import java.time.LocalDate;
import java.util.List;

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
        String kind,
        String name,
        String currency,
        String reportingCurrency,
        LocalDate asOf,
        boolean retired,
        String note,
        double balance,
        double balanceInReportingCurrency,
        String referenceAccountUuid,
        String referenceAccountName,
        List<LedgerPosition> positions,
        int totalCount,
        int limit,
        int offset,
        List<LedgerEntry> entries
    ) {}

    public record LedgerPosition(
        String securityUuid,
        String name,
        String isin,
        String securityCurrency,
        double shares,
        double price,
        LocalDate priceDate,
        double marketValue,
        double weight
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
        String securityUuid,
        String securityName,
        String counterpartyUuid,
        String counterpartyName,
        String note,
        String externalId
    ) {}

    public record PortfolioItem(
        String uuid,
        String name,
        String referenceAccountUuid,
        boolean retired,
        double marketValue,
        int positionsCount
    ) {}

    public record AccountItem(
        String uuid,
        String name,
        String currency,
        boolean retired,
        double balance,
        double balanceInReportingCurrency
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
        double dayChange,
        Double dayChangePct
    ) {}

    public record AllocationSummary(
        String taxonomyId,
        String taxonomyName,
        List<AllocationSlice> slices
    ) {}

    public record AllocationSlice(
        String id,
        String name,
        String color,
        double value,
        double weight
    ) {}

    public record HoldingsReport(
        String fileId,
        String filter,
        String currency,
        LocalDate asOf,
        double totalValue,
        double securitiesValue,
        double cashValue,
        List<HoldingItem> holdings,
        List<CashHoldingItem> cashAccounts
    ) {}

    public record HoldingItem(
        String securityUuid,
        String name,
        String isin,
        String wkn,
        String ticker,
        String securityCurrency,
        double shares,
        double currentPrice,
        LocalDate currentPriceDate,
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
        double weight,
        double dividendsTotal,
        boolean retired
    ) {}

    public record CashHoldingItem(
        String accountUuid,
        String name,
        String accountCurrency,
        double balance,
        double valueInReportingCurrency,
        double weight
    ) {}

    public record PerformanceReport(
        String fileId,
        String filter,
        String currency,
        LocalDate from,
        LocalDate to,
        PerformanceKpis kpis,
        List<PerformancePoint> series,
        List<CashflowDay> cashflows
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
        LocalDate maxDrawdownFrom,
        LocalDate maxDrawdownTo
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
        List<SecurityEventInfo> events
    ) {}

    public record SecurityEventInfo(
        LocalDate date,
        String type,
        String details
    ) {}

    public record SecurityInfo(
        String uuid,
        String name,
        String isin,
        String wkn,
        String ticker,
        String currency,
        String feed,
        String note,
        boolean retired,
        Double latestPrice,
        LocalDate latestPriceDate,
        /** Change of the latest price against the one before it (ratio). */
        Double changePct,
        LocalDate previousPriceDate
    ) {}

    public record InstrumentsListReport(
        String fileId,
        List<InstrumentMetadata> instruments
    ) {}

    public record InstrumentMetadata(
        String uuid,
        String name,
        String isin,
        String wkn,
        String ticker,
        String currency,
        String feed,
        String feedUrl,
        String latestFeed,
        String latestFeedUrl,
        boolean retired,
        String note,
        int priceCount,
        LocalDate latestPriceDate,
        List<InstrumentTaxonomyRef> taxonomies,
        String targetCurrency,
        String calendar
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
        Double price,
        Double grossPricePerShare,
        double fees,
        double taxes,
        String portfolioName,
        String accountName,
        String note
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
        List<YearlyEarnings> byYear,
        List<SecurityDividends> bySecurity,
        List<DividendPayment> payments
    ) {}

    public record MonthlyEarnings(
        int year,
        int month,
        String yearMonth,
        double dividends,
        double interest,
        double taxes,
        double net
    ) {}

    public record YearlyEarnings(
        int year,
        double dividends,
        double interest,
        double taxes,
        double net
    ) {}

    public record SecurityDividends(
        String securityUuid,
        String name,
        String isin,
        double totalAmount,
        int paymentsCount,
        LocalDate lastPaymentDate
    ) {}

    public record DividendPayment(
        String uuid,
        LocalDate date,
        String securityUuid,
        String securityName,
        String accountUuid,
        String accountName,
        String type,
        double grossAmount,
        double taxes,
        double netAmount,
        String currency,
        double shares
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
        List<TaxonomyCategoryNode> categories
    ) {}

    public record TaxonomyCategoryNode(
        String id,
        String name,
        String color,
        Double targetWeight,
        double actualValue,
        double actualWeight,
        List<TaxonomyCategoryNode> children,
        List<TaxonomyLeafItem> items,
        List<TaxonomyPositionItem> positions
    ) {}

    public record TaxonomyLeafItem(
        String kind,
        String uuid,
        String name,
        double value,
        double weight
    ) {}

    public record TaxonomyPositionItem(
        String id,
        String uuid,
        String name,
        String ticker,
        String type,
        double marketValue,
        double weight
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
        String color,
        List<Double> values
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
        String type,
        double amount,
        String currency,
        double amountInReportingCurrency,
        double shares,
        Double price,
        double fees,
        double taxes,
        String securityUuid,
        String securityName,
        String securityIsin,
        String portfolioUuid,
        String portfolioName,
        String accountUuid,
        String accountName,
        String note,
        String externalId,
        Double fxRate,
        String crossTransactionUuid,
        String counterpartyUuid,
        String counterpartyName
    ) {}

    public record QuoteRefreshCoreResult(
        int updatedSecurities,
        int failedSecurities,
        int skippedSecurities,
        List<String> errors,
        /** Failed securities with the feed that failed, for per-source notices. */
        List<QuoteFailure> failures,
        /** Securities skipped because their quote source has no credentials in Folio yet. */
        int missingCredentials
    ) {}

    public record QuoteFailure(String securityUuid, String securityName, String feedId, String message) {}

    public record TradesReport(
        String fileId,
        String filter,
        String currency,
        String status,
        TradesSummary summary,
        List<TradeItem> trades,
        List<String> warnings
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
        String ticker,
        String portfolioName,
        String status,
        double shares,
        LocalDate entryDate,
        LocalDate exitDate,
        long holdingPeriodDays,
        double entryValue,
        double exitValue,
        double profitLoss,
        Double returnPct,
        Double irr,
        String currency
    ) {}
}
