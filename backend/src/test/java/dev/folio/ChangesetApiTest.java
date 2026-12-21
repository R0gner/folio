package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.ops.JsonSchemas;
import dev.folio.core.ops.Operation;
import dev.folio.core.ops.OperationCatalog;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.PortfolioWriteAdapter;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** The operation core: changesets over REST and MCP, temp refs, atomicity and one backup per batch. */
class ChangesetApiTest {

    @TempDir
    Path tempDir;

    @Test
    void changesetCreatesSecurityAndBuysItAtomicallyWithOneBackupAndOneAuditEntry() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode accounts = app.get("/api/v1/files/sample/accounts");
            String depot = accounts.get("portfolios").get(0).get("uuid").asText();
            int txBefore = app.get("/api/v1/files/sample/transactions?limit=1").get("totalCount").asInt();
            int backupsBefore = app.backupCount();
            String body = """
                {"source":"test-agent","changes":[
                  {"op":"instrument.create","ref":"$etf","input":{"name":"Changeset ETF","isin":"IE00CHANGE001","currency":"EUR"}},
                  {"op":"transactions.create","input":{"transactions":[
                    {"type":"BUY","date":"2026-03-02","amount":1000,"shares":10,"securityUuid":"$etf",
                     "portfolioUuid":"%s","externalId":"cs-buy-1"}]}}
                ]}""".formatted(depot);

            // Dry run: preview on a copy, nothing written
            JsonNode dry = app.json("POST", "/api/v1/files/sample/changes?dryRun=true", body, 200);
            assertTrue(dry.get("dryRun").asBoolean());
            assertTrue(dry.get("changed").asBoolean());
            assertTrue(dry.get("backupId").isNull());
            assertEquals(2, dry.get("results").size());
            assertEquals(backupsBefore, app.backupCount());
            assertEquals(txBefore, app.get("/api/v1/files/sample/transactions?limit=1").get("totalCount").asInt());

            // Commit
            JsonNode res = app.changes(body, 200);
            assertFalse(res.get("dryRun").asBoolean());
            assertNotNull(res.get("backupId").textValue());
            String etfUuid = res.get("results").get(0).get("uuid").asText();
            assertEquals("$etf", res.get("results").get(0).get("ref").asText());
            assertEquals(etfUuid, res.get("results").get(0).get("result").get("security").get("uuid").asText());
            assertEquals(backupsBefore + 1, app.backupCount(), "one snapshot for the whole changeset");
            assertEquals(txBefore + 1, app.get("/api/v1/files/sample/transactions?limit=1").get("totalCount").asInt());

            JsonNode holdings = app.get("/api/v1/files/sample/holdings");
            boolean held = false;
            for (JsonNode h : holdings.get("holdings")) {
                if (etfUuid.equals(h.get("securityUuid").asText())) {
                    held = true;
                    assertEquals(10.0, h.get("shares").asDouble(), 1e-9);
                }
            }
            assertTrue(held, "the BUY must reference the security created in the same changeset");

            JsonNode audit = app.get("/api/v1/files/sample/audit?limit=5").get("entries").get(0);
            assertEquals("CHANGESET_APPLIED", audit.get("action").asText());
            assertEquals("test-agent", audit.get("source").asText());
            assertEquals(List.of("instrument.create", "transactions.create"),
                texts(audit.get("operations")));
            assertEquals(res.get("backupId").asText(), audit.get("backupId").asText());
            JsonNode details = audit.get("changes");
            assertEquals(2, details.size());
            assertEquals("instrument.create", details.get(0).get("op").asText());
            assertEquals("Changeset ETF", details.get(0).get("target").asText());
            assertEquals("transactions.create", details.get(1).get("op").asText());
            assertEquals(1, details.get(1).get("count").asInt());
            // A single booking names its security and lists what was booked (type, date, amount, ...)
            assertEquals("Changeset ETF", details.get(1).get("target").asText());
            assertEquals("BUY", details.get(1).get("values").get(0).get("to").asText());

            // instrument.update records only the fields whose value actually changed
            app.changes("""
                {"changes":[{"op":"instrument.update","input":{"uuid":"%s","name":"Changeset ETF","feed":"YAHOO"}}]}
                """.formatted(etfUuid), 200);
            JsonNode update = app.get("/api/v1/files/sample/audit?limit=1").get("entries").get(0).get("changes").get(0);
            assertEquals("instrument.update", update.get("op").asText());
            assertEquals(List.of("feed"), texts(update.get("fields")));
            assertEquals("feed", update.get("values").get(0).get("field").asText());
            assertEquals("Yahoo Finance", update.get("values").get(0).get("to").asText());

