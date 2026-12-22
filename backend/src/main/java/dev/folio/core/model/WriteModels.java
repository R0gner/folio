package dev.folio.core.model;

import dev.folio.core.WarningCode;
import dev.folio.core.model.CoreModels.SecurityInfo;
import dev.folio.core.ops.Doc;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.List;
import java.util.Map;

/**
 * Immutable Java 21 request/response records for v0.2.0 write, search, and reconcile operations.
 * Zero HTTP or Javalin dependencies.
 */
public final class WriteModels {

    private WriteModels() {}

    public record BatchTransactionRequest(
        Boolean dryRun,
        Boolean skipDuplicates,
        String source,
        List<CreateTransactionItem> transactions
    ) {}

    public record CreateTransactionItem(
        @Doc(value = "Transaction type. TRANSFER moves cash between accounts (different currencies need fxRate), "
            + "SECURITY_TRANSFER moves shares between depots.", required = true, allowed = {"BUY", "SELL",
            "DELIVERY_INBOUND", "DELIVERY_OUTBOUND", "DEPOSIT", "REMOVAL", "DIVIDENDS", "INTEREST", "INTEREST_CHARGE",
            "FEES", "FEES_REFUND", "FEE_REFUND", "TAXES", "TAX_REFUND", "TRANSFER", "SECURITY_TRANSFER"})
        String type,
        @Doc(value = "Booking date (YYYY-MM-DD).", required = true) LocalDate date,
        @Doc("Booking time (HH:mm or HH:mm:ss). Default 00:00.") LocalTime time,
        @Doc(value = "Total amount in 'currency': for BUY the cash leaving the account incl. fees and taxes, "
            + "for SELL the net proceeds, for DIVIDENDS the net amount credited.", required = true) Double amount,
        @Doc("ISO 4217 currency. Defaults to the booking account's currency.") String currency,
        @Doc("Number of shares (BUY, SELL, deliveries; optional on DIVIDENDS).") Double shares,
        @Doc("Fees in 'currency' (security transactions, DIVIDENDS, INTEREST).") Double fees,
        @Doc("Taxes in 'currency' (security transactions, DIVIDENDS, INTEREST).") Double taxes,
        @Doc("Exchange rate. Transactions with a security: 'currency' per security currency, required when they differ. "
            + "TRANSFER: target account currency per source currency (target amount = amount * fxRate).") Double fxRate,
        @Doc("Security UUID (BUY, SELL, deliveries, DIVIDENDS).") String securityUuid,
        @Doc("Depot UUID (BUY, SELL, deliveries; source depot of SECURITY_TRANSFER).") String portfolioUuid,
        @Doc("Target depot UUID (SECURITY_TRANSFER).") String toPortfolioUuid,
        @Doc("Cash account UUID. BUY/SELL default to the depot's reference account.") String accountUuid,
        @Doc("Source cash account UUID (TRANSFER).") String fromAccountUuid,
        @Doc("Target cash account UUID (TRANSFER).") String toAccountUuid,
        @Doc("Stable broker reference; stored as [ref:...] in the note and used for idempotent retries.")
        String externalId,
        @Doc("Free-text note (must not contain '[ref:').") String note,
        @Doc("Ex-dividend date (YYYY-MM-DD), DIVIDENDS only.") LocalDate exDate,
        @Doc("Where the booking comes from, e.g. a file name (PP's 'source'). Default: the 'source' of the request; "
            + "an empty string stores none.") String bookingSource
    ) {}

    public record CreatedTransactionSummary(
        int index,
        String uuid,
        String type,
        LocalDate date,
        double amount,
        String currency,
        @Nullable String externalId
    ) {}

    public record SkippedDuplicateItem(
        int index,
        String type,
        LocalDate date,
        @Nullable String externalId,
        String reason
    ) {}

    /** Non-fatal finding of a write: stable {@code code} + {@code params} for the UI, English {@code message} for agents. */
    public record WriteWarning(
        @Doc("Stable warning code; clients translate warnings.<code>.") String code,
        @Doc("Parameters of the translated warning message.") Map<String, Object> params,
        @Doc("English warning text for API/MCP clients and logs.") String message
    ) {
        public WriteWarning {
            params = params == null ? Map.of() : Map.copyOf(params);
        }

        public static WriteWarning of(WarningCode code, Map<String, Object> params, String message) {
            return new WriteWarning(code.id(), params, message);
        }
    }

    public record BatchTransactionCoreResult(
        List<CreatedTransactionSummary> created,
        List<SkippedDuplicateItem> skippedDuplicates,
        List<WriteWarning> warnings
    ) {}

    public record BatchTransactionResponse(
        String fileId,
        boolean dryRun,
        long revision,
        @Nullable String backupId,
        List<CreatedTransactionSummary> created,
        List<SkippedDuplicateItem> skippedDuplicates,
        List<WriteWarning> warnings
    ) {}

