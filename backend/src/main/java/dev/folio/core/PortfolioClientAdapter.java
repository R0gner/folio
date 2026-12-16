package dev.folio.core;

import dev.folio.core.model.CoreModels.*;
import dev.folio.core.report.AccountReports;
import dev.folio.core.report.DividendReports;
import dev.folio.core.report.HoldingsReports;
import dev.folio.core.report.InstrumentReports;
import dev.folio.core.report.OverviewReports;
import dev.folio.core.report.PerformanceReports;
import dev.folio.core.report.TaxonomyReports;
import dev.folio.core.report.TradeReports;
import dev.folio.core.report.TransactionReports;
import java.io.IOException;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.SaveFlag;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeedData;
import org.eclipse.core.runtime.NullProgressMonitor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Thin, isolated adapter over unmodified Portfolio Performance Core (name.abuchen.portfolio).
 * Owns file I/O and quote feeds; every read report is computed by a topic class in
 * {@code dev.folio.core.report}, which delegates all valuations, FX conversions, FIFO cost basis,
 * TTWROR, IRR and taxonomy aggregations to Portfolio Performance.
 */
public class PortfolioClientAdapter {

    private static final Logger log = LoggerFactory.getLogger(PortfolioClientAdapter.class);


    public Client load(Path path, char[] password) throws IOException {
        return ClientFactory.load(path.toFile(), password, new NullProgressMonitor());
    }

    /**
     * Parses an unencrypted compressed binary portfolio directly from verified in-memory bytes (used for
     * {@code MutationExecutor} dry-run previews without creating a temporary file on disk). Returns
     * {@code null} for XML, encrypted, or other formats so the caller can fall back to {@link #load}.
     */
    public Client tryLoadCompressedBinary(byte[] bytes) throws IOException {
        return PpBinaryZipWriter.tryLoadCompressedBinary(bytes);
    }

    public boolean isEncrypted(Path path) {
        return ClientFactory.isEncrypted(path.toFile());
    }

    /**
     * Saves {@code client} to {@code targetFile}. Returns the lowercase hex SHA-256 of the written file when
     * computed on the fly while streaming ({@link PpBinaryZipWriter}), or {@code null} when delegated to
     * {@code ClientFactory}.
     */
    public String save(Client client, Path targetFile, char[] password) throws IOException {
        if (password != null && password.length > 0) {
            ClientFactory.saveAs(client, targetFile.toFile(), password, EnumSet.of(SaveFlag.ENCRYPTED, SaveFlag.BINARY));
            return null;
        } else if (targetFile.getFileName().toString().endsWith(".xml")
                || targetFile.getFileName().toString().contains(".xml.")) {
            ClientFactory.saveAs(client, targetFile.toFile(), null, EnumSet.of(SaveFlag.XML));
            return null;
        } else if (PpBinaryZipWriter.isCompressedBinary(client)) {
            return PpBinaryZipWriter.write(client, targetFile);
        } else {
            ClientFactory.save(client, targetFile.toFile());
            return null;
        }
    }

    /** Writes a brand-new file: PP compressed binary format (what PP itself loads back), or XML when {@code xml}. */
    public void saveNew(Client client, Path targetFile, boolean xml) throws IOException {
        ClientFactory.saveAs(client, targetFile.toFile(), null, xml ? EnumSet.of(SaveFlag.XML) : EnumSet.of(SaveFlag.BINARY, SaveFlag.COMPRESSED));
    }

    public QuoteRefreshCoreResult refreshQuotes(Client client) {
        return refreshQuotes(client, feedId -> true);
    }

