package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Package 4: transactions complete (update, depot transfer, FX transfer, full read model). */
class TransactionOpsTest {

    @TempDir
    Path tempDir;

    @Test
    void updateRebooksBothSidesOfABuyAndKeepsUntouchedFields() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode accounts = app.get("/api/v1/files/sample/accounts");
            String depot = accounts.get("portfolios").get(0).get("uuid").asText();
            String cash = accounts.get("portfolios").get(0).get("referenceAccountUuid").asText();
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();

            JsonNode created = app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"BUY","date":"2026-04-01","time":"09:31","amount":1002,"shares":4,"fees":2,
                   "securityUuid":"%s","portfolioUuid":"%s","accountUuid":"%s","externalId":"upd-1","note":"first"}]}}]}"""
                .formatted(sec, depot, cash), 200);
            String uuid = created.get("results").get(0).get("uuid").asText();

            JsonNode tx = findTx(app, uuid);
            assertEquals("upd-1", tx.get("externalId").asText());
            assertEquals(cash, tx.get("counterpartyUuid").asText());
            assertNotNull(tx.get("crossTransactionUuid").textValue());
            assertTrue(tx.get("dateTime").asText().contains("09:31"), tx.toString());

            // The edit form's draft describes the booking in transactions.create terms from either side.
            for (String side : new String[] {uuid, tx.get("crossTransactionUuid").asText()}) {
                JsonNode draft = app.get("/api/v1/files/sample/transactions/" + side);
                assertEquals("BUY", draft.get("type").asText(), draft.toString());
                assertEquals("09:31", draft.get("time").asText());
                assertEquals(1002.0, draft.get("amount").asDouble(), 1e-9);
                assertEquals(4.0, draft.get("shares").asDouble(), 1e-9);
                assertEquals(2.0, draft.get("fees").asDouble(), 1e-9);
                assertEquals(depot, draft.get("portfolioUuid").asText());
                assertEquals(cash, draft.get("accountUuid").asText());
                assertEquals(sec, draft.get("securityUuid").asText());
                assertEquals("upd-1", draft.get("externalId").asText());
                assertEquals("first", draft.get("note").asText());
            }

            JsonNode upd = app.changes("""
                {"changes":[{"op":"transaction.update","input":{"uuid":"%s","amount":1503,"shares":6,"note":"fixed"}}]}"""
                .formatted(tx.get("crossTransactionUuid").asText()), 200);
            String newUuid = upd.get("results").get(0).get("uuid").asText();
            assertEquals(tx.get("crossTransactionUuid").asText(),
                upd.get("results").get(0).get("result").get("previousUuid").asText(), "cash side is addressable too");
            assertNull(findTx(app, uuid));

            JsonNode now = findTx(app, newUuid);
            assertEquals("BUY", now.get("type").asText());
            assertEquals(1503.0, now.get("amount").asDouble(), 1e-9);
            assertEquals(6.0, now.get("shares").asDouble(), 1e-9);
            assertEquals(2.0, now.get("fees").asDouble(), 1e-9, "untouched fields survive");
            assertEquals("upd-1", now.get("externalId").asText());
            assertTrue(now.get("note").asText().startsWith("fixed"));
            assertTrue(now.get("dateTime").asText().contains("09:31"));
        }
    }

    @Test
    void securityTransferBetweenDepotsAndForexCashTransfer() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode holding = app.get("/api/v1/files/sample/holdings").get("holdings").get(0);
            String sec = holding.get("securityUuid").asText();
            JsonNode accounts = app.get("/api/v1/files/sample/accounts");
            String depot = null;
            for (JsonNode p : accounts.get("portfolios")) {
                JsonNode ledger = app.get("/api/v1/files/sample/accounts/" + p.get("uuid").asText() + "/ledger");
                if (ledger.toString().contains(sec)) depot = p.get("uuid").asText();
            }
            assertNotNull(depot);
            String eur = accounts.get("portfolios").get(0).get("referenceAccountUuid").asText();

            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"account.create","ref":"$usd","input":{"name":"USD Cash","currency":"USD"}},
                  {"op":"depot.create","ref":"$new","input":{"name":"New Broker","referenceAccountUuid":"$usd"}},
                  {"op":"transactions.create","input":{"transactions":[
                    {"type":"SECURITY_TRANSFER","date":"2026-05-02","shares":1,"amount":100,"securityUuid":"%s",
                     "portfolioUuid":"%s","toPortfolioUuid":"$new","externalId":"xfer-1"},
                    {"type":"TRANSFER","date":"2026-05-02","amount":1000,"fromAccountUuid":"%s","toAccountUuid":"$usd",
                     "fxRate":1.1,"externalId":"fx-1"}]}}
                ]}""".formatted(sec, depot, eur), 200);
            String usd = res.get("results").get(0).get("uuid").asText();
            String newDepot = res.get("results").get(1).get("uuid").asText();

            JsonNode accountsAfter = app.get("/api/v1/files/sample/accounts");
            for (JsonNode a : accountsAfter.get("accounts")) {
                if (usd.equals(a.get("uuid").asText())) assertEquals(1100.0, a.get("balance").asDouble(), 1e-9);
            }
            JsonNode ledger = app.get("/api/v1/files/sample/accounts/" + newDepot + "/ledger");
            assertTrue(ledger.toString().contains(sec), "moved shares appear in the target depot");

            // No cash moves with the shares, so neither side names a cash account.
            int sides = 0;
            for (JsonNode t : app.get("/api/v1/files/sample/transactions?limit=500").get("transactions")) {
                if (!"xfer-1".equals(t.path("externalId").asText())) continue;
                sides++;
                assertTrue(t.get("accountUuid").isNull() && t.get("accountName").isNull(), t.toString());
            }
            assertTrue(sides > 0, "the transfer is listed");
            JsonNode onSecurityPage = null;
            for (JsonNode t : app.get("/api/v1/files/sample/instruments/" + sec).get("transactions")) {
                if ("TRANSFER_OUT".equals(t.get("type").asText())) onSecurityPage = t;
                else assertTrue(t.get("counterpartyName").isNull(), "only a transfer has another side: " + t);
            }
            assertNotNull(onSecurityPage);
            assertEquals("New Broker", onSecurityPage.get("counterpartyName").asText());

            // FX transfer is visible with rate and counterparty; updating it re-books both sides
            JsonNode fx = null;
            for (JsonNode t : app.get("/api/v1/files/sample/transactions?limit=500").get("transactions")) {
                if ("fx-1".equals(t.path("externalId").asText()) && "TRANSFER_OUT".equals(t.get("type").asText())) fx = t;
            }
            assertNotNull(fx);
            assertEquals(usd, fx.get("counterpartyUuid").asText());
            assertEquals(1.1, fx.get("fxRate").asDouble(), 1e-9, "read back in the convention it was written in");
            assertTrue(fx.get("note").isNull(), "the [ref:...] marker is not part of the note: " + fx);
            app.changes("""
                {"changes":[{"op":"transaction.update","input":{"uuid":"%s","fxRate":1.2}}]}""".formatted(fx.get("uuid").asText()), 200);
            for (JsonNode a : app.get("/api/v1/files/sample/accounts").get("accounts")) {
                if (usd.equals(a.get("uuid").asText())) assertEquals(1200.0, a.get("balance").asDouble(), 1e-9);
            }

            // A buy paid from a cash account that is not the depot's reference account names that account
            JsonNode buy = app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"BUY","date":"2026-05-04","amount":100,"shares":1,"securityUuid":"%s",
                   "portfolioUuid":"%s","accountUuid":"%s","note":"usd buy","externalId":"usd-buy"}]}}]}"""
                .formatted(sec, newDepot, eur), 200);
            JsonNode buyRow = findTx(app, buy.get("results").get(0).get("uuid").asText());
            assertEquals(eur, buyRow.get("accountUuid").asText(), buyRow.toString());
            assertEquals("usd buy", buyRow.get("note").asText());
            assertEquals("usd-buy", buyRow.get("externalId").asText());

            // Validation: FX transfer without rate, same-depot security transfer
            app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"TRANSFER","date":"2026-05-03","amount":5,"fromAccountUuid":"%s","toAccountUuid":"%s"}]}}]}"""
                .formatted(eur, usd), 422);
            app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"SECURITY_TRANSFER","date":"2026-05-03","shares":1,"amount":1,"securityUuid":"%s",
                   "portfolioUuid":"%s","toPortfolioUuid":"%s"}]}}]}""".formatted(sec, depot, depot), 422);
        }
    }

    @Test
    void anUpdateKeepsTheSourceAndTheExDate() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode depot = app.get("/api/v1/files/sample/accounts").get("portfolios").get(0);
            String eur = depot.get("referenceAccountUuid").asText();
            String sec = app.changes("""
                {"changes":[{"op":"instrument.create","input":{"name":"Payer","currency":"EUR"}}]}""", 200)
                .get("results").get(0).get("uuid").asText();
            String uuid = app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"DIVIDENDS","date":"2026-06-10","amount":9,"shares":3,"securityUuid":"%s","accountUuid":"%s",
                   "exDate":"2026-06-01","bookingSource":"statement.pdf"}]}}]}""".formatted(sec, eur), 200)
                .get("results").get(0).get("uuid").asText();

            // The mask sends 0 for "no fees" and "no taxes": the log names only what changed
            uuid = update(app, uuid, "\"exDate\":\"2026-06-02\",\"fees\":0,\"taxes\":0");
            JsonNode logged = app.get("/api/v1/files/sample/audit").at("/entries/0/changes/0/values");
            assertEquals(1, logged.size(), logged.toString());
            assertEquals("exDate", logged.get(0).get("field").asText());
            uuid = update(app, uuid, "\"exDate\":\"2026-06-01\"");

            uuid = update(app, uuid, "\"amount\":10");
            JsonNode tx = booking(app, uuid);
            assertEquals("2026-06-01", tx.get("exDate").asText());
            assertEquals("statement.pdf", tx.get("bookingSource").asText());
            assertEquals("2026-06-01", app.get("/api/v1/files/sample/transactions/" + uuid).get("exDate").asText());

            // PP reads both back
            var client = new dev.folio.core.PortfolioClientAdapter().load(tempDir.resolve("sample.xml"), null);
            String saved = uuid;
            var stored = client.getAccounts().stream().flatMap(a -> a.getTransactions().stream())
                .filter(t -> saved.equals(t.getUUID())).findFirst().orElseThrow();
            assertEquals(java.time.LocalDate.of(2026, 6, 1).atStartOfDay(), stored.getExDate());
            assertEquals("statement.pdf", stored.getSource());

            // Cleared on request; a booking without a source gets none from a later update
            uuid = update(app, uuid, "\"exDate\":\"\",\"bookingSource\":\"\"");
            uuid = update(app, uuid, "\"amount\":11");
            tx = booking(app, uuid);
            assertTrue(tx.get("exDate").isNull() && tx.get("bookingSource").isNull(), tx.toString());

            app.changes("""
                {"changes":[{"op":"transaction.update","input":{"uuid":"%s","exDate":"01.06.2026"}}]}""".formatted(uuid), 422);
            app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"DEPOSIT","date":"2026-06-10","amount":9,"accountUuid":"%s","exDate":"2026-06-01"}]}}]}"""
                .formatted(eur), 422);
        }
    }

    private static String update(TestApp app, String uuid, String fields) throws Exception {
        return app.changes("{\"changes\":[{\"op\":\"transaction.update\",\"input\":{\"uuid\":\"" + uuid + "\"," + fields + "}}]}", 200)
            .at("/results/0/result/uuid").asText();
    }

    private static JsonNode booking(TestApp app, String uuid) throws Exception {
        for (JsonNode t : app.get("/api/v1/files/sample/transactions?limit=500").get("transactions")) {
            if (uuid.equals(t.get("uuid").asText())) return t;
        }
        throw new AssertionError("no booking " + uuid);
    }

    @Test
    void feesAndTaxesOnAForeignCurrencySecurityCarryTheForexUnit() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode accounts = app.get("/api/v1/files/sample/accounts");
            String eur = accounts.get("portfolios").get(0).get("referenceAccountUuid").asText();
            String usdSec = app.changes("""
                {"changes":[{"op":"instrument.create","input":{"name":"US Corp","currency":"USD"}}]}""", 200)
                .get("results").get(0).get("uuid").asText();

            app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"FEES","date":"2026-06-01","amount":9,"fxRate":0.9,"securityUuid":"%1$s","accountUuid":"%2$s","externalId":"fx-fee"},
                  {"type":"TAXES","date":"2026-06-01","amount":4.5,"fxRate":0.9,"securityUuid":"%1$s","accountUuid":"%2$s","externalId":"fx-tax"},
                  {"type":"FEE_REFUND","date":"2026-06-02","amount":1.8,"fxRate":0.9,"securityUuid":"%1$s","accountUuid":"%2$s","externalId":"fx-refund"},
                  {"type":"FEES_REFUND","date":"2026-06-03","amount":2,"accountUuid":"%2$s","externalId":"plain-refund"}]}}]}"""
                .formatted(usdSec, eur), 200);

            JsonNode fee = null;
            JsonNode refund = null;
            JsonNode plain = null;
            for (JsonNode t : app.get("/api/v1/files/sample/transactions?limit=500").get("transactions")) {
                switch (t.path("externalId").asText()) {
                    case "fx-fee" -> fee = t;
                    case "fx-refund" -> refund = t;
                    case "plain-refund" -> plain = t;
                    default -> { }
                }
            }
            assertNotNull(fee);
            assertEquals(9.0, fee.get("amount").asDouble(), 1e-9);
            assertEquals(0.9, fee.get("fxRate").asDouble(), 1e-9, fee.toString());
            assertEquals("FEES_REFUND", refund.get("type").asText(), "the alias is stored as PP's FEES_REFUND");
            assertEquals("FEES_REFUND", plain.get("type").asText());

            // Without fxRate the forex unit cannot be built: clear 422 instead of PP's internal message
            JsonNode err = app.changes("""
                {"changes":[{"op":"transactions.create","input":{"transactions":[
                  {"type":"FEES","date":"2026-06-04","amount":1,"securityUuid":"%s","accountUuid":"%s"}]}}]}"""
                .formatted(usdSec, eur), 422);
            assertTrue(err.toString().contains("requires fxRate"), err.toString());
        }
    }

    /** Swarm finding E15: a rate booked at 0.92 stayed with the booking when security or account changed. */
    @Test
    void aRateHoldsOnlyForItsTwoCurrencies() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode depot = app.get("/api/v1/files/sample/accounts").get("portfolios").get(0);
            String eur = depot.get("referenceAccountUuid").asText();
            JsonNode made = app.changes("""
                {"changes":[{"op":"instrument.create","input":{"name":"US Corp","currency":"USD"}},
                  {"op":"instrument.create","input":{"name":"Euro Corp","currency":"EUR"}},
                  {"op":"instrument.create","input":{"name":"UK Corp","currency":"GBP"}},
                  {"op":"account.create","input":{"name":"USD Cash","currency":"USD"}},
                  {"op":"account.create","input":{"name":"Second EUR","currency":"EUR"}}]}""", 200).get("results");
            String usSec = made.get(0).get("uuid").asText();
            String euSec = made.get(1).get("uuid").asText();
            String ukSec = made.get(2).get("uuid").asText();
            String usd = made.get(3).get("uuid").asText();
            String eur2 = made.get(4).get("uuid").asText();

            // A rate where nothing is converted is refused for every type instead of being dropped silently.
            for (String type : new String[] {"BUY", "SELL", "DELIVERY_INBOUND", "DIVIDENDS", "FEES"}) {
                String item = """
                    {"type":"%s","date":"2026-06-01","amount":552.92,"shares":4,"fxRate":%s,"securityUuid":"%s",
                     "portfolioUuid":"%s","accountUuid":"%s"}""";
                JsonNode err = app.changes(create(item.formatted(type, "0.92", euSec, depot.get("uuid").asText(), eur)), 422);
                assertTrue(err.toString().contains("No fxRate applies"), type + ": " + err);
            }
            app.changes(create("""
                {"type":"DEPOSIT","date":"2026-06-01","amount":5,"fxRate":0.92,"accountUuid":"%s"}""".formatted(eur)), 422);

            String uuid = app.changes(create("""
                {"type":"BUY","date":"2026-06-02","amount":552.92,"shares":4,"fxRate":0.92,"securityUuid":"%s",
                 "portfolioUuid":"%s","accountUuid":"%s"}""".formatted(usSec, depot.get("uuid").asText(), eur)), 200)
                .at("/results/0/uuid").asText();
            // Same pair: the rate stays
            uuid = update(app, uuid, "\"accountUuid\":\"" + eur2 + "\",\"note\":\"x\"");
            assertEquals(0.92, stored(app, uuid).get("fxRate").asDouble(), 1e-9);
            // Another pair: the old rate is no answer
            JsonNode err = app.changes("""
                {"changes":[{"op":"transaction.update","input":{"uuid":"%s","securityUuid":"%s"}}]}""".formatted(uuid, ukSec), 422);
            assertTrue(err.toString().contains("requires fxRate"), err.toString());
            // One currency: the rate goes, the booking takes the currency of its new account
            uuid = update(app, uuid, "\"accountUuid\":\"" + usd + "\",\"amount\":601");
            JsonNode now = stored(app, uuid);
            assertTrue(now.get("fxRate").isNull(), now.toString());
            assertEquals("USD", now.get("currency").asText());
            assertEquals(601.0, now.get("amount").asDouble(), 1e-9);

            String transfer = app.changes(create("""
                {"type":"TRANSFER","date":"2026-06-03","amount":100,"fxRate":1.1,"fromAccountUuid":"%s","toAccountUuid":"%s"}"""
                .formatted(eur, usd)), 200).at("/results/0/uuid").asText();
            transfer = update(app, transfer, "\"toAccountUuid\":\"" + eur2 + "\"");
            now = stored(app, transfer);
            assertTrue(now.get("fxRate").isNull(), now.toString());
            assertEquals(100.0, now.get("amount").asDouble(), 1e-9);
        }
    }

    private static String create(String item) {
        return "{\"changes\":[{\"op\":\"transactions.create\",\"input\":{\"skipDuplicates\":false,\"transactions\":[" + item + "]}}]}";
    }

    private static JsonNode stored(TestApp app, String uuid) throws Exception {
        return app.get("/api/v1/files/sample/transactions/" + uuid);
    }

    private static JsonNode findTx(TestApp app, String uuid) throws Exception {
        for (JsonNode t : app.get("/api/v1/files/sample/transactions?limit=500").get("transactions")) {
            if (uuid.equals(t.get("uuid").asText())) return t;
        }
        return null;
    }
}
