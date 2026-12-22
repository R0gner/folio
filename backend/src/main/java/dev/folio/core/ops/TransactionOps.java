package dev.folio.core.ops;

import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.model.WriteModels.BatchTransactionCoreResult;
import dev.folio.core.model.WriteModels.BatchTransactionRequest;
import dev.folio.core.model.WriteModels.CreateTransactionItem;
import dev.folio.core.model.WriteModels.CreatedTransactionSummary;
import dev.folio.core.model.WriteModels.WriteWarning;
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
        @Doc("New currency; without it a new account brings its own.") String currency,
        @Doc("New number of shares.") Double shares,
        @Doc("New fees; 0 removes them.") Double fees,
        @Doc("New taxes; 0 removes them.") Double taxes,
        @Doc("New exchange rate; 0 removes it. The stored one is dropped when the two currencies change.") Double fxRate,
        @Doc("New security UUID.") String securityUuid,
        @Doc("New depot UUID.") String portfolioUuid,
        @Doc("New target depot UUID (SECURITY_TRANSFER).") String toPortfolioUuid,
        @Doc("New cash account UUID.") String accountUuid,
        @Doc("New source account UUID (TRANSFER).") String fromAccountUuid,
        @Doc("New target account UUID (TRANSFER).") String toAccountUuid,
        @Doc("New external id; empty string removes it.") String externalId,
        @Doc("New note; empty string removes it.") String note,
        @Doc("New ex-dividend date (YYYY-MM-DD, DIVIDENDS only); empty string removes it.") String exDate,
        @Doc("New source of the booking (e.g. a file name); empty string removes it.") String bookingSource
    ) {}

    /** The transaction is re-booked, so it gets a new UUID; {@code item} is what is booked now. */
    public record Updated(String previousUuid, String uuid, CreateTransactionItem item, List<WriteWarning> warnings) {}

    private static CreateTransactionItem overlay(CreateTransactionItem c, UpdateInput u) {
        return new CreateTransactionItem(
            pick(u.type(), c.type()), pick(u.date(), c.date()), pick(u.time(), c.time()), pick(u.amount(), c.amount()),
            pick(u.currency(), c.currency()), pick(u.shares(), c.shares()), pick(u.fees(), c.fees()),
            pick(u.taxes(), c.taxes()), pick(u.fxRate(), c.fxRate()), pick(u.securityUuid(), c.securityUuid()),
            pick(u.portfolioUuid(), c.portfolioUuid()), pick(u.toPortfolioUuid(), c.toPortfolioUuid()),
            pick(u.accountUuid(), c.accountUuid()), pick(u.fromAccountUuid(), c.fromAccountUuid()),
            pick(u.toAccountUuid(), c.toAccountUuid()), clearable(u.externalId(), c.externalId()),
            clearable(u.note(), c.note()), exDate(u, c), pick(u.bookingSource(), c.bookingSource()));
    }

    /** An ex-date belongs to dividends: it is dropped with a change to another type unless it was sent explicitly. */
    private static LocalDate exDate(UpdateInput u, CreateTransactionItem c) {
        if (u.exDate() == null) return u.type() == null || u.type().equalsIgnoreCase(c.type()) ? c.exDate() : null;
        if (u.exDate().isBlank()) return null;
        try {
            return LocalDate.parse(u.exDate().trim());
        } catch (java.time.format.DateTimeParseException e) {
            throw new CoreValidationException(ErrorCode.INVALID_INPUT, java.util.Map.of(),
                "'exDate' must be a date YYYY-MM-DD.");
        }
    }

    private static <T> T pick(T update, T current) {
        return update != null ? update : current;
    }

    private static String clearable(String update, String current) {
        if (update == null) return current;
        return update.isBlank() ? null : update;
    }

    private static String trimToNull(String s) {
        return s == null || s.isBlank() ? null : s.trim();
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
                        new BatchTransactionRequest(null, in.skipDuplicates(), ctx.source(), in.transactions()));
                    res.warnings().forEach(ctx::warn);
                    List<String> uuids = res.created().stream().map(CreatedTransactionSummary::uuid).toList();
                    String summary = "Created " + res.created().size() + " transaction(s) (skipped "
                        + res.skippedDuplicates().size() + " duplicate(s))";
                    String uuid = uuids.size() == 1 ? uuids.get(0) : null;
                    OpOutcome out = uuids.isEmpty()
                        ? OpOutcome.unchanged(uuid, res, summary)
                        : OpOutcome.changed(uuid, res, summary);
                    out = out.withAffected(uuids).withCount(uuids.size());
                    if (res.created().size() == 1) {
                        // One booking: name it and list what was booked ("Kauf · SAP: Betrag 1.000 EUR ...").
                        CreateTransactionItem item = in.transactions().get(res.created().get(0).index());
                        java.util.Map<String, Object> booked = described(client, item);
                        out = out.on(targetOf(booked)).withValues(booked.entrySet().stream()
                            .filter(e -> e.getValue() != null).map(e -> FieldChange.of(e.getKey(), null, e.getValue()))
                            .toList());
                    }
                    return out;
                }),
            Operation.of("transaction.update",
                "Change a transaction. Omitted fields keep their value. It is re-booked through the same validation "
                    + "as transactions.create (both sides of buys, sells and transfers), so it gets a NEW uuid.",
                UpdateInput.class, "TRANSACTION_UPDATED",
                (client, in, ctx) -> {
                    String uuid = Inputs.required(in.uuid(), "uuid");
                    CreateTransactionItem prev = adapter.describeTransaction(client, uuid);
                    java.util.Map<String, Object> before = described(client, prev);
                    CreateTransactionItem next = adapter.carriedOver(client, prev, overlay(prev, in),
                        in.currency() != null, in.fxRate() != null);
                    adapter.deleteTransaction(client, uuid);
                    BatchTransactionCoreResult res = adapter.applyTransactionBatch(client,
                        new BatchTransactionRequest(null, false, ctx.source(), List.of(next)));
                    res.warnings().forEach(ctx::warn);
                    String newUuid = res.created().get(0).uuid();
                    java.util.Map<String, Object> after = described(client, next);
                    before.put("bookingSource", trimToNull(prev.bookingSource()));
                    after.put("bookingSource", trimToNull(next.bookingSource()));
                    return OpOutcome.changed(newUuid, new Updated(uuid, newUuid, next, res.warnings()),
                        "Updated transaction " + uuid + " (now " + newUuid + ")").withAffected(List.of(uuid, newUuid))
                        .on(targetOf(before)).withValues(FieldChange.between(before, after));
                }),
            Operation.of("transaction.delete",
                "Delete a transaction together with its coupled cross entry.",
                DeleteInput.class, "TRANSACTION_DELETED",
                (client, in, ctx) -> {
                    String uuid = Inputs.required(in.uuid(), "uuid");
                    java.util.Map<String, Object> gone = described(client, adapter.describeTransaction(client, uuid));
                    boolean cross = adapter.deleteTransaction(client, uuid);
                    return OpOutcome.changed(uuid, new Deleted(uuid, cross),
                        "Deleted transaction " + uuid + (cross ? " (with coupled cross-entry)" : ""))
                        .withAffected(List.of(uuid)).on(targetOf(gone))
                        .withValues(gone.entrySet().stream().filter(e -> e.getValue() != null)
                            .map(e -> FieldChange.of(e.getKey(), e.getValue(), null)).toList());
                })
        );
    }

    /** A booking in readable form for the audit log: type, date, amounts and names instead of UUIDs. */
    static java.util.Map<String, Object> described(name.abuchen.portfolio.model.Client client, CreateTransactionItem t) {
        java.util.Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("type", t.type());
        m.put("date", t.date());
        m.put("amount", t.amount() == null ? null : t.amount() + (t.currency() != null ? " " + t.currency() : ""));
        m.put("shares", t.shares());
        m.put("fees", noneIfZero(t.fees()));
        m.put("taxes", noneIfZero(t.taxes()));
        m.put("security", nameOf(client.getSecurities(), t.securityUuid()));
        m.put("depot", nameOf(client.getPortfolios(), t.portfolioUuid()));
        m.put("toDepot", nameOf(client.getPortfolios(), t.toPortfolioUuid()));
        m.put("account", nameOf(client.getAccounts(), t.accountUuid()));
        m.put("fromAccount", nameOf(client.getAccounts(), t.fromAccountUuid()));
        m.put("toAccount", nameOf(client.getAccounts(), t.toAccountUuid()));
        m.put("exDate", t.exDate());
        m.put("note", t.note());
        return m;
    }

    /** The booking mask sends 0 for "no fees": the log must not take that for a change. */
    private static Double noneIfZero(Double value) {
        return value == null || value == 0 ? null : value;
    }

    private static String nameOf(List<? extends name.abuchen.portfolio.model.Named> items, String uuid) {
        if (uuid == null) return null;
        return items.stream().filter(n -> uuid.equals(uuidOf(n)))
            .map(name.abuchen.portfolio.model.Named::getName).findFirst().orElse(null);
    }

    private static String uuidOf(Object o) {
        if (o instanceof name.abuchen.portfolio.model.Security s) return s.getUUID();
        if (o instanceof name.abuchen.portfolio.model.Account a) return a.getUUID();
        if (o instanceof name.abuchen.portfolio.model.Portfolio p) return p.getUUID();
        return null;
    }

    /** The booking's object: its security, else its (source) account. */
    private static String targetOf(java.util.Map<String, Object> booked) {
        for (String k : List.of("security", "account", "fromAccount", "depot")) {
            if (booked.get(k) != null) return booked.get(k).toString();
        }
        return null;
    }
}
