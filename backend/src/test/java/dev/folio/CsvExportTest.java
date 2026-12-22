package dev.folio;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.report.CsvExport;
import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import name.abuchen.portfolio.datatransfer.csv.exporter.CSVExporter;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** Verifies CSV exports byte-for-byte against direct PP core CSVExporter calls and HTTP download rules. */
class CsvExportTest {

    private static Client loadSample(PortfolioClientAdapter adapter) throws Exception {
        return adapter.load(TestApp.sampleFixture(), null);
    }

    @Test
    void coreExportsMatchPpCsvExporterByteForByte(@TempDir Path tempDir) throws Exception {
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client client = loadSample(adapter);
        CSVExporter direct = new CSVExporter();

        // 1. All transactions
        CsvExport.Result allTx = adapter.exportTransactionsCsv("sample", client, null, null, null, null, null, null);
        List<Transaction> expectedAll = new ArrayList<>();
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            expectedAll.add(pair.getTransaction());
        }
        Path directAll = tempDir.resolve("all-tx.csv");
        direct.exportTransactions(directAll.toFile(), expectedAll);
        assertArrayEquals(Files.readAllBytes(directAll), allTx.bytes());
        assertEquals("sample-transactions.csv", allTx.fileName());

        // 2. Filtered transactions (type + date range)
        LocalDate from = LocalDate.of(2022, 1, 1);
        LocalDate to = LocalDate.of(2023, 12, 31);
        CsvExport.Result filteredTx = adapter.exportTransactionsCsv(
            "sample", client, null, from, to, Set.of("DIVIDENDS"), null, null);
        List<Transaction> expectedFiltered = new ArrayList<>();
        for (Account acc : client.getAccounts()) {
            for (var tx : acc.getTransactions()) {
                LocalDate d = tx.getDateTime().toLocalDate();
                if (tx.getType() == name.abuchen.portfolio.model.AccountTransaction.Type.DIVIDENDS
                        && !d.isBefore(from) && !d.isAfter(to)) {
                    expectedFiltered.add(tx);
                }
            }
        }
        Path directFiltered = tempDir.resolve("filtered-tx.csv");
        direct.exportTransactions(directFiltered.toFile(), expectedFiltered);
        assertArrayEquals(Files.readAllBytes(directFiltered), filteredTx.bytes());

        // 3. Single cash account transactions
        Account account = client.getAccounts().get(0);
        CsvExport.Result accCsv = adapter.exportAccountCsv(client, account.getUUID(), null, null).orElseThrow();
        Path accDir = Files.createDirectory(tempDir.resolve("acc"));
        direct.exportAccountTransactions(accDir.toFile(), List.of(account));
        Path directAccFile = Files.list(accDir).findFirst().orElseThrow();
        assertArrayEquals(Files.readAllBytes(directAccFile), accCsv.bytes());

        // 4. Single depot transactions
        Portfolio depot = client.getPortfolios().get(0);
        CsvExport.Result depotCsv = adapter.exportAccountCsv(client, depot.getUUID(), null, null).orElseThrow();
        Path depotDir = Files.createDirectory(tempDir.resolve("depot"));
        direct.exportPortfolioTransactions(depotDir.toFile(), List.of(depot));
        Path directDepotFile = Files.list(depotDir).findFirst().orElseThrow();
        assertArrayEquals(Files.readAllBytes(directDepotFile), depotCsv.bytes());

        // 5. Security master data (with and without retired)
        Security firstSec = client.getSecurities().get(0);
        firstSec.setRetired(true);
        CsvExport.Result allSecCsv = adapter.exportSecuritiesCsv("sample", client, true);
        Path directAllSec = tempDir.resolve("all-sec.csv");
        direct.exportSecurityMasterData(client, directAllSec.toFile(), client.getSecurities());
        assertArrayEquals(Files.readAllBytes(directAllSec), allSecCsv.bytes());

