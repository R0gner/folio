package dev.folio.core.report;

import dev.folio.core.ClientViews;
import java.io.File;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import name.abuchen.portfolio.datatransfer.csv.exporter.CSVExporter;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.util.TextUtil;

/**
 * CSV exports powered directly by Portfolio Performance Core's {@link CSVExporter}.
 * Every export writes into an ephemeral temp directory and reads back the UTF-8 CSV bytes; live
 * {@link Client} lists are copied before passing them to {@code CSVExporter} (which sorts in place)
 * so read-locked exports never mutate model state.
 */
public final class CsvExport {

    public record Result(String fileName, byte[] bytes) {}

    @FunctionalInterface
    private interface ExporterCall {
        void run(CSVExporter exporter, File target) throws IOException;
    }

    private CsvExport() {}

    /** Exports all transactions matching the same scope and filters as {@link TransactionReports}. */
    public static Result transactions(String fileId, Client rawClient, String filter,
                                      LocalDate from, LocalDate to,
                                      Set<String> types, String securityUuid, String search) {
        String normalizedFilter = ClientViews.normalizeFilter(filter);
        List<TransactionPair<?>> pairs = TransactionReports.matchingPairs(
            rawClient, normalizedFilter, from, to, types, securityUuid, null, search);
        List<Transaction> txs = new ArrayList<>(pairs.size());
        for (TransactionPair<?> pair : pairs) {
            txs.add(pair.getTransaction());
        }
        String fileName = sanitizeBaseName(fileId) + "-transactions.csv";
        return runExport(fileName, (exporter, file) -> exporter.exportTransactions(file, txs));
    }

    /** Exports the transactions of a single cash account or depot (optionally restricted to {@code from}..{@code to}). */
    public static Optional<Result> account(Client client, String ownerUuid, LocalDate from, LocalDate to) {
        for (Account account : client.getAccounts()) {
            if (account.getUUID().equals(ownerUuid)) {
                List<Transaction> txs = filterByDate(account.getTransactions(), from, to);
                String fileName = sanitizeBaseName(account.getName()) + ".csv";
                return Optional.of(runExport(fileName, (exporter, file) -> exporter.exportTransactions(file, txs)));
            }
        }
        for (Portfolio portfolio : client.getPortfolios()) {
            if (portfolio.getUUID().equals(ownerUuid)) {
                List<Transaction> txs = filterByDate(portfolio.getTransactions(), from, to);
                String fileName = sanitizeBaseName(portfolio.getName()) + ".csv";
                return Optional.of(runExport(fileName, (exporter, file) -> exporter.exportTransactions(file, txs)));
            }
        }
        return Optional.empty();
    }

    /** Exports security master data via PP's {@link CSVExporter#exportSecurityMasterData}. */
    public static Result securities(String fileId, Client client, boolean includeRetired) {
        List<Security> list = client.getSecurities().stream()
            .filter(s -> includeRetired || !s.isRetired())
            .toList();
        String fileName = sanitizeBaseName(fileId) + "-securities.csv";
        return runExport(fileName, (exporter, file) -> exporter.exportSecurityMasterData(client, file, list));
    }

    /** Exports historical quotes of a single security via PP's {@link CSVExporter#exportSecurityPrices}. */
    public static Optional<Result> prices(Client client, String securityUuid) {
        for (Security security : client.getSecurities()) {
            if (security.getUUID().equals(securityUuid)) {
                String fileName = sanitizeBaseName(security.getName()) + "-prices.csv";
                return Optional.of(runExport(fileName, (exporter, file) -> exporter.exportSecurityPrices(file, security)));
            }
        }
        return Optional.empty();
    }

    private static List<Transaction> filterByDate(List<? extends Transaction> source, LocalDate from, LocalDate to) {
        List<Transaction> result = new ArrayList<>(source.size());
        for (Transaction tx : source) {
            LocalDate date = tx.getDateTime().toLocalDate();
            if (from != null && date.isBefore(from)) continue;
            if (to != null && date.isAfter(to)) continue;
            result.add(tx);
        }
        return result;
    }

    private static Result runExport(String fileName, ExporterCall call) {
        Path tempDir = null;
        Path target = null;
        try {
            tempDir = Files.createTempDirectory("folio-csv-");
            target = tempDir.resolve("export.csv");
            call.run(new CSVExporter(), target.toFile());
            byte[] bytes = Files.readAllBytes(target);
            return new Result(fileName, bytes);
        } catch (IOException e) {
            throw new UncheckedIOException("Failed to generate CSV export", e);
        } finally {
            if (target != null) {
                try {
                    Files.deleteIfExists(target);
                } catch (IOException ignored) {
                    // best effort cleanup
                }
            }
            if (tempDir != null) {
                try {
                    Files.deleteIfExists(tempDir);
                } catch (IOException ignored) {
                    // best effort cleanup
                }
            }
        }
    }

    private static String sanitizeBaseName(String raw) {
        if (raw == null || raw.isBlank()) return "export";
        String cleaned = TextUtil.sanitizeFilename(raw.trim());
        cleaned = cleaned.replaceAll("[\\r\\n\"\\\\/]+", "_").trim();
        return cleaned.isEmpty() ? "export" : cleaned;
    }
}
