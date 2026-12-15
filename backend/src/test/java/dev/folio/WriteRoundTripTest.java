package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.PpNumberUtil;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.function.DoubleUnaryOperator;
import name.abuchen.portfolio.money.Values;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * A write either stores what was sent (at the field's precision) or is refused: never a silently different
 * value. Swarm run 2 found this class one field at a time: prices clamped at the long limit (#505), a plan
 * amount of 0.004 stored as 0.00 that books zero amounts (#510), a split leaving 0 shares (#533).
 *
 * <p>Each numeric field gets boundary values (0, -0, below/at the rounding step, fractions, very large) plus
 * seeded random magnitudes: 30 per PR run, 300 with {@code -Pdeep} at a fresh seed (printed on failure;
 * replay with {@code ./gradlew test -Pdeep -ProundTripSeed=<seed> --tests dev.folio.WriteRoundTripTest}).
 * Expected values go through PP's own {@link Values#factorize} storage scaling: at large magnitudes its
 * double multiplication rounds differently than an exact decimal scale, and Folio must store what PP stores.
 */
class WriteRoundTripTest {

    @TempDir
    Path tempDir;

    private static final double[] BOUNDARY = {
        0, -0.0, -1, 1e-9, 0.001, 0.004, 0.005, 0.009, 0.01, 0.015, 1, 12.5, 12.345, 99_999.999,
        92_233_720_368.0, // near PP's quote limit
        3.637868351617465E8, // nightly seed 103080880245: Values.Quote.factorize double scaling at 2^55
        1e11, 1e13, 1e16
    };

    private static List<Double> values(long seed) {
        List<Double> out = new ArrayList<>();
        for (double d : BOUNDARY) out.add(d);
        Random random = new Random(seed);
        int n = VerifyDepth.DEEP ? 300 : 30;
        for (int i = 0; i < n; i++) {
            double magnitude = Math.pow(10, random.nextInt(18) - 6);
            out.add(random.nextDouble() * magnitude);
        }
        return out;
    }

    /** Accepted ⇒ stored == expected(sent) and > 0; anything else must be a 4xx. */
    private record Field(String name, DoubleUnaryOperator expected, double max) {}

    private static void check(List<String> problems, Field f, double sent, int status, Double stored) {
        if (status >= 400 && status < 500) {
            double want = f.expected().applyAsDouble(sent);
            if (sent > 0 && want > 0 && want < f.max()) {
                problems.add(f.name() + " " + sent + ": refused (" + status + ") although storable as " + want);
            }
            return;
        }
        if (status != 200) {
            problems.add(f.name() + " " + sent + ": HTTP " + status);
            return;
        }
        double want = f.expected().applyAsDouble(sent);
        if (!(want > 0)) {
            problems.add(f.name() + " " + sent + ": accepted although it stores as " + want);
        } else if (stored == null || Math.abs(stored - want) > Math.ulp(want) * 4) {
            problems.add(f.name() + " " + sent + ": stored " + stored + ", expected " + want);
        }
    }

    @Test
    void numericWritesStoreTheSentValueOrAreRefused() throws Exception {
        long seed = Long.getLong("folio.roundtrip.seed", VerifyDepth.DEEP ? System.nanoTime() : 20261214L);
        List<String> problems = new ArrayList<>();
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode accounts = app.get("/api/v1/files/sample/accounts");
            String depot = accounts.get("portfolios").get(0).get("uuid").asText();
            String cash = accounts.get("portfolios").get(0).get("referenceAccountUuid").asText();
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            JsonNode created = app.changes("""
                {"changes":[{"op":"instrument.create","input":{"name":"Roundtrip AG","currency":"EUR","feed":"MANUAL"}}]}""", 200);
            String probe = created.get("results").get(0).get("uuid").asText();

            Field amount = new Field("transactions.create amount", v -> PpNumberUtil.amount(Values.Amount.factorize(v)), 1e14);
            // Stored at 8 decimals (PP quote scale), reported at 6.
            Field price = new Field("instrument.setPrices close", v -> PpNumberUtil.quoteValue(Values.Quote.factorize(v)), 9.2e10);
            Field plan = new Field("plan.create amount", v -> PpNumberUtil.amount(Values.Amount.factorize(v)), 1e14);
            int i = 0;
            for (double v : values(seed)) {
                i++;
                String n = Double.toString(v);
                var res = app.send("POST", "/api/v1/files/sample/changes", """
                    {"changes":[{"op":"transactions.create","input":{"transactions":[
                      {"type":"DEPOSIT","date":"2026-02-01","amount":%s,"accountUuid":"%s","externalId":"rt-%d"}]}}]}"""
                    .formatted(n, cash, i));
                Double stored = null;
                if (res.statusCode() == 200) {
                    String uuid = TestApp.JSON.readTree(res.body()).get("results").get(0).get("uuid").asText();
                    stored = app.get("/api/v1/files/sample/transactions/" + uuid).get("amount").asDouble();
                }
                check(problems, amount, v, res.statusCode(), stored);

                String date = java.time.LocalDate.of(2020, 1, 1).plusDays(i).toString();
                res = app.send("POST", "/api/v1/files/sample/changes", """
                    {"changes":[{"op":"instrument.setPrices","input":{"uuid":"%s","prices":[{"date":"%s","close":%s}]}}]}"""
                    .formatted(probe, date, n));
                stored = null;
                if (res.statusCode() == 200) {
                    for (JsonNode p : app.get("/api/v1/files/sample/instruments/" + probe + "?from=2000-01-01").get("prices")) {
                        if (p.get("date").asText().equals(date)) stored = p.get("close").asDouble();
                    }
                }
                check(problems, price, v, res.statusCode(), stored);

                res = app.send("POST", "/api/v1/files/sample/changes", """
                    {"changes":[{"op":"plan.create","input":{"name":"rt-%d","type":"DEPOSIT","accountUuid":"%s",
                      "start":"2026-01-01","amount":%s}}]}""".formatted(i, cash, n));
                stored = null;
                if (res.statusCode() == 200) {
                    for (JsonNode p : app.get("/api/v1/files/sample/plans").get("plans")) {
                        if (p.get("name").asText().equals("rt-" + i)) stored = p.get("amount").asDouble();
                    }
                }
                check(problems, plan, v, res.statusCode(), stored);
            }
        }
        assertEquals(List.of(), problems, "seed " + seed);
    }
}