    /**
     * One stored transaction in the terms of {@code transactions.create} / {@code transaction.update}, so an
     * edit form can load it, change fields and send them back. A buy or sell is described from its depot side,
     * a transfer from its source side, whichever side's UUID is asked for.
     */
    public record TransactionDraft(
        String fileId,
        @Doc("UUID the draft was asked for.") String uuid,
        @Doc(value = "Type in transactions.create terms.", allowed = {"BUY", "SELL", "DELIVERY_INBOUND",
            "DELIVERY_OUTBOUND", "DEPOSIT", "REMOVAL", "DIVIDENDS", "INTEREST", "INTEREST_CHARGE", "FEES",
            "FEES_REFUND", "TAXES", "TAX_REFUND", "TRANSFER", "SECURITY_TRANSFER"}) String type,
        LocalDate date,
        @Doc("Booking time HH:mm, or HH:mm:ss when it has seconds; null for midnight.") @Nullable String time,
        double amount,
        String currency,
        Double shares,
        Double fees,
        Double taxes,
        Double fxRate,
        @Nullable String securityUuid,
        @Nullable String portfolioUuid,
        @Nullable String toPortfolioUuid,
        @Nullable String accountUuid,
        @Nullable String fromAccountUuid,
        @Nullable String toAccountUuid,
        @Nullable String externalId,
        @Nullable String note,
        @Doc("Ex-dividend date of a dividend.") @Nullable LocalDate exDate
    ) {
        public static TransactionDraft of(String fileId, String uuid, CreateTransactionItem i) {
            return new TransactionDraft(fileId, uuid, i.type(), i.date(),
                i.time() == null ? null : i.time().withNano(0).toString(), i.amount(), i.currency(),
                i.shares(), i.fees(), i.taxes(), i.fxRate(), i.securityUuid(), i.portfolioUuid(), i.toPortfolioUuid(),
                i.accountUuid(), i.fromAccountUuid(), i.toAccountUuid(), i.externalId(), i.note(), i.exDate());
        }
    }

    public record DeleteTransactionResult(
        String fileId,
        String deletedUuid,
        boolean deletedCrossEntry,
        long revision,
        @Nullable String backupId
    ) {}

    public record SecuritySearchCandidate(
        /** Identifies the hit in {@code /files/{id}/search/securities/{key}} and {@code folio_get_search_hit}. */
        String key,
        @Nullable String name,
        @Nullable String isin,
        @Nullable String wkn,
        @Nullable String ticker,
        @Nullable String currency,
        @Nullable String feed,
        @Nullable String feedUrl,
        @Nullable String exchange,
        String source,
        /** Every listing of the security, the primary market (whose ticker/currency the hit carries) first. */
        List<SecurityMarket> markets
    ) {}

    /** One listing (exchange) of a search hit, as Portfolio Performance groups them. */
    public record SecurityMarket(@Nullable String ticker, @Nullable String currency, @Nullable String exchange) {}

    /** @param totalCount hits before {@code limit} was applied */
    public record SecuritySearchResponse(
        String query,
        List<SecuritySearchCandidate> results,
        int totalCount
    ) {}

    /** Partial update of a cash account or depot. Only the PP "retired" (inactive) flag for now. */
    public record PatchAccountRequest(
        Boolean retired,
        String source,
        String name,
        String note,
        String referenceAccountUuid
    ) {}

    public record AccountMutationResponse(
        String fileId,
        long revision,
        @Nullable String backupId,
        String uuid,
        @Doc(allowed = {"ACCOUNT", "PORTFOLIO"}) String kind,
        String name,
        boolean retired
    ) {}

    public record InstrumentMutationResponse(
        String fileId,
        long revision,
        @Nullable String backupId,
        boolean quotesFetched,
        SecurityInfo security
    ) {}

    public record TaxonomyAssignmentInput(
        @Doc(value = "Taxonomy id from folio_list_taxonomies.", required = true) String taxonomyId,
        @Doc(value = "Category id within that taxonomy.", required = true) String categoryId,
        @Doc("Weight in basis points, 1..10000 (default 10000 = 100%).") Integer weight
    ) {}

    public record AssignTaxonomiesRequest(
        Boolean dryRun,
        String source,
        List<TaxonomyAssignmentInput> assignments
    ) {}

    public record AssignedTaxonomyResult(
        String taxonomyId,
        String taxonomyName,
        String categoryId,
        String categoryPath,
        int weight
    ) {}

    public record AssignTaxonomiesResponse(
        String fileId,
        String securityUuid,
        boolean dryRun,
        long revision,
        @Nullable String backupId,
        List<AssignedTaxonomyResult> assigned
    ) {}

    public record ReconcileRequest(
        String portfolioUuid,
        String accountUuid,
        LocalDate asOf,
        List<BrokerHoldingInput> holdings,
        List<BrokerCashInput> cashBalances,
        Double shareTolerance,
        Double cashTolerance
    ) {}

    public record BrokerHoldingInput(
        String isin,
        String ticker,
        Double shares
    ) {}

    public record BrokerCashInput(
        String accountUuid,
        Double balance,
        String currency
    ) {}

    public record HoldingReconcileItem(
        @Nullable String isin,
        @Nullable String ticker,
        @Nullable String securityUuid,
        String name,
        double brokerShares,
        double folioShares,
        double diff
    ) {}

    public record CashReconcileItem(
        String accountUuid,
        String name,
        String currency,
        double brokerBalance,
        double folioBalance,
        double diff
    ) {}

    public record ReconcileResponse(
        String fileId,
        LocalDate asOf,
        boolean reconciled,
        double shareTolerance,
        double cashTolerance,
        List<HoldingReconcileItem> holdingMatches,
        List<HoldingReconcileItem> holdingDiscrepancies,
        List<HoldingReconcileItem> missingInFolio,
        List<HoldingReconcileItem> missingAtBroker,
        List<CashReconcileItem> cashMatches,
        List<CashReconcileItem> cashDiscrepancies
    ) {}
}
