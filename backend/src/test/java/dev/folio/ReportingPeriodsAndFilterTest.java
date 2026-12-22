package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.nio.file.Path;
import java.util.List;
import java.time.LocalDate;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Custom reporting periods shared with PP desktop, and the category part of the global filter. */
class ReportingPeriodsAndFilterTest {

    @TempDir
    Path tempDir;

    @Test
    void periodsStartWithPpDefaultsAndRoundTripThroughTheFile() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode list = app.get("/api/v1/files/sample/reporting-periods");
            assertFalse(list.get("stored").asBoolean());
            assertEquals(3, list.get("periods").size());
            JsonNode first = list.get("periods").get(0);
            assertEquals("L1Y0", first.get("code").asText());
            assertEquals("LAST_YEARS_MONTHS", first.get("type").asText());
            assertEquals(1, first.get("params").get("years").asInt());
            assertEquals(LocalDate.now().minusYears(1).toString(), first.get("from").asText());
            assertEquals(LocalDate.now().toString(), first.get("to").asText());

            app.changes("""
                {"changes":[{"op":"reportingPeriod.add","input":{"code":"F2024-01-01_2024-06-30"}},
                            {"op":"reportingPeriod.add","input":{"code":"X"}}]}""", 200);
            list = app.get("/api/v1/files/sample/reporting-periods");
            assertTrue(list.get("stored").asBoolean());
            assertEquals(5, list.get("periods").size(), "PP defaults are stored together with the first change");
            JsonNode range = list.get("periods").get(3);
            assertEquals("FROM_TO", range.get("type").asText());
            assertEquals("2024-01-01", range.get("params").get("from").asText());
            assertEquals("2024-06-30", range.get("to").asText());
            assertEquals("YEAR_TO_DATE", list.get("periods").get(4).get("type").asText());
            assertEquals(LocalDate.now().withDayOfYear(1).minusDays(1).toString(),
                list.get("periods").get(4).get("from").asText(), "PP's interval start is the day before");

            JsonNode noop = app.changes("""
                {"changes":[{"op":"reportingPeriod.add","input":{"code":"X"}}]}""", 200);
            assertFalse(noop.get("results").get(0).get("changed").asBoolean(), noop.toString());
            app.changes("""
                {"changes":[{"op":"reportingPeriod.add","input":{"code":"nonsense"}}]}""", 422);
            app.changes("""
                {"changes":[{"op":"reportingPeriod.add","input":{"code":"G"}}]}""", 422);

