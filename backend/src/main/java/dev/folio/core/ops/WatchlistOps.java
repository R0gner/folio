package dev.folio.core.ops;

import dev.folio.core.ConfigurationSets;
import dev.folio.core.ErrorCode;
import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.SecurityPrices;
import dev.folio.core.SecurityPrices.SecurityPriceFigures;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ConfigurationSet;
import name.abuchen.portfolio.model.ConfigurationSet.Configuration;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Watchlist;

/**
 * Watchlists. PP watchlists have no id, so they are addressed by their (unique, case-insensitive) name,
 * and a {@code ref} binds to the name.
 *
 * <p>Each watchlist's table columns are Folio's own view setting. They live in the file's settings like
 * PP desktop's column configurations (configuration set {@value #COLUMNS_SET}, one entry per watchlist,
 * named like it), so they travel with the file and a rename or delete through Folio carries them along.
 * PP desktop ignores the set; a list renamed there falls back to the default columns.
 */
public final class WatchlistOps {

    private WatchlistOps() {}

    static final String COLUMNS_SET = "folio-watchlist-columns";

    /** Column ids a watchlist table can show (the name column is always first and not part of it). */
    public static final List<String> COLUMNS =
        concat(List.of("price", "allTimeHigh", "limit", "limitDistance"), SecurityPrices.PERIOD_CODES.stream().map(p -> "change:" + p).toList());

    static final List<String> DEFAULT_COLUMNS = List.of("price", "change:1D");

    private static final String COLUMNS_DOC = "Table columns in display order (the name column always comes "
        + "first): `price` (latest price and its date), `allTimeHigh` (distance of the latest "
        + "price to the highest one), `limit` (the limit price that is reached or closest), `limitDistance` (how far the "
        + "latest price is from it), `change:<period>` (price change, period 1D = against "
        + "the previous price, 1W, 1M, 3M, 6M, 1Y, 3Y, 5Y = since that long before the latest price, YTD = since the "
        + "last price of the previous year). "
        + "Folio's own view setting, stored in the file's settings; an empty list shows only the names.";

    public record CreateInput(
        @Doc(value = "Name, unique among watchlists (case-insensitive).", required = true) String name,
        @Doc("Security UUIDs (or $refs) in display order.") List<String> securityUuids,
        @Doc(COLUMNS_DOC) List<String> columns
    ) {}

    public record UpdateInput(
        @Doc(value = "Current name of the watchlist.", required = true) String name,
        @Doc("New name.") String newName,
        @Doc("Replace the whole list with these security UUIDs, in this order.") List<String> securityUuids,
        @Doc("Append these security UUIDs (already listed ones are skipped).") List<String> add,
        @Doc("Remove these security UUIDs.") List<String> remove,
        @Doc(COLUMNS_DOC) List<String> columns
    ) {}

    public record DeleteInput(@Doc(value = "Name of the watchlist.", required = true) String name) {}

    public record WatchlistState(
        String name,
        @Doc("Table columns in display order (defaults until set, see watchlist.update `columns`).") List<String> columns,
        List<SecurityPriceFigures> securities
    ) {}