            // Replaying the same changeset is no longer a no-op for the security (ISIN exists) -> 409, nothing written
            int backupsAfter = app.backupCount();
            app.changes(body, 409);
            assertEquals(backupsAfter, app.backupCount());
        }
    }

    @Test
    void failingChangeRollsBackTheWholeChangesetBeforeAnySnapshot() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            int secBefore = app.get("/api/v1/files/sample/instruments").get("instruments").size();
            int backupsBefore = app.backupCount();
            JsonNode err = app.changes("""
                {"changes":[
                  {"op":"instrument.create","ref":"$x","input":{"name":"Half Applied"}},
                  {"op":"transactions.create","input":{"transactions":[
                    {"type":"BUY","date":"2026-03-02","amount":10,"shares":1,"securityUuid":"$x","portfolioUuid":"nope"}]}}
                ]}""", 422);
            assertTrue(err.get("detail").asText().startsWith("changes[1] (transactions.create): "), err.toString());
            assertEquals(secBefore, app.get("/api/v1/files/sample/instruments").get("instruments").size());
            assertEquals(backupsBefore, app.backupCount());
        }
    }

    @Test
    void noOpCommitWritesNothingAndInputIsValidatedStrictly() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode accounts = app.get("/api/v1/files/sample/accounts");
            String cash = accounts.get("portfolios").get(0).get("referenceAccountUuid").asText();
            String deposit = """
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"DEPOSIT","date":"2026-01-05","amount":50,"accountUuid":"%s","externalId":"dep-noop"}]}}]}
                """.formatted(cash);
            app.changes(deposit, 200);
            int backups = app.backupCount();
            long revision = app.get("/api/v1/files").get("files").get(0).get("revision").asLong();

            // Same externalId again: skipped as duplicate -> no snapshot, no save, revision unchanged
            JsonNode again = app.changes(deposit, 200);
            assertFalse(again.get("changed").asBoolean());
            assertTrue(again.get("backupId").isNull());
            assertEquals(backups, app.backupCount());
            assertEquals(revision, app.get("/api/v1/files").get("files").get(0).get("revision").asLong());

            // Unknown field, unknown op, bad ref and an unbound ref are 422s
            assertTrue(app.changes("""
                {"changes":[{"op":"instrument.create","input":{"name":"X","colour":"red"}}]}""", 422)
                .get("detail").asText().contains("colour"));
            assertTrue(app.changes("""
                {"changes":[{"op":"instrument.explode","input":{}}]}""", 422)
                .get("detail").asText().contains("unknown operation"));
            app.changes("""
                {"changes":[{"op":"instrument.create","ref":"no-dollar","input":{"name":"X"}}]}""", 422);
            app.changes("""
                {"changes":[{"op":"transactions.create","ref":"$t","input":{"transactions":[
                  {"type":"DEPOSIT","date":"2026-01-06","amount":5,"accountUuid":"%s","externalId":"dep-a"},
                  {"type":"DEPOSIT","date":"2026-01-07","amount":6,"accountUuid":"%s","externalId":"dep-b"}]}}]}
                """.formatted(cash, cash), 422);
        }
    }

    @Test
    void readOnlyModeRejectsCommitsButAllowsDryRun() throws Exception {
        try (TestApp app = TestApp.start(tempDir, true)) {
            String body = """
                {"changes":[{"op":"instrument.create","input":{"name":"RO"}}]}""";
            app.changes(body, 403);
            assertTrue(app.json("POST", "/api/v1/files/sample/changes?dryRun=true", body, 200).get("dryRun").asBoolean());
        }
    }

    @Test
    void restAndMcpExposeTheSameCatalogWithGeneratedSchemas() throws Exception {
        OperationCatalog catalog = new OperationCatalog(new PortfolioWriteAdapter(), new PortfolioImportAdapter(), (offer, manual) -> null);
        Set<String> names = new HashSet<>();
        catalog.all().forEach(op -> names.add(op.name()));

        try (TestApp app = TestApp.start(tempDir)) {
            // REST catalog
            Set<String> rest = new HashSet<>();
            for (JsonNode op : app.get("/api/v1/operations").get("operations")) {
                rest.add(op.get("name").asText());
                assertEquals("object", op.get("inputSchema").get("type").asText(), op.toString());
            }
            assertEquals(names, rest);

            // MCP: folio_apply_changes enumerates exactly the catalog; describe returns every schema
            JsonNode tools = app.mcp("tools/list", "{}").get("result").get("tools");
            Map<String, JsonNode> byName = new java.util.HashMap<>();
            tools.forEach(t -> byName.put(t.get("name").asText(), t));
            Set<String> mcpEnum = new HashSet<>();
            byName.get("folio_apply_changes").get("inputSchema").get("properties").get("changes")
                .get("items").get("properties").get("op").get("enum").forEach(n -> mcpEnum.add(n.asText()));
            assertEquals(names, mcpEnum);
            assertEquals(names.size(), app.tool("folio_describe_operations", "{}").get("operations").size());

            // Resource-style write tools publish every field of their operation's input record (no drift)
            Map<String, String> toolOps = Map.of(
                "folio_create_instrument", "instrument.create",
                "folio_update_instrument", "instrument.update",
                "folio_assign_taxonomies", "instrument.classify",
                "folio_create_transactions", "transactions.create",
                "folio_delete_transaction", "transaction.delete");
            for (Map.Entry<String, String> e : toolOps.entrySet()) {
                JsonNode props = byName.get(e.getKey()).get("inputSchema").get("properties");
                Operation<?> op = catalog.find(e.getValue());
                for (String field : JsonSchemas.fieldNames(op.inputType())) {
                    assertTrue(props.has(field), e.getKey() + " is missing '" + field + "'");
                }
            }

            // MCP changeset round trip, default source 'mcp'
            JsonNode res = app.tool("folio_apply_changes", """
                {"fileId":"sample","changes":[{"op":"instrument.create","input":{"name":"Via MCP"}}]}""");
            assertNotNull(res.get("backupId").textValue());
            assertEquals("mcp", app.get("/api/v1/files/sample/audit?limit=1").get("entries").get(0).get("source").asText());
            assertTrue(app.toolError("folio_apply_changes", """
                {"fileId":"sample","changes":[{"op":"instrument.create","input":{}}]}""").contains("name"));
        }
    }

    private static List<String> texts(JsonNode arr) {
        List<String> out = new ArrayList<>();
        arr.forEach(n -> out.add(n.asText()));
        return out;
    }
}
