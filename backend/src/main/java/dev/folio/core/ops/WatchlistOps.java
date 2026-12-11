package dev.folio.core.ops;

import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.PpNumberUtil;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Watchlist;

/**
 * Watchlists. PP watchlists have no id, so they are addressed by their (unique, case-insensitive) name,
 * and a {@code ref} binds to the name.
 */
public final class WatchlistOps {

    private WatchlistOps() {}

    public record CreateInput(
        @Doc(value = "Name, unique among watchlists (case-insensitive).", required = true) String name,
        @Doc("Security UUIDs (or $refs) in display order.") List<String> securityUuids
    ) {}

    public record UpdateInput(
        @Doc(value = "Current name of the watchlist.", required = true) String name,
        @Doc("New name.") String newName,
        @Doc("Replace the whole list with these security UUIDs, in this order.") List<String> securityUuids,
        @Doc("Append these security UUIDs (already listed ones are skipped).") List<String> add,
        @Doc("Remove these security UUIDs.") List<String> remove
    ) {}

    public record DeleteInput(@Doc(value = "Name of the watchlist.", required = true) String name) {}

    /** One listed security with its latest price and the change against the price before it. */
    public record Entry(
        String uuid, String name, String isin, String ticker, String currency,
        Double latestPrice, LocalDate latestPriceDate, Double changePct
    ) {}

    public record WatchlistState(String name, List<Entry> securities) {}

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
                    client.addWatchlist(w);
                    WatchlistState s = state(w);
                    return OpOutcome.changed(name, s, "Created watchlist '" + name + "'");
                }),
            Operation.of("watchlist.update", "Rename a watchlist or change its securities.", UpdateInput.class,
                "WATCHLIST_UPDATED",
                (client, in, ctx) -> {
                    Watchlist w = require(client, in.name());
                    if (in.newName() != null) {
                        String name = Inputs.required(in.newName(), "newName");
                        requireUnique(client, name, w);
                        w.setName(name);
                    }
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
                    WatchlistState s = state(w);
                    return OpOutcome.changed(w.getName(), s, "Updated watchlist '" + w.getName() + "'");
                }),
            Operation.of("watchlist.delete", "Delete a watchlist (the securities stay).", DeleteInput.class,
                "WATCHLIST_DELETED",
                (client, in, ctx) -> {
                    Watchlist w = require(client, in.name());
                    client.removeWatchlist(w);
                    return OpOutcome.changed(w.getName(), state(w), "Deleted watchlist '" + w.getName() + "'");
                })
        );
    }

    public static WatchlistsReport report(String fileId, Client client) {
        return new WatchlistsReport(fileId, client.getWatchlists().stream().map(WatchlistOps::state).toList());
    }

    private static Watchlist require(Client client, String name) {
        String n = Inputs.required(name, "name");
        for (Watchlist w : client.getWatchlists()) {
            if (w.getName() != null && w.getName().trim().equalsIgnoreCase(n)) return w;
        }
        throw new CoreNotFoundException("No watchlist named '" + n + "' found.");
    }

    private static void requireUnique(Client client, String name, Watchlist self) {
        for (Watchlist w : client.getWatchlists()) {
            if (w != self && w.getName() != null && w.getName().trim().equalsIgnoreCase(name.trim())) {
                throw new CoreDuplicateException("A watchlist named '" + w.getName() + "' already exists.");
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

    private static WatchlistState state(Watchlist w) {
        return new WatchlistState(w.getName(), w.getSecurities().stream()
            .map(WatchlistOps::entry).toList());
    }

    private static Entry entry(Security s) {
        SecurityPrice last = s.getSecurityPrice(LocalDate.now());
        boolean hasPrice = last != null && last.getValue() != 0;
        SecurityPrice previous = null;
        if (hasPrice) {
            List<SecurityPrice> prices = s.getPrices();
            for (int i = prices.size() - 1; i >= 0; i--) {
                SecurityPrice p = prices.get(i);
                if (p.getDate().isBefore(last.getDate()) && p.getValue() != 0) {
                    previous = p;
                    break;
                }
            }
        }
        Double changePct = previous != null ? (double) last.getValue() / previous.getValue() - 1 : null;
        return new Entry(s.getUUID(), s.getName(), blankToNull(s.getIsin()), blankToNull(s.getTickerSymbol()),
            s.getCurrencyCode(), hasPrice ? PpNumberUtil.quoteValue(last.getValue()) : null,
            hasPrice ? last.getDate() : null, changePct);
    }

    private static String blankToNull(String v) {
        return v == null || v.isBlank() ? null : v;
    }
}
