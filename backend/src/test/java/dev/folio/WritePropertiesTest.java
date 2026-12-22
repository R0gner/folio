package dev.folio;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.fail;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.ClientFilters;
import dev.folio.core.CodedException;
import dev.folio.core.Invariants;
import dev.folio.core.model.ChangeModels.ChangeRequest;
import dev.folio.core.model.ChangeModels.ChangesetResponse;
import dev.folio.service.ServiceExceptions.ServiceUnavailableException;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.snapshot.PortfolioSnapshot;
import net.jqwik.api.Arbitraries;
import net.jqwik.api.Arbitrary;
import net.jqwik.api.Combinators;
import net.jqwik.api.ForAll;
import net.jqwik.api.Property;
import net.jqwik.api.Provide;
import net.jqwik.api.lifecycle.AddLifecycleHook;
import net.jqwik.api.lifecycle.PropagationMode;
import net.jqwik.api.statistics.Statistics;

/**
 * Random sequences of writes (valid, conflicting and deliberately invalid) through the real write core on the
 * edge-basic fixture. After every step: a committed write is on disk exactly as in memory and survives PP's
 * reload, cash and share balances add up, no orphans appear; a rejected write changes nothing (file, memory,
 * revision, snapshots); restoring a write's snapshot gives back the file as it was before that write.
 * Indices in steps pick among the entities that exist at that moment, so shrunk counterexamples stay readable.
 */
@AddLifecycleHook(value = VerifyDepth.class, propagateTo = PropagationMode.ALL_DESCENDANTS)
class WritePropertiesTest {

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final LocalDate DAY0 = LocalDate.of(2023, 1, 2);
    private static final LocalDateTime END_OF_TIME = LocalDateTime.of(2999, 12, 31, 0, 0);

    sealed interface Step {
        /** A step the write core must reject whatever the state is. */
        default boolean invalid() {
            return false;
        }
    }

    record NewAccount(int name) implements Step {}
    record NewDepot(int name, int account) implements Step {}
    record NewSecurity(int name) implements Step {}
    record Cash(String type, int account, int cents, int day) implements Step {}
    record Trade(String type, int depot, int security, int account, int shares, int cents, int day) implements Step {}
    record Dividend(int account, int security, int cents, int day) implements Step {}
    record Transfer(int from, int to, int cents, int day) implements Step {}
    record DeleteTx(int tx) implements Step {}
    record UpdateTxAmount(int tx, int cents) implements Step {}
    record RenameAccount(int account, int name) implements Step {}
    record DeleteEntity(String kind, int index) implements Step {}
    record Watch(int security) implements Step {}
    record Classify(int security) implements Step {}
    record NewGroup(int depot, int account, int weight) implements Step {}
    record ChangeGroup(String kind, int group, int account, int weight) implements Step {}
    record Undo() implements Step {}
    record Invalid(int kind) implements Step {
        @Override
        public boolean invalid() {
            return true;
        }
    }

    @Property
    void randomWriteSequencesKeepTheFileConsistent(@ForAll("steps") List<Step> steps) throws Exception {
        try (WriteHarness h = WriteHarness.of(WriteHarness.presetXml("edge-basic"))) {
            Set<String> baseline = Invariants.check(h.live());
            Deque<Commit> undoable = new ArrayDeque<>();
            for (Step step : steps) {
                Statistics.label("outcome").collect(run(h, step, baseline, undoable));
            }
        }
        Statistics.label("outcome").coverage(c -> c.check("committed").percentage(p -> p > 25));
    }

    private record Commit(String backupId, byte[] before) {}

