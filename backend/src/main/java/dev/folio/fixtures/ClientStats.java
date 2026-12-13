package dev.folio.fixtures;

import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;

/**
 * Key figures of a client: what the CLI prints and what the round-trip test compares before and after
 * PP has written and re-read a file. Balances come from PP ({@link Account#getCurrentAmount}); share
 * counts are plain sums of the stored transactions, as a file-level invariant rather than a valuation.
 */
public record ClientStats(
    int accounts, int retiredAccounts, int portfolios, int retiredPortfolios, int securities, int retiredSecurities,
    int accountTransactions, int portfolioTransactions, int prices, int plans, int planTransactions,
    int taxonomies, int classifications, int assignments,
    Map<String, Long> balances, Map<String, Long> shares) {

    public static ClientStats of(Client client) {
        int accountTx = 0;
        int portfolioTx = 0;
        int prices = 0;
        int classifications = 0;
        int assignments = 0;
        Map<String, Long> balances = new LinkedHashMap<>();
        Map<String, Long> shares = new TreeMap<>();
        LocalDateTime farFuture = LocalDateTime.of(2999, 12, 31, 0, 0);
        for (Account a : client.getAccounts()) {
            accountTx += a.getTransactions().size();
            balances.put(a.getUUID(), a.getCurrentAmount(farFuture));
        }
        for (Portfolio p : client.getPortfolios()) {
            portfolioTx += p.getTransactions().size();
            for (PortfolioTransaction t : p.getTransactions()) {
                long sign = t.getType().isPurchase() ? 1 : -1;
                shares.merge(p.getUUID() + "/" + t.getSecurity().getUUID(), sign * t.getShares(), Long::sum);
            }
        }
        for (Security s : client.getSecurities()) prices += s.getPrices().size();
        for (Taxonomy t : client.getTaxonomies()) {
            for (Classification c : t.getAllClassifications()) {
                classifications++;
                assignments += c.getAssignments().size();
            }
        }
        int planTx = client.getPlans().stream().mapToInt(p -> p.getTransactions().size()).sum();
        return new ClientStats(
            client.getAccounts().size(), (int) client.getAccounts().stream().filter(Account::isRetired).count(),
            client.getPortfolios().size(), (int) client.getPortfolios().stream().filter(Portfolio::isRetired).count(),
            client.getSecurities().size(), (int) client.getSecurities().stream().filter(Security::isRetired).count(),
            accountTx, portfolioTx, prices, client.getPlans().size(), planTx,
            client.getTaxonomies().size(), classifications, assignments, balances, shares);
    }

    /** One-line summary for the CLI. */
    public String summary() {
        return String.format("accounts=%d (retired %d) depots=%d (retired %d) securities=%d (retired %d) "
                + "accountTx=%d portfolioTx=%d prices=%d plans=%d taxonomies=%d assignments=%d",
            accounts, retiredAccounts, portfolios, retiredPortfolios, securities, retiredSecurities,
            accountTransactions, portfolioTransactions, prices, plans, taxonomies, assignments);
    }
}
