package dev.folio.core.ops;

import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.money.CurrencyUnit;

/** Cash account and depot (PP portfolio) operations. */
public final class AccountOps {

    private AccountOps() {}

    public record AccountCreateInput(
        @Doc(value = "Name, unique among cash accounts (case-insensitive), e.g. 'Trading 212 Cash'.", required = true)
        String name,
        @Doc("ISO 4217 currency. Defaults to the file's base currency.") String currency,
        @Doc("Free-text note.") String note
    ) {}

    public record AccountUpdateInput(
        @Doc(value = "Cash account UUID.", required = true) String uuid,
        @Doc("New name, unique among cash accounts.") String name,
        @Doc("ISO 4217 currency. Only allowed while the account has no transactions.") String currency,
        @Doc("Note; empty string clears it.") String note,
        @Doc("Retired (inactive) flag. Retired accounts are hidden from pickers but keep their history.") Boolean retired
    ) {}

    public record DepotCreateInput(
        @Doc(value = "Name, unique among depots (case-insensitive), e.g. 'Trading 212'.", required = true) String name,
        @Doc("Reference cash account UUID (or a $ref from the same changeset). Buys and sells book cash there. "
            + "Defaults to none; PP then asks for an account on every buy.") String referenceAccountUuid,
        @Doc("Free-text note.") String note
    ) {}

    public record DepotUpdateInput(
        @Doc(value = "Depot UUID.", required = true) String uuid,
        @Doc("New name, unique among depots.") String name,
        @Doc("New reference cash account UUID.") String referenceAccountUuid,
        @Doc("Note; empty string clears it.") String note,
        @Doc("Retired (inactive) flag.") Boolean retired
    ) {}

    public record DeleteInput(
        @Doc(value = "UUID. Only accounts/depots without any transactions can be deleted; retire the others.",
            required = true)
        String uuid
    ) {}

    public record AccountState(String uuid, String kind, String name, String currency, String note,
                               String referenceAccountUuid, boolean retired) {}

