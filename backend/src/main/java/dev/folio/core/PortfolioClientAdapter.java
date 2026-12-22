package dev.folio.core;

import dev.folio.core.model.CoreModels.*;
import dev.folio.core.report.AccountReports;
import dev.folio.core.report.CalculationReports;
import dev.folio.core.report.ContributorReports;
import dev.folio.core.report.CostReports;
import dev.folio.core.report.CsvExport;
import dev.folio.core.report.DividendReports;
import dev.folio.core.report.HoldingsReports;
import dev.folio.core.report.InstrumentReports;
import dev.folio.core.report.MonthlyReturnsReports;
import dev.folio.core.report.PeriodReports;
import dev.folio.core.report.PlanReports;
import dev.folio.core.report.RebalancingReports;
import dev.folio.core.report.RiskReports;
import dev.folio.core.report.SecurityPerformanceReports;
import dev.folio.core.report.TaxonomyReports;
import dev.folio.core.report.TradeReports;
import dev.folio.core.report.TransactionReports;
import java.io.IOException;
import java.nio.file.Path;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.SaveFlag;
import name.abuchen.portfolio.model.Security;
import org.eclipse.core.runtime.NullProgressMonitor;

/**
 * Thin, isolated adapter over unmodified Portfolio Performance Core (name.abuchen.portfolio).
 * Owns file I/O and quote feeds; every read report is computed by a topic class in
 * {@code dev.folio.core.report}, which delegates all valuations, FX conversions, FIFO cost basis,
 * TTWROR, IRR and taxonomy aggregations to Portfolio Performance.
 */
public class PortfolioClientAdapter {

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
     * Refreshes the quotes of every active security (see {@link QuoteDownload}). A feed that cannot work yet
     * ({@code feedReady} false, i.e. credentials missing) is not sent to the provider; its securities are
     * counted in {@code missingCredentials}.
     */
    public QuoteRefreshCoreResult refreshQuotes(Client client, Predicate<String> feedReady) {
        List<Security> active = client.getSecurities().stream().filter(s -> !s.isRetired()).toList();
        int updated = 0;
        int failed = 0;
        int skipped = client.getSecurities().size() - active.size();
        int missingCredentials = 0;
        List<String> errors = new ArrayList<>();
        List<QuoteFailure> failures = new ArrayList<>();
        List<String> replacedSeries = new ArrayList<>();
        Set<String> needsLogin = feedReady.test(QuoteSourceCatalog.PP) ? Set.of()
            : QuoteSourceCatalog.usage(client).getOrDefault(QuoteSourceCatalog.PP, Set.of());

        List<QuoteDownload.Result> results = QuoteDownload.run(active, (security, feedId) ->
            QuoteSourceCatalog.PP.equals(feedId) ? !needsLogin.contains(security.getUUID()) : feedReady.test(feedId));
        for (int i = 0; i < active.size(); i++) {
            Security security = active.get(i);
            QuoteDownload.Result result = results.get(i);
            if (!result.asked()) skipped++;
            if (result.missingCredentials()) missingCredentials++;
            if (result.changed()) updated++;
            if (result.seriesReplaced()) replacedSeries.add(security.getName());
            if (!result.failures().isEmpty()) failed++;
            for (QuoteDownload.Failure f : result.failures()) {
                errors.add(security.getName() + ": " + f.message());
                failures.add(new QuoteFailure(security.getUUID(), security.getName(), f.feedId(), f.message()));
            }
        }

        return new QuoteRefreshCoreResult(updated, failed, skipped, errors, failures, missingCredentials, replacedSeries);
    }

    public AccountsSummary computeAccounts(String fileId, Client client, LocalDate asOf, String currency) {
        return AccountReports.accounts(fileId, client, asOf, currency);
    }

    public Optional<LedgerReport> computeLedger(String fileId, Client client, String ownerUuid, LocalDate asOf,
                                                String currency, int limit, int offset) {
        return AccountReports.ledger(fileId, client, ownerUuid, asOf, currency, limit, offset);
    }

    public PeriodReports computePeriodReports(String fileId, Client client, String filter,
                                              LocalDate from, LocalDate to, String currency) {
        return computePeriodReports(fileId, client, filter, from, to, currency, List.of());
    }

    /** {@code benchmarks}: UUIDs of the securities to compare with, see {@link PerformanceReport#benchmarks()}. */
    public PeriodReports computePeriodReports(String fileId, Client client, String filter, LocalDate from, LocalDate to,
                                              String currency, List<String> benchmarks) {
        return PeriodReports.of(fileId, client, filter, from, to, currency, benchmarks);
    }

