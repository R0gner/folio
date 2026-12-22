package dev.folio.core;

import dev.folio.core.CoreErrors.CoreValidationException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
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
     * comma-separated list of depots, cash accounts and PP's grouped accounts (their UUIDs; several are
     * the union of their bookings) and of taxonomy categories as {@code <taxonomyId>:<categoryId>}
     * (category ids from PP templates repeat across taxonomies). Categories of one taxonomy combine with
     * OR, different taxonomies with AND (weights multiply); the result narrows the depot/account view via
     * PP's classification filter, the order it expects.
     */
    public static Client applyFilter(Client client, String filter) {
        if (filter == null || filter.isBlank() || "all".equalsIgnoreCase(filter.trim())) {
            return client;
        }
        Selection selection = Selection.parse(client, filter);
        Client view = selection.owners() == null ? client : selection.owners().filter(client);
        return selection.categories().isEmpty() ? view
            : new ClientClassificationFilter(combine(selection.categories())).filter(view);
    }

    /** A filter taken apart: the depots, accounts and groups as PP's filter (null = none named), and the categories per taxonomy. */
    private record Selection(PortfolioClientFilter owners, Map<Taxonomy, List<Classification>> categories) {

        static Selection parse(Client client, String filter) {
            List<String> owners = new ArrayList<>();
            Map<Taxonomy, List<Classification>> categories = new LinkedHashMap<>();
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
                owners.add(id);
            }
            return new Selection(owners.isEmpty() ? null : ownerFilter(client, owners), categories);
        }
    }

    /**
     * Which savings plans a filter shows: the plan's depot or cash account is one of the filtered ones (or in a
     * filtered group), and what it books (the security, or the account of a cash plan) is in the filtered
     * categories. Like a group's bookings in {@link #listingFilter}, its plans keep their full amounts.
     */
    public static Predicate<InvestmentPlan> planFilter(Client client, String filter) {
        Selection selection = Selection.parse(client, normalizeFilter(filter));
        PortfolioClientFilter owners = selection.owners();
        Set<InvestmentVehicle> vehicles = selection.categories().isEmpty() ? null
            : combine(selection.categories()).getAssignments().stream()
                .map(Classification.Assignment::getInvestmentVehicle).collect(Collectors.toSet());
        return plan -> (owners == null
            || Stream.of(plan.getPortfolio(), plan.getAccount()).filter(Objects::nonNull).anyMatch(owners::hasElement))
            && (vehicles == null || vehicles.contains(plan.getSecurity() != null ? plan.getSecurity() : plan.getAccount()));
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

    /** The sub-categories in the order PP shows them: sorting in PP changes only their rank, not the stored list. */
    public static List<Classification> children(Classification category) {
        List<Classification> children = new ArrayList<>(category.getChildren());
        children.sort(Comparator.comparingInt(Classification::getRank));
        return children;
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

    /**
     * PP's filter for the union of depots, cash accounts and grouped accounts, looked up in this order. Only a
     * group carries shares below 100 %; an element named more than once counts with its highest share.
     */
    private static PortfolioClientFilter ownerFilter(Client client, List<String> uuids) {
        Map<Portfolio, Integer> portfolios = new LinkedHashMap<>();
        Map<Account, Integer> accounts = new LinkedHashMap<>();
        for (String uuid : uuids) {
            Portfolio portfolio = client.getPortfolios().stream().filter(p -> uuid.equals(p.getUUID())).findFirst().orElse(null);
            Account account = client.getAccounts().stream().filter(a -> uuid.equals(a.getUUID())).findFirst().orElse(null);
            if (portfolio != null) {
                portfolios.put(portfolio, Classification.ONE_HUNDRED_PERCENT);
            } else if (account != null) {
                accounts.put(account, Classification.ONE_HUNDRED_PERCENT);
            } else {
                ClientFilters.SavedFilter saved = ClientFilters.find(client, uuid).filter(ClientFilters.SavedFilter::usable)
                    .orElseThrow(() -> new CoreValidationException(ErrorCode.FILTER_NOT_FOUND, Map.of("uuid", uuid),
                        "Unknown filter UUID: " + uuid));
                saved.portfolios().forEach(p -> portfolios.merge(p, saved.weight(p), Math::max));
                saved.accounts().forEach(a -> accounts.merge(a, saved.weight(a), Math::max));
            }
        }
        Map<Object, Integer> weights = new HashMap<>(portfolios);
        weights.putAll(accounts);
        return new PortfolioClientFilter(List.copyOf(portfolios.keySet()), List.copyOf(accounts.keySet()), weights);
    }

    /**
     * Which real transactions a list of bookings shows for a depot/account-only filter, the rule of PP
     * desktop's "All transactions" view: the owner or the other side of a coupled entry is in the filter.
     * PP's filtered client is for calculations; it rewrites bookings that cross the filter boundary into
     * synthetic ones (a buy paid from an outside account becomes a delivery, with new uuids on every call).
     * Like there, the bookings of a group keep their full amounts, whatever share of it the group counts.
     * Returns null for a filter with categories, which only the filtered client can express.
     */
    public static Predicate<TransactionPair<?>> listingFilter(Client client, String filter) {
        String normalized = normalizeFilter(filter);
        if ("all".equalsIgnoreCase(normalized)) return pair -> true;
        if (normalized.contains(":")) return null;
        PortfolioClientFilter owners = Selection.parse(client, normalized).owners();
        if (owners == null) return pair -> true;
        return pair -> owners.hasElement(pair.getOwner())
            || (pair.getTransaction().getCrossEntry() != null
                && owners.hasElement(pair.getTransaction().getCrossEntry().getCrossOwner(pair.getTransaction())));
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
