package dev.folio.core.ops;

import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.model.WriteModels.BatchTransactionCoreResult;
import dev.folio.core.model.WriteModels.BatchTransactionRequest;
import dev.folio.core.model.WriteModels.CreateTransactionItem;
import dev.folio.core.model.WriteModels.CreatedTransactionSummary;
import java.util.List;

/** Transaction operations. */
public final class TransactionOps {

    private TransactionOps() {}

    public record CreateInput(
        @Doc("Skip duplicates (same externalId, or PP's duplicate heuristic) instead of failing with 409. Default true.")
        Boolean skipDuplicates,
        @Doc(value = "Transactions to book, validated together before any is written.", required = true)
        List<CreateTransactionItem> transactions
    ) {}

    public record DeleteInput(
        @Doc(value = "Transaction UUID. A coupled entry (buy/sell cash side, transfer) is removed with it.", required = true)
        String uuid
    ) {}

    public record Deleted(String deletedUuid, boolean deletedCrossEntry) {}

    static List<Operation<?>> all(PortfolioWriteAdapter adapter) {
        return List.of(
            Operation.of("transactions.create",
                "Book one or more transactions (BUY, SELL, DELIVERY_INBOUND/OUTBOUND, DEPOSIT, REMOVAL, DIVIDENDS, "
                    + "INTEREST, INTEREST_CHARGE, FEES, FEE_REFUND, TAXES, TAX_REFUND, TRANSFER). A deterministic "
                    + "externalId per item makes retries idempotent.",
                CreateInput.class, "TRANSACTIONS_CREATED",
                (client, in, ctx) -> {
                    BatchTransactionCoreResult res = adapter.applyTransactionBatch(client,
                        new BatchTransactionRequest(null, in.skipDuplicates(), ctx.source(), in.transactions()), false);
                    res.warnings().forEach(ctx::warn);
                    List<String> uuids = res.created().stream().map(CreatedTransactionSummary::uuid).toList();
                    String summary = "Created " + res.created().size() + " transaction(s) (skipped "
                        + res.skippedDuplicates().size() + " duplicate(s))";
                    String uuid = uuids.size() == 1 ? uuids.get(0) : null;
                    OpOutcome out = uuids.isEmpty()
                        ? OpOutcome.unchanged(uuid, res, summary)
                        : OpOutcome.changed(uuid, res, summary);
                    return out.withAffected(uuids);
                }),
            Operation.of("transaction.delete",
                "Delete a transaction together with its coupled cross entry.",
                DeleteInput.class, "TRANSACTION_DELETED",
                (client, in, ctx) -> {
                    String uuid = Inputs.required(in.uuid(), "uuid");
                    boolean cross = adapter.deleteTransaction(client, uuid);
                    return OpOutcome.changed(uuid, new Deleted(uuid, cross),
                        "Deleted transaction " + uuid + (cross ? " (with coupled cross-entry)" : ""))
                        .withAffected(List.of(uuid));
                })
        );
    }
}
