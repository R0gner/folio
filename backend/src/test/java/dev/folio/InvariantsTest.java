package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.Invariants;
import dev.folio.fixtures.Presets;
import java.util.List;
import java.util.Set;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import org.junit.jupiter.api.Test;

/** The runtime invariant checker finds what a broken write would leave behind, and only what it added. */
class InvariantsTest {

    @Test
    void presetsAreClean() {
        for (Presets.Preset p : Presets.all()) {
            if (p.name().equals("large") || p.name().equals("huge")) continue;
            assertEquals(Set.of(), Invariants.check(p.build(Presets.DEFAULT_SEED, Presets.DEFAULT_AS_OF, 1)), p.name());
        }
    }

    @Test
    void halfDeletedBuyIsReportedOnce() {
        Client client = Presets.find("edge-basic").orElseThrow().build(Presets.DEFAULT_SEED, Presets.DEFAULT_AS_OF, 1);
        Set<String> before = Invariants.check(client);
        Account cash = client.getAccounts().get(0);
        AccountTransaction buyCash = cash.getTransactions().stream()
            .filter(t -> t.getType() == AccountTransaction.Type.BUY).findFirst().orElseThrow();
        cash.getTransactions().remove(buyCash); // a half-deleted buy: the depot side stays booked

        List<String> added = Invariants.introduced(before, client);
        assertTrue(added.stream().anyMatch(v -> v.contains("is not booked in its owner")), added::toString);
        assertEquals(List.of(), Invariants.introduced(Invariants.check(client), client), "already known violations are not new");
    }
}
