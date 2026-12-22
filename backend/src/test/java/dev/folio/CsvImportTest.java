package dev.folio;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.PortfolioImportAdapter;
import dev.folio.core.model.CsvModels.CsvColumn;
import dev.folio.core.model.CsvModels.CsvLayout;
import dev.folio.core.model.CsvModels.CsvMapping;
import dev.folio.core.model.CsvModels.CsvMappingColumn;
import dev.folio.core.model.CsvModels.CsvMappingType;
import dev.folio.core.model.CsvModels.CsvTemplate;
import dev.folio.core.model.CsvModels.CsvTypeValue;
import dev.folio.core.model.ImportModels.ImportCoreResult;
import dev.folio.core.model.ImportModels.ImportOptions;
import dev.folio.core.model.ImportModels.ImportedItemPreview;
import dev.folio.core.model.ImportModels.UploadedFile;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.List;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import org.junit.jupiter.api.Test;

/** What Folio makes of CSV files it was not written for. */
class CsvImportTest {

    private static ImportCoreResult read(String csv, CsvMapping mapping, CsvTemplate... templates) throws Exception {
        return read(csv.getBytes(StandardCharsets.UTF_8), "auto", mapping, templates);
    }

    private static ImportCoreResult read(byte[] csv, String preset, CsvMapping mapping, CsvTemplate... templates) throws Exception {
        Client client = new Client();
        Account account = new Account("Cash");
        account.setCurrencyCode("EUR");
        client.addAccount(account);
        Portfolio depot = new Portfolio("Depot");
        depot.setReferenceAccount(account);
        client.addPortfolio(depot);
        return new PortfolioImportAdapter(() -> List.of(templates)).importCsv(client, new UploadedFile("bank.csv", csv), preset, null, "en",
            mapping, new ImportOptions(null, null, null, null, true, List.of(), null, null, null));
    }

    private static CsvLayout layout(ImportCoreResult result) {
        return result.files().getFirst().csv();
    }

    private static String fields(ImportCoreResult result) {
        return String.join(",", layout(result).columns().stream().map(c -> (c.guessed() ? "?" : "") + (c.field() == null ? "-" : c.field())).toList());
    }

    private static String items(ImportCoreResult result) {
        return String.join(" | ", result.items().stream()
            .map((ImportedItemPreview i) -> i.type() + " " + i.date() + " " + i.amount() + (i.shares() == 0 ? "" : " " + i.shares())).toList());
    }

    private static CsvMapping columns(CsvMappingColumn... columns) {
        return new CsvMapping(null, null, null, null, List.of(columns), null);
    }

    @Test
    void ppsNamesCountInEveryLanguage() throws Exception {
        ImportCoreResult german = read("""
            Datum;Typ;Wert;Buchungswährung;Stück;ISIN;Wertpapiername
            15.01.2025;Kauf;1.234,50;EUR;10;DE0007164600;SAP
            16.01.2025;Entnahme;5,00;EUR;;;
            """, null);
        assertEquals("date,type,value,currency,shares,isin,name", fields(german));
        assertEquals("BUY 2025-01-15 1234.5 10.0 | REMOVAL 2025-01-16 5.0", items(german));
        assertTrue(layout(german).complete(), german.toString());

        ImportCoreResult french = read("Date;Type;Valeur\n2025-01-15;Dépôt;5\n", null);
        assertEquals("DEPOSIT 2025-01-15 5.0", items(french), layout(french).toString());
    }

