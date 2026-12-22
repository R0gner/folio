package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.URLEncoder;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Base64;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/**
 * The generic CSV import reads amounts in the file's own number format, whatever the server's locale:
 * detected from the values, then the UI language for files whose amounts are all ambiguous, and an
 * explicit numberFormat overrides both.
 */
class CsvNumberFormatTest {

    @TempDir
    Path tempDir;

    private static final String HEADER = "Date;Type;Value;Transaction Currency;Note\n";

    private static final String GERMAN = HEADER
        + "2026-06-15;Deposit;1.234,56;EUR;a\n"
        + "2026-06-16;Deposit;1234,56;EUR;b\n"
        + "2026-06-17;Deposit;12,5;EUR;c\n"
        + "2026-06-18;Deposit;1.000;EUR;d\n";

    private static final String ENGLISH = HEADER
        + "2026-06-15;Deposit;1,234.56;EUR;a\n"
        + "2026-06-16;Deposit;1234.56;EUR;b\n"
        + "2026-06-17;Deposit;12.5;EUR;c\n"
        + "2026-06-18;Deposit;1,000;EUR;d\n";

    private static final String AMBIGUOUS = HEADER
        + "2026-06-15;Deposit;1.234;EUR;a\n"
        + "2026-06-16;Deposit;5.000;EUR;b\n";

    @Test
    void amountsFollowTheFormatOfTheirValuesNotTheUiLanguage() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            assertAmounts(preview(app, GERMAN, "language=en"), 1234.56, 1234.56, 12.5, 1000);
            assertAmounts(preview(app, GERMAN, ""), 1234.56, 1234.56, 12.5, 1000);
            assertAmounts(preview(app, ENGLISH, "language=de"), 1234.56, 1234.56, 12.5, 1000);
            assertAmounts(preview(app, ENGLISH, ""), 1234.56, 1234.56, 12.5, 1000);
        }
    }

    @Test
    void onlyAmbiguousAmountsFallBackToTheUiLanguage() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            assertAmounts(preview(app, AMBIGUOUS, "language=de"), 1234, 5000);
            assertAmounts(preview(app, AMBIGUOUS, "language=en"), 1.23, 5);

            // An ambiguous column follows the file's other amount columns before the UI language.
            String withTaxes = "Date;Type;Value;Taxes;Transaction Currency;Note\n"
                + "2026-06-15;Deposit;1.000;0,50;EUR;a\n";
            assertAmounts(preview(app, withTaxes, "language=en"), 1000);
        }
    }

    @Test
    void numberFormatOverridesDetectionOverRestAndMcp() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            assertAmounts(preview(app, AMBIGUOUS, "language=de&numberFormat=" + enc("1,234.56")), 1.23, 5);

            HttpResponse<String> bad = TestApp.postMultipart(app.http,
                app.base + "/api/v1/files/sample/import/csv?dryRun=true&preset=generic&numberFormat=fr",
                "file", "x.csv", "text/csv", AMBIGUOUS.getBytes(StandardCharsets.UTF_8));
            assertEquals(422, bad.statusCode(), bad.body());
            assertTrue(bad.body().contains("1.234,56"), bad.body());

            String csv = Base64.getEncoder().encodeToString(AMBIGUOUS.getBytes(StandardCharsets.UTF_8));
            JsonNode res = app.tool("folio_apply_changes", """
                {"fileId":"sample","dryRun":true,"changes":[{"op":"import.csv","input":{
                  "file":{"filename":"x.csv","bytes":"%s"},"preset":"generic","numberFormat":"1.234,56"}}]}"""
                .formatted(csv));
            assertAmounts(res.at("/results/0/result"), 1234, 5000);
        }
    }

    @Test
    void aValueThatIsNoNumberAsAWholeLeavesItsRowOut() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            JsonNode result = preview(app, """
                Date;Type;Value;Shares;ISIN;Security Name
                2025-03-04;BUY;1.234,56;10;DE0007164600;SAP SE
                2025-03-05;BUY;12a4,00;5;DE0007164600;SAP SE
                2025-03-06;BUY;1.2o4,56;5;DE0007164600;SAP SE
                2025-03-07;BUY;12,00;5x7;DE0007164600;SAP SE
                2025-03-08;BUY;1,2,3;5;DE0007164600;SAP SE
                2025-03-09;BUY;12-4,00;5;DE0007164600;SAP SE
                """, "language=de");
            assertAmounts(result, 1234.56);
            List<String> problems = new ArrayList<>();
            for (JsonNode p : result.at("/files/0/problems")) {
                problems.add(String.join(" ", p.get("code").asText(), p.get("line").asText(), p.get("field").asText(), p.get("value").asText()));
            }
            assertEquals(List.of("invalid-value 3 value 12a4,00", "invalid-value 4 value 1.2o4,56", "invalid-value 5 shares 5x7",
                "invalid-value 6 value 1,2,3", "invalid-value 7 value 12-4,00"), problems);
        }
    }

    @Test
    void everyWayToWriteAnAmountCounts() throws Exception {
        try (TestApp app = TestApp.start(tempDir)) {
            String[] valid = {"1.234,50", "1234,5", "1 234,50 €", "1\u00A0234,50", "1'234,50", "CHF 1\u2019234,50", "+1234,50 EUR", "123,45E+1",
                "-1.234,50", "1.234,50-", "EUR -1234,50", "\u22121234,50", "(1.234,50)", "(1.234,50 EUR)"};
            double[] expected = new double[valid.length];
            Arrays.fill(expected, 1234.5);
            assertAmounts(preview(app, rows(valid), "language=de"), expected);

            JsonNode wrong = preview(app, rows("0,99", "--7,00", "-7,00-", "7,00 S", "1.23,00", "1.2345,00", "1234.567,00", "7,0,0", "7 7,00", "EUR", "-"), "language=de");
            assertAmounts(wrong, 0.99);
            assertEquals(10, wrong.at("/files/0/problems").size(), wrong.toString());
        }
    }

    /** Deposits, or removals where the amount is negative: PP goes by the sign when there is no type. */
    private static String rows(String... amounts) {
        StringBuilder csv = new StringBuilder("Date;Value;Transaction Currency\n");
        for (int i = 0; i < amounts.length; i++) {
            csv.append("2025-01-").append(10 + i).append(';').append(amounts[i]).append(";EUR\n");
        }
        return csv.toString();
    }

    private static JsonNode preview(TestApp app, String csv, String query) throws Exception {
        HttpResponse<String> res = TestApp.postMultipart(app.http,
            app.base + "/api/v1/files/sample/import/csv?dryRun=true&preset=generic" + (query.isEmpty() ? "" : "&" + query),
            "file", "x.csv", "text/csv", csv.getBytes(StandardCharsets.UTF_8));
        assertEquals(200, res.statusCode(), res.body());
        return TestApp.JSON.readTree(res.body());
    }

    private static void assertAmounts(JsonNode result, double... expected) {
        JsonNode items = result.get("items");
        assertEquals(expected.length, items.size(), result.toString());
        for (int i = 0; i < expected.length; i++) {
            assertEquals(expected[i], items.get(i).get("amount").asDouble(), 0.001, result.toString());
        }
    }

    private static String enc(String s) {
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }
}
