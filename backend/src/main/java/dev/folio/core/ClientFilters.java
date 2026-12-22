package dev.folio.core;

import dev.folio.core.ops.Doc;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ConfigurationSet.Configuration;
import name.abuchen.portfolio.model.ConfigurationSet.WellKnownConfigurationSets;
import name.abuchen.portfolio.model.Portfolio;

/**
 * PP desktop's grouped accounts: named combinations of depots and cash accounts with an ownership share, kept in the
 * file's settings. PP reads them only in its UI ({@code ClientFilterMenu}), so the format is read here the same lenient
 * way: a comma-separated list of {@code uuid} or {@code uuid:weight}; an unknown uuid is skipped, a weight PP cannot use
 * means 100 %. The calculations stay PP's ({@code PortfolioClientFilter}).
 */
public final class ClientFilters {

    public static final String KEY = WellKnownConfigurationSets.CLIENT_FILTER_DEFINITIONS.getKey();

    private static final int FULL = Classification.ONE_HUNDRED_PERCENT;

    private ClientFilters() {}

    /** One group. {@code weights} holds a depot or account only when its share is below 100 %. */
    public record SavedFilter(String uuid, String name, List<Portfolio> portfolios, List<Account> accounts,
                              Map<Object, Integer> weights, List<String> unknownTokens) {

        /** PP does not offer a group none of whose depots and accounts exist any more. */
        public boolean usable() {
            return !portfolios.isEmpty() || !accounts.isEmpty();
        }

        public int weight(Object element) {
            return weights.getOrDefault(element, FULL);
        }

        /** Every depot, then every account, with its weight. */
        public Map<Object, Integer> elements() {
            Map<Object, Integer> out = new LinkedHashMap<>();
            portfolios.forEach(p -> out.put(p, weight(p)));
            accounts.forEach(a -> out.put(a, weight(a)));
            return out;
        }
    }

    public record ClientFiltersReport(String fileId, List<ClientFilterState> filters) {}

    public record ClientFilterState(
        @Doc("Use it as filter in every report; it stays the same when the group is changed") String uuid,
        String name,
        @Doc("Depots first, then cash accounts") List<ClientFilterElement> elements,
        @Doc("Entries whose depot or account is no longer in the file; they count for nothing") int unknownElements,
        @Doc("false when no depot or account of the group exists any more: such a group cannot be used as filter")
        boolean usable
    ) {}

    public record ClientFilterElement(
        String uuid,
        @Doc(value = "What it is", allowed = {"PORTFOLIO", "ACCOUNT"}) String kind,
        String name,
        @Doc("Ownership share in percent, 0.01 to 100") double sharePercent
    ) {}

    public static List<SavedFilter> list(Client client) {
        return ConfigurationSets.read(client, KEY).map(c -> parse(client, c)).toList();
    }

    static Optional<SavedFilter> find(Client client, String uuid) {
        return ConfigurationSets.read(client, KEY).filter(c -> uuid.equals(c.getUUID())).findFirst()
            .map(c -> parse(client, c));
    }

    public static SavedFilter parse(Client client, Configuration configuration) {
        Map<String, Portfolio> depots = new LinkedHashMap<>();
        client.getPortfolios().forEach(p -> depots.put(p.getUUID(), p));
        Map<String, Account> cash = new LinkedHashMap<>();
        client.getAccounts().forEach(a -> cash.put(a.getUUID(), a));

        List<Portfolio> portfolios = new ArrayList<>();
        List<Account> accounts = new ArrayList<>();
        Map<Object, Integer> weights = new LinkedHashMap<>();
        List<String> unknown = new ArrayList<>();
        String data = configuration.getData() == null ? "" : configuration.getData();
        for (String token : data.split(",")) {
            if (token.isEmpty()) continue;
            int separator = token.indexOf(':');
            String uuid = separator < 0 ? token : token.substring(0, separator);
            Portfolio portfolio = depots.get(uuid);
            Account account = cash.get(uuid);
            if (portfolio != null) {
                if (!portfolios.contains(portfolio)) portfolios.add(portfolio);
            } else if (account != null) {
                if (!accounts.contains(account)) accounts.add(account);
            } else {
                unknown.add(token);
                continue;
            }
            int weight = separator < 0 ? FULL : weight(token.substring(separator + 1));
            if (weight < FULL) weights.put(portfolio != null ? portfolio : account, weight);
        }
        String name = configuration.getName();
        if (name == null || name.isBlank()) {
            name = Stream.concat(portfolios.stream().map(Portfolio::getName), accounts.stream().map(Account::getName))
                .collect(Collectors.joining(", "));
        }
        return new SavedFilter(configuration.getUUID(), name, List.copyOf(portfolios), List.copyOf(accounts), weights, unknown);
    }

    /** The entry as PP writes it: depots before accounts, 100 % left out. Unresolved entries follow unchanged. */
    public static String format(Map<Object, Integer> elements, List<String> unknownTokens) {
        Stream<String> depots = elements.entrySet().stream().filter(e -> e.getKey() instanceof Portfolio)
            .map(e -> token(((Portfolio) e.getKey()).getUUID(), e.getValue()));
        Stream<String> cash = elements.entrySet().stream().filter(e -> e.getKey() instanceof Account)
            .map(e -> token(((Account) e.getKey()).getUUID(), e.getValue()));
        return Stream.of(depots, cash, unknownTokens.stream()).flatMap(s -> s).collect(Collectors.joining(","));
    }

    private static String token(String uuid, int weight) {
        return weight == FULL ? uuid : uuid + ":" + weight;
    }

    private static int weight(String raw) {
        try {
            int weight = Integer.parseInt(raw.trim());
            return weight < 1 || weight > FULL ? FULL : weight;
        } catch (NumberFormatException e) {
            return FULL;
        }
    }

    public static ClientFiltersReport report(String fileId, Client client) {
        return new ClientFiltersReport(fileId, list(client).stream().map(ClientFilters::state).toList());
    }

    public static ClientFilterState state(SavedFilter f) {
        List<ClientFilterElement> elements = Stream.concat(
            f.portfolios().stream().map(p -> new ClientFilterElement(p.getUUID(), "PORTFOLIO", p.getName(), percent(f.weight(p)))),
            f.accounts().stream().map(a -> new ClientFilterElement(a.getUUID(), "ACCOUNT", a.getName(), percent(f.weight(a))))
        ).toList();
        return new ClientFilterState(f.uuid(), f.name(), elements, f.unknownTokens().size(), f.usable());
    }

    private static double percent(int weight) {
        return weight * 100.0 / FULL;
    }
}