        CsvExport.Result activeSecCsv = adapter.exportSecuritiesCsv("sample", client, false);
        Path directActiveSec = tempDir.resolve("active-sec.csv");
        direct.exportSecurityMasterData(client, directActiveSec.toFile(),
            client.getSecurities().stream().filter(s -> !s.isRetired()).toList());
        assertArrayEquals(Files.readAllBytes(directActiveSec), activeSecCsv.bytes());
        assertTrue(allSecCsv.bytes().length > activeSecCsv.bytes().length);

        // 6. Security prices
        Security priced = client.getSecurities().stream()
            .filter(s -> !s.getPrices().isEmpty())
            .findFirst()
            .orElseThrow();
        CsvExport.Result pricesCsv = adapter.exportPricesCsv(client, priced.getUUID()).orElseThrow();
        Path directPrices = tempDir.resolve("prices.csv");
        direct.exportSecurityPrices(directPrices.toFile(), priced);
        assertArrayEquals(Files.readAllBytes(directPrices), pricesCsv.bytes());
    }

    @Test
    void httpDownloadEndpointWorksInReadOnlyAndValidatesInputs(@TempDir Path dataDir) throws Exception {
        Files.copy(TestApp.sampleFixture(), dataDir.resolve("sample.xml"));
        PortfolioClientAdapter adapter = new PortfolioClientAdapter();
        Client sample = loadSample(adapter);
        Account account = sample.getAccounts().get(0);
        Security priced = sample.getSecurities().stream()
            .filter(s -> !s.getPrices().isEmpty())
            .findFirst()
            .orElseThrow();

        try (TestApp app = TestApp.start(dataDir, true)) {
            HttpResponse<String> txRes = getRaw(app, "/api/v1/files/sample/export/csv?kind=transactions");
            assertEquals(200, txRes.statusCode());
            assertTrue(txRes.headers().firstValue("Content-Type").orElse("").startsWith("text/csv"));
            assertTrue(txRes.headers().firstValue("Content-Disposition").orElse("").contains("attachment;"));
            assertEquals("no-store", txRes.headers().firstValue("Cache-Control").orElse(""));
            assertTrue(txRes.body().lines().count() > 2);

            HttpResponse<String> accRes = getRaw(app, "/api/v1/files/sample/export/csv?kind=account&uuid=" + account.getUUID());
            assertEquals(200, accRes.statusCode());
            assertTrue(accRes.body().lines().count() > 1);

            HttpResponse<String> secRes = getRaw(app, "/api/v1/files/sample/export/csv?kind=securities");
            assertEquals(200, secRes.statusCode());
            assertTrue(secRes.body().contains(priced.getName()));

            HttpResponse<String> pricesRes = getRaw(app, "/api/v1/files/sample/export/csv?kind=prices&uuid=" + priced.getUUID());
            assertEquals(200, pricesRes.statusCode());
            assertEquals(priced.getPrices().size() + 1, pricesRes.body().lines().count());

            // Validation & 404 cases
            assertEquals(400, getRaw(app, "/api/v1/files/sample/export/csv").statusCode());
            assertEquals(400, getRaw(app, "/api/v1/files/sample/export/csv?kind=unknown").statusCode());
            assertEquals(400, getRaw(app, "/api/v1/files/sample/export/csv?kind=account").statusCode());
            assertEquals(400, getRaw(app, "/api/v1/files/sample/export/csv?kind=prices").statusCode());
            assertEquals(404, getRaw(app, "/api/v1/files/sample/export/csv?kind=account&uuid=no-such-uuid").statusCode());
            assertEquals(404, getRaw(app, "/api/v1/files/sample/export/csv?kind=prices&uuid=no-such-uuid").statusCode());
            assertEquals(404, getRaw(app, "/api/v1/files/unknown/export/csv?kind=securities").statusCode());
        }
    }

    private static HttpResponse<String> getRaw(TestApp app, String path) throws Exception {
        return app.http.send(
            HttpRequest.newBuilder(URI.create(app.base + path)).GET().build(),
            HttpResponse.BodyHandlers.ofString());
    }
}