    public MonthlyReturnsReport computeMonthlyReturns(String fileId, Client client, String filter,
                                                      LocalDate from, LocalDate to, String currency) {
        return MonthlyReturnsReports.monthly(fileId, client, filter, from, to, currency);
    }

    public PerformanceCalculation computePerformanceCalculation(String fileId, Client client, String filter,
                                                                LocalDate from, LocalDate to, String currency) {
        return CalculationReports.calculation(fileId, client, filter, from, to, currency);
    }

    public ContributorsReport computeContributors(String fileId, Client client, String filter,
                                                  LocalDate from, LocalDate to, String currency) {
        return ContributorReports.contributors(fileId, client, filter, from, to, currency);
    }

    public RiskReport computeRisk(String fileId, Client client, String filter,
                                  LocalDate from, LocalDate to, String currency) {
        return RiskReports.risk(fileId, client, filter, from, to, currency);
    }

    public SecurityPerformanceReport computeSecurityPerformance(String fileId, Client client, String filter,
                                                                LocalDate from, LocalDate to, String currency,
                                                                String costMethod) {
        return SecurityPerformanceReports.securities(fileId, client, filter, from, to, currency, costMethod);
    }

    public HoldingsReport computeHoldings(String fileId, Client client, String filter,
                                          LocalDate asOf, String currency, boolean includeZero) {
        return computeHoldings(fileId, client, filter, asOf, currency, includeZero, null).orElseThrow();
    }

    /** Also grouped by a classification; empty when the file has none with the id {@code groupBy}. */
    public Optional<HoldingsReport> computeHoldings(String fileId, Client client, String filter, LocalDate asOf,
                                                    String currency, boolean includeZero, String groupBy) {
        return HoldingsReports.holdings(fileId, client, filter, asOf, currency, includeZero, groupBy);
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

    public CostReport computeFees(String fileId, Client client, String filter,
                                  LocalDate from, LocalDate to, String currency) {
        return CostReports.fees(fileId, client, filter, from, to, currency);
    }

    public CostReport computeTaxes(String fileId, Client client, String filter,
                                   LocalDate from, LocalDate to, String currency) {
        return CostReports.taxes(fileId, client, filter, from, to, currency);
    }

    public TaxonomiesReport computeTaxonomies(String fileId, Client client, String filter,
                                              LocalDate asOf, String currency) {
        return TaxonomyReports.taxonomies(fileId, client, filter, asOf, currency);
    }

    public Optional<RebalancingReport> computeRebalancing(String fileId, Client client, String taxonomyId,
                                                           String filter, LocalDate asOf, String currency) {
        return RebalancingReports.rebalancing(fileId, client, taxonomyId, filter, asOf, currency);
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
            fileId, client, filter, from, to, currency, types, securityUuid, null, search, "date", "desc", limit, offset);
    }

    public TransactionsPage computeTransactions(String fileId, Client client, String filter,
                                                LocalDate from, LocalDate to, String currency,
                                                Set<String> types, String securityUuid, String plan, String search,
                                                String sortBy, String sortDir, int limit, int offset) {
        return TransactionReports.transactions(
            fileId, client, filter, from, to, currency, types, securityUuid, plan, search, sortBy, sortDir, limit, offset);
    }

    public PlansOverview computePlansOverview(String fileId, Client client, String filter, String currency) {
        return PlanReports.overview(fileId, client, filter, currency, LocalDate.now());
    }

    public TradesReport computeTrades(String fileId, Client client, String filter, String currency,
                                      String status, String securityUuid, String sortBy, String sortDir) {
        return TradeReports.trades(fileId, client, filter, currency, status, securityUuid, sortBy, sortDir);
    }

    public CsvExport.Result exportTransactionsCsv(String fileId, Client client, String filter,
                                                  LocalDate from, LocalDate to,
                                                  Set<String> types, String securityUuid, String search) {
        return CsvExport.transactions(fileId, client, filter, from, to, types, securityUuid, search);
    }

    public Optional<CsvExport.Result> exportAccountCsv(Client client, String ownerUuid, LocalDate from, LocalDate to) {
        return CsvExport.account(client, ownerUuid, from, to);
    }

    public CsvExport.Result exportSecuritiesCsv(String fileId, Client client, boolean includeRetired) {
        return CsvExport.securities(fileId, client, includeRetired);
    }

    public Optional<CsvExport.Result> exportPricesCsv(Client client, String securityUuid) {
        return CsvExport.prices(client, securityUuid);
    }
}
