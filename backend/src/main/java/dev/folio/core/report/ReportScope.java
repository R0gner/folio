package dev.folio.core.report;

import dev.folio.core.ClientViews;
import java.time.LocalDate;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.util.Interval;

/**
 * The common input of every filtered report: the raw client (taxonomies, securities, FX rates),
 * the depot/account-filtered view, the normalized filter and the reporting currency.
 */
record ReportScope(String fileId, Client rawClient, Client client, String filter,
                   String currency, CurrencyConverter converter) {

    static ReportScope of(String fileId, Client rawClient, String filter, String requestedCurrency) {
        String normalizedFilter = ClientViews.normalizeFilter(filter);
        Client client = ClientViews.applyFilter(rawClient, normalizedFilter);
        String currency = ClientViews.resolveCurrency(rawClient, requestedCurrency);
        return new ReportScope(fileId, rawClient, client, normalizedFilter, currency,
            ClientViews.createConverter(rawClient, currency));
    }

    Interval interval(LocalDate from, LocalDate to) {
        return ClientViews.resolveInterval(client, from, to);
    }
}
