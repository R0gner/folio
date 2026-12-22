package dev.folio.core.ops;

import dev.folio.core.ClientFilters;
import dev.folio.core.ClientFilters.SavedFilter;
import dev.folio.core.ConfigurationSets;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ConfigurationSet;
import name.abuchen.portfolio.model.ConfigurationSet.Configuration;
import name.abuchen.portfolio.model.Portfolio;

/**
 * PP desktop's grouped accounts. The uuid of a group is also what PP dashboards, data series and Folio's dashboards
 * refer to, so no operation ever changes it, and entries Folio cannot resolve stay in the group.
 */
public final class ClientFilterOps {

    private static final int FULL = Classification.ONE_HUNDRED_PERCENT;

    private ClientFilterOps() {}

    public record ElementInput(
        @Doc(value = "UUID of a depot or cash account.", required = true) String uuid,
        @Doc("Ownership share in percent, 0.01 to 100 with at most two decimals (default 100).") Double sharePercent
    ) {}

    private static final String NAME_DOC = "Name; when empty, the names of its depots and accounts, as in PP.";

    public record CreateInput(
        @Doc(NAME_DOC) String name,
        @Doc(value = "At least one depot or cash account.", required = true) List<ElementInput> elements
    ) {}

    public record UpdateInput(
        @Doc(value = "UUID of the group; it stays the same.", required = true) String uuid,
        @Doc(NAME_DOC) String name,
        @Doc("The whole list (replaces it), at least one. Entries whose depot or account is gone stay in the group.")
        List<ElementInput> elements
    ) {}

    public record DeleteInput(@Doc(value = "UUID of the group.", required = true) String uuid) {}

