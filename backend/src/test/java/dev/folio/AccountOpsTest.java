package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Package 2: cash accounts and depots via the operation core. */
class AccountOpsTest {

    @TempDir
    Path tempDir;

    @Test
    void createCashAccountAndDepotInOneChangesetThenBookIntoIt() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"account.create","ref":"$cash","input":{"name":"Trading 212 Cash","currency":"eur","note":"T212"}},
                  {"op":"depot.create","ref":"$depot","input":{"name":"Trading 212","referenceAccountUuid":"$cash"}},
                  {"op":"transactions.create","input":{"transactions":[
                    {"type":"DEPOSIT","date":"2026-02-01","amount":500,"accountUuid":"$cash","externalId":"t212-dep-1"}]}}
                ]}""", 200);
            String cash = res.get("results").get(0).get("uuid").asText();
            String depot = res.get("results").get(1).get("uuid").asText();
            assertEquals("EUR", res.get("results").get(0).get("result").get("currency").asText());
            assertEquals(cash, res.get("results").get(1).get("result").get("referenceAccountUuid").asText());

            JsonNode accounts = app.get("/api/v1/files/sample/accounts");
            JsonNode d = find(accounts.get("portfolios"), depot);
            assertEquals("Trading 212", d.get("name").asText());
            assertEquals(cash, d.get("referenceAccountUuid").asText());
            assertEquals(500.0, find(accounts.get("accounts"), cash).get("balance").asDouble(), 1e-9);

            // Names are unique per kind: a retried create fails instead of duplicating
            assertTrue(app.changes("""
                {"changes":[{"op":"account.create","input":{"name":"trading 212 cash"}}]}""", 409)
                .get("detail").asText().contains(cash));
            app.changes("""
                {"changes":[{"op":"account.create","input":{"name":"Bad","currency":"XYZ1"}}]}""", 422);

            // Account with transactions and reference account cannot be deleted; empty depot can
            assertTrue(app.changes("""
                {"changes":[{"op":"account.delete","input":{"uuid":"%s"}}]}""".formatted(cash), 422)
                .get("detail").asText().contains("retire"));
            app.changes("""
                {"changes":[{"op":"depot.delete","input":{"uuid":"%s"}}]}""".formatted(depot), 200);
            assertNull(find(app.get("/api/v1/files/sample/accounts").get("portfolios"), depot));
        }
    }

    @Test
    void updateAndDeleteViaChangesAndLegacyPatch() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode created = app.changes("""
                {"changes":[
                  {"op":"account.create","ref":"$a","input":{"name":"Spare","currency":"USD"}},
                  {"op":"account.create","ref":"$b","input":{"name":"Other"}},
                  {"op":"depot.create","input":{"name":"New Depot","referenceAccountUuid":"$a"}}]}""", 200);
            String a = created.get("results").get(0).get("uuid").asText();
            String b = created.get("results").get(1).get("uuid").asText();
            String depot = created.get("results").get(2).get("uuid").asText();

            app.changes("""
                {"changes":[{"op":"depot.update","input":{"uuid":"%s","name":"Renamed Depot","referenceAccountUuid":"%s"}},
                            {"op":"account.update","input":{"uuid":"%s","currency":"EUR","note":"empty, so allowed"}}]}"""
                .formatted(depot, b, a), 200);
            JsonNode accounts = app.get("/api/v1/files/sample/accounts");
            assertEquals("Renamed Depot", find(accounts.get("portfolios"), depot).get("name").asText());
            assertEquals(b, find(accounts.get("portfolios"), depot).get("referenceAccountUuid").asText());
            assertEquals("EUR", find(accounts.get("accounts"), a).get("currency").asText());

            // Legacy PATCH renames and retires, picking account vs depot by UUID
            JsonNode patched = app.json("PATCH", "/api/v1/files/sample/accounts/" + depot,
                "{\"name\":\"Patched\",\"retired\":true}", 200);
            assertEquals("PORTFOLIO", patched.get("kind").asText());
            assertTrue(patched.get("retired").asBoolean());
            app.json("PATCH", "/api/v1/files/sample/accounts/" + a, "{\"referenceAccountUuid\":\"" + b + "\"}", 422);

            // 'a' is no longer referenced and has no transactions -> deletable
            app.changes("""
                {"changes":[{"op":"account.delete","input":{"uuid":"%s"}}]}""".formatted(a), 200);
            assertNull(find(app.get("/api/v1/files/sample/accounts").get("accounts"), a));
            app.changes("""
                {"changes":[{"op":"account.delete","input":{"uuid":"%s"}}]}""".formatted(a), 404);
        }
    }

    private static JsonNode find(JsonNode arr, String uuid) {
        for (JsonNode n : arr) {
            if (uuid.equals(n.get("uuid").asText())) return n;
        }
        return null;
    }
}
