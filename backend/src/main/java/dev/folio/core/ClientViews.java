package dev.folio.core;

import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.snapshot.filter.PortfolioClientFilter;
import name.abuchen.portfolio.util.Interval;

/**
 * Read-side primitives shared by reports and write-side checks: depot/account filtering,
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

    /** Returns {@code client} itself for "all"/blank, otherwise PP's filtered view for one depot or account. */
    public static Client applyFilter(Client client, String filter) {
        if (filter == null || filter.isBlank() || "all".equalsIgnoreCase(filter.trim())) {
            return client;
        }
        String uuid = filter.trim();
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