    @Test
    void aBankExportWithPreambleIsReadAndItsGuessesAreShown() throws Exception {
        String csv = """
            Umsatzanzeige;Konto 123
            Zeitraum;01.01.2025 - 31.01.2025

            Buchungstag;Buchungstext;Umsatzart;Betrag (EUR);Saldo
            15.01.2025;Rücküberweisung;Einzahlung;1.000,00;1.000,00
            16.01.2025;Miete;Auszahlung;-20,00;980,00
            17.01.2025;Rätsel;Storno;-1,00;979,00
            """;
        ImportCoreResult result = read(csv.getBytes(Charset.forName("windows-1252")), "auto", null);
        CsvLayout layout = layout(result);
        assertEquals("?date,?note,?type,?value,-", fields(result));
        assertEquals(";", layout.delimiter());
        assertEquals("DEPOSIT 2025-01-15 1000.0 | REMOVAL 2025-01-16 20.0", items(result));
        assertEquals("Rücküberweisung", layout.columns().get(1).samples().getFirst());
        assertFalse(layout.complete());
        assertEquals(List.of(new CsvTypeValue("Einzahlung", 1, "DEPOSIT", true), new CsvTypeValue("Auszahlung", 1, "REMOVAL", true),
            new CsvTypeValue("Storno", 1, null, true)), layout.types());
        assertEquals(3, layout.skipLines(), "the empty line counts");
        assertEquals(7, result.files().getFirst().problems().getFirst().line(), result.files().toString());

        // Confirmed as it is, with the unknown type left out on purpose: nothing to ask any more.
        CsvMapping mapping = new CsvMapping(layout.kind(), layout.delimiter(), layout.skipLines(), true,
            layout.columns().stream().map(c -> new CsvMappingColumn(c.index(), c.name(), c.field(), c.format())).toList(),
            layout.types().stream().map(t -> new CsvMappingType(t.value(), t.type())).toList());
        ImportCoreResult confirmed = read(csv.getBytes(StandardCharsets.UTF_8), "auto", mapping);
        assertTrue(layout(confirmed).complete(), confirmed.toString());
        assertEquals(items(result), items(confirmed));

        // The next file of the bank has another preamble, other rows and one more column.
        ImportCoreResult next = read("""
            Umsatzanzeige;Konto 123
            Buchungstag;Neu;Buchungstext;Umsatzart;Betrag (EUR);Saldo
            15.02.2025;x;Gehalt;Einzahlung;7,00;1.000,00
            """, null, new CsvTemplate("My bank", mapping));
        assertEquals("My bank", layout(next).template());
        assertEquals("DEPOSIT 2025-02-15 7.0", items(next));
        assertTrue(layout(next).complete(), next.toString());

        // Another header is not that bank's.
        assertNull(layout(read("Date;Type;Value\n2025-01-15;Deposit;5\n", null, new CsvTemplate("My bank", mapping))).template());
    }

    @Test
    void aQuoteInTheWrongPlaceCostsNoOtherRow() throws Exception {
        String head = "Date;Type;Value;Note\n2025-01-15;Deposit;1;a\n";
        String tail = "\n2025-01-17;Deposit;3;\"c;d\"\n2025-01-18;Deposit;4;\"e\"\n";
        for (String[] note : new String[][] {{"\"b\"x", "bx"}, {"\"b", "\"b"}, {"\"The \"best\" one\"", "The best\" one\""}, {"5\" pipe", "5\" pipe"}}) {
            ImportCoreResult result = read(head + "2025-01-16;Deposit;2;" + note[0] + tail, null);
            assertEquals("DEPOSIT 2025-01-15 1.0 | DEPOSIT 2025-01-16 2.0 | DEPOSIT 2025-01-17 3.0 | DEPOSIT 2025-01-18 4.0", items(result), note[0]);
            assertEquals(note[1], read(head + "2025-01-16;Deposit;2;" + note[0], null).files().getFirst().csv().columns().get(3).samples().get(1));
            assertEquals(List.of(), result.files().getFirst().problems(), note[0]);
        }
    }

    @Test
    void aRowWhoseQuotesCannotBeSortedOutIsNamed() throws Exception {
        ImportCoreResult result = read("""
            Date;Type;Value;Note

            2025-01-15;Deposit;1;a
            2025-01-16;Deposit;2;"b;c
            2025-01-17;Deposit;x;d
            """, null);
        assertEquals("DEPOSIT 2025-01-15 1.0", items(result));
        assertEquals(List.of("broken-quotes 4", "invalid-value 5"),
            result.files().getFirst().problems().stream().map(p -> p.code() + " " + p.line()).toList());
        assertTrue(result.files().getFirst().errors().get(1).contains("5"), result.files().toString());
    }

    @Test
    void linesAreThoseOfTheFile() throws Exception {
        for (String end : new String[] {"\n", "\r\n", "\r"}) {
            String csv = "Musterbank Export;Zeitraum 2025||Date;Type;Value;Note|2025-01-15;Deposit;1;\"two|lines\"||2025-01-16;Deposit;x;".replace("|", end);
            ImportCoreResult result = read(csv, null);
            assertEquals(2, layout(result).skipLines());
            assertEquals("DEPOSIT 2025-01-15 1.0", items(result));
            assertEquals(List.of(7), result.files().getFirst().problems().stream().map(p -> p.line()).toList());
            // Line 3 chosen by hand is the header, and so is the empty one before it.
            for (int skip : new int[] {1, 2}) {
                assertEquals(items(result), items(read(csv, new CsvMapping(null, null, skip, true, null, null))));
            }
        }
    }