            app.changes("""
                {"changes":[{"op":"reportingPeriod.remove","input":{"code":"L2Y0"}}]}""", 200);
            app.changes("""
                {"changes":[{"op":"reportingPeriod.remove","input":{"code":"L2Y0"}}]}""", 404);
            app.changes("""
                {"changes":[{"op":"reportingPeriods.set","input":{"codes":["D30","Y2023","D30"]}}]}""", 200);
            JsonNode mcp = app.tool("folio_list_reporting_periods", "{\"fileId\":\"sample\"}");
            assertEquals(2, mcp.get("periods").size());
            assertEquals(30, mcp.get("periods").get(0).get("params").get("days").asInt());
            assertEquals("2022-12-31", mcp.get("periods").get(1).get("from").asText());
        }
    }

    @Test
    void codesThatDescribeNoUsablePeriodAreRejected() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            for (String code : new String[] { "L0Y0", "L-1Y0", "L1Y13", "D0", "D-1", "T0",
                    "F2024-12-31_2024-01-01", "Y99999", "Y1900", "L101Y0", "L1000Y0", "D36501", "T99999" }) {
                JsonNode err = app.changes("""
                    {"changes":[{"op":"reportingPeriod.add","input":{"code":"%s"}}]}""".formatted(code), 422);
                assertEquals("period-invalid", err.path("code").asText(), code + ": " + err);
                app.changes("""
                    {"changes":[{"op":"reportingPeriods.set","input":{"codes":["L1Y0","%s"]}}]}""".formatted(code), 422);
            }
            assertFalse(app.get("/api/v1/files/sample/reporting-periods").get("stored").asBoolean(), "nothing stored");
            app.changes("""
                {"changes":[{"op":"reportingPeriods.set","input":{"codes":["L0Y6","D1","F2024-01-01_2024-01-01","Y2030","L100Y0","D36500"]}}]}""",
                200);
        }
    }

    @Test
    void categoryFilterNarrowsToAssignedSecuritiesAndCombinesWithDepot() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode all = app.get("/api/v1/files/sample/holdings").get("holdings");
            assertTrue(all.size() >= 2);
            String a = all.get(0).get("securityUuid").asText();
            String depot = app.get("/api/v1/files/sample/accounts").get("portfolios").get(0).get("uuid").asText();

            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"taxonomy.create","ref":"$tax","input":{"name":"Style"}},
                  {"op":"category.create","ref":"$spec","input":{"taxonomyId":"$tax","name":"Speculative"}},
                  {"op":"category.create","ref":"$long","input":{"taxonomyId":"$tax","name":"Long term"}},
                  {"op":"taxonomy.assign","input":{"taxonomyId":"$tax","assignments":[
                    {"uuid":"%s","categories":[{"categoryId":"$spec"}]}]}}
                ]}""".formatted(a), 200);
            String tax = res.get("results").get(0).get("uuid").asText();
            String spec = tax + ":" + res.get("results").get(1).get("uuid").asText();
            String longTerm = tax + ":" + res.get("results").get(2).get("uuid").asText();

            JsonNode filtered = app.get("/api/v1/files/sample/holdings?filter=" + spec).get("holdings");
            assertEquals(1, filtered.size(), filtered.toString());
            assertEquals(a, filtered.get(0).get("securityUuid").asText());
            assertEquals(0, app.get("/api/v1/files/sample/holdings?filter=" + longTerm).get("holdings").size());

            JsonNode both = app.get("/api/v1/files/sample/holdings?filter=" + depot + "," + spec).get("holdings");
            assertTrue(both.size() <= 1, both.toString());
            app.get("/api/v1/files/sample/performance?filter=" + spec);
            app.get("/api/v1/files/sample/overview?filter=" + depot + "," + spec);

            assertEquals(both, app.get("/api/v1/files/sample/holdings?filter=" + depot + "," + depot + "," + spec).get("holdings"),
                "naming a depot twice changes nothing");
            app.json("GET", "/api/v1/files/sample/holdings?filter=" + tax, null, 400);
            app.json("GET", "/api/v1/files/sample/holdings?filter=" + tax + ":nope", null, 400);
            // PP template category ids (EQUITY, R10, ...) repeat across taxonomies, hence the taxonomy part
            assertTrue(app.get("/api/v1/files/sample/holdings?filter=assetclasses:EQUITY").get("holdings").size() > 0);
        }
    }

    @Test
    void anUnknownDepotOrAccountInTheFilterHasAnErrorCode() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            for (String report : List.of("overview", "performance", "holdings", "dividends", "taxonomies", "transactions", "trades")) {
                JsonNode problem = app.json("GET", "/api/v1/files/sample/" + report + "?filter=gone", null, 400);
                assertEquals("filter-not-found", problem.path("code").asText(), report);
                assertEquals("gone", problem.path("params").path("uuid").asText(), report);
            }
        }
    }

    @Test
    void anUnknownCategoryInTheFilterHasAnErrorCode() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            for (String report : List.of("overview", "performance", "holdings", "dividends", "taxonomies", "transactions", "trades")) {
                for (String category : List.of("assetclasses:gone", "gone:EQUITY")) {
                    JsonNode problem = app.json("GET", "/api/v1/files/sample/" + report + "?filter=" + category, null, 400);
                    assertEquals("filter-category-not-found", problem.path("code").asText(), report);
                    assertEquals(category, problem.path("params").path("id").asText(), report);
                }
            }
        }
    }

    @Test
    void categoriesCombineWithOrWithinAndAndAcrossTaxonomies() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode all = app.get("/api/v1/files/sample/holdings").get("holdings");
            String a = all.get(0).get("securityUuid").asText();
            String b = all.get(1).get("securityUuid").asText();
            double sharesA = all.get(0).get("shares").asDouble();

            JsonNode res = app.changes("""
                {"changes":[
                  {"op":"taxonomy.create","ref":"$style","input":{"name":"Style"}},
                  {"op":"category.create","ref":"$spec","input":{"taxonomyId":"$style","name":"Speculative"}},
                  {"op":"category.create","ref":"$long","input":{"taxonomyId":"$style","name":"Long term"}},
                  {"op":"taxonomy.create","ref":"$reg","input":{"name":"Region"}},
                  {"op":"category.create","ref":"$eu","input":{"taxonomyId":"$reg","name":"Europe"}},
                  {"op":"taxonomy.assign","input":{"taxonomyId":"$style","assignments":[
                    {"uuid":"%s","categories":[{"categoryId":"$spec"}]},
                    {"uuid":"%s","categories":[{"categoryId":"$long"}]}]}},
                  {"op":"taxonomy.assign","input":{"taxonomyId":"$reg","assignments":[
                    {"uuid":"%s","categories":[{"categoryId":"$eu","weight":5000}]},
                    {"uuid":"%s","categories":[{"categoryId":"$eu"}]}]}}
                ]}""".formatted(a, b, a, b), 200);
            String style = res.get("results").get(0).get("uuid").asText();
            String spec = style + ":" + res.get("results").get(1).get("uuid").asText();
            String longTerm = style + ":" + res.get("results").get(2).get("uuid").asText();
            String reg = res.get("results").get(3).get("uuid").asText();
            String eu = reg + ":" + res.get("results").get(4).get("uuid").asText();

            assertEquals(2, holdings(app, spec + "," + longTerm).size(), "OR within one taxonomy");
            JsonNode specEu = holdings(app, spec + "," + eu);
            assertEquals(1, specEu.size(), "AND across taxonomies");
            assertEquals(a, specEu.get(0).get("securityUuid").asText());
            assertEquals(sharesA / 2, specEu.get(0).get("shares").asDouble(), 1e-6, "weights multiply");
            assertEquals(1, holdings(app, longTerm + "," + eu).size());
        }
    }

    private static JsonNode holdings(TestApp app, String filter) throws Exception {
        return app.get("/api/v1/files/sample/holdings?filter=" + filter).get("holdings");
    }
}
