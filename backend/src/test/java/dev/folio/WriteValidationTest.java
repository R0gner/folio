package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.Base64;
import javax.xml.parsers.DocumentBuilderFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Write inputs that PP would store differently from what was sent are rejected, never silently changed. */
class WriteValidationTest {

    @TempDir
    Path tempDir;

    @Test
    void controlCharactersAreRejectedSoTheXmlFileStaysWellFormed() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String cash = app.get("/api/v1/files/sample/accounts").get("accounts").get(0).get("uuid").asText();
            int revision = app.get("/api/v1/files").get("files").get(0).get("revision").asInt();

            JsonNode err = app.json("PATCH", "/api/v1/files/sample/accounts/" + cash, "{\"name\":\"Deposit\\u0001Account\"}", 422);
            assertTrue(err.get("detail").asText().contains("name: contains the control character U+0001"), err.toString());
            err = app.changes("""
                {"changes":[{"op":"account.create","input":{"name":"Bad\\bName"}}]}""", 422);
            assertTrue(err.get("detail").asText().contains("U+0008"), err.toString());
            app.changes("""
                {"changes":[{"op":"attributeType.create","ref":"$t","input":{"name":"Memo","target":"ACCOUNT","kind":"TEXT"}},
                  {"op":"attributes.set","input":{"uuid":"%s","values":{"$t":"a\\u001fb"}}}]}""".formatted(cash), 422);
            assertEquals(revision, app.get("/api/v1/files").get("files").get(0).get("revision").asInt(), "nothing written");