    private static String run(WriteHarness h, Step step, Set<String> baseline, Deque<Commit> undoable) throws Exception {
        byte[] before = h.diskBytes();
        String liveBefore = h.xmlOf(h.live());
        long revision = h.revision();
        int backups = h.backupCount();

        if (step instanceof Undo) {
            if (undoable.isEmpty()) return "nothing to undo";
            Commit last = undoable.pop();
            h.writes.restoreBackup(WriteHarness.FILE_ID, last.backupId(), "property-test");
            assertEquals(new String(last.before(), java.nio.charset.StandardCharsets.UTF_8),
                h.xmlOf(h.live()), "restoring the snapshot of the last write gives back the state before it");
            undoable.clear(); // the restore itself is a new write; older snapshots no longer undo one step
            assertConsistent(h, baseline);
            return "undone";
        }

        List<ChangeRequest> changes = changes(h.live(), step);
        ChangesetResponse response;
        try {
            response = h.apply(changes);
        } catch (CodedException e) {
            if (e instanceof ServiceUnavailableException) throw e;
            assertArrayEquals(before, h.diskBytes(), "rejected write left the file untouched: " + e.getMessage());
            assertEquals(liveBefore, h.xmlOf(h.live()), "rejected write left memory untouched");
            assertEquals(revision, h.revision(), "rejected write keeps the revision");
            assertEquals(backups, h.backupCount(), "rejected write leaves no snapshot behind");
            return "rejected";
        }
        if (step.invalid()) fail("invalid write was accepted: " + changes);
        if (!response.changed()) {
            assertArrayEquals(before, h.diskBytes(), "a no-op write does not touch the file");
            return "no-op";
        }
        assertNotNull(response.backupId(), "every committed write has a pre-write snapshot");
        assertEquals(revision + 1, h.revision(), "a commit bumps the revision once");
        undoable.push(new Commit(response.backupId(), before));
        assertConsistent(h, baseline);
        return "committed";
    }

    private static void assertConsistent(WriteHarness h, Set<String> baseline) throws Exception {
        Client live = h.live();
        String onDisk = new String(h.diskBytes(), java.nio.charset.StandardCharsets.UTF_8);
        assertEquals(onDisk, h.xmlOf(live), "the file on disk is what Folio holds in memory");
        assertEquals(onDisk, h.xmlOf(h.reloadFromDisk()), "PP reloads the file unchanged");
        assertEquals(List.of(), Invariants.introduced(baseline, live), "no new orphans or broken cross entries");

        for (Account a : live.getAccounts()) {
            long sum = 0;
            for (AccountTransaction t : a.getTransactions()) sum += t.getType().isCredit() ? t.getAmount() : -t.getAmount();
            assertEquals(sum, a.getCurrentAmount(END_OF_TIME), "balance of " + a.getName() + " is the sum of its bookings");
        }
        var converter = new CurrencyConverterImpl(new ExchangeRateProviderFactory(live), live.getBaseCurrency());
        for (Portfolio p : live.getPortfolios()) {
            Map<Security, Long> shares = new HashMap<>();
            for (PortfolioTransaction t : p.getTransactions()) {
                shares.merge(t.getSecurity(), t.getType().isPurchase() ? t.getShares() : -t.getShares(), Long::sum);
            }
            var positions = PortfolioSnapshot.create(p, converter, END_OF_TIME.toLocalDate()).getPositionsBySecurity();
            shares.forEach((sec, n) -> {
                var pos = positions.get(sec);
                assertEquals(n.longValue(), pos == null ? 0L : pos.getShares(),
                    "PP's position of " + sec.getName() + " in " + p.getName() + " is the sum of its bookings");
            });
        }
    }

    // ---- steps -> changesets --------------------------------------------------------------------

