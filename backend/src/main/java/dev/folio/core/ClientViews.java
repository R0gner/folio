package dev.folio.core;

import dev.folio.core.CoreErrors.CoreValidationException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Locale;
import java.util.function.Predicate;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentVehicle;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.CurrencyUnit;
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

    /** Whether Portfolio Performance knows {@code code} as a currency (and can look up its exchange rates). */
    public static boolean isKnownCurrency(String code) {
        return code != null && CurrencyUnit.containsCurrencyCode(code);
    }

    public static CurrencyConverter createConverter(Client client, String reportingCurrency) {
        return new CurrencyConverterImpl(new ExchangeRateProviderFactory(client), reportingCurrency);
    }

    /**
     * Returns {@code client} itself for "all"/blank, otherwise PP's filtered view. The filter is a
     * comma-separated list of at most one depot/account UUID and any number of taxonomy categories as
     * {@code <taxonomyId>:<categoryId>} (category ids from PP templates repeat across taxonomies).
     * Categories of one taxonomy combine with OR, different taxonomies with AND (weights multiply);
     * the result narrows the depot/account view via PP's classification filter, the order it expects.
     */
    public static Client applyFilter(Client client, String filter) {
        if (filter == null || filter.isBlank() || "all".equalsIgnoreCase(filter.trim())) {
            return client;
        }
        Client view = client;
        Map<Taxonomy, List<Classification>> categories = new LinkedHashMap<>();
        boolean scoped = false;
        for (String raw : filter.split(",")) {
            String id = raw.trim();
            if (id.isEmpty() || "all".equalsIgnoreCase(id)) continue;
            if (id.contains(":")) {
                int sep = id.indexOf(':');
                Taxonomy taxonomy = client.getTaxonomy(id.substring(0, sep));
                Classification c = taxonomy == null ? null : taxonomy.getClassificationById(id.substring(sep + 1));
                if (c == null || c.getParent() == null) {
                    throw new CoreValidationException(ErrorCode.FILTER_CATEGORY_NOT_FOUND, Map.of("id", id), "Unknown category: " + id);
                }
                categories.computeIfAbsent(taxonomy, t -> new ArrayList<>()).add(c);
                continue;
            }
            if (scoped) throw new IllegalArgumentException("At most one depot or account per filter: " + filter);
            view = scope(client, id);
            scoped = true;
        }
        return categories.isEmpty() ? view : new ClientClassificationFilter(combine(categories)).filter(view);
    }

    /**
     * One synthetic classification (never attached to the model) holding each vehicle's combined weight:
     * the sum of its weights within a taxonomy's selected categories (capped at 100 %), multiplied across
     * taxonomies; a vehicle missing from any taxonomy's selection drops out.
     */
    private static Classification combine(Map<Taxonomy, List<Classification>> categories) {
        Map<InvestmentVehicle, Double> combined = null;
        for (List<Classification> selected : categories.values()) {
            Map<InvestmentVehicle, Integer> weights = new HashMap<>();
            for (Classification c : selected) {
                // a category whose ancestor is selected too is already covered by it
                if (selected.stream().noneMatch(other -> other != c && isAncestor(other, c))) collect(c, weights);
            }
            if (combined == null) {
                combined = new HashMap<>();
                for (var e : weights.entrySet()) combined.put(e.getKey(), share(e.getValue()));
            } else {
                Map<InvestmentVehicle, Double> next = new HashMap<>();
                for (var e : combined.entrySet()) {
                    Integer w = weights.get(e.getKey());
                    if (w != null) next.put(e.getKey(), e.getValue() * share(w));
                }
                combined = next;
            }
        }
        Classification out = new Classification("folio-filter", "filter");
        combined.forEach((vehicle, share) -> {
            int weight = (int) Math.round(share * Classification.ONE_HUNDRED_PERCENT);
            if (weight > 0) out.addAssignment(new Classification.Assignment(vehicle, weight));
        });
        return out;
    }

    private static void collect(Classification c, Map<InvestmentVehicle, Integer> weights) {
        for (Classification.Assignment a : c.getAssignments()) {
            weights.merge(a.getInvestmentVehicle(), a.getWeight(), Integer::sum);
        }
        for (Classification child : c.getChildren()) collect(child, weights);
    }

    private static boolean isAncestor(Classification candidate, Classification c) {
        for (Classification p = c.getParent(); p != null; p = p.getParent()) {
            if (p == candidate) return true;
        }
        return false;
    }

    private static double share(int weight) {
        return Math.min(weight, Classification.ONE_HUNDRED_PERCENT) / (double) Classification.ONE_HUNDRED_PERCENT;
    }

    private static Client scope(Client client, String uuid) {
        return ownerFilter(client, uuid).filter(client);
    }

    private static PortfolioClientFilter ownerFilter(Client client, String uuid) {
        for (Portfolio portfolio : client.getPortfolios()) {
            if (uuid.equals(portfolio.getUUID())) {
                return new PortfolioClientFilter(portfolio);
            }
        }
        for (Account account : client.getAccounts()) {
            if (uuid.equals(account.getUUID())) {
                return new PortfolioClientFilter(List.of(), List.of(account));
            }
        }
        throw new CoreValidationException(ErrorCode.FILTER_NOT_FOUND, Map.of("uuid", uuid), "Unknown filter UUID: " + uuid);
    }

    /**
     * Which real transactions a list of bookings shows for a depot/account-only filter, the rule of PP
     * desktop's "All transactions" view: the owner or the other side of a coupled entry is in the filter.
     * PP's filtered client is for calculations; it rewrites bookings that cross the filter boundary into
     * synthetic ones (a buy paid from an outside account becomes a delivery, with new uuids on every call).
     * Returns null for a filter with categories, which only the filtered client can express.
     */
    public static Predicate<TransactionPair<?>> listingFilter(Client client, String filter) {
        String normalized = normalizeFilter(filter);
        if ("all".equalsIgnoreCase(normalized)) return pair -> true;
        if (normalized.contains(":")) return null;
        PortfolioClientFilter owners = null;
        for (String raw : normalized.split(",")) {
            String id = raw.trim();
            if (id.isEmpty() || "all".equalsIgnoreCase(id)) continue;
            if (owners != null) throw new IllegalArgumentException("At most one depot or account per filter: " + filter);
            owners = ownerFilter(client, id);
        }
        if (owners == null) return pair -> true;
        PortfolioClientFilter selected = owners;
        return pair -> selected.hasElement(pair.getOwner())
            || (pair.getTransaction().getCrossEntry() != null
                && selected.hasElement(pair.getTransaction().getCrossEntry().getCrossOwner(pair.getTransaction())));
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

    /**
     * All time up to {@code end}. PP values an interval from the close of its start day, so it starts the
     * day before the first booking: otherwise that day's bookings become the start value and the first
     * day's gain (purchase price vs. close) drops out.
     */
    public static Interval allTime(Client client, LocalDate end) {
        LocalDate start = earliestTransactionDate(client).minusDays(1);
        return Interval.of(start.isAfter(end) ? end : start, end);
    }

    /** The requested period; without {@code from} ("Max") it is {@link #allTime}. */
    public static Interval resolveInterval(Client client, LocalDate from, LocalDate to) {
        LocalDate end = to != null ? to : LocalDate.now();
        if (from == null) {
            return allTime(client, end);
        }
        LocalDate start = from;
        if (start.isAfter(end)) {
            start = end;
        }
        return Interval.of(start, end);
    }
}
