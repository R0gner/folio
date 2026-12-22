package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.model.ChangeModels.ChangeRequest;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.List;
import java.util.function.Supplier;
import name.abuchen.portfolio.model.InvestmentPlan;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Package 6: watchlists, savings plans and custom attributes via the operation core. */
class CollectionOpsTest {

    @TempDir
    Path tempDir;

    @Test
    void watchlistsByName() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode holdings = app.get("/api/v1/files/sample/holdings").get("holdings");
            String a = holdings.get(0).get("securityUuid").asText();
            String b = holdings.get(1).get("securityUuid").asText();

            app.changes("""
                {"changes":[{"op":"watchlist.create","ref":"$w","input":{"name":"Ideas","securityUuids":["%s"]}},
                            {"op":"watchlist.update","input":{"name":"$w","add":["%s","%s"]}}]}""".formatted(a, b, a), 200);
            JsonNode w = find(app.get("/api/v1/files/sample/watchlists").get("watchlists"), "Ideas");
            assertEquals(2, w.get("securities").size());
            assertEquals(a, w.get("securities").get(0).get("uuid").asText());
            JsonNode first = w.get("securities").get(0);
            assertTrue(first.get("latestPrice").asDouble() > 0, "entries carry the latest price");
            assertTrue(first.hasNonNull("currency"));
            assertTrue(first.has("changePct") && first.has("previousPriceDate"));
            JsonNode sec = app.get("/api/v1/files/sample/instruments/" + a).get("security");
            assertTrue(sec.has("changePct") && sec.has("previousPriceDate"), "security page shows the same change");

