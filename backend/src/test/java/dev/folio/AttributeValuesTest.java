package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import dev.folio.core.PortfolioClientAdapter;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;
import name.abuchen.portfolio.model.AttributeType;
import name.abuchen.portfolio.model.Bookmark;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.LimitPrice;
import name.abuchen.portfolio.model.LimitPrice.RelationalOperator;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.money.Values;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

/** Attribute values of every kind: PP core reads what Folio wrote, and limits are judged as PP judges them. */
class AttributeValuesTest {

    @TempDir Path tempDir;

    private static final String KINDS = """
        {"changes":[
          {"op":"attributeType.create","ref":"$text","input":{"name":"Text","target":"SECURITY","kind":"TEXT"}},
          {"op":"attributeType.create","ref":"$amount","input":{"name":"Amount","target":"SECURITY","kind":"AMOUNT"}},
          {"op":"attributeType.create","ref":"$plain","input":{"name":"Plain","target":"SECURITY","kind":"PERCENT_PLAIN"}},
          {"op":"attributeType.create","ref":"$shares","input":{"name":"Shares","target":"SECURITY","kind":"SHARES"}},
          {"op":"attributeType.create","ref":"$price","input":{"name":"Price","target":"SECURITY","kind":"PRICE"}},
          {"op":"attributeType.create","ref":"$limit","input":{"name":"Limit","target":"SECURITY","kind":"LIMIT_PRICE"}},
          {"op":"attributeType.create","ref":"$date","input":{"name":"Date","target":"SECURITY","kind":"DATE"}},
          {"op":"attributeType.create","ref":"$bool","input":{"name":"Bool","target":"SECURITY","kind":"BOOLEAN"}},
          {"op":"attributeType.create","ref":"$link","input":{"name":"Link","target":"SECURITY","kind":"LINK"}},
          {"op":"attributes.set","input":{"uuid":"%s","values":{"$text":"a & <b> ü","$amount":1234.56,"$plain":30,
            "$shares":1.23456789,"$price":78.1234,"$limit":">= 120.5","$date":"2020-03-16","$bool":false,
            "$link":"[Sheet](https://example.com/a)"}}}
        ]}""";

    @Test
    void ppReadsEveryKindBackInXmlAndBinary() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String sec = app.get("/api/v1/files/sample/holdings").get("holdings").get(0).get("securityUuid").asText();
            app.changes(KINDS.formatted(sec), 200);
            assertTrue(app.get("/api/v1/files/sample/audit").toString().contains("Plain = 30 %"), "the log names the unit");

            JsonNode report = app.get("/api/v1/files/sample/attributes");
            Map<String, String> ids = new HashMap<>();
            for (JsonNode t : report.get("types")) if ("SECURITY".equals(t.get("target").asText())) ids.put(t.get("name").asText(), t.get("id").asText());
            JsonNode values = null;
            for (JsonNode v : report.get("values")) if (sec.equals(v.path("uuid").asText())) values = v.get("values");
            assertNotNull(values);
            assertEquals(">= 120.5", values.get(ids.get("Limit")).asText());
            assertEquals("[Sheet](https://example.com/a)", values.get(ids.get("Link")).asText());
            assertEquals(78.1234, values.get(ids.get("Price")).asDouble());

            PortfolioClientAdapter adapter = new PortfolioClientAdapter();
            Client xml = adapter.load(tempDir.resolve("sample.xml"), null);
            Path binary = tempDir.resolve("copy.portfolio");
            adapter.saveNew(xml, binary, false);
            for (Client client : new Client[] {xml, adapter.load(binary, null)}) {
                Security s = client.getSecurities().stream().filter(x -> sec.equals(x.getUUID())).findFirst().orElseThrow();
                Map<String, Object> read = new HashMap<>();
                for (AttributeType t : client.getSettings().getAttributeTypes().filter(t -> t.getTarget() == Security.class).toList()) {
                    if (s.getAttributes().exists(t)) read.put(t.getName(), s.getAttributes().get(t));
                }
                assertEquals("a & <b> ü", read.get("Text"));
                assertEquals(Values.Amount.factorize(1234.56), read.get("Amount"));
                assertEquals(30.0, read.get("Plain"));
                assertEquals(Values.Share.factorize(1.23456789), read.get("Shares"));
                assertEquals(Values.Quote.factorize(78.1234), read.get("Price"));
                assertEquals(new LimitPrice(RelationalOperator.GREATER_OR_EQUAL, Values.Quote.factorize(120.5)), read.get("Limit"));
                assertEquals(LocalDate.of(2020, 3, 16), read.get("Date"));
                assertEquals(false, read.get("Bool"));
                assertEquals("https://example.com/a", ((Bookmark) read.get("Link")).getPattern());
            }

            app.changes("""
                {"changes":[{"op":"attributes.set","input":{"uuid":"%s","values":{"%s":0.0007,"%s":1234567890}}}]}"""
                .formatted(sec, ids.get("TER"), ids.get("Amount")), 200);
            String logged = app.get("/api/v1/files/sample/audit?limit=1").toString();
            assertTrue(logged.contains("TER = 0.07 %") && logged.contains("Amount = 1234.56") && logged.contains("Amount = 1234567890"), logged);

            for (String bad : new String[] {"120", "= 120", "> 0", "> -1", "> 1,5", "> 1e3"}) {
                app.changes("""
                    {"changes":[{"op":"attributes.set","input":{"uuid":"%s","values":{"%s":"%s"}}}]}""".formatted(sec, ids.get("Limit"), bad), 422);
            }
            JsonNode link = app.changes("""
                {"changes":[{"op":"attributes.set","input":{"uuid":"%s","values":{"%s":"no link"}}}]}""".formatted(sec, ids.get("Link")), 422);
            assertEquals("attribute-link-invalid", link.get("code").asText());
        }
    }

    @ParameterizedTest
    @CsvSource({">,0.5", ">=,1", ">,1", "<,1", "<=,1", "<,2"})
    void limitsAreJudgedLikePp(String operator, double factor) throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode held = app.get("/api/v1/files/sample/holdings").get("holdings").get(0);
            String sec = held.get("securityUuid").asText();
            Client client = new PortfolioClientAdapter().load(tempDir.resolve("sample.xml"), null);
            Security s = client.getSecurities().stream().filter(x -> sec.equals(x.getUUID())).findFirst().orElseThrow();
            var latest = s.getSecurityPrice(LocalDate.now());
            double price = latest.getValue() / Values.Quote.divider() * factor;
            app.changes("""
                {"changes":[{"op":"attributeType.create","ref":"$l","input":{"name":"Limit","target":"SECURITY","kind":"LIMIT_PRICE"}},
                  {"op":"attributes.set","input":{"uuid":"%s","values":{"$l":"%s %s"}}}]}"""
                .formatted(sec, operator, java.math.BigDecimal.valueOf(price).toPlainString()), 200);

            JsonNode limit = app.get("/api/v1/files/sample/attributes").get("limits").get(0);
            RelationalOperator op = java.util.Arrays.stream(RelationalOperator.values())
                .filter(o -> o.getOperatorString().equals(operator)).findFirst().orElseThrow();
            LimitPrice pp = new LimitPrice(op, Values.Quote.factorize(price));
            assertEquals(pp.isExceeded(latest), limit.get("reached").asBoolean());
            assertEquals(pp.calculateRelativeDistance(latest.getValue()), limit.get("distance").asDouble(), 1e-12);
            assertEquals(operator, limit.get("operator").asText());
        }
    }
}