    @Test
    void anUnknownCurrencyIsNotTakenForTheBaseCurrency() throws Exception {
        ImportCoreResult result = read("""
            Date;Type;Value;Transaction Currency
            2025-01-15;Deposit;1;EUR

            2025-01-16;Deposit;2;EURO
            2025-01-17;Deposit;3;
            2025-01-18;Deposit;x;EUR
            2025-01-19;Deposit;5;usd
            """, null);
        assertEquals("DEPOSIT 2025-01-15 1.0 | DEPOSIT 2025-01-17 3.0", items(result));
        assertEquals(List.of("4 currency EURO", "6 value x", "7 currency usd"), result.files().getFirst().problems().stream()
            .map(p -> p.line() + " " + p.field() + " " + p.value()).toList());
    }

    @Test
    void daysThatCanBeMonthsAreAskedFor() throws Exception {
        String csv = "Date;Type;Value\n01/02/2025;Deposit;5\n03/04/2025;Deposit;6\n";
        CsvColumn date = layout(read(csv, null)).columns().getFirst();
        assertEquals(List.of("dd/MM/yyyy", "MM/dd/yyyy"), date.formats());
        assertFalse(layout(read(csv, null)).complete());

        ImportCoreResult american = read(csv, columns(new CsvMappingColumn(0, "Date", "date", "MM/dd/yyyy"),
            new CsvMappingColumn(1, "Type", "type", null), new CsvMappingColumn(2, "Value", "value", null)));
        assertEquals("DEPOSIT 2025-01-02 5.0 | DEPOSIT 2025-03-04 6.0", items(american));
        assertTrue(layout(american).complete());

        // One value settles it, a two-digit year is no year of the Roman empire, and a time behind the date is fine.
        assertEquals("MM/dd/yyyy", layout(read(csv + "03/24/2025;Deposit;6\n", null)).columns().getFirst().format());
        assertEquals("DEPOSIT 2025-01-31 5.0", items(read("Date;Type;Value\n31.01.25;Deposit;5\n", null)));
        assertEquals("DEPOSIT 2025-01-31 5.0", items(read("Date;Type;Value\n31.01.2025 13:45;Deposit;5\n", null)));
    }

    @Test
    void withoutAHeaderTheValuesSpeakAndTheAmountIsAskedFor() throws Exception {
        ImportCoreResult result = read("15.01.2025;Kauf;DE0007164600;10;250,00\n16.01.2025;Verkauf;DE0007164600;5;150,00\n", null);
        assertFalse(layout(result).header());
        assertEquals("?date,?type,?isin,-,-", fields(result));
        assertEquals(List.of("value"), layout(result).missing());
        assertEquals(0, result.items().size(), "no error per row for a missing column");
        assertEquals(List.of(), result.files().getFirst().problems());

        ImportCoreResult mapped = read("15.01.2025;Kauf;DE0007164600;10;250,00\n", new CsvMapping(null, ";", 0, false, List.of(
            new CsvMappingColumn(0, null, "date", null), new CsvMappingColumn(1, null, "type", null), new CsvMappingColumn(2, null, "isin", null),
            new CsvMappingColumn(3, null, "shares", null), new CsvMappingColumn(4, null, "value", null)), null));
        assertEquals("BUY 2025-01-15 250.0 10.0", items(mapped));
    }

    @Test
    void deliveriesMakeItAFileOfADepot() throws Exception {
        ImportCoreResult result = read("Datum;Typ;Wert;Stück;ISIN\n15.01.2025;Einlieferung;100;10;DE0007164600\n", null);
        assertEquals("portfolio-transaction", layout(result).kind());
        assertEquals("DELIVERY_INBOUND 2025-01-15 100.0 10.0", items(result));
        assertTrue(layout(result).complete(), result.toString());
    }

    @Test
    void securitiesWithoutATypeAreNotSilentlyDividends() throws Exception {
        assertFalse(layout(read("Date;Value;ISIN\n2025-01-15;5;DE0007164600\n", null)).complete());
        assertTrue(layout(read("Date;Value\n2025-01-15;5\n2025-01-16;-5\n", null)).complete());
    }

