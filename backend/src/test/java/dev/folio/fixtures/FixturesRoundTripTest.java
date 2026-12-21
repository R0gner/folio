package dev.folio.fixtures;

import static org.junit.jupiter.api.Assertions.assertArrayEquals;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.PortfolioClientAdapter;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import name.abuchen.portfolio.checks.Checker;
import name.abuchen.portfolio.checks.Issue;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

/**
 * Every preset (huge excluded, large at 5% scale to keep CI fast) survives PP's write/read cycle through the
 * same adapter Folio loads and saves files with, and passes PP's own consistency checks (the ones PP desktop
 * runs on open) unless the preset is broken on purpose.
 */
class FixturesRoundTripTest {

    private static final double LARGE_TEST_SCALE = 0.05;

    private final PortfolioClientAdapter adapter = new PortfolioClientAdapter();

    static Stream<String> presets() {
        return Presets.all().stream().filter(Presets.Preset::ciRoundTrip).map(Presets.Preset::name);
    }

    @ParameterizedTest
    @MethodSource("presets")
    void survivesSaveAndReload(String name, @TempDir Path dir) throws Exception {
        Client generated = build(name);
        ClientStats expected = ClientStats.of(generated);
        List<String> expectedTexts = texts(generated);

        Path first = dir.resolve(name + ".xml");
        adapter.saveNew(generated, first, true);
        Client loaded = adapter.load(first, null);
        assertEquals(expected, ClientStats.of(loaded), "after first load");
        assertEquals(expectedTexts, texts(loaded), "names and notes after first load");

        Path second = dir.resolve(name + "-resaved.xml");
        adapter.save(loaded, second, null);
        Client reloaded = adapter.load(second, null);
        assertEquals(expected, ClientStats.of(reloaded), "after save and reload");
        assertEquals(expectedTexts, texts(reloaded), "names and notes after save and reload");

        List<String> issues = Checker.runAll(reloaded).stream().map(Issue::getLabel).toList();
        if (name.equals("oversell")) {
            assertEquals(1, issues.size(), "the oversell is exactly one PP consistency issue: " + issues);
        } else {
            assertEquals(List.of(), issues, "PP consistency checks");
        }
    }

    @Test
    void sameSeedWritesIdenticalBytes(@TempDir Path dir) throws Exception {
        Path a = dir.resolve("a.xml");
        Path b = dir.resolve("b.xml");
        adapter.saveNew(build("multi-currency"), a, true);
        adapter.saveNew(build("multi-currency"), b, true);
        assertArrayEquals(Files.readAllBytes(a), Files.readAllBytes(b));
    }

    /** {@code --amount-factor}: amounts and share counts grow, prices, ids and PP's consistency checks do not change. */
    @ParameterizedTest
    @MethodSource("presets")
    void amountFactorScalesOnlyAmountsAndShares(String name, @TempDir Path dir) throws Exception {
        ClientStats one = ClientStats.of(build(name));
        Client scaled = build(name);
        List<String> issuesBefore = Checker.runAll(build(name)).stream().map(Issue::getLabel).toList();
        AmountScaler.scale(scaled, 10);
        Path file = dir.resolve(name + ".xml");
        adapter.saveNew(scaled, file, true);
        Client loaded = adapter.load(file, null);
        ClientStats ten = ClientStats.of(loaded);

        assertEquals(timesTen(one.balances()), ten.balances(), "same accounts, ten times the balance");
        assertEquals(timesTen(one.shares()), ten.shares(), "same depots and securities, ten times the shares");
        assertEquals(one.prices(), ten.prices());
        assertEquals(texts(build(name)), texts(loaded));
        assertEquals(units(build(name)).stream().map(u -> u * 10).toList(), units(loaded), "fees, taxes and gross values");
        assertEquals(issuesBefore.size(), Checker.runAll(loaded).size(), "PP consistency checks");
    }

    private static List<Long> units(Client client) {
        return client.getAllTransactions().stream()
            .flatMap(p -> p.getTransaction().getUnits()).map(u -> u.getAmount().getAmount()).toList();
    }

    private static Map<String, Long> timesTen(Map<String, Long> values) {
        Map<String, Long> out = new HashMap<>();
        values.forEach((k, v) -> out.put(k, v * 10));
        return out;
    }

    @Test
    void binaryFormatLoads(@TempDir Path dir) throws Exception {
        Client generated = build("edge-basic");
        Path file = dir.resolve("edge-basic.portfolio");
        adapter.saveNew(generated, file, false);
        assertEquals(ClientStats.of(generated), ClientStats.of(adapter.load(file, null)));
    }

    @Test
    void fakeIsinsHaveValidCheckDigits() {
        assertEquals(5, FixtureBuilder.isinCheckDigit("US037833100")); // a real ISIN as the reference
        String isin = FixtureBuilder.fakeIsin(7);
        assertEquals(12, isin.length());
        assertTrue(isin.startsWith("XF"));
        assertEquals(isin.charAt(11) - '0', FixtureBuilder.isinCheckDigit(isin.substring(0, 11)));
    }

    private static Client build(String name) {
        Presets.Preset p = Presets.find(name).orElseThrow();
        return p.build(Presets.DEFAULT_SEED, Presets.DEFAULT_AS_OF, name.equals("large") ? LARGE_TEST_SCALE : 1);
    }

    private static List<String> texts(Client client) {
        List<String> out = new ArrayList<>();
        for (Security s : client.getSecurities()) {
            out.add(s.getName());
            out.add(s.getNote());
        }
        for (Account a : client.getAccounts()) {
            out.add(a.getName());
            out.add(a.getNote());
            for (Transaction t : a.getTransactions()) out.add(t.getNote());
        }
        for (Portfolio p : client.getPortfolios()) {
            out.add(p.getName());
            out.add(p.getNote());
        }
        client.getTaxonomies().forEach(t -> t.getAllClassifications().forEach(c -> out.add(c.getName())));
        return out;
    }
}