    public record Deleted(String uuid, String kind, String name) {}

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("account.create", "Create a cash account (Verrechnungskonto).",
                AccountCreateInput.class, "ACCOUNT_CREATED",
                (client, in, ctx) -> {
                    String name = Inputs.required(in.name(), "name");
                    requireUniqueAccountName(client, name, null);
                    Account account = new Account(name);
                    account.setCurrencyCode(currency(client, in.currency()));
                    account.setNote(trimToNull(in.note()));
                    client.addAccount(account);
                    AccountState s = state(account);
                    return OpOutcome.changed(s.uuid(), s, "Created cash account '" + name + "' (" + s.uuid() + ")").on(name)
                        .withValues(created(described(client, s)));
                }),
            Operation.of("account.update", "Rename a cash account, change its note, currency or retired flag. "
                    + "Omitted fields stay unchanged.",
                AccountUpdateInput.class, "ACCOUNT_UPDATED",
                (client, in, ctx) -> {
                    Account account = requireAccount(client, Inputs.required(in.uuid(), "uuid"));
                    AccountState before = state(account);
                    if (in.name() != null) {
                        String name = Inputs.required(in.name(), "name");
                        requireUniqueAccountName(client, name, account);
                        if (!name.equals(account.getName())) account.setName(name);
                    }
                    if (in.currency() != null) {
                        String currency = currency(client, in.currency());
                        if (!currency.equals(account.getCurrencyCode())) {
                            if (!account.getTransactions().isEmpty()) {
                                throw new CoreValidationException(ErrorCode.ACCOUNT_CURRENCY_LOCKED,
                                    Map.of("name", account.getName()), "Cannot change the currency of '" + account.getName()
                                    + "' because it has transactions.");
                            }
                            account.setCurrencyCode(currency);
                        }
                    }
                    String note = in.note() == null ? account.getNote() : trimToNull(in.note());
                    if (!Objects.equals(note, account.getNote())) account.setNote(note);
                    if (in.retired() != null && in.retired() != account.isRetired()) account.setRetired(in.retired());
                    return updated(client, before, state(account));
                }),
            Operation.of("account.delete", "Delete a cash account that has no transactions and is no depot's "
                    + "reference account.",
                DeleteInput.class, "ACCOUNT_DELETED",
                (client, in, ctx) -> {
                    Account account = requireAccount(client, Inputs.required(in.uuid(), "uuid"));
                    if (!account.getTransactions().isEmpty()) {
                        throw new CoreValidationException(ErrorCode.ACCOUNT_HAS_TRANSACTIONS,
                            Map.of("name", account.getName()), "Cash account '" + account.getName() + "' has "
                            + account.getTransactions().size() + " transaction(s); retire it instead.");
                    }
                    for (Portfolio p : client.getPortfolios()) {
                        if (p.getReferenceAccount() == account) {
                            throw new CoreValidationException(ErrorCode.ACCOUNT_IS_REFERENCE,
                                Map.of("name", account.getName(), "depot", p.getName()),
                                "Cash account '" + account.getName()
                                + "' is the reference account of depot '" + p.getName() + "'.");
                        }
                    }
                    requireNoPlan(client, account, account.getName(), "Cash account '" + account.getName() + "'");
                    client.removeAccount(account);
                    return OpOutcome.changed(account.getUUID(), new Deleted(account.getUUID(), "ACCOUNT", account.getName()),
                        "Deleted cash account '" + account.getName() + "' (" + account.getUUID() + ")").on(account.getName());
                }),
            Operation.of("depot.create", "Create a depot (securities account).",
                DepotCreateInput.class, "DEPOT_CREATED",
                (client, in, ctx) -> {
                    String name = Inputs.required(in.name(), "name");
                    requireUniqueDepotName(client, name, null);
                    Portfolio depot = new Portfolio(name);
                    if (trimToNull(in.referenceAccountUuid()) != null) {
                        depot.setReferenceAccount(requireAccount(client, in.referenceAccountUuid().trim()));
                    }
                    depot.setNote(trimToNull(in.note()));
                    client.addPortfolio(depot);
                    AccountState s = state(depot);
                    return OpOutcome.changed(s.uuid(), s, "Created depot '" + name + "' (" + s.uuid() + ")").on(name)
                        .withValues(created(described(client, s)));
                }),
            Operation.of("depot.update", "Rename a depot, change its reference account, note or retired flag. "
                    + "Omitted fields stay unchanged.",
                DepotUpdateInput.class, "ACCOUNT_UPDATED",
                (client, in, ctx) -> {
                    Portfolio depot = requireDepot(client, Inputs.required(in.uuid(), "uuid"));
                    AccountState before = state(depot);
                    if (in.name() != null) {
                        String name = Inputs.required(in.name(), "name");
                        requireUniqueDepotName(client, name, depot);
                        if (!name.equals(depot.getName())) depot.setName(name);
                    }
                    if (in.referenceAccountUuid() != null) {
                        Account ref = requireAccount(client, Inputs.required(in.referenceAccountUuid(),
                            "referenceAccountUuid"));
                        if (ref != depot.getReferenceAccount()) depot.setReferenceAccount(ref);
                    }
                    String note = in.note() == null ? depot.getNote() : trimToNull(in.note());
                    if (!Objects.equals(note, depot.getNote())) depot.setNote(note);
                    if (in.retired() != null && in.retired() != depot.isRetired()) depot.setRetired(in.retired());
                    return updated(client, before, state(depot));
                }),
            Operation.of("depot.delete", "Delete a depot that has no transactions.",
                DeleteInput.class, "DEPOT_DELETED",
                (client, in, ctx) -> {
                    Portfolio depot = requireDepot(client, Inputs.required(in.uuid(), "uuid"));
                    if (!depot.getTransactions().isEmpty()) {
                        throw new CoreValidationException(ErrorCode.DEPOT_HAS_TRANSACTIONS,
                            Map.of("name", depot.getName()), "Depot '" + depot.getName() + "' has "
                            + depot.getTransactions().size() + " transaction(s); retire it instead.");
                    }
                    requireNoPlan(client, depot, depot.getName(), "Depot '" + depot.getName() + "'");
                    client.removePortfolio(depot);
                    return OpOutcome.changed(depot.getUUID(), new Deleted(depot.getUUID(), "PORTFOLIO", depot.getName()),
                        "Deleted depot '" + depot.getName() + "' (" + depot.getUUID() + ")").on(depot.getName());
                })
        );
    }

    /** Records the fields that changed; an update that changes nothing is a no-op (nothing is written). */
    private static OpOutcome updated(Client client, AccountState before, AccountState after) {
        List<FieldChange> values = FieldChange.between(described(client, before), described(client, after));
        List<String> fields = values.stream().map(FieldChange::field).toList();
        String label = "ACCOUNT".equals(after.kind()) ? "cash account" : "depot";
        if (fields.isEmpty()) {
            return OpOutcome.unchanged(after.uuid(), after, "No change to " + label + " '" + after.name() + "'")
                .on(after.name());
        }
        String state = fields.contains("retired") ? (after.retired() ? ", inactive" : ", active") : "";
        return OpOutcome.changed(after.uuid(), after, "Updated " + label + " '" + after.name() + "' ("
            + after.uuid() + ")" + state).on(after.name()).withValues(values);
    }

    /** A new object's set fields as "field: value" lines (no old side; name and the default flag left out). */
    private static List<FieldChange> created(java.util.Map<String, Object> fields) {
        return fields.entrySet().stream()
            .filter(e -> e.getValue() != null && !"name".equals(e.getKey()) && !"retired".equals(e.getKey()))
            .map(e -> FieldChange.of(e.getKey(), null, e.getValue())).toList();
    }

    /** The fields an update can change, readable (reference account by name), for "old → new" in the audit log. */
    private static java.util.Map<String, Object> described(Client client, AccountState s) {
        java.util.Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("name", s.name());
        if ("ACCOUNT".equals(s.kind())) m.put("currency", s.currency());
        m.put("referenceAccount", client.getAccounts().stream()
            .filter(a -> a.getUUID().equals(s.referenceAccountUuid())).map(Account::getName).findFirst().orElse(null));
        m.put("note", s.note());
        m.put("retired", s.retired());
        return m;
    }

    private static AccountState state(Account a) {
        return new AccountState(a.getUUID(), "ACCOUNT", a.getName(), a.getCurrencyCode(), a.getNote(), null, a.isRetired());
    }

    private static AccountState state(Portfolio p) {
        Account ref = p.getReferenceAccount();
        return new AccountState(p.getUUID(), "PORTFOLIO", p.getName(), ref != null ? ref.getCurrencyCode() : null,
            p.getNote(), ref != null ? ref.getUUID() : null, p.isRetired());
    }

    private static void requireNoPlan(Client client, Object owner, String name, String label) {
        for (name.abuchen.portfolio.model.InvestmentPlan p : client.getPlans()) {
            if (p.getAccount() == owner || p.getPortfolio() == owner) {
                throw new CoreValidationException(ErrorCode.ACCOUNT_IN_PLAN,
                    Map.of("name", name, "plan", p.getName()),
                    label + " is used by savings plan '" + p.getName() + "'.");
            }
        }
    }

    static String currency(Client client, String raw) {
        if (trimToNull(raw) == null) return client.getBaseCurrency();
        String code = raw.trim().toUpperCase(Locale.ROOT);
        if (CurrencyUnit.getInstance(code) == null) {
            throw new CoreValidationException(ErrorCode.CURRENCY_UNKNOWN, Map.of("currency", raw.trim()),
                "Unknown currency '" + raw + "'.");
        }
        return code;
    }

    private static void requireUniqueAccountName(Client client, String name, Account self) {
        for (Account a : client.getAccounts()) {
            if (a != self && name.equalsIgnoreCase(a.getName())) {
                throw new CoreDuplicateException(ErrorCode.ACCOUNT_EXISTS, Map.of("name", name),
                    "A cash account named '" + name + "' already exists (uuid=" + a.getUUID() + ").");
            }
        }
    }

    private static void requireUniqueDepotName(Client client, String name, Portfolio self) {
        for (Portfolio p : client.getPortfolios()) {
            if (p != self && name.equalsIgnoreCase(p.getName())) {
                throw new CoreDuplicateException(ErrorCode.DEPOT_EXISTS, Map.of("name", name),
                    "A depot named '" + name + "' already exists (uuid=" + p.getUUID() + ").");
            }
        }
    }

    public static Account requireAccount(Client client, String uuid) {
        return client.getAccounts().stream().filter(a -> uuid.equals(a.getUUID())).findFirst()
            .orElseThrow(() -> new CoreNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, Map.of("uuid", uuid),
                "No cash account with uuid '" + uuid + "'."));
    }

    public static Portfolio requireDepot(Client client, String uuid) {
        return client.getPortfolios().stream().filter(p -> uuid.equals(p.getUUID())).findFirst()
            .orElseThrow(() -> new CoreNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, Map.of("uuid", uuid),
                "No depot with uuid '" + uuid + "'."));
    }
}
