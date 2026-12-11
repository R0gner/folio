package dev.folio.core;

import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.snapshot.filter.ClientClassificationFilter;
import name.abuchen.portfolio.snapshot.filter.PortfolioClientFilter;
import name.abuchen.portfolio.util.Interval;

/**
 * Read-side primitives shared by reports and write-side checks: depot/account/category filtering,
 * reporting currency, FX converter and the default reporting interval.
 */
public final class ClientViews {

    private ClientViews() {}

    public static String normalizeFilter(String filter) {
        return (filter == null || filter.isBlank()) ? "all" : filter.trim();
    }

    public static String resolveCurrency(Client client, String requestedCurrency) {
        if (requestedCurrency == null || requestedCurrency.isBlank()) {
            return client.getBaseCurrency();
        }
        return requestedCurrency.trim().toUpperCase(Locale.ROOT);
    }

    public static CurrencyConverter createConverter(Client client, String reportingCurrency) {
        return new CurrencyConverterImpl(new ExchangeRateProviderFactory(client), reportingCurrency);
    }

    /**
     * Returns {@code client} itself for "all"/blank, otherwise PP's filtered view. The filter is a
     * comma-separated list of at most one depot/account UUID and at most one taxonomy category as
     * {@code <taxonomyId>:<categoryId>} (category ids from PP templates repeat across taxonomies);
     * the category narrows to the securities (and cash accounts) assigned to it, with partial weights,
     * after the depot/account filter, the order PP's own classification filter expects.
     */
    public static Client applyFilter(Client client, String filter) {
        if (filter == null || filter.isBlank() || "all".equalsIgnoreCase(filter.trim())) {
            return client;
        }
        Client view = client;
        Classification category = null;
        boolean scoped = false;
        for (String raw : filter.split(",")) {
            String id = raw.trim();
            if (id.isEmpty() || "all".equalsIgnoreCase(id)) continue;
            if (id.contains(":")) {
                if (category != null) throw new IllegalArgumentException("At most one category per filter: " + filter);
                category = findCategory(client, id);
                continue;
            }
            if (scoped) throw new IllegalArgumentException("At most one depot or account per filter: " + filter);
            view = scope(client, id);
            scoped = true;
        }
        return category == null ? view : new ClientClassificationFilter(category).filter(view);
    }

    private static Client scope(Client client, String uuid) {
        for (Portfolio portfolio : client.getPortfolios()) {
            if (uuid.equals(portfolio.getUUID())) {
                return new PortfolioClientFilter(portfolio).filter(client);
            }
        }
        for (Account account : client.getAccounts()) {
            if (uuid.equals(account.getUUID())) {
                return new PortfolioClientFilter(List.of(), List.of(account)).filter(client);
            }
        }
        throw new IllegalArgumentException("Unknown filter UUID: " + uuid);
    }

    private static Classification findCategory(Client client, String term) {
        int sep = term.indexOf(':');
        Taxonomy taxonomy = client.getTaxonomy(term.substring(0, sep));
        Classification c = taxonomy == null ? null : taxonomy.getClassificationById(term.substring(sep + 1));
        if (c == null || c.getParent() == null) throw new IllegalArgumentException("Unknown category: " + term);
        return c;
    }

    public static LocalDate earliestTransactionDate(Client client) {
        LocalDate earliest = null;
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            LocalDate d = pair.getTransaction().getDateTime().toLocalDate();
            if (earliest == null || d.isBefore(earliest)) {
                earliest = d;
            }
        }
        return earliest != null ? earliest : LocalDate.now().minusYears(1);
    }

    public static Interval resolveInterval(Client client, LocalDate from, LocalDate to) {
        LocalDate end = to != null ? to : LocalDate.now();
        LocalDate start = from != null ? from : earliestTransactionDate(client);
        if (start.isAfter(end)) {
            start = end;
        }
        return Interval.of(start, end);
    }
}