    public record WatchlistsReport(String fileId, List<WatchlistState> watchlists) {}

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("watchlist.create", "Create a watchlist.", CreateInput.class, "WATCHLIST_CREATED",
                (client, in, ctx) -> {
                    String name = Inputs.required(in.name(), "name");
                    requireUnique(client, name, null);
                    Watchlist w = new Watchlist();
                    w.setName(name);
                    if (in.securityUuids() != null) w.getSecurities().addAll(resolve(client, in.securityUuids()));
                    List<String> columns = in.columns() != null ? validColumns(in.columns()) : null;
                    client.addWatchlist(w);
                    // A leftover entry of a list deleted outside Folio must not dress up the new one.
                    columnsEntry(client, name).ifPresent(c -> columnsSet(client).remove(c));
                    if (columns != null) storeColumns(client, name, columns);
                    WatchlistState s = state(client, w);
                    return OpOutcome.changed(name, s, "Created watchlist '" + name + "'").on(name);
                }),
            Operation.of("watchlist.update", "Rename a watchlist or change its securities.", UpdateInput.class,
                "WATCHLIST_UPDATED",
                (client, in, ctx) -> {
                    Watchlist w = require(client, in.name());
                    String nameBefore = w.getName();
                    List<Security> before = new ArrayList<>(w.getSecurities());
                    List<String> columnsBefore = columns(client, w);
                    List<String> columns = in.columns() != null ? validColumns(in.columns()) : null;
                    if (in.newName() != null) {
                        String name = Inputs.required(in.newName(), "newName");
                        requireUnique(client, name, w);
                        Optional<Configuration> stored = columnsEntry(client, nameBefore);
                        // case-insensitive names: a leftover entry under the new name would shadow this list's
                        columnsEntry(client, name).filter(c -> stored.map(o -> o != c).orElse(true))
                            .ifPresent(c -> columnsSet(client).remove(c));
                        w.setName(name);
                        stored.ifPresent(c -> c.setName(name));
                    }
                    if (columns != null && !columns.equals(columnsBefore)) storeColumns(client, w.getName(), columns);
                    if (in.securityUuids() != null) {
                        List<Security> next = resolve(client, in.securityUuids());
                        w.getSecurities().clear();
                        w.getSecurities().addAll(next);
                    }
                    if (in.add() != null) {
                        for (Security s : resolve(client, in.add())) {
                            if (!w.getSecurities().contains(s)) w.getSecurities().add(s);
                        }
                    }
                    if (in.remove() != null) w.getSecurities().removeAll(resolve(client, in.remove()));
                    WatchlistState s = state(client, w);
                    List<FieldChange> values = new ArrayList<>();
                    if (!w.getName().equals(nameBefore)) values.add(FieldChange.of("name", nameBefore, w.getName()));
                    List<String> namesBefore = before.stream().map(Security::getName).toList();
                    List<String> namesAfter = w.getSecurities().stream().map(Security::getName).toList();
                    String added = FieldChange.added(namesBefore, namesAfter);
                    String removed = FieldChange.added(namesAfter, namesBefore);
                    if (added != null) values.add(FieldChange.of("added", null, added));
                    if (removed != null) values.add(FieldChange.of("removed", null, removed));
                    if (added == null && removed == null && !namesAfter.equals(namesBefore)) {
                        values.add(FieldChange.of("order", String.join(", ", namesBefore), String.join(", ", namesAfter)));
                    }
                    if (!s.columns().equals(columnsBefore)) {
                        values.add(FieldChange.of("columns", String.join(", ", columnsBefore), String.join(", ", s.columns())));
                    }
                    if (values.isEmpty()) {
                        return OpOutcome.unchanged(w.getName(), s, "No change to watchlist '" + w.getName() + "'")
                            .on(w.getName());
                    }
                    return OpOutcome.changed(w.getName(), s, "Updated watchlist '" + w.getName() + "'")
                        .on(w.getName()).withValues(values);
                }),
            Operation.of("watchlist.delete", "Delete a watchlist (the securities stay).", DeleteInput.class,
                "WATCHLIST_DELETED",
                (client, in, ctx) -> {
                    Watchlist w = require(client, in.name());
                    WatchlistState s = state(client, w);
                    client.removeWatchlist(w);
                    columnsEntry(client, w.getName()).ifPresent(c -> columnsSet(client).remove(c));
                    return OpOutcome.changed(w.getName(), s, "Deleted watchlist '" + w.getName() + "'").on(w.getName());
                })
        );
    }

    public static WatchlistsReport report(String fileId, Client client) {
        return new WatchlistsReport(fileId, client.getWatchlists().stream().map(w -> state(client, w)).toList());
    }

    private static Watchlist require(Client client, String name) {
        String n = Inputs.required(name, "name");
        for (Watchlist w : client.getWatchlists()) {
            if (w.getName() != null && w.getName().trim().equalsIgnoreCase(n)) return w;
        }
        throw new CoreNotFoundException(ErrorCode.WATCHLIST_NOT_FOUND, java.util.Map.of("name", n),
            "No watchlist named '" + n + "' found.");
    }

    private static void requireUnique(Client client, String name, Watchlist self) {
        for (Watchlist w : client.getWatchlists()) {
            if (w != self && w.getName() != null && w.getName().trim().equalsIgnoreCase(name.trim())) {
                throw new CoreDuplicateException(ErrorCode.WATCHLIST_EXISTS, java.util.Map.of("name", w.getName()),
                    "A watchlist named '" + w.getName() + "' already exists.");
            }
        }
    }

    private static List<Security> resolve(Client client, List<String> uuids) {
        Set<Security> out = new LinkedHashSet<>();
        for (int i = 0; i < uuids.size(); i++) {
            String uuid = uuids.get(i);
            if (uuid == null || uuid.isBlank()) throw new CoreValidationException("security uuid #" + i + " is empty.");
            out.add(InstrumentOps.require(client, uuid.trim()));
        }
        return new ArrayList<>(out);
    }

    private static WatchlistState state(Client client, Watchlist w) {
        return new WatchlistState(w.getName(), columns(client, w),
            SecurityPrices.of(client, w.getSecurities(), LocalDate.now()));
    }

    private static ConfigurationSet columnsSet(Client client) {
        return ConfigurationSets.forUpdate(client, COLUMNS_SET);
    }

    private static Optional<Configuration> columnsEntry(Client client, String name) {
        if (name == null) return Optional.empty();
        String n = name.trim();
        return ConfigurationSets.read(client, COLUMNS_SET)
            .filter(c -> c.getName() != null && c.getName().trim().equalsIgnoreCase(n)).findFirst();
    }

    /** The stored columns (unknown ids from a newer Folio dropped), or the defaults. */
    private static List<String> columns(Client client, Watchlist w) {
        return columnsEntry(client, w.getName()).map(Configuration::getData)
            .map(data -> data.isBlank() ? List.<String>of()
                : Arrays.stream(data.split(",")).map(String::trim).filter(COLUMNS::contains).distinct().toList())
            .orElse(DEFAULT_COLUMNS);
    }

    private static void storeColumns(Client client, String name, List<String> columns) {
        String data = String.join(",", columns);
        columnsEntry(client, name).ifPresentOrElse(c -> c.setData(data),
            () -> columnsSet(client).add(new Configuration(name, data)));
    }

    private static List<String> validColumns(List<String> columns) {
        Set<String> out = new LinkedHashSet<>();
        for (int i = 0; i < columns.size(); i++) {
            final int index = i;
            String c = columns.get(i) == null ? "" : columns.get(i).trim().toLowerCase(Locale.ROOT);
            String id = COLUMNS.stream().filter(k -> k.toLowerCase(Locale.ROOT).equals(c)).findFirst()
                .orElseThrow(() -> new CoreValidationException("columns[" + index + "]: unknown column '"
                    + c + "' (allowed: " + String.join(", ", COLUMNS) + ")."));
            if (!out.add(id)) throw new CoreValidationException("columns: '" + id + "' is listed twice.");
        }
        return List.copyOf(out);
    }

    private static <T> List<T> concat(List<T> a, List<T> b) {
        List<T> out = new ArrayList<>(a);
        out.addAll(b);
        return List.copyOf(out);
    }

}
