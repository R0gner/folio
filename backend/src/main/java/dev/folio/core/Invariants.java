package dev.folio.core;

import java.util.Collections;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.CrossEntry;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionOwner;
import name.abuchen.portfolio.model.Watchlist;

/**
 * Cheap structural invariants of a PP {@link Client}: no orphan references (securities, accounts, depots,
 * cross entries, watchlists, taxonomy assignments, plans), unique UUIDs, non-negative amounts and shares,
 * account bookings in the account's currency. Linear in the file size.
 *
 * <p>Real files may already break some of these (imports, old PP versions), so the write path only fails on
 * violations a write <em>adds</em> ({@link #introduced}). Enabled with {@code -Dfolio.invariants=true} (tests
 * and dev), off in production.
 */
public final class Invariants {

    public static final boolean ENABLED = Boolean.getBoolean("folio.invariants");

    private Invariants() {}

    /** Violations present in {@code after} but not in {@code before}. */
    public static List<String> introduced(Set<String> before, Client after) {
        Set<String> now = check(after);
        now.removeAll(before);
        return List.copyOf(now);
    }

    /** Every violation, one stable line each (so two states can be diffed). */
    public static Set<String> check(Client client) {
        Set<String> out = new LinkedHashSet<>();
        Set<Security> securities = identitySet(client.getSecurities());
        Set<Account> accounts = identitySet(client.getAccounts());
        Set<Portfolio> portfolios = identitySet(client.getPortfolios());
        Map<Transaction, TransactionOwner<?>> owners = new IdentityHashMap<>();
        Set<String> uuids = new HashSet<>();

        for (Security s : client.getSecurities()) unique(uuids, s.getUUID(), "security", out);
        for (Account a : client.getAccounts()) {
            unique(uuids, a.getUUID(), "account", out);
            for (AccountTransaction t : a.getTransactions()) {
                owners.put(t, a);
                if (!a.getCurrencyCode().equals(t.getCurrencyCode())) {
                    out.add("account " + a.getUUID() + ": transaction " + t.getUUID() + " in " + t.getCurrencyCode()
                        + ", account in " + a.getCurrencyCode());
                }
            }
        }
        for (Portfolio p : client.getPortfolios()) {
            unique(uuids, p.getUUID(), "depot", out);
            for (PortfolioTransaction t : p.getTransactions()) owners.put(t, p);
            Account ref = p.getReferenceAccount();
            if (ref != null && !accounts.contains(ref)) {
                out.add("depot " + p.getUUID() + ": reference account " + ref.getUUID() + " is not in the file");
            }
        }

        for (Map.Entry<Transaction, TransactionOwner<?>> e : owners.entrySet()) {
            Transaction t = e.getKey();
            String id = "transaction " + t.getUUID();
            unique(uuids, t.getUUID(), "transaction", out);
            if (t.getAmount() < 0) out.add(id + ": negative amount " + t.getAmount());
            if (t.getShares() < 0) out.add(id + ": negative shares " + t.getShares());
            Security sec = t.getSecurity();
            if (sec != null && !securities.contains(sec)) {
                out.add(id + ": security " + sec.getUUID() + " is not in the file");
            }
            if (t instanceof PortfolioTransaction && sec == null) out.add(id + ": depot booking without security");
            CrossEntry cross = t.getCrossEntry();
            if (cross != null) {
                Transaction other = cross.getCrossTransaction(t);
                TransactionOwner<?> otherOwner = cross.getCrossOwner(t);
                if (other == null || owners.get(other) != otherOwner) {
                    out.add(id + ": cross entry " + (other == null ? "missing" : other.getUUID())
                        + " is not booked in its owner");
                }
                if (cross.getOwner(t) != e.getValue()) out.add(id + ": cross entry names another owner");
            }
        }

        for (Watchlist w : client.getWatchlists()) {
            for (Security s : w.getSecurities()) {
                if (!securities.contains(s)) out.add("watchlist '" + w.getName() + "': security " + s.getUUID()
                    + " is not in the file");
            }
        }
        for (Taxonomy taxonomy : client.getTaxonomies()) {
            taxonomy.getAllClassifications().forEach(c -> c.getAssignments().forEach(a -> {
                Object v = a.getInvestmentVehicle();
                boolean known = v instanceof Security s ? securities.contains(s)
                    : v instanceof Account acc && accounts.contains(acc);
                if (!known) out.add("taxonomy '" + taxonomy.getName() + "': assignment in '" + c.getName()
                    + "' points to " + (v == null ? "nothing" : v.getClass().getSimpleName()) + " outside the file");
            }));
        }
        for (InvestmentPlan plan : client.getPlans()) {
            String id = "plan '" + plan.getName() + "'";
            if (plan.getSecurity() != null && !securities.contains(plan.getSecurity())) out.add(id + ": orphan security");
            if (plan.getPortfolio() != null && !portfolios.contains(plan.getPortfolio())) out.add(id + ": orphan depot");
            if (plan.getAccount() != null && !accounts.contains(plan.getAccount())) out.add(id + ": orphan account");
            for (Transaction t : plan.getTransactions()) {
                if (!owners.containsKey(t)) out.add(id + ": transaction " + t.getUUID() + " is no longer booked");
            }
        }
        return out;
    }

    private static void unique(Set<String> uuids, String uuid, String kind, Set<String> out) {
        if (!uuids.add(uuid)) out.add(kind + " " + uuid + ": duplicate UUID");
    }

    private static <T> Set<T> identitySet(List<T> items) {
        Set<T> set = Collections.newSetFromMap(new IdentityHashMap<>());
        set.addAll(items);
        return set;
    }
}