    private static List<ChangeRequest> changes(Client c, Step step) {
        List<String> accounts = c.getAccounts().stream().map(Account::getUUID).toList();
        List<String> depots = c.getPortfolios().stream().map(Portfolio::getUUID).toList();
        List<String> securities = c.getSecurities().stream().map(Security::getUUID).toList();
        List<String> txs = new ArrayList<>();
        c.getAccounts().forEach(a -> a.getTransactions().forEach(t -> txs.add(t.getUUID())));
        c.getPortfolios().forEach(p -> p.getTransactions().forEach(t -> txs.add(t.getUUID())));
        return switch (step) {
            case NewAccount s -> one("account.create", "name", "Account " + s.name());
            case NewDepot s -> one("depot.create", "name", "Depot " + s.name(), "referenceAccountUuid", pick(accounts, s.account()));
            case NewSecurity s -> one("instrument.create", "name", "Security " + s.name());
            case Cash s -> one("transactions.create", "transactions", List.of(fields(
                "type", s.type(), "date", date(s.day()), "amount", money(s.cents()), "accountUuid", pick(accounts, s.account()))));
            case Trade s -> one("transactions.create", "transactions", List.of(fields(
                "type", s.type(), "date", date(s.day()), "amount", money(s.cents()), "shares", s.shares(),
                "securityUuid", pick(securities, s.security()), "portfolioUuid", pick(depots, s.depot()),
                "accountUuid", pick(accounts, s.account()))));
            case Dividend s -> one("transactions.create", "transactions", List.of(fields(
                "type", "DIVIDENDS", "date", date(s.day()), "amount", money(s.cents()),
                "securityUuid", pick(securities, s.security()), "accountUuid", pick(accounts, s.account()))));
            case Transfer s -> one("transactions.create", "transactions", List.of(fields(
                "type", "TRANSFER", "date", date(s.day()), "amount", money(s.cents()),
                "fromAccountUuid", pick(accounts, s.from()), "toAccountUuid", pick(accounts, s.to()))));
            case DeleteTx s -> one("transaction.delete", "uuid", pick(txs, s.tx()));
            case UpdateTxAmount s -> one("transaction.update", "uuid", pick(txs, s.tx()), "amount", money(s.cents()));
            case RenameAccount s -> one("account.update", "uuid", pick(accounts, s.account()), "name", "Account " + s.name());
            case DeleteEntity s -> switch (s.kind()) {
                case "account" -> one("account.delete", "uuid", pick(accounts, s.index()));
                case "depot" -> one("depot.delete", "uuid", pick(depots, s.index()));
                default -> one("instrument.delete", "uuid", pick(securities, s.index()));
            };
            case Watch s -> one("watchlist.create", "name", "Watch " + s.security(),
                "securityUuids", List.of(pick(securities, s.security())));
            case NewGroup s -> one("clientFilter.create", "name", "Group " + s.weight(), "elements", List.of(
                fields("uuid", pick(depots, s.depot())),
                fields("uuid", pick(accounts, s.account()), "sharePercent", money(s.weight()))));
            case ChangeGroup s -> {
                List<String> groups = ClientFilters.list(c).stream().map(ClientFilters.SavedFilter::uuid).toList();
                String group = pick(groups, s.group());
                yield switch (s.kind()) {
                    case "rename" -> one("clientFilter.update", "uuid", group, "name", "Renamed " + s.weight());
                    case "elements" -> one("clientFilter.update", "uuid", group, "elements", List.of(
                        fields("uuid", pick(accounts, s.account()), "sharePercent", money(s.weight()))));
                    case "reorder" -> one("clientFilter.reorder", "uuids", groups.reversed());
                    default -> one("clientFilter.delete", "uuid", group);
                };
            }
            case Classify s -> List.of(
                change("taxonomy.create", "$t", fields("name", "Taxonomy " + s.security())),
                change("category.create", "$c", fields("taxonomyId", "$t", "name", "Category")),
                change("taxonomy.assign", null, fields("taxonomyId", "$t", "assignments", List.of(fields(
                    "uuid", pick(securities, s.security()), "categories", List.of(fields("categoryId", "$c")))))),
                change("taxonomy.setRebalancing", null, fields("taxonomyId", "$t", "vehicles", List.of(fields(
                    "uuid", pick(securities, s.security()), "used", false)))),
                change("category.create", null, fields("taxonomyId", "$t", "name", "A category")),
                change("category.sort", null, fields("taxonomyId", "$t", "by", "NAME")),
                change("taxonomy.copy", null, fields("id", "$t", "name", "Copy " + s.security())));
            case Invalid s -> invalid(s.kind(), accounts, securities);
            case Undo u -> throw new IllegalArgumentException("undo is not a changeset");
        };
    }

    /** Writes that are wrong whatever the file holds. */
    private static List<ChangeRequest> invalid(int kind, List<String> accounts, List<String> securities) {
        String account = pick(accounts, 0);
        return switch (kind) {
            case 0 -> one("transactions.create", "transactions", List.of(fields(
                "type", "DEPOSIT", "date", "2024-01-02", "amount", -5, "accountUuid", account)));
            case 1 -> one("transaction.delete", "uuid", "00000000-0000-0000-0000-000000000000");
            case 2 -> one("account.create", "name", "Typo", "colour", "red");
            case 3 -> one("account.explode", "uuid", account);
            case 4 -> one("transactions.create", "transactions", List.of(fields(
                "type", "BUY", "date", "2024-01-02", "amount", 10, "shares", 0,
                "securityUuid", pick(securities, 0), "accountUuid", account)));
            case 5 -> one("account.create", "name", "Bad\u0001Name");
            case 6 -> one("transactions.create", "transactions", List.of(fields(
                "type", "TELEPORT", "date", "2024-01-02", "amount", 1, "accountUuid", account)));
            default -> List.of(change("account.create", "$a", fields("name", "Atomic " + kind)),
                change("transaction.delete", null, fields("uuid", "missing")));
        };
    }

