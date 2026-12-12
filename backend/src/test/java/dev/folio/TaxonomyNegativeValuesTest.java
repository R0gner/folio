package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.*;
import java.nio.file.Path;
import java.time.LocalDateTime;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.money.Values;
import org.junit.jupiter.api.Test;

/** A negative account (loan, overdraft) counts in its category like in PP's taxonomy view. */
class TaxonomyNegativeValuesTest {

    @Test
    void negativeAccountKeepsCategoryWeightsAtHundredPercentOfNetTotal() throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = adapter.load(Path.of(System.getProperty("folio.fixtures.dir", "../fixtures"), "sample.xml"), null);

        Account account = client.getAccounts().get(0);
        AccountTransaction removal = new AccountTransaction();
        removal.setType(AccountTransaction.Type.REMOVAL);
        removal.setDateTime(LocalDateTime.now().minusDays(1));
        removal.setCurrencyCode(account.getCurrencyCode());
        // Overdraw by 1,000 so the account turns negative while the net total stays positive.
        removal.setAmount(account.getCurrentAmount(LocalDateTime.now()) + Values.Amount.factorize(1_000));
        account.addTransaction(removal);

        TaxonomiesReport report = adapter.computeTaxonomies("sample", client, "all", null, "EUR");
        boolean sawNegative = false;
        for (TaxonomyTree tree : report.taxonomies()) {
            double sum = tree.categories().stream().mapToDouble(TaxonomyCategoryNode::actualValue).sum();
            double weights = tree.categories().stream().mapToDouble(TaxonomyCategoryNode::actualWeight).sum();
            assertEquals(tree.totalValue(), sum, 0.05, "categories must add up to the net total in " + tree.name());
            assertEquals(1.0, weights, 0.001, "weights must add up to 100 % in " + tree.name());
            sawNegative |= tree.categories().stream().anyMatch(TaxonomyNegativeValuesTest::hasNegativePosition);
        }
        assertTrue(sawNegative, "the overdrawn account must show up with its negative value");
    }

    private static boolean hasNegativePosition(TaxonomyCategoryNode node) {
        return node.positions().stream().anyMatch(p -> p.marketValue() < 0)
            || node.children().stream().anyMatch(TaxonomyNegativeValuesTest::hasNegativePosition);
    }
}
