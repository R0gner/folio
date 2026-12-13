package dev.folio.core.ops;

import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.model.WriteModels.BatchTransactionCoreResult;
import dev.folio.core.model.WriteModels.BatchTransactionRequest;
import dev.folio.core.model.WriteModels.CreateTransactionItem;
import dev.folio.core.model.WriteModels.CreatedTransactionSummary;
import java.time.LocalDate;
import java.time.LocalTime;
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

    public record UpdateInput(
        @Doc(value = "UUID of the transaction (either side of a buy/sell or transfer).", required = true) String uuid,
        @Doc("New type (see transactions.create).") String type,
        @Doc("New booking date.") LocalDate date,
        @Doc("New booking time.") LocalTime time,
        @Doc("New total amount (same meaning as in transactions.create).") Double amount,
        @Doc("New currency.") String currency,
        @Doc("New number of shares.") Double shares,
        @Doc("New fees; 0 removes them.") Double fees,
        @Doc("New taxes; 0 removes them.") Double taxes,
        @Doc("New exchange rate; 0 removes it.") Double fxRate,
        @Doc("New security UUID.") String securityUuid,
        @Doc("New depot UUID.") String portfolioUuid,
        @Doc("New target depot UUID (SECURITY_TRANSFER).") String toPortfolioUuid,
        @Doc("New cash account UUID.") String accountUuid,
        @Doc("New source account UUID (TRANSFER).") String fromAccountUuid,
        @Doc("New target account UUID (TRANSFER).") String toAccountUuid,
        @Doc("New external id; empty string removes it.") String externalId,
        @Doc("New note; empty string removes it.") String note
    ) {}

    /** The transaction is re-booked, so it gets a new UUID; {@code item} is what is booked now. */
    public record Updated(String previousUuid, String uuid, CreateTransactionItem item, List<String> warnings) {}

    private static CreateTransactionItem overlay(CreateTransactionItem c, UpdateInput u) {
        return new CreateTransactionItem(
            pick(u.type(), c.type()), pick(u.date(), c.date()), pick(u.time(), c.time()), pick(u.amount(), c.amount()),
            pick(u.currency(), c.currency()), pick(u.shares(), c.shares()), pick(u.fees(), c.fees()),
            pick(u.taxes(), c.taxes()), pick(u.fxRate(), c.fxRate()), pick(u.securityUuid(), c.securityUuid()),
            pick(u.portfolioUuid(), c.portfolioUuid()), pick(u.toPortfolioUuid(), c.toPortfolioUuid()),
            pick(u.accountUuid(), c.accountUuid()), pick(u.fromAccountUuid(), c.fromAccountUuid()),
            pick(u.toAccountUuid(), c.toAccountUuid()), clearable(u.externalId(), c.externalId()),
            clearable(u.note(), c.note()));
    }

    private static <T> T pick(T update, T current) {
        return update != null ? update : current;
    }

    private static String clearable(String update, String current) {
        if (update == null) return current;
        return update.isBlank() ? null : update;
    }

    static List<Operation<?>> all(PortfolioWriteAdapter adapter) {
        return List.of(
            Operation.of("transactions.create",
                "Book one or more transactions (BUY, SELL, DELIVERY_INBOUND/OUTBOUND, DEPOSIT, REMOVAL, DIVIDENDS, "
                    + "INTEREST, INTEREST_CHARGE, FEES, FEES_REFUND, TAXES, TAX_REFUND, TRANSFER). A deterministic "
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
                    return out.withAffected(uuids).withCount(uuids.size());
                }),
            Operation.of("transaction.update",
                "Change a transaction. Omitted fields keep their value. It is re-booked through the same validation "
                    + "as transactions.create (both sides of buys, sells and transfers), so it gets a NEW uuid.",
                UpdateInput.class, "TRANSACTION_UPDATED",
                (client, in, ctx) -> {
                    String uuid = Inputs.required(in.uuid(), "uuid");
                    CreateTransactionItem next = overlay(adapter.describeTransaction(client, uuid), in);
                    adapter.deleteTransaction(client, uuid);
                    BatchTransactionCoreResult res = adapter.applyTransactionBatch(client,
                        new BatchTransactionRequest(null, false, ctx.source(), List.of(next)), false);
                    res.warnings().forEach(ctx::warn);
                    String newUuid = res.created().get(0).uuid();
                    return OpOutcome.changed(newUuid, new Updated(uuid, newUuid, next, res.warnings()),
                        "Updated transaction " + uuid + " (now " + newUuid + ")").withAffected(List.of(uuid, newUuid));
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
