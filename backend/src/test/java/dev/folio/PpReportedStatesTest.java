package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * States PP desktop books and then reports (negative positions, securities without a quote): Folio computes them
 * like PP and reports them instead of hiding them.
 */
class PpReportedStatesTest {

    private static final String DEPOSIT_ACCOUNT = "e068fb14-2554-427e-b2d0-30dcc6e15717";
    private static final String BROKERAGE_DEPOT = "dc6fac85-6c6e-47f1-a968-2b5b84d90997";
    private static final String MERCEDES = "15b10f6f-15a9-4129-83cb-a99dc43d9fa7";
    private static final String AMAZON = "3cfa101b-0558-4ec4-a9e5-baab4eeddb2a";

    @TempDir
    Path tempDir;

    @Test
    void oversellIsBookedWithAWarningAndStaysVisibleAsNegativePosition() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode res = app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[{"type":"SELL","date":"2026-12-01",
                  "amount":900,"shares":12,"securityUuid":"%s","portfolioUuid":"%s","accountUuid":"%s"}]}}]}"""
                .formatted(MERCEDES, BROKERAGE_DEPOT, DEPOSIT_ACCOUNT), 200);
            assertTrue(res.get("changed").asBoolean(), res.toString());
            assertEquals(1, res.get("warnings").size(), res.toString());
            JsonNode writeWarning = res.get("warnings").get(0);
            assertEquals("negative-shares", writeWarning.get("code").asText(), res.toString());
            assertTrue(writeWarning.at("/params/security").asText().contains("Mercedes"), res.toString());
            assertEquals("Brokerage Account", writeWarning.at("/params/portfolio").asText(), res.toString());
            assertEquals("-2.0", writeWarning.at("/params/shares").toString(), "a number, for the client to format");
            assertTrue(writeWarning.get("message").asText().contains("Mercedes"), res.toString());

            JsonNode holdings = app.get("/api/v1/files/sample/holdings");
            JsonNode mercedes = find(holdings.get("holdings"), "securityUuid", MERCEDES);
            assertNotNull(mercedes, "a negative position must stay in the holdings list");
            assertEquals(-2.0, mercedes.get("shares").asDouble(), 1e-9);
            assertTrue(mercedes.get("negativeShares").asBoolean());
            assertFalse(mercedes.get("closed").asBoolean());

            // The same negative position does not warn again on an unrelated change.
            JsonNode next = app.changes("""
                {"changes":[{"op":"account.update","input":{"uuid":"%s","note":"x"}}]}""".formatted(DEPOSIT_ACCOUNT), 200);
            assertEquals(0, next.get("warnings").size(), next.toString());

            JsonNode trades = app.get("/api/v1/files/sample/trades");
            JsonNode warning = find(trades.get("warnings"), "securityUuid", MERCEDES);
            assertNotNull(warning, trades.get("warnings").toString());
            assertEquals("MISSING_HOLDINGS_FOR_SELL", warning.get("reason").asText());
        }
    }

    @Test
    void securityWithoutQuoteKeepsPpValueButHasNoPriceAndNoGainPercentage() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode before = find(app.get("/api/v1/files/sample/holdings").get("holdings"), "securityUuid", AMAZON);
            assertNotNull(before.get("currentPrice").numberValue());

            app.changes("""
                {"changes":[{"op":"instrument.deletePrices","input":{"uuid":"%s"}}]}""".formatted(AMAZON), 200);

            JsonNode holdings = app.get("/api/v1/files/sample/holdings");
            JsonNode amazon = find(holdings.get("holdings"), "securityUuid", AMAZON);
            assertTrue(amazon.get("currentPrice").isNull(), amazon.toString());
            assertTrue(amazon.get("currentPriceDate").isNull(), amazon.toString());
            assertTrue(amazon.get("unrealizedGainPct").isNull(), amazon.toString());
            assertTrue(amazon.get("marketValue").asDouble() > 0, "PP still values the position from its bookings");

            JsonNode detail = app.get("/api/v1/files/sample/instruments/" + AMAZON);
            assertTrue(detail.get("security").get("latestPrice").isNull());
            assertTrue(detail.get("position").get("unrealizedGainPct").isNull(), detail.get("position").toString());
        }
    }

    @Test
    void cashWeightAndHoldingWeightsAddUpToTheTotal() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode holdings = app.get("/api/v1/files/sample/holdings");
            double sum = holdings.get("cashWeight").asDouble();
            for (JsonNode h : holdings.get("holdings")) sum += h.get("weight").asDouble();
            assertEquals(1.0, sum, 0.001, holdings.toString());
        }
    }

    @Test
    void weightsAreNullWhileTheTotalIsNotPositive() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[{"type":"REMOVAL","date":"2026-01-02",
                  "amount":1000000,"currency":"EUR","accountUuid":"%s"}]}}]}""".formatted(DEPOSIT_ACCOUNT), 200);
            JsonNode holdings = app.get("/api/v1/files/sample/holdings");
            assertTrue(holdings.get("totalValue").asDouble() < 0);
            assertTrue(holdings.get("cashWeight").isNull());
            for (JsonNode h : holdings.get("holdings")) assertTrue(h.get("weight").isNull(), h.toString());
            for (JsonNode tree : app.get("/api/v1/files/sample/taxonomies").get("taxonomies")) {
                for (JsonNode c : tree.get("categories")) assertTrue(c.get("actualWeight").isNull(), c.toString());
            }
        }
    }

    @Test
    void taxonomyHistoryKeepsNegativeCategories() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            app.changes("""
                {"changes":[{"op":"account.create","ref":"$loan","input":{"name":"Loan","currency":"EUR"}},
                  {"op":"transactions.create","input":{"transactions":[
                    {"type":"REMOVAL","date":"2024-02-02","amount":4000,"currency":"EUR","accountUuid":"$loan"}]}},
                  {"op":"taxonomy.assign","input":{"taxonomyId":"assetclasses","assignments":[
                    {"uuid":"$loan","categories":[{"categoryId":"DEBT","weight":10000}]}]}}]}""", 200);
            JsonNode current = find(find(app.get("/api/v1/files/sample/taxonomies").get("taxonomies"), "id", "assetclasses")
                .get("categories"), "id", "DEBT");
            JsonNode history = app.get("/api/v1/files/sample/taxonomies/assetclasses/history?from=2024-01-01");
            JsonNode debt = find(history.get("categories"), "id", "DEBT");
            assertNotNull(debt, history.toString());
            JsonNode values = debt.get("values");
            assertTrue(current.get("actualValue").asDouble() < 0, current.toString());
            assertEquals(current.get("actualValue").asDouble(), values.get(values.size() - 1).asDouble(), 0.01);
        }
    }

    private static JsonNode find(JsonNode array, String field, String value) {
        for (JsonNode n : array) {
            if (value.equals(n.path(field).asText())) return n;
        }
        return null;
    }
}