            app.changes("""
                {"changes":[{"op":"watchlist.create","input":{"name":"ideas"}}]}""", 409);
            app.changes("""
                {"changes":[{"op":"watchlist.update","input":{"name":"Ideas","newName":"Later","remove":["%s"]}}]}"""
                .formatted(a), 200);
            JsonNode mcp = app.tool("folio_list_watchlists", "{\"fileId\":\"sample\"}");
            assertEquals(1, find(mcp.get("watchlists"), "Later").get("securities").size());
            app.changes("""
                {"changes":[{"op":"watchlist.delete","input":{"name":"later"}}]}""", 200);
            assertNull(find(app.get("/api/v1/files/sample/watchlists").get("watchlists"), "Later"));
        }
    }

    @Test
    void watchlistColumnsArePerListAndFollowRenameAndDelete() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String a = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            app.changes("""
                {"changes":[{"op":"watchlist.create","input":{"name":"Ideas","securityUuids":["%s"]}},
                            {"op":"watchlist.create","input":{"name":"Other"}}]}""".formatted(a), 200);
            JsonNode ideas = find(app.get("/api/v1/files/sample/watchlists").get("watchlists"), "Ideas");
            assertEquals("[\"price\",\"change:1D\"]", ideas.get("columns").toString(), "defaults until set");
            JsonNode changes = ideas.get("securities").get(0).get("changes");
            assertEquals(9, changes.size(), "every period");
            assertEquals("1D", changes.get(0).get("period").asText());
            assertEquals(ideas.get("securities").get(0).get("changePct").asDouble(), changes.get(0).get("pct").asDouble());

            app.changes("""
                {"changes":[{"op":"watchlist.update","input":{"name":"Ideas","columns":["change:1y","price"]}}]}""", 200);
            JsonNode lists = app.get("/api/v1/files/sample/watchlists").get("watchlists");
            assertEquals("[\"change:1Y\",\"price\"]", find(lists, "Ideas").get("columns").toString());
            assertEquals("[\"price\",\"change:1D\"]", find(lists, "Other").get("columns").toString(), "per list");

            app.changes("""
                {"changes":[{"op":"watchlist.update","input":{"name":"Ideas","columns":["nope"]}}]}""", 422);
            app.changes("""
                {"changes":[{"op":"watchlist.update","input":{"name":"Ideas","columns":["price","price"]}}]}""", 422);

            app.changes("""
                {"changes":[{"op":"watchlist.update","input":{"name":"Ideas","newName":"Later"}}]}""", 200);
            assertEquals("[\"change:1Y\",\"price\"]",
                find(app.get("/api/v1/files/sample/watchlists").get("watchlists"), "Later").get("columns").toString(),
                "columns follow a rename");

            app.changes("""
                {"changes":[{"op":"watchlist.delete","input":{"name":"Later"}},
                            {"op":"watchlist.create","input":{"name":"later"}}]}""", 200);
            assertEquals("[\"price\",\"change:1D\"]",
                find(app.get("/api/v1/files/sample/watchlists").get("watchlists"), "later").get("columns").toString(),
                "a deleted list's columns do not come back with a new list of that name");

            app.changes("""
                {"changes":[{"op":"watchlist.update","input":{"name":"Other","columns":[]}}]}""", 200);
            assertEquals(0, find(app.get("/api/v1/files/sample/watchlists").get("watchlists"), "Other").get("columns").size());
        }
    }

    @Test
    void savingsPlansCreateExecuteAndProtectReferencedAccounts() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            JsonNode depot = app.get("/api/v1/files/sample/accounts").get("portfolios").get(0);
            LocalDate start = LocalDate.now().minusMonths(2).withDayOfMonth(1);

            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"account.create","ref":"$cash","input":{"name":"Plan Cash"}},
                  {"op":"plan.create","ref":"$save","input":{"name":"Monthly saving","type":"DEPOSIT","accountUuid":"$cash",
                    "start":"%s","amount":50}},
                  {"op":"plan.create","input":{"name":"ETF plan","securityUuid":"%s","portfolioUuid":"%s",
                    "accountUuid":"%s","start":"2026-01-15","intervalWeeks":2,"amount":100,"fees":1}}
                ]}""".formatted(start, sec, depot.get("uuid").asText(), depot.get("referenceAccountUuid").asText()), 200);
            String cash = res.get("results").get(0).get("uuid").asText();
            assertEquals("Monthly saving", res.get("results").get(1).get("uuid").asText(), "ref binds to the plan name");
            JsonNode etf = res.get("results").get(2).get("result");
            assertEquals("PURCHASE_OR_DELIVERY", etf.get("type").asText());
            assertEquals(2, etf.get("intervalWeeks").asInt());
            assertTrue(etf.get("intervalMonths").isNull());

            JsonNode exec = app.changes("""
                {"changes":[{"op":"plan.execute","input":{"name":"Monthly saving"}}]}""", 200);
            int booked = exec.get("results").get(0).get("result").get("createdUuids").size();
            assertTrue(booked >= 2, exec.toString());
            for (JsonNode acc : app.get("/api/v1/files/sample/accounts").get("accounts")) {
                if (cash.equals(acc.get("uuid").asText())) assertEquals(50.0 * booked, acc.get("balance").asDouble(), 1e-9);
            }
            // Already executed: nothing due, no write
            int backups = app.backupCount();
            assertFalse(app.changes("""
                {"changes":[{"op":"plan.execute","input":{"name":"Monthly saving"}}]}""", 200).get("changed").asBoolean());
            assertEquals(backups, app.backupCount());

            // Validation and reference protection
            app.changes("""
                {"changes":[{"op":"plan.create","input":{"name":"Bad","type":"DEPOSIT","start":"2026-01-01","amount":5}}]}""", 422);
            app.changes("""
                {"changes":[{"op":"plan.update","input":{"name":"ETF plan","intervalMonths":3,"intervalWeeks":1}}]}""", 422);
            app.changes("""
                {"changes":[{"op":"plan.update","input":{"name":"ETF plan","intervalMonths":3,"amount":120}}]}""", 200);
            JsonNode plans = app.tool("folio_list_plans", "{\"fileId\":\"sample\"}").get("plans");
            assertEquals(3, find(plans, "ETF plan").get("intervalMonths").asInt());
            assertEquals(120.0, find(plans, "ETF plan").get("amount").asDouble(), 1e-9);
            assertEquals(booked, find(plans, "Monthly saving").get("transactionCount").asInt());

            app.changes("""
                {"changes":[{"op":"plan.delete","input":{"name":"Monthly saving"}}]}""", 200);
            assertNull(find(app.get("/api/v1/files/sample/plans").get("plans"), "Monthly saving"));
        }
    }

    /** PP core books a cash plan's taxes but drops its fees, so Folio takes no fees there (and never loses any silently). */
    @Test
    void cashPlansKeepTaxesAndRefuseFees() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String today = LocalDate.now().toString();
            String cash = app.changes("""
                {"changes":[{"op":"account.create","input":{"name":"Plan Cash"}}]}""", 200)
                .get("results").get(0).get("uuid").asText();
            for (String type : List.of("DEPOSIT", "REMOVAL", "INTEREST")) {
                String input = """
                    {"name":"%s","type":"%s","accountUuid":"%s","start":"%s","amount":100,"taxes":3%s}""";
                JsonNode refused = app.changes("{\"changes\":[{\"op\":\"plan.create\",\"input\":"
                    + input.formatted(type, type, cash, today, ",\"fees\":5") + "}]}", 422);
                assertEquals("plan-fees-unsupported", refused.get("code").asText(), refused.toString());
                app.changes("{\"changes\":[{\"op\":\"plan.create\",\"input\":"
                    + input.formatted(type, type, cash, today, ",\"fees\":0") + "}]}", 200);
                assertEquals("plan-fees-unsupported", app.changes("""
                    {"changes":[{"op":"plan.update","input":{"name":"%s","fees":5}}]}""".formatted(type), 422).get("code").asText());

                app.changes("""
                    {"changes":[{"op":"plan.execute","input":{"name":"%s"}}]}""".formatted(type), 200);
                JsonNode booked = app.get("/api/v1/files/sample/transactions?plan=" + type).get("transactions");
                assertEquals(1, booked.size(), type);
                assertEquals(3.0, booked.get(0).get("taxes").asDouble(), 1e-9, type);
            }
        }
    }

    /** A cash plan with fees (from an older Folio or another tool) can be edited; its fees stay until they are set to 0. */
    @Test
    void cashPlanThatAlreadyHasFeesStaysEditable() throws Exception {
        try (WriteHarness h = WriteHarness.of(WriteHarness.presetXml("plans"))) {
            Supplier<InvestmentPlan> plan = () -> h.live().getPlans().stream()
                .filter(p -> p.getName().equals("Monthly salary deposit")).findFirst().orElseThrow();
            plan.get().setFees(5_00);
            h.apply(List.of(new ChangeRequest("plan.update", null, new ObjectMapper().readTree("""
                {"name":"Monthly salary deposit","amount":120,"note":"raised"}"""))));
            assertEquals(120_00, plan.get().getAmount());
            assertEquals(5_00, plan.get().getFees());
            h.apply(List.of(new ChangeRequest("plan.update", null, new ObjectMapper().readTree("""
                {"name":"Monthly salary deposit","fees":0}"""))));
            assertEquals(0, plan.get().getFees());
        }
    }

    @Test
    void customAttributesTypesAndValues() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            String depot = app.get("/api/v1/files/sample/accounts").get("portfolios").get(0).get("uuid").asText();

            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"attributeType.create","ref":"$ter","input":{"name":"Folio TER","target":"SECURITY","kind":"PERCENT"}},
                  {"op":"attributeType.create","ref":"$since","input":{"name":"Held since","target":"SECURITY","kind":"DATE"}},
                  {"op":"attributeType.create","ref":"$broker","input":{"name":"Broker","columnLabel":"Brk","target":"DEPOT","kind":"TEXT"}},
                  {"op":"attributes.set","input":{"uuid":"%s","values":{"$ter":0.0022,"$since":"2020-03-16"}}},
                  {"op":"attributes.set","input":{"uuid":"%s","values":{"$broker":"Example Bank"}}}
                ]}""".formatted(sec, depot), 200);
            String ter = res.get("results").get(0).get("uuid").asText();
            String broker = res.get("results").get(2).get("uuid").asText();

            JsonNode attrs = app.get("/api/v1/files/sample/attributes");
            JsonNode secValues = byUuid(attrs.get("values"), sec).get("values");
            assertEquals(0.0022, secValues.get(ter).asDouble(), 1e-12);
            assertEquals("2020-03-16", secValues.get(res.get("results").get(1).get("uuid").asText()).asText());
            assertEquals("Example Bank", byUuid(attrs.get("values"), depot).get("values").get(broker).asText());

            // Wrong target, wrong kind, duplicate name
            app.changes("""
                {"changes":[{"op":"attributes.set","input":{"uuid":"%s","values":{"%s":"x"}}}]}""".formatted(sec, broker), 422);
            app.changes("""
                {"changes":[{"op":"attributes.set","input":{"uuid":"%s","values":{"%s":"cheap"}}}]}""".formatted(sec, ter), 422);
            app.changes("""
                {"changes":[{"op":"attributeType.create","input":{"name":"folio ter","target":"SECURITY","kind":"TEXT"}}]}""", 409);

            // null removes a value; deleting the type removes its values
            app.changes("""
                {"changes":[{"op":"attributes.set","input":{"uuid":"%s","values":{"%s":null}}}]}""".formatted(sec, ter), 200);
            assertFalse(byUuid(app.get("/api/v1/files/sample/attributes").get("values"), sec).get("values").has(ter));
            JsonNode del = app.changes("""
                {"changes":[{"op":"attributeType.delete","input":{"id":"%s"}}]}""".formatted(broker), 200);
            assertEquals(1, del.get("results").get(0).get("result").get("valuesRemoved").asInt());
            JsonNode mcp = app.tool("folio_list_attributes", "{\"fileId\":\"sample\"}");
            for (JsonNode t : mcp.get("types")) assertNotEquals(broker, t.get("id").asText());
        }
    }

    @Test
    void sharedBuiltInAttributeIdNeedsATarget() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            int logos = 0;
            for (JsonNode t : app.get("/api/v1/files/sample/attributes").get("types")) {
                if ("logo".equals(t.get("id").asText())) logos++;
            }
            assertTrue(logos > 1, "fixture has PP's built-in logo for several targets");

            JsonNode ambiguous = app.changes("""
                {"changes":[{"op":"attributeType.update","input":{"id":"logo","name":"Logo2"}}]}""", 422);
            assertTrue(ambiguous.get("detail").asText().contains("DEPOT"), ambiguous.toString());
            app.changes("""
                {"changes":[{"op":"attributeType.delete","input":{"id":"logo"}}]}""", 422);

            app.changes("""
                {"changes":[{"op":"attributeType.update","input":{"id":"logo","target":"DEPOT","name":"Depot logo"}}]}""", 200);
            for (JsonNode t : app.get("/api/v1/files/sample/attributes").get("types")) {
                if (!"logo".equals(t.get("id").asText())) continue;
                assertEquals("DEPOT".equals(t.get("target").asText()) ? "Depot logo" : "Logo", t.get("name").asText(), t.toString());
            }
        }
    }

    private static JsonNode find(JsonNode list, String name) {
        for (JsonNode n : list) if (name.equals(n.get("name").asText())) return n;
        return null;
    }

    private static JsonNode byUuid(JsonNode list, String uuid) {
        for (JsonNode n : list) if (uuid.equals(n.path("uuid").asText())) return n;
        fail("no entry for " + uuid + " in " + list);
        return null;
    }
}
