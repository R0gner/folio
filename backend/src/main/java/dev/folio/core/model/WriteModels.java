package dev.folio.core.model;

import dev.folio.core.model.CoreModels.SecurityInfo;
import java.time.LocalDate;
import java.util.List;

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
        String type,
        LocalDate date,
        Double amount,
        String currency,
        Double shares,
        Double fees,
        Double taxes,
        Double fxRate,
        String securityUuid,
        String portfolioUuid,
        String accountUuid,
        String fromAccountUuid,
        String toAccountUuid,
        String externalId,
        String note
    ) {}

    public record CreatedTransactionSummary(
        int index,
        String uuid,
        String type,
        LocalDate date,
        double amount,
        String currency,
        String externalId
    ) {}

    public record SkippedDuplicateItem(
        int index,
        String type,
        LocalDate date,
        String externalId,
        String reason
    ) {}

    public record BatchTransactionCoreResult(
        boolean dryRun,
        List<CreatedTransactionSummary> created,
        List<SkippedDuplicateItem> skippedDuplicates,
        List<String> warnings
    ) {}

    public record BatchTransactionResponse(
        String fileId,
        boolean dryRun,
        long revision,
        String backupId,
        List<CreatedTransactionSummary> created,
        List<SkippedDuplicateItem> skippedDuplicates,
        List<String> warnings
    ) {}

    public record DeleteTransactionResult(
        String fileId,
        String deletedUuid,
        boolean deletedCrossEntry,
        long revision,
        String backupId
    ) {}

    public record SecuritySearchCandidate(
        String name,
        String isin,
        String wkn,
        String ticker,
        String currency,
        String feed,
        String feedUrl,
        String exchange,
        String source
    ) {}

    public record SecuritySearchResponse(
        String query,
        List<SecuritySearchCandidate> results
    ) {}

    public record CreateInstrumentRequest(
        String name,
        String isin,
        String wkn,
        String ticker,
        String currency,
        String feed,
        String feedUrl,
        String note,
        Boolean fetchQuotes,
        String source
    ) {}

    public record PatchInstrumentRequest(
        String name,
        String isin,
        String wkn,
        String ticker,
        String currency,
        String feed,
        String feedUrl,
        String note,
        Boolean retired,
        Boolean fetchQuotes,
        String source
    ) {}

    /** Partial update of a cash account or depot. Only the PP "retired" (inactive) flag for now. */
    public record PatchAccountRequest(
        Boolean retired,
        String source
    ) {}

    public record AccountMutationResponse(
        String fileId,
        long revision,
        String backupId,
        String uuid,
        String kind,
        String name,
        boolean retired
    ) {}

    public record InstrumentMutationResponse(
        String fileId,
        long revision,
        String backupId,
        boolean quotesFetched,
        SecurityInfo security
    ) {}

    public record TaxonomyAssignmentInput(
        String taxonomyId,
        String categoryId,
        Integer weight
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
        String backupId,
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
        String isin,
        String ticker,
        String securityUuid,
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
