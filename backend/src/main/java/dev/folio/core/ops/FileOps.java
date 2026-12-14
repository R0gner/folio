package dev.folio.core.ops;

import dev.folio.core.CoreErrors.CoreValidationException;
import java.util.List;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;

/** File-level settings. */
public final class FileOps {

    private FileOps() {}

    public record UpdateInput(
        @Doc("ISO 4217 base (reporting) currency. Only for files without any transactions yet, e.g. right after "
            + "creating a new file.")
        String baseCurrency
    ) {}

    public record FileState(String baseCurrency) {}

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("file.update", "Change file-level settings.", UpdateInput.class, "FILE_UPDATED",
                (client, in, ctx) -> {
                    String before = client.getBaseCurrency();
                    if (in.baseCurrency() != null) {
                        String currency = AccountOps.currency(client, Inputs.required(in.baseCurrency(), "baseCurrency"));
                        if (!currency.equals(client.getBaseCurrency()) && hasTransactions(client)) {
                            throw new CoreValidationException("The base currency can only change while the file has "
                                + "no transactions.");
                        }
                        client.setBaseCurrency(currency);
                    }
                    String summary = "Base currency " + client.getBaseCurrency();
                    return client.getBaseCurrency().equals(before)
                        ? OpOutcome.unchanged(null, new FileState(before), summary)
                        : OpOutcome.changed(null, new FileState(client.getBaseCurrency()), summary)
                            .withValues(List.of(FieldChange.of("baseCurrency", before, client.getBaseCurrency())));
                })
        );
    }

    private static boolean hasTransactions(Client client) {
        for (Account a : client.getAccounts()) if (!a.getTransactions().isEmpty()) return true;
        for (Portfolio p : client.getPortfolios()) if (!p.getTransactions().isEmpty()) return true;
        return false;
    }
}
