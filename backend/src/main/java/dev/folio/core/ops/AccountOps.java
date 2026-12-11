package dev.folio.core.ops;

import dev.folio.core.CoreErrors.CoreNotFoundException;
import java.util.List;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;

/** Cash account and depot (PP portfolio) operations. */
public final class AccountOps {

    private AccountOps() {}

    public record UpdateInput(
        @Doc(value = "Account or depot UUID.", required = true) String uuid,
        @Doc("Retired (inactive) flag. Retired accounts are hidden from pickers but keep their history.") Boolean retired
    ) {}

    public record AccountState(String uuid, String kind, String name, boolean retired) {}

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("account.update", "Change a cash account.", UpdateInput.class, "ACCOUNT_UPDATED",
                (client, in, ctx) -> {
                    Account account = requireAccount(client, Inputs.required(in.uuid(), "uuid"));
                    if (in.retired() != null) account.setRetired(in.retired());
                    return updated(new AccountState(account.getUUID(), "ACCOUNT", account.getName(), account.isRetired()));
                }),
            Operation.of("depot.update", "Change a depot (securities account).", UpdateInput.class, "ACCOUNT_UPDATED",
                (client, in, ctx) -> {
                    Portfolio depot = requireDepot(client, Inputs.required(in.uuid(), "uuid"));
                    if (in.retired() != null) depot.setRetired(in.retired());
                    return updated(new AccountState(depot.getUUID(), "PORTFOLIO", depot.getName(), depot.isRetired()));
                })
        );
    }

    private static OpOutcome updated(AccountState state) {
        String what = state.retired() ? "Marked inactive: " : "Marked active: ";
        return OpOutcome.changed(state.uuid(), state, what + state.name() + " (" + state.uuid() + ")");
    }

    public static Account requireAccount(Client client, String uuid) {
        return client.getAccounts().stream().filter(a -> uuid.equals(a.getUUID())).findFirst()
            .orElseThrow(() -> new CoreNotFoundException("No cash account with uuid '" + uuid + "'."));
    }

    public static Portfolio requireDepot(Client client, String uuid) {
        return client.getPortfolios().stream().filter(p -> uuid.equals(p.getUUID())).findFirst()
            .orElseThrow(() -> new CoreNotFoundException("No depot with uuid '" + uuid + "'."));
    }
}