            // Tabs and line breaks are valid XML and stay allowed.
            app.changes("""
                {"changes":[{"op":"account.create","input":{"name":"Tab\\tName","note":"line 1\\nline 2"}}]}""", 200);
            DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(tempDir.resolve("sample.xml").toFile());
        }
    }

    @Test
    void booleansMustBeJsonBooleans() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String cash = app.get("/api/v1/files/sample/accounts").get("accounts").get(0).get("uuid").asText();
            JsonNode err = app.json("PATCH", "/api/v1/files/sample/accounts/" + cash, "{\"retired\":1}", 422);
            assertTrue(err.get("detail").asText().contains("retired"), err.toString());
            app.changes("""
                {"changes":[{"op":"account.update","input":{"uuid":"%s","retired":0}}]}""".formatted(cash), 422);
            app.json("PATCH", "/api/v1/files/sample/accounts/" + cash, "{\"retired\":true}", 200);
        }
    }

    @Test
    void amountsAndSharesPpCannotStoreAreRejected() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode accounts = app.get("/api/v1/files/sample/accounts");
            String depot = accounts.get("portfolios").get(0).get("uuid").asText();
            String cash = accounts.get("portfolios").get(0).get("referenceAccountUuid").asText();
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();

            JsonNode err = app.changes(buy(sec, depot, cash, "100", "1e12"), 422);
            assertTrue(err.get("detail").asText().contains("'shares' 1.0E12 is too large"), err.toString());
            err = app.changes(buy(sec, depot, cash, "100", "1e-9"), 422);
            assertTrue(err.get("detail").asText().contains("rounds to 0"), err.toString());
            app.changes(buy(sec, depot, cash, "100", "1e-8"), 200);

            err = app.changes(tx("""
                {"type":"DEPOSIT","date":"2024-06-03","amount":0.001,"accountUuid":"%s"}""".formatted(cash)), 422);
            assertTrue(err.get("detail").asText().contains("'amount' 0.001 rounds to 0"), err.toString());
            app.changes(tx("""
                {"type":"DEPOSIT","date":"2024-06-03","amount":1e17,"accountUuid":"%s"}""".formatted(cash)), 422);
        }
    }

    /** The server side of the shared table (vitest runs the same cases against the booking mask). */
    @Test
    void bookingNumbersAgreeWithTheForm() throws Exception {
        ObjectMapper json = new ObjectMapper();
        JsonNode cases = json.readTree(Files.readString(Path.of("../frontend/src/lib/validationCases.json"))).get("bookingNumbers");
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode depot = app.get("/api/v1/files/sample/accounts").get("portfolios").get(0);
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            int day = 0;
            for (JsonNode c : cases) {
                String type = c.get("type").asText();
                ObjectNode item = json.createObjectNode().put("type", type)
                    .put("date", LocalDate.of(2026, 3, 2).plusDays(day++).toString()).put("amount", 240);
                if (!type.equals("DEPOSIT")) item.put("securityUuid", sec).put("shares", 3);
                if (!type.startsWith("DELIVERY")) item.put("accountUuid", depot.get("referenceAccountUuid").asText());
                if (!type.equals("DEPOSIT") && !type.equals("DIVIDENDS")) item.put("portfolioUuid", depot.get("uuid").asText());
                item.set(c.get("field").asText(), c.get("value"));
                boolean valid = c.get("valid").asBoolean();
                JsonNode res = app.changes(tx(item.toString()), valid ? 200 : 422);
                if (!valid) assertTrue(res.get("detail").asText().contains(c.get("field").asText()), c + ": " + res);
            }
        }
    }

    @Test
    void accountTransactionsFollowPpUnitRulesAndRejectUnknownReferences() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String cash = app.get("/api/v1/files/sample/accounts").get("accounts").get(0).get("uuid").asText();

            JsonNode err = app.changes(tx("""
                {"type":"INTEREST","date":"2026-03-11","amount":10,"fees":1,"taxes":2,"accountUuid":"%s"}""".formatted(cash)), 422);
            assertTrue(err.get("detail").asText().contains("INTEREST does not support fees (only taxes)"), err.toString());
            app.changes(tx("""
                {"type":"INTEREST","date":"2026-03-11","amount":10,"taxes":2,"accountUuid":"%s"}""".formatted(cash)), 200);

            err = app.changes(tx("""
                {"type":"DEPOSIT","date":"2026-04-01","amount":7,"accountUuid":"%s","portfolioUuid":"nope"}""".formatted(cash)), 422);
            assertTrue(err.get("detail").asText().contains("Unknown portfolioUuid: 'nope'"), err.toString());

            err = app.changes(tx("""
                {"type":"FEE","date":"2026-04-01","amount":7,"accountUuid":"%s"}""".formatted(cash)), 422);
            assertTrue(err.get("detail").asText().contains("Supported: BUY, SELL,"), err.toString());
        }
    }

    @Test
    void splitEventsNeedARatioAndIdenticalEventsCanBeDeleted() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            for (String bad : new String[] {"abc", "2", "0:1", "2:0"}) {
                app.changes(event("addEvent", sec, "STOCK_SPLIT", bad), 422);
            }
            app.changes(event("addEvent", sec, "STOCK_SPLIT", "3:2"), 200);
            app.changes(event("addEvent", sec, "STOCK_SPLIT", "3:2"), 200);
            app.changes(event("addEvent", sec, "STOCK_SPLIT", "1.5:1"), 200);

            // Two different splits that day: details pick one; the two identical ones are then deleted one by one.
            app.changes("""
                {"changes":[{"op":"instrument.deleteEvent","input":{"uuid":"%s","date":"2026-01-05","type":"STOCK_SPLIT"}}]}"""
                .formatted(sec), 422);
            app.changes(event("deleteEvent", sec, "STOCK_SPLIT", "1.5:1"), 200);
            app.changes(event("deleteEvent", sec, "STOCK_SPLIT", "3:2"), 200);
            app.changes("""
                {"changes":[{"op":"instrument.deleteEvent","input":{"uuid":"%s","date":"2026-01-05","type":"STOCK_SPLIT"}}]}"""
                .formatted(sec), 200);
            assertFalse(app.get("/api/v1/files/sample/instruments/" + sec).get("events").toString().contains("2026-01-05"));
        }
    }

    @Test
    void newCategoryGetsWhatItsSiblingsLeaveOfOneHundredPercent() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"taxonomy.create","ref":"$tax","input":{"name":"Weights"}},
                  {"op":"category.create","input":{"taxonomyId":"$tax","name":"First"}},
                  {"op":"category.create","input":{"taxonomyId":"$tax","name":"Second","weight":10000}},
                  {"op":"category.create","input":{"taxonomyId":"$tax","name":"Third"}}
                ]}""", 200);
            assertEquals(10000, res.get("results").get(1).get("result").get("category").get("weight").asInt());
            assertEquals(0, res.get("results").get(3).get("result").get("category").get("weight").asInt());

            res = app.changes("""
                {"changes":[
                  {"op":"taxonomy.create","ref":"$tax","input":{"name":"Split"}},
                  {"op":"category.create","input":{"taxonomyId":"$tax","name":"A","weight":3000}},
                  {"op":"category.create","input":{"taxonomyId":"$tax","name":"B"}}
                ]}""", 200);
            assertEquals(7000, res.get("results").get(2).get("result").get("category").get("weight").asInt());
        }
    }

    @Test
    void aFileNameWithItsExtensionPicksTheFormatInsteadOfDoublingIt() throws Exception {
        try (TestApp app = TestApp.startEmpty(tempDir)) {
            JsonNode created = app.json("POST", "/api/v1/files", "{\"name\":\"verify-new.portfolio\"}", 201);
            assertEquals("verify-new.portfolio", created.get("name").asText());
            created = app.json("POST", "/api/v1/files", "{\"name\":\"x.XML\"}", 201);
            assertEquals("x.xml", created.get("name").asText());
            assertTrue(Files.exists(tempDir.resolve("x.xml")));
            app.json("POST", "/api/v1/files", "{\"name\":\"y.xml\",\"format\":\"portfolio\"}", 422);
            app.json("POST", "/api/v1/files", "{\"name\":\".xml\"}", 422);
        }
    }

    @Test
    void unknownCsvPresetIsRejected() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String csv = Base64.getEncoder().encodeToString(
                "Date;Type;Value;Transaction Currency;Note\n2026-06-20;Deposit;7.00;EUR;x\n".getBytes(StandardCharsets.UTF_8));
            JsonNode err = app.changes("""
                {"dryRun":true,"changes":[{"op":"import.csv","input":{"file":{"filename":"a.csv","bytes":"%s"},"preset":"nope"}}]}"""
                .formatted(csv), 422);
            assertTrue(err.get("detail").asText().contains("Unknown CSV preset 'nope'"), err.toString());
            assertTrue(err.get("detail").asText().contains("Scalable Capital"), "PP's built-in configurations are offered");
            app.changes("""
                {"dryRun":true,"changes":[{"op":"import.csv","input":{"file":{"filename":"a.csv","bytes":"%s"},"preset":"scalable"}}]}"""
                .formatted(csv), 200);
        }
    }

    private static String tx(String item) {
        return "{\"changes\":[{\"op\":\"transactions.create\",\"input\":{\"transactions\":[" + item + "]}}]}";
    }

    private static String buy(String sec, String depot, String cash, String amount, String shares) {
        return tx("""
            {"type":"BUY","date":"2026-03-02","amount":%s,"shares":%s,"securityUuid":"%s","portfolioUuid":"%s","accountUuid":"%s"}"""
            .formatted(amount, shares, sec, depot, cash));
    }

    private static String event(String op, String sec, String type, String details) {
        return """
            {"changes":[{"op":"instrument.%s","input":{"uuid":"%s","date":"2026-01-05","type":"%s","details":"%s"}}]}"""
            .formatted(op, sec, type, details);
    }
}