    /**
     * Fetches historical quotes through PP's feeds. Securities whose feed cannot work yet
     * ({@code feedReady} false, i.e. credentials missing) are skipped instead of hitting the
     * provider; they are counted in {@code missingCredentials}.
     */
    public QuoteRefreshCoreResult refreshQuotes(Client client, Predicate<String> feedReady) {
        int updated = 0;
        int failed = 0;
        int skipped = 0;
        int missingCredentials = 0;
        List<String> errors = new ArrayList<>();
        List<QuoteFailure> failures = new ArrayList<>();
        Set<String> needsLogin = new HashSet<>();
        if (!feedReady.test(QuoteSourceCatalog.PP)) {
            QuoteSourceCatalog.usage(client).getOrDefault(QuoteSourceCatalog.PP, Set.of())
                .forEach(needsLogin::add);
        }

        for (Security security : client.getSecurities()) {
            if (security.isRetired()) {
                skipped++;
                continue;
            }
            String feedId = security.getFeed();
            if (feedId == null || feedId.isBlank() || QuoteFeed.MANUAL.equals(feedId)) {
                skipped++;
                continue;
            }
            QuoteFeed feed = Factory.getQuoteFeedProvider(feedId);
            if (feed == null) {
                skipped++;
                continue;
            }
            boolean blocked = QuoteSourceCatalog.PP.equals(feedId)
                ? needsLogin.contains(security.getUUID())
                : !feedReady.test(feedId);
            if (blocked) {
                skipped++;
                missingCredentials++;
                continue;
            }
            try {
                QuoteFeedData data = feed.getHistoricalQuotes(security, true);
                if (!data.getErrors().isEmpty()) {
                    failed++;
                    String message = QuoteSourceCatalog.redact(data.getErrors().get(0).getMessage());
                    log.warn("Quote fetch failed for '{}' (feed {}): {}", security.getName(), feedId, message);
                    errors.add(security.getName() + ": " + message);
                    failures.add(new QuoteFailure(
                        security.getUUID(), security.getName(), feedId, message));
                } else if (!data.getLatestPrices().isEmpty()) {
                    boolean changed = security.addAllPrices(
                        data.getLatestPrices().stream()
                            .map(p -> new SecurityPrice(p.getDate(), p.getValue()))
                            .collect(Collectors.toList())
                    );
                    if (changed) {
                        updated++;
                    }
                }
            } catch (Exception e) {
                failed++;
                String message = QuoteSourceCatalog.redact(e.getMessage());
                if (e instanceof RuntimeException) {
                    log.warn("Quote fetch crashed for '{}' (feed {})", security.getName(), feedId, e);
                    ErrorReporter.report("Quote fetch (feed " + feedId + ")", e);
                } else {
                    log.warn("Quote fetch failed for '{}' (feed {}): {}", security.getName(), feedId, message);
                }
                errors.add(security.getName() + ": " + message);
                failures.add(new QuoteFailure(
                    security.getUUID(), security.getName(), feedId, message));
            }
        }

        return new QuoteRefreshCoreResult(updated, failed, skipped, errors, failures, missingCredentials);
    }

    public AccountsSummary computeAccounts(String fileId, Client client, LocalDate asOf, String currency) {
        return AccountReports.accounts(fileId, client, asOf, currency);
    }

    public Optional<LedgerReport> computeLedger(String fileId, Client client, String ownerUuid, LocalDate asOf,
                                                String currency, int limit, int offset) {
        return AccountReports.ledger(fileId, client, ownerUuid, asOf, currency, limit, offset);
    }

    public OverviewReport computeOverview(String fileId, Client client, String filter,
                                          LocalDate from, LocalDate to, String currency) {
        return OverviewReports.overview(fileId, client, filter, from, to, currency);
    }

    public HoldingsReport computeHoldings(String fileId, Client client, String filter,
                                          LocalDate asOf, String currency, boolean includeZero) {
        return HoldingsReports.holdings(fileId, client, filter, asOf, currency, includeZero);
    }

    public PerformanceReport computePerformance(String fileId, Client client, String filter,
                                                LocalDate from, LocalDate to, String currency) {
        return PerformanceReports.performance(fileId, client, filter, from, to, currency);
    }

    public Optional<InstrumentDetail> computeInstrumentDetail(String fileId, Client client, String securityUuid,
                                                              String filter, LocalDate from, LocalDate to,
                                                              String currency) {
        return InstrumentReports.detail(fileId, client, securityUuid, filter, from, to, currency);
    }

    public InstrumentsListReport computeInstruments(String fileId, Client client, boolean includeRetired) {
        return InstrumentReports.list(fileId, client, includeRetired);
    }

    public DividendsReport computeDividends(String fileId, Client client, String filter,
                                            LocalDate from, LocalDate to, String currency) {
        return DividendReports.dividends(fileId, client, filter, from, to, currency);
    }

    public TaxonomiesReport computeTaxonomies(String fileId, Client client, String filter,
                                              LocalDate asOf, String currency) {
        return TaxonomyReports.taxonomies(fileId, client, filter, asOf, currency);
    }

    public Optional<TaxonomyHistoryReport> computeTaxonomyHistory(String fileId, Client client,
                                                                  String taxonomyId, String filter,
                                                                  LocalDate from, LocalDate to, String currency) {
        return TaxonomyReports.history(fileId, client, taxonomyId, filter, from, to, currency);
    }

    public TransactionsPage computeTransactions(String fileId, Client client, String filter,
                                                LocalDate from, LocalDate to, String currency,
                                                Set<String> types, String securityUuid, String search,
                                                int limit, int offset) {
        return computeTransactions(
            fileId, client, filter, from, to, currency, types, securityUuid, search, "date", "desc", limit, offset);
    }

    public TransactionsPage computeTransactions(String fileId, Client client, String filter,
                                                LocalDate from, LocalDate to, String currency,
                                                Set<String> types, String securityUuid, String search,
                                                String sortBy, String sortDir, int limit, int offset) {
        return TransactionReports.transactions(
            fileId, client, filter, from, to, currency, types, securityUuid, search, sortBy, sortDir, limit, offset);
    }

    public TradesReport computeTrades(String fileId, Client client, String filter, String currency,
                                      String status, String securityUuid, String sortBy, String sortDir) {
        return TradeReports.trades(fileId, client, filter, currency, status, securityUuid, sortBy, sortDir);
    }
}