    @Provide
    Arbitrary<List<Step>> steps() {
        Arbitrary<Integer> idx = Arbitraries.integers().between(0, 9);
        Arbitrary<Integer> cents = Arbitraries.integers().between(1, 2_000_000);
        Arbitrary<Integer> day = Arbitraries.integers().between(0, 1_200);
        Arbitrary<Integer> shares = Arbitraries.integers().between(1, 200);
        Arbitrary<Integer> weight = Arbitraries.integers().between(1, 10_000);
        Arbitrary<Step> step = Arbitraries.frequencyOf(
            net.jqwik.api.Tuple.of(2, idx.map(NewAccount::new)),
            net.jqwik.api.Tuple.of(2, Combinators.combine(idx, idx).as(NewDepot::new)),
            net.jqwik.api.Tuple.of(2, idx.map(NewSecurity::new)),
            net.jqwik.api.Tuple.of(4, Combinators.combine(Arbitraries.of("DEPOSIT", "REMOVAL", "INTEREST", "FEES"),
                idx, cents, day).as(Cash::new)),
            net.jqwik.api.Tuple.of(5, Combinators.combine(Arbitraries.of("BUY", "SELL", "DELIVERY_INBOUND"),
                idx, idx, idx, shares, cents, day).as(Trade::new)),
            net.jqwik.api.Tuple.of(2, Combinators.combine(idx, idx, cents, day).as(Dividend::new)),
            net.jqwik.api.Tuple.of(2, Combinators.combine(idx, idx, cents, day).as(Transfer::new)),
            net.jqwik.api.Tuple.of(3, Arbitraries.integers().between(0, 50).map(DeleteTx::new)),
            net.jqwik.api.Tuple.of(2, Combinators.combine(Arbitraries.integers().between(0, 50), cents).as(UpdateTxAmount::new)),
            net.jqwik.api.Tuple.of(1, Combinators.combine(idx, idx).as(RenameAccount::new)),
            net.jqwik.api.Tuple.of(2, Combinators.combine(Arbitraries.of("account", "depot", "security"), idx).as(DeleteEntity::new)),
            net.jqwik.api.Tuple.of(1, idx.map(Watch::new)),
            net.jqwik.api.Tuple.of(1, idx.map(Classify::new)),
            net.jqwik.api.Tuple.of(2, Combinators.combine(idx, idx, weight).as(NewGroup::new)),
            net.jqwik.api.Tuple.of(2, Combinators.combine(Arbitraries.of("rename", "elements", "reorder", "delete"),
                idx, idx, weight).as(ChangeGroup::new)),
            net.jqwik.api.Tuple.of(3, Arbitraries.just(new Undo())),
            net.jqwik.api.Tuple.of(3, Arbitraries.integers().between(0, 7).map(Invalid::new)));
        return step.list().ofMinSize(1).ofMaxSize(VerifyDepth.DEEP ? 25 : 10);
    }

    // ---- JSON helpers ----------------------------------------------------------------------------

    private static List<ChangeRequest> one(String op, Object... kv) {
        return List.of(change(op, null, fields(kv)));
    }

    private static ChangeRequest change(String op, String ref, Map<String, Object> input) {
        JsonNode node = JSON.valueToTree(input);
        return new ChangeRequest(op, ref, node);
    }

    private static Map<String, Object> fields(Object... kv) {
        Map<String, Object> m = new LinkedHashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put((String) kv[i], kv[i + 1]);
        return m;
    }

    /** The {@code i}-th existing UUID (wrapping), or an unknown one when there is none. */
    private static String pick(List<String> uuids, int i) {
        return uuids.isEmpty() ? "no-such-uuid" : uuids.get(i % uuids.size());
    }

    private static String date(int day) {
        return DAY0.plusDays(day).toString();
    }

    private static double money(int cents) {
        return cents / 100.0;
    }
}