    public record ReorderInput(
        @Doc(value = "UUIDs of all groups in display order.", required = true) List<String> uuids
    ) {}

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("clientFilter.create", "Create one of PP's grouped accounts.", CreateInput.class,
                "CLIENT_FILTER_CREATED",
                (client, in, ctx) -> {
                    Map<Object, Integer> elements = resolve(client, Inputs.required(in.elements(), "elements"));
                    Configuration c = new Configuration(nameOr(in.name(), elements), ClientFilters.format(elements, List.of()));
                    set(client).add(c);
                    return changed(client, c, "Created");
                }),
            Operation.of("clientFilter.update", "Rename one of PP's grouped accounts or change its depots and accounts.",
                UpdateInput.class, "CLIENT_FILTER_UPDATED",
                (client, in, ctx) -> {
                    Configuration c = require(client, in.uuid());
                    SavedFilter before = ClientFilters.parse(client, c);
                    Map<Object, Integer> elements = before.elements();
                    if (in.elements() != null) {
                        elements = resolve(client, in.elements());
                        // Untouched contents stay as PP wrote them, character for character.
                        if (!sameElements(elements, before.elements())) {
                            c.setData(ClientFilters.format(elements, before.unknownTokens()));
                        }
                    }
                    if (in.name() != null) c.setName(nameOr(in.name(), elements));
                    SavedFilter after = ClientFilters.parse(client, c);
                    List<FieldChange> values = new ArrayList<>();
                    if (!Objects.equals(before.name(), after.name())) {
                        values.add(FieldChange.of("name", before.name(), after.name()));
                    }
                    if (!sameElements(before.elements(), after.elements())) {
                        values.add(FieldChange.of("elements", describe(before.elements()), describe(after.elements())));
                    }
                    if (values.isEmpty()) {
                        return OpOutcome.unchanged(c.getUUID(), ClientFilters.state(after),
                            "No change to grouped accounts '" + after.name() + "'").on(after.name());
                    }
                    return changed(client, c, "Updated").withValues(values);
                }),
            Operation.of("clientFilter.delete", "Delete one of PP's grouped accounts (its depots and accounts stay).",
                DeleteInput.class, "CLIENT_FILTER_DELETED",
                (client, in, ctx) -> {
                    Configuration c = require(client, in.uuid());
                    OpOutcome outcome = changed(client, c, "Deleted");
                    set(client).remove(c);
                    return outcome;
                }),
            Operation.of("clientFilter.reorder", "Set the order of PP's grouped accounts.", ReorderInput.class,
                "CLIENT_FILTERS_REORDERED",
                (client, in, ctx) -> {
                    List<String> uuids = Inputs.required(in.uuids(), "uuids");
                    List<Configuration> before = ConfigurationSets.read(client, ClientFilters.KEY).toList();
                    if (uuids.size() != before.size() || new HashSet<>(uuids).size() != uuids.size()) {
                        throw new CoreValidationException("'uuids' must list every group exactly once.");
                    }
                    List<Configuration> next = uuids.stream().map(uuid -> require(client, uuid)).toList();
                    if (next.equals(before)) {
                        return OpOutcome.unchanged("client-filters", uuids, "Order of grouped accounts unchanged");
                    }
                    ConfigurationSet set = set(client);
                    set.clear();
                    next.forEach(set::add);
                    return OpOutcome.changed("client-filters", uuids, "Reordered grouped accounts").withValues(
                        List.of(FieldChange.of("order", names(client, before), names(client, next))));
                })
        );
    }

    private static OpOutcome changed(Client client, Configuration c, String verb) {
        SavedFilter f = ClientFilters.parse(client, c);
        return OpOutcome.changed(f.uuid(), ClientFilters.state(f), verb + " grouped accounts '" + f.name() + "'").on(f.name());
    }

    private static ConfigurationSet set(Client client) {
        return ConfigurationSets.forUpdate(client, ClientFilters.KEY);
    }

    private static Configuration require(Client client, String uuid) {
        String id = Inputs.required(uuid, "uuid");
        return ConfigurationSets.read(client, ClientFilters.KEY).filter(c -> id.equals(c.getUUID())).findFirst()
            .orElseThrow(() -> new CoreNotFoundException(ErrorCode.CLIENT_FILTER_NOT_FOUND, Map.of("uuid", id),
                "No grouped accounts with UUID " + id + " found."));
    }

    /** The depots and accounts with their weight, in the given order. */
    private static Map<Object, Integer> resolve(Client client, List<ElementInput> inputs) {
        if (inputs.isEmpty()) throw new CoreValidationException("'elements' needs at least one depot or account.");
        Map<Object, Integer> out = new LinkedHashMap<>();
        for (ElementInput in : inputs) {
            String uuid = Inputs.required(Inputs.required(in, "elements").uuid(), "uuid");
            Object element = Stream.<Object>concat(
                    client.getPortfolios().stream().filter(p -> uuid.equals(p.getUUID())),
                    client.getAccounts().stream().filter(a -> uuid.equals(a.getUUID()))).findFirst()
                .orElseThrow(() -> new CoreNotFoundException(ErrorCode.ACCOUNT_NOT_FOUND, Map.of("uuid", uuid),
                    "No depot or account with UUID " + uuid + " found."));
            if (out.put(element, weight(in.sharePercent())) != null) {
                throw new CoreValidationException("Depot or account " + uuid + " is listed twice.");
            }
        }
        return out;
    }

    private static int weight(Double percent) {
        if (percent == null) return FULL;
        if (!(percent >= 0.01 && percent <= 100)) {
            throw new CoreValidationException("'sharePercent' must be between 0.01 and 100.");
        }
        BigDecimal weight = BigDecimal.valueOf(percent).movePointRight(2).stripTrailingZeros();
        if (weight.scale() > 0) throw new CoreValidationException("'sharePercent' takes at most two decimals.");
        return weight.intValueExact();
    }

    /** Order counts only within the depots and within the accounts: PP writes the depots first. */
    private static boolean sameElements(Map<Object, Integer> a, Map<Object, Integer> b) {
        return ClientFilters.format(a, List.of()).equals(ClientFilters.format(b, List.of()));
    }

    private static String nameOr(String name, Map<Object, Integer> elements) {
        return name != null && !name.isBlank() ? name.trim()
            : ordered(elements).map(e -> nameOf(e.getKey())).collect(Collectors.joining(", "));
    }

    private static String describe(Map<Object, Integer> elements) {
        return ordered(elements).map(e -> e.getValue() == FULL ? nameOf(e.getKey())
            : nameOf(e.getKey()) + " " + BigDecimal.valueOf(e.getValue(), 2).stripTrailingZeros().toPlainString() + " %")
            .collect(Collectors.joining(", "));
    }

    private static Stream<Map.Entry<Object, Integer>> ordered(Map<Object, Integer> elements) {
        return Stream.concat(elements.entrySet().stream().filter(e -> e.getKey() instanceof Portfolio),
            elements.entrySet().stream().filter(e -> e.getKey() instanceof Account));
    }

    private static String nameOf(Object element) {
        return element instanceof Portfolio p ? p.getName() : ((Account) element).getName();
    }

    private static String names(Client client, List<Configuration> groups) {
        return groups.stream().map(c -> ClientFilters.parse(client, c).name()).collect(Collectors.joining(", "));
    }
}