    @Test
    void ppsConfigurationsFitByThemselvesWithTheirOwnColumns() throws Exception {
        String scalable = """
            date;time;status;reference;description;assetType;type;isin;shares;price;amount;fee;tax;currency
            2025-01-15;10:00:00;Executed;"r1";"World ETF";Security;Savings plan;IE00B4L5Y983;1,5;80,00;-120,00;0,00;0,00;EUR
            2025-01-16;10:00:00;Executed;"r2";"World ETF";Cash;Distribution;IE00B4L5Y983;;;3,20;0,00;0,00;EUR
            """;
        for (String preset : new String[] {"auto", "scalable"}) {
            ImportCoreResult result = read(scalable.getBytes(StandardCharsets.UTF_8), preset, null);
            assertEquals("Scalable Capital", layout(result).template());
            assertEquals("BUY 2025-01-15 120.0 1.5 | DIVIDENDS 2025-01-16 3.2", items(result), result.toString());
            assertTrue(layout(result).complete(), layout(result).toString());
        }
    }

    @Test
    void aValueThatIsNoNumberAsAWholeLeavesItsRowOut() throws Exception {
        ImportCoreResult result = read("""
            Date;Type;Value;Shares;ISIN;Security Name
            2025-03-04;BUY;1.234,56;10;DE0007164600;SAP SE
            2025-03-05;BUY;12a4,00;5;DE0007164600;SAP SE
            2025-03-06;BUY;1.2o4,56;5;DE0007164600;SAP SE
            2025-03-07;BUY;12,00;5x7;DE0007164600;SAP SE
            2025-03-08;DEPOSIT;1,2,3;;;
            2025-03-09;DEPOSIT;12-4,00;;;
            """, null);
        assertEquals("BUY 2025-03-04 1234.56 10.0", items(result));
        assertEquals(List.of("invalid-value 3 value 12a4,00", "invalid-value 4 value 1.2o4,56", "invalid-value 5 shares 5x7",
            "invalid-value 6 value 1,2,3", "invalid-value 7 value 12-4,00"), result.files().getFirst().problems().stream()
            .map(p -> p.code() + " " + p.line() + " " + p.field() + " " + p.value()).toList());
    }

    @Test
    void everyWayToWriteAnAmountCounts() throws Exception {
        for (String[] row : new String[][] {
            {"1.234,50", "1234.5"}, {"1234,5", "1234.5"}, {"1 234,50 €", "1234.5"}, {"1\u00A0234,50", "1234.5"}, {"1'234,50", "1234.5"},
            {"CHF 1\u2019234,50", "1234.5"}, {"US$ 1.234.567,00", "1234567.0"}, {"+7,00 EUR", "7.0"}, {",5", "0.5"}, {"7,", "7.0"}, {"12,5E+1", "125.0"}}) {
            assertEquals("DEPOSIT 2025-01-15 " + row[1], items(read("Date;Value\n2025-01-15;" + row[0] + "\n2025-01-16;x,99\n2025-01-17;0,99\n", null)).split(" \\| ")[0], row[0]);
        }
        for (String negative : new String[] {"-7,00", "7,00-", "- 7,00", "EUR -7,00", "-7,00 EUR", "7,00- EUR", "\u22127,00", "(7,00)", "(7,00 EUR)"}) {
            assertEquals("REMOVAL 2025-01-15 7.0", items(read("Date;Value\n2025-01-15;" + negative + "\n", null)), negative);
        }
        for (String wrong : new String[] {"--7,00", "-7,00-", "7,00 S", "1.23,00", "1.2345,00", "1234.567,00", "7,0,0", "7 7,00", "EUR", "-", "7;"}) {
            String cell = "\"" + wrong + "\"";
            assertEquals("DEPOSIT 2025-01-17 0.99", items(read("Date;Value\n2025-01-15;" + cell + "\n2025-01-17;0,99\n", null)), wrong);
        }
    }

    @Test
    void wrongMappingsAreRefused() {
        String csv = "Date;Value\n2025-01-15;5\n";
        for (CsvMapping wrong : List.of(
            columns(new CsvMappingColumn(0, "Date", "nope", null)),
            columns(new CsvMappingColumn(0, "Date", "date", "nope")),
            new CsvMapping("nope", null, null, null, null, null),
            new CsvMapping(null, "x", null, null, null, null))) {
            assertThrows(CoreValidationException.class, () -> read(csv, wrong), wrong.toString());
        }
        assertThrows(CoreValidationException.class, () -> read(csv.getBytes(StandardCharsets.UTF_8), "nope", null));
    }
}
