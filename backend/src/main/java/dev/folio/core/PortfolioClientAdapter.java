package dev.folio.core;

import dev.folio.core.model.CoreModels.*;
import java.io.IOException;
import java.nio.file.Path;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;
import name.abuchen.portfolio.math.Risk;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientFactory;
import name.abuchen.portfolio.model.CostMethod;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.SaveFlag;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.CurrencyConverterImpl;
import name.abuchen.portfolio.money.ExchangeRateProviderFactory;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Quote;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.snapshot.AccountSnapshot;
import name.abuchen.portfolio.snapshot.AssetCategory;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.CategoryType;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.GroupByTaxonomy;
import name.abuchen.portfolio.snapshot.GroupEarningsByAccount;
import name.abuchen.portfolio.snapshot.PerformanceIndex;
import name.abuchen.portfolio.snapshot.PortfolioSnapshot;
import name.abuchen.portfolio.snapshot.SecurityPosition;
import name.abuchen.portfolio.snapshot.filter.PortfolioClientFilter;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceRecord;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.trades.Trade;
import name.abuchen.portfolio.snapshot.trades.TradeCollector;
import name.abuchen.portfolio.snapshot.trades.TradeCollectorException;
import name.abuchen.portfolio.model.TaxesAndFees;
import name.abuchen.portfolio.util.Interval;
import org.eclipse.core.runtime.NullProgressMonitor;

/**
 * Thin, isolated adapter over unmodified Portfolio Performance Core (name.abuchen.portfolio).
 * All financial calculations, valuations, FX conversions, FIFO cost basis, TTWROR, IRR,
 * and taxonomy aggregations delegate directly to Portfolio Performance.
 */
public class PortfolioClientAdapter {

    private static final String[] FALLBACK_COLORS = {
        "#6366f1", "#10b981", "#f59e0b", "#ec4899", "#06b6d4",
        "#8b5cf6", "#ef4444", "#14b8a6", "#f97316", "#84cc16"
    };

    public Client load(Path path, char[] password) throws IOException {
        return ClientFactory.load(path.toFile(), password, new NullProgressMonitor());
    }

    public boolean isEncrypted(Path path) {
        return ClientFactory.isEncrypted(path.toFile());
    }

    public void save(Client client, Path targetFile, char[] password) throws IOException {
        if (password != null && password.length > 0) {
            ClientFactory.saveAs(client, targetFile.toFile(), password, EnumSet.of(SaveFlag.ENCRYPTED, SaveFlag.BINARY));
        } else if (targetFile.getFileName().toString().endsWith(".xml")
                || targetFile.getFileName().toString().contains(".xml.")) {
            ClientFactory.saveAs(client, targetFile.toFile(), null, EnumSet.of(SaveFlag.XML));
        } else {
            ClientFactory.save(client, targetFile.toFile());
        }
    }

    public String resolveCurrency(Client client, String requestedCurrency) {
        if (requestedCurrency == null || requestedCurrency.isBlank()) {
            return client.getBaseCurrency();
        }
        return requestedCurrency.trim().toUpperCase(Locale.ROOT);
    }

    public CurrencyConverter createConverter(Client client, String reportingCurrency) {
        return new CurrencyConverterImpl(new ExchangeRateProviderFactory(client), reportingCurrency);
    }

    public Client applyFilter(Client client, String filter) {
        if (filter == null || filter.isBlank() || "all".equalsIgnoreCase(filter.trim())) {
            return client;
        }
        String uuid = filter.trim();
        for (Portfolio portfolio : client.getPortfolios()) {
            if (uuid.equals(portfolio.getUUID())) {
                return new PortfolioClientFilter(portfolio).filter(client);
            }
        }
        for (Account account : client.getAccounts()) {
            if (uuid.equals(account.getUUID())) {
                return new PortfolioClientFilter(List.of(), List.of(account)).filter(client);
            }
        }
        throw new IllegalArgumentException("Unknown filter UUID: " + uuid);
    }

    public LocalDate earliestTransactionDate(Client client) {
        LocalDate earliest = null;
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            LocalDate d = pair.getTransaction().getDateTime().toLocalDate();
            if (earliest == null || d.isBefore(earliest)) {
                earliest = d;
            }
        }
        return earliest != null ? earliest : LocalDate.now().minusYears(1);
    }

    public Interval resolveInterval(Client client, LocalDate from, LocalDate to) {
        LocalDate end = to != null ? to : LocalDate.now();
        LocalDate start = from != null ? from : earliestTransactionDate(client);
        if (start.isAfter(end)) {
            start = end;
        }
        return Interval.of(start, end);
    }

    public AccountsSummary computeAccounts(String fileId, Client client, LocalDate asOf, String requestedCurrency) {
        LocalDate date = asOf != null ? asOf : LocalDate.now();
        String currency = resolveCurrency(client, requestedCurrency);
        CurrencyConverter converter = createConverter(client, currency);
        ClientSnapshot snapshot = ClientSnapshot.create(client, converter, date);

        Map<String, PortfolioSnapshot> portfolioSnaps = new HashMap<>();
        for (PortfolioSnapshot ps : snapshot.getPortfolios()) {
            portfolioSnaps.put(ps.getPortfolio().getUUID(), ps);
        }
        Map<String, AccountSnapshot> accountSnaps = new HashMap<>();
        for (AccountSnapshot as : snapshot.getAccounts()) {
            accountSnaps.put(as.getAccount().getUUID(), as);
        }

        List<PortfolioItem> portfolios = new ArrayList<>();
        for (Portfolio p : client.getPortfolios()) {
            PortfolioSnapshot ps = portfolioSnaps.get(p.getUUID());
            double mv = ps != null ? PpNumberUtil.money(ps.getValue()) : 0.0;
            int posCount = ps != null ? (int) ps.getPositions().stream()
                .filter(pos -> pos.getShares() > 0).count() : 0;
            portfolios.add(new PortfolioItem(
                p.getUUID(),
                p.getName(),
                p.getReferenceAccount() != null ? p.getReferenceAccount().getUUID() : null,
                p.isRetired(),
                mv,
                posCount
            ));
        }

        List<AccountItem> accounts = new ArrayList<>();
        for (Account a : client.getAccounts()) {
            AccountSnapshot as = accountSnaps.get(a.getUUID());
            double nativeBal = as != null ? PpNumberUtil.money(as.getUnconvertedFunds()) : 0.0;
            double reportingBal = as != null ? PpNumberUtil.money(as.getFunds()) : 0.0;
            accounts.add(new AccountItem(
                a.getUUID(),
                a.getName(),
                a.getCurrencyCode(),
                a.isRetired(),
                nativeBal,
                reportingBal
            ));
        }

        double cashTotal = snapshot.getAccounts().stream()
            .mapToDouble(a -> PpNumberUtil.money(a.getFunds()))
            .sum();
        double securitiesTotal = PpNumberUtil.money(snapshot.getJointPortfolio().getValue());
        return new AccountsSummary(fileId, currency, date, round2(cashTotal), securitiesTotal, portfolios, accounts);
    }

    /**
     * Read-only statement of one cash account or depot. Entries are newest first; for accounts the running
     * balance follows PP's own credit/debit classification of each transaction type, accumulated in date order.
     */
    public Optional<LedgerReport> computeLedger(String fileId, Client client, String ownerUuid, LocalDate asOf,
                                                String requestedCurrency, int limit, int offset) {
        LocalDate date = asOf != null ? asOf : LocalDate.now();
        String currency = resolveCurrency(client, requestedCurrency);
        CurrencyConverter converter = createConverter(client, currency);
        int safeLimit = Math.max(1, Math.min(limit, 1000));

        for (Account account : client.getAccounts()) {
            if (account.getUUID().equals(ownerUuid)) {
                return Optional.of(accountLedger(fileId, account, converter, date, safeLimit, offset));
            }
        }
        for (Portfolio portfolio : client.getPortfolios()) {
            if (portfolio.getUUID().equals(ownerUuid)) {
                return Optional.of(portfolioLedger(fileId, portfolio, converter, date, safeLimit, offset));
            }
        }
        return Optional.empty();
    }

    private LedgerReport accountLedger(String fileId, Account account, CurrencyConverter converter,
                                       LocalDate date, int limit, int offset) {
        AccountSnapshot snap = AccountSnapshot.create(account, converter, date);
        List<AccountTransaction> sorted = Transaction.sortByDate(new ArrayList<>(account.getTransactions()));

        List<LedgerEntry> entries = new ArrayList<>(sorted.size());
        long running = 0L;
        for (AccountTransaction tx : sorted) {
            long signed = tx.getType().isCredit() ? tx.getAmount() : -tx.getAmount();
            running += signed;
            Object counterparty = tx.getCrossEntry() != null ? tx.getCrossEntry().getCrossOwner(tx) : null;
            entries.add(ledgerEntry(tx, tx.getType().name(), PpNumberUtil.amount(signed),
                PpNumberUtil.amount(running), PpNumberUtil.shares(tx.getShares()), counterparty));
        }
        Collections.reverse(entries);

        return new LedgerReport(
            fileId, account.getUUID(), "ACCOUNT", account.getName(), account.getCurrencyCode(),
            converter.getTermCurrency(), date, account.isRetired(), emptyToNull(account.getNote()),
            PpNumberUtil.money(snap.getUnconvertedFunds()), PpNumberUtil.money(snap.getFunds()),
            null, null, List.of(),
            entries.size(), limit, clampOffset(offset, entries.size()), page(entries, limit, offset));
    }

    private LedgerReport portfolioLedger(String fileId, Portfolio portfolio, CurrencyConverter converter,
                                         LocalDate date, int limit, int offset) {
        PortfolioSnapshot snap = PortfolioSnapshot.create(portfolio, converter, date);
        double total = PpNumberUtil.money(snap.getValue());

        List<LedgerPosition> positions = new ArrayList<>();
        for (SecurityPosition pos : snap.getPositions()) {
            if (pos.getShares() == 0L) continue;
            Security sec = pos.getSecurity();
            SecurityPrice price = pos.getPrice();
            double value = PpNumberUtil.money(converter.convert(date, pos.calculateValue()));
            positions.add(new LedgerPosition(
                sec.getUUID(), sec.getName(), emptyToNull(sec.getIsin()), sec.getCurrencyCode(),
                PpNumberUtil.shares(pos.getShares()),
                price != null ? PpNumberUtil.quoteValue(price.getValue()) : 0.0,
                price != null ? price.getDate() : null,
                value,
                total > 0.0 ? PpNumberUtil.weight(value / total) : 0.0));
        }
        positions.sort(Comparator.comparingDouble(LedgerPosition::marketValue).reversed()
            .thenComparing(LedgerPosition::name, String.CASE_INSENSITIVE_ORDER));

        List<PortfolioTransaction> sorted = Transaction.sortByDate(new ArrayList<>(portfolio.getTransactions()));
        List<LedgerEntry> entries = new ArrayList<>(sorted.size());
        for (PortfolioTransaction tx : sorted) {
            double shares = PpNumberUtil.shares(tx.getShares());
            Object counterparty = tx.getCrossEntry() != null ? tx.getCrossEntry().getCrossOwner(tx) : null;
            entries.add(ledgerEntry(tx, tx.getType().name(), PpNumberUtil.money(tx.getMonetaryAmount()), null,
                tx.getType().isLiquidation() ? -shares : shares, counterparty));
        }
        Collections.reverse(entries);

        Account ref = portfolio.getReferenceAccount();
        return new LedgerReport(
            fileId, portfolio.getUUID(), "PORTFOLIO", portfolio.getName(), converter.getTermCurrency(),
            converter.getTermCurrency(), date, portfolio.isRetired(), emptyToNull(portfolio.getNote()),
            total, total,
            ref != null ? ref.getUUID() : null, ref != null ? ref.getName() : null, positions,
            entries.size(), limit, clampOffset(offset, entries.size()), page(entries, limit, offset));
    }

    private static LedgerEntry ledgerEntry(Transaction tx, String type, double amount, Double balance,
                                           double shares, Object counterparty) {
        Security sec = tx.getSecurity();
        String cpUuid = null;
        String cpName = null;
        if (counterparty instanceof Account a) {
            cpUuid = a.getUUID();
            cpName = a.getName();
        } else if (counterparty instanceof Portfolio p) {
            cpUuid = p.getUUID();
            cpName = p.getName();
        }
        return new LedgerEntry(
            tx.getUUID(),
            tx.getDateTime().toLocalDate(),
            tx.getDateTime().atOffset(ZoneOffset.UTC).toString(),
            type,
            round2(amount),
            tx.getCurrencyCode(),
            balance != null ? round2(balance) : null,
            shares,
            round2(PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.FEE))),
            round2(PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.TAX))),
            sec != null ? sec.getUUID() : null,
            sec != null ? sec.getName() : null,
            cpUuid,
            cpName,
            emptyToNull(tx.getNote()));
    }

    private static int clampOffset(int offset, int total) {
        return Math.max(0, Math.min(offset, total));
    }

    private static <T> List<T> page(List<T> all, int limit, int offset) {
        int from = clampOffset(offset, all.size());
        return List.copyOf(all.subList(from, Math.min(all.size(), from + limit)));
    }

    public OverviewReport computeOverview(String fileId, Client rawClient, String filter,
                                          LocalDate from, LocalDate to, String requestedCurrency) {
        String normalizedFilter = normalizeFilter(filter);
        Client client = applyFilter(rawClient, normalizedFilter);
        String currency = resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = createConverter(rawClient, currency);
        Interval interval = resolveInterval(client, from, to);

        ClientSnapshot endSnapshot = ClientSnapshot.create(client, converter, interval.getEnd());
        List<Exception> warnings = new ArrayList<>();
        PerformanceIndex index = PerformanceIndex.forClient(client, converter, interval, warnings);

        double totalValue = PpNumberUtil.money(endSnapshot.getMonetaryAssets());
        double securitiesValue = PpNumberUtil.money(endSnapshot.getJointPortfolio().getValue());
        double cashValue = endSnapshot.getAccounts().stream()
            .mapToDouble(a -> PpNumberUtil.money(a.getFunds()))
            .sum();

        long[] investedArr = index.calculateAbsoluteInvestedCapital();
        double investedCapital = investedArr.length > 0
            ? PpNumberUtil.amount(investedArr[investedArr.length - 1])
            : 0.0;

        Optional<ClientPerformanceSnapshot> perfSnapOpt = index.getClientPerformanceSnapshot();
        double absoluteGain = 0.0;
        double realizedGain = 0.0;
        double unrealizedGain = 0.0;
        double dividends = 0.0;
        double interest = 0.0;
        double taxes = 0.0;
        double fees = 0.0;

        if (perfSnapOpt.isPresent()) {
            ClientPerformanceSnapshot ps = perfSnapOpt.get();
            absoluteGain = PpNumberUtil.money(ps.getAbsoluteDelta());
            realizedGain = PpNumberUtil.money(ps.getValue(CategoryType.REALIZED_CAPITAL_GAINS));
            unrealizedGain = PpNumberUtil.money(ps.getValue(CategoryType.CAPITAL_GAINS));
            taxes = PpNumberUtil.money(ps.getValue(CategoryType.TAXES));
            fees = PpNumberUtil.money(ps.getValue(CategoryType.FEES));

            GroupEarningsByAccount earnings = new GroupEarningsByAccount(ps);
            for (GroupEarningsByAccount.Item item : earnings.getItems()) {
                dividends += PpNumberUtil.money(item.getDividends());
                interest += PpNumberUtil.money(item.getInterest());
            }
        }

        // Day change from the last two data points of the performance index
        double dayChange = 0.0;
        Double dayChangePct = null;
        long[] totals = index.getTotals();
        long[] transferals = index.getTransferals();
        double[] deltaPct = index.getDeltaPercentage();
        if (totals.length >= 2) {
            int last = totals.length - 1;
            long diff = totals[last] - totals[last - 1] - transferals[last];
            dayChange = PpNumberUtil.amount(diff);
            dayChangePct = PpNumberUtil.rate(deltaPct[last]);
        }

        Risk.Drawdown drawdown = index.getDrawdown();
        Risk.Volatility volatility = index.getVolatility();

        OverviewKpis kpis = new OverviewKpis(
            round2(totalValue),
            round2(securitiesValue),
            round2(cashValue),
            round2(investedCapital),
            round2(absoluteGain),
            round2(unrealizedGain),
            round2(realizedGain),
            round2(dividends),
            round2(interest),
            round2(taxes),
            round2(fees),
            PpNumberUtil.rate(index.getFinalAccumulatedPercentage()),
            PpNumberUtil.rate(index.getFinalAccumulatedAnnualizedPercentage()),
            PpNumberUtil.rate(index.getPerformanceIRR()),
            drawdown != null ? PpNumberUtil.rate(-Math.abs(drawdown.getMaxDrawdown())) : null,
            volatility != null ? PpNumberUtil.rate(volatility.getStandardDeviation()) : null,
            round2(dayChange),
            dayChangePct
        );

        AllocationSummary allocation = buildOverviewAllocation(rawClient, endSnapshot, totalValue);

        return new OverviewReport(
            fileId,
            normalizedFilter,
            currency,
            interval.getStart(),
            interval.getEnd(),
            kpis,
            allocation
        );
    }

    private static final List<String> PREFERRED_OVERVIEW_TAXONOMY_KEYWORDS = List.of(
        "wertpapierart", "asset", "anlagekategorien"
    );

    private AllocationSummary buildOverviewAllocation(Client rawClient, ClientSnapshot snapshot, double totalValue) {
        if (!rawClient.getTaxonomies().isEmpty()) {
            Taxonomy selected = selectDefaultOverviewTaxonomy(rawClient.getTaxonomies(), snapshot);
            GroupByTaxonomy grouped = snapshot.groupByTaxonomy(selected);
            List<AllocationSlice> slices = new ArrayList<>();
            int colorIdx = 0;
            for (AssetCategory cat : grouped.asList()) {
                double val = PpNumberUtil.money(cat.getValuation());
                if (val <= 0.0) continue;
                Classification cls = cat.getClassification();
                String color = cls.getColor() != null && !cls.getColor().isBlank()
                    ? cls.getColor()
                    : FALLBACK_COLORS[colorIdx % FALLBACK_COLORS.length];
                slices.add(new AllocationSlice(
                    cls.getId(),
                    cls.getName(),
                    color,
                    round2(val),
                    PpNumberUtil.weight(cat.getShare())
                ));
                colorIdx++;
            }
            slices.sort(Comparator.comparingDouble(AllocationSlice::value).reversed());
            return new AllocationSummary(selected.getId(), selected.getName(), slices);
        }

        // Fallback: group by top holdings + Cash
        List<AllocationSlice> slices = new ArrayList<>();
        int colorIdx = 0;
        for (AssetPosition pos : snapshot.getAssetPositions().toList()) {
            double val = PpNumberUtil.money(pos.getValuation());
            if (val <= 0.0) continue;
            String id = pos.getSecurity() != null
                ? pos.getSecurity().getUUID()
                : pos.getInvestmentVehicle().getUUID();
            slices.add(new AllocationSlice(
                id,
                pos.getDescription(),
                FALLBACK_COLORS[colorIdx % FALLBACK_COLORS.length],
                round2(val),
                totalValue > 0 ? PpNumberUtil.weight(val / totalValue) : 0.0
            ));
            colorIdx++;
        }
        slices.sort(Comparator.comparingDouble(AllocationSlice::value).reversed());
        return new AllocationSummary(null, "Holdings", slices);
    }

    /**
     * Picks the best default taxonomy for the Overview donut:
     * 1. Prefer a populated taxonomy whose name matches Wertpapierart / Asset / Anlagekategorien.
     * 2. Otherwise pick the taxonomy with the highest classified (non-unassigned) value.
     */
    Taxonomy selectDefaultOverviewTaxonomy(List<Taxonomy> taxonomies, ClientSnapshot snapshot) {
        Taxonomy bestPreferred = null;
        double bestPreferredVal = -1.0;
        Taxonomy bestOverall = taxonomies.get(0);
        double bestOverallVal = -1.0;

        for (Taxonomy tax : taxonomies) {
            double classifiedVal = computeClassifiedValue(snapshot.groupByTaxonomy(tax));
            if (classifiedVal > bestOverallVal) {
                bestOverallVal = classifiedVal;
                bestOverall = tax;
            }
            String lowerName = tax.getName() != null ? tax.getName().toLowerCase(Locale.ROOT) : "";
            boolean isPreferred = PREFERRED_OVERVIEW_TAXONOMY_KEYWORDS.stream().anyMatch(lowerName::contains);
            if (isPreferred && classifiedVal > 0.0 && classifiedVal > bestPreferredVal) {
                bestPreferredVal = classifiedVal;
                bestPreferred = tax;
            }
        }
        return bestPreferred != null ? bestPreferred : bestOverall;
    }

    private static double computeClassifiedValue(GroupByTaxonomy grouped) {
        double sum = 0.0;
        for (AssetCategory cat : grouped.asList()) {
            if (Classification.UNASSIGNED_ID.equals(cat.getClassification().getId())) {
                continue;
            }
            double val = PpNumberUtil.money(cat.getValuation());
            if (val > 0.0) {
                sum += val;
            }
        }
        return sum;
    }

    public HoldingsReport computeHoldings(String fileId, Client rawClient, String filter,
                                          LocalDate asOf, String requestedCurrency, boolean includeZero) {
        String normalizedFilter = normalizeFilter(filter);
        Client client = applyFilter(rawClient, normalizedFilter);
        LocalDate date = asOf != null ? asOf : LocalDate.now();
        String currency = resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = createConverter(rawClient, currency);

        ClientSnapshot snapshot = ClientSnapshot.create(client, converter, date);
        double totalValue = PpNumberUtil.money(snapshot.getMonetaryAssets());
        double securitiesValue = PpNumberUtil.money(snapshot.getJointPortfolio().getValue());
        double cashValue = snapshot.getAccounts().stream()
            .mapToDouble(a -> PpNumberUtil.money(a.getFunds()))
            .sum();

        Interval fullInterval = Interval.of(earliestTransactionDate(client), date);
        LazySecurityPerformanceSnapshot secPerf = LazySecurityPerformanceSnapshot.create(client, converter, fullInterval);

        List<HoldingItem> holdings = new ArrayList<>();
        for (LazySecurityPerformanceRecord rec : secPerf.getRecords()) {
            long scaledShares = rec.getSharesHeld();
            if (!includeZero && scaledShares <= 0L) {
                continue;
            }
            Security sec = rec.getSecurity();
            double shares = PpNumberUtil.shares(scaledShares);
            SecurityPrice latestPrice = rec.getLatestSecurityPrice();
            double currentPrice = latestPrice != null ? PpNumberUtil.quoteValue(latestPrice.getValue()) : 0.0;
            LocalDate priceDate = latestPrice != null ? latestPrice.getDate() : null;

            double marketValue = PpNumberUtil.money(rec.getMarketValue());
            Money costMoney = rec.getCost(CostMethod.FIFO, TaxesAndFees.INCLUDED);
            double costBasis = PpNumberUtil.money(costMoney);
            Quote avgPriceQuote = scaledShares > 0L
                ? rec.getCostPerSharesHeld(CostMethod.FIFO, TaxesAndFees.INCLUDED)
                : null;
            double avgPrice = PpNumberUtil.quote(avgPriceQuote);
            double unrealizedGain = PpNumberUtil.money(rec.getCapitalGainsOnHoldings(CostMethod.FIFO));
            Double unrealizedGainPct = costBasis != 0.0
                ? PpNumberUtil.rate(rec.getCapitalGainsOnHoldingsPercent(CostMethod.FIFO))
                : null;
            double realizedGain = PpNumberUtil.money(rec.getRealizedCapitalGains(CostMethod.FIFO).getCapitalGains());
            double totalGain = PpNumberUtil.money(rec.getDelta());
            Double ttwror = PpNumberUtil.rate(rec.getTrueTimeWeightedRateOfReturn());
            Double irr = PpNumberUtil.rate(rec.getIrr());
            Double deltaPct = PpNumberUtil.rate(rec.getDeltaPercent());
            Double totalGainPct = deltaPct != null ? deltaPct : ttwror;
            boolean closed = scaledShares <= 0L;
            double weight = totalValue > 0.0 ? PpNumberUtil.weight(marketValue / totalValue) : 0.0;
            double dividendsTotal = PpNumberUtil.money(rec.getSumOfDividends());

            holdings.add(new HoldingItem(
                sec.getUUID(),
                sec.getName(),
                emptyToNull(sec.getIsin()),
                emptyToNull(sec.getWkn()),
                emptyToNull(sec.getTickerSymbol()),
                sec.getCurrencyCode(),
                shares,
                currentPrice,
                priceDate,
                round2(marketValue),
                round2(costBasis),
                avgPrice,
                round2(unrealizedGain),
                unrealizedGainPct,
                round2(realizedGain),
                round2(totalGain),
                totalGainPct,
                ttwror,
                irr,
                closed,
                weight,
                round2(dividendsTotal),
                sec.isRetired()
            ));
        }
        holdings.sort(Comparator.comparing(HoldingItem::closed)
            .thenComparing(Comparator.comparingDouble(HoldingItem::marketValue).reversed())
            .thenComparing(Comparator.comparingDouble((HoldingItem h) -> Math.abs(h.totalGain())).reversed()));

        List<CashHoldingItem> cashAccounts = new ArrayList<>();
        for (AccountSnapshot as : snapshot.getAccounts()) {
            double nativeBal = PpNumberUtil.money(as.getUnconvertedFunds());
            double reportingBal = PpNumberUtil.money(as.getFunds());
            if (!includeZero && Math.abs(nativeBal) < 0.005 && Math.abs(reportingBal) < 0.005) {
                continue;
            }
            cashAccounts.add(new CashHoldingItem(
                as.getAccount().getUUID(),
                as.getAccount().getName(),
                as.getAccount().getCurrencyCode(),
                round2(nativeBal),
                round2(reportingBal),
                totalValue > 0.0 ? PpNumberUtil.weight(reportingBal / totalValue) : 0.0
            ));
        }

        return new HoldingsReport(
            fileId,
            normalizedFilter,
            currency,
            date,
            round2(totalValue),
            round2(securitiesValue),
            round2(cashValue),
            holdings,
            cashAccounts
        );
    }

    public PerformanceReport computePerformance(String fileId, Client rawClient, String filter,
                                                LocalDate from, LocalDate to, String requestedCurrency) {
        String normalizedFilter = normalizeFilter(filter);
        Client client = applyFilter(rawClient, normalizedFilter);
        String currency = resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = createConverter(rawClient, currency);
        Interval interval = resolveInterval(client, from, to);

        List<Exception> warnings = new ArrayList<>();
        PerformanceIndex index = PerformanceIndex.forClient(client, converter, interval, warnings);

        LocalDate[] dates = index.getDates();
        long[] totals = index.getTotals();
        long[] invested = index.calculateAbsoluteInvestedCapital();
        double[] accumulated = index.getAccumulatedPercentage();
        long[] deltas = index.calculateAbsoluteDelta();
        long[] transfers = index.getTransferals();

        List<PerformancePoint> series = new ArrayList<>(dates.length);
        Map<LocalDate, Double> nonZeroTransferByDate = new LinkedHashMap<>();
        double netTransfersSum = 0.0;
        for (int i = 0; i < dates.length; i++) {
            double transfer = PpNumberUtil.amount(transfers[i]);
            netTransfersSum += transfer;
            if (transfers[i] != 0L) {
                nonZeroTransferByDate.put(dates[i], round2(transfer));
            }
            series.add(new PerformancePoint(
                dates[i],
                PpNumberUtil.amount(totals[i]),
                PpNumberUtil.amount(invested[i]),
                PpNumberUtil.rate(accumulated[i]),
                PpNumberUtil.amount(deltas[i]),
                transfer
            ));
        }

        List<CashflowDay> cashflows = buildCashflowDays(client, converter, nonZeroTransferByDate);

        double startValue = totals.length > 0 ? PpNumberUtil.amount(totals[0]) : 0.0;
        double endValue = totals.length > 0 ? PpNumberUtil.amount(totals[totals.length - 1]) : 0.0;
        double absoluteGain = index.getClientPerformanceSnapshot()
            .map(ps -> PpNumberUtil.money(ps.getAbsoluteDelta()))
            .orElse(endValue - startValue - netTransfersSum);

        Risk.Drawdown drawdown = index.getDrawdown();
        Risk.Volatility volatility = index.getVolatility();
        Interval ddInterval = drawdown != null ? drawdown.getIntervalOfMaxDrawdown() : null;

        PerformanceKpis kpis = new PerformanceKpis(
            round2(startValue),
            round2(endValue),
            round2(netTransfersSum),
            round2(absoluteGain),
            PpNumberUtil.rate(index.getFinalAccumulatedPercentage()),
            PpNumberUtil.rate(index.getFinalAccumulatedAnnualizedPercentage()),
            PpNumberUtil.rate(index.getPerformanceIRR()),
            volatility != null ? PpNumberUtil.rate(volatility.getStandardDeviation()) : null,
            drawdown != null ? PpNumberUtil.rate(-Math.abs(drawdown.getMaxDrawdown())) : null,
            ddInterval != null ? ddInterval.getStart() : null,
            ddInterval != null ? ddInterval.getEnd() : null
        );

        return new PerformanceReport(
            fileId,
            normalizedFilter,
            currency,
            interval.getStart(),
            interval.getEnd(),
            kpis,
            series,
            cashflows
        );
    }

    private static List<CashflowDay> buildCashflowDays(Client client, CurrencyConverter converter,
                                                       Map<LocalDate, Double> nonZeroTransferByDate) {
        if (nonZeroTransferByDate.isEmpty()) {
            return List.of();
        }
        Map<LocalDate, List<CashflowItem>> itemsByDate = new HashMap<>();
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            Transaction tx = pair.getTransaction();
            LocalDate date = tx.getDateTime().toLocalDate();
            if (!nonZeroTransferByDate.containsKey(date)) {
                continue;
            }
            if (tx instanceof AccountTransaction at) {
                AccountTransaction.Type type = at.getType();
                if (type != AccountTransaction.Type.DEPOSIT && type != AccountTransaction.Type.REMOVAL) {
                    continue;
                }
                double amt = round2(PpNumberUtil.money(converter.convert(date, at.getMonetaryAmount())));
                double signed = type == AccountTransaction.Type.REMOVAL ? -Math.abs(amt) : Math.abs(amt);
                String label = pair.getOwner() instanceof Account a ? a.getName() : "Account";
                itemsByDate.computeIfAbsent(date, k -> new ArrayList<>())
                    .add(new CashflowItem(type.name(), label, signed));
            } else if (tx instanceof PortfolioTransaction pt) {
                PortfolioTransaction.Type type = pt.getType();
                if (type != PortfolioTransaction.Type.DELIVERY_INBOUND
                        && type != PortfolioTransaction.Type.DELIVERY_OUTBOUND) {
                    continue;
                }
                double amt = round2(PpNumberUtil.money(converter.convert(date, pt.getMonetaryAmount())));
                double signed = type == PortfolioTransaction.Type.DELIVERY_OUTBOUND ? -Math.abs(amt) : Math.abs(amt);
                String label = pt.getSecurity() != null
                    ? pt.getSecurity().getName()
                    : (pair.getOwner() instanceof Portfolio p ? p.getName() : "Portfolio");
                itemsByDate.computeIfAbsent(date, k -> new ArrayList<>())
                    .add(new CashflowItem(type.name(), label, signed));
            }
        }

        List<CashflowDay> result = new ArrayList<>(nonZeroTransferByDate.size());
        for (Map.Entry<LocalDate, Double> entry : nonZeroTransferByDate.entrySet()) {
            LocalDate date = entry.getKey();
            List<CashflowItem> dayItems = itemsByDate.getOrDefault(date, List.of());
            result.add(new CashflowDay(date, entry.getValue(), List.copyOf(dayItems)));
        }
        return result;
    }

    public Optional<InstrumentDetail> computeInstrumentDetail(String fileId, Client rawClient, String securityUuid,
                                                              String filter, LocalDate from, LocalDate to,
                                                              String requestedCurrency) {
        String normalizedFilter = normalizeFilter(filter);
        Client client = applyFilter(rawClient, normalizedFilter);
        Security security = rawClient.getSecurities().stream()
            .filter(s -> securityUuid.equals(s.getUUID()))
            .findFirst()
            .orElse(null);
        if (security == null) {
            return Optional.empty();
        }

        String currency = resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = createConverter(rawClient, currency);
        Interval interval = resolveInterval(client, from, to);

        SecurityPrice latest = security.getSecurityPrice(interval.getEnd());
        SecurityInfo secInfo = new SecurityInfo(
            security.getUUID(),
            security.getName(),
            emptyToNull(security.getIsin()),
            emptyToNull(security.getWkn()),
            emptyToNull(security.getTickerSymbol()),
            security.getCurrencyCode(),
            security.getFeed(),
            emptyToNull(security.getNote()),
            security.isRetired(),
            latest != null ? PpNumberUtil.quoteValue(latest.getValue()) : null,
            latest != null ? latest.getDate() : null
        );

        LazySecurityPerformanceSnapshot secPerf = LazySecurityPerformanceSnapshot.create(client, converter, interval);
        Optional<LazySecurityPerformanceRecord> recOpt = secPerf.getRecord(security);

        InstrumentPosition position;
        if (recOpt.isPresent()) {
            LazySecurityPerformanceRecord rec = recOpt.get();
            long scaledShares = rec.getSharesHeld();
            double costBasis = PpNumberUtil.money(rec.getCost(CostMethod.FIFO, TaxesAndFees.INCLUDED));
            Quote avgQuote = scaledShares > 0L
                ? rec.getCostPerSharesHeld(CostMethod.FIFO, TaxesAndFees.INCLUDED)
                : null;
            position = new InstrumentPosition(
                PpNumberUtil.shares(scaledShares),
                round2(PpNumberUtil.money(rec.getMarketValue())),
                round2(costBasis),
                PpNumberUtil.quote(avgQuote),
                round2(PpNumberUtil.money(rec.getCapitalGainsOnHoldings(CostMethod.FIFO))),
                costBasis != 0.0 ? PpNumberUtil.rate(rec.getCapitalGainsOnHoldingsPercent(CostMethod.FIFO)) : null,
                round2(PpNumberUtil.money(rec.getRealizedCapitalGains(CostMethod.FIFO).getCapitalGains())),
                round2(PpNumberUtil.money(rec.getSumOfDividends())),
                PpNumberUtil.rate(rec.getIrr()),
                PpNumberUtil.rate(rec.getTrueTimeWeightedRateOfReturn())
            );
        } else {
            position = new InstrumentPosition(0.0, 0.0, 0.0, 0.0, 0.0, null, 0.0, 0.0, null, null);
        }

        List<PricePoint> prices = security.getPrices().stream()
            .filter(p -> !p.getDate().isBefore(interval.getStart()) && !p.getDate().isAfter(interval.getEnd()))
            .map(p -> new PricePoint(p.getDate(), PpNumberUtil.quoteValue(p.getValue())))
            .toList();

        List<InstrumentTransaction> txs = new ArrayList<>();
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            Transaction tx = pair.getTransaction();
            if (tx.getSecurity() == null || !securityUuid.equals(tx.getSecurity().getUUID())) {
                continue;
            }
            LocalDate txDate = tx.getDateTime().toLocalDate();
            if (txDate.isBefore(interval.getStart()) || txDate.isAfter(interval.getEnd())) {
                continue;
            }
            String typeName;
            String portfolioName = null;
            String accountName = null;
            if (tx instanceof PortfolioTransaction pt) {
                typeName = pt.getType().name();
                if (pair.getOwner() instanceof Portfolio p) {
                    portfolioName = p.getName();
                    if (p.getReferenceAccount() != null) {
                        accountName = p.getReferenceAccount().getName();
                    }
                }
            } else if (tx instanceof AccountTransaction at) {
                typeName = at.getType().name();
                if (pair.getOwner() instanceof Account a) {
                    accountName = a.getName();
                }
            } else {
                continue;
            }

            double shares = PpNumberUtil.shares(tx.getShares());
            double grossAmt = PpNumberUtil.money(tx.getMonetaryAmount());
            Double unitPrice = shares > 0.0 ? round4(grossAmt / shares) : null;

            txs.add(new InstrumentTransaction(
                tx.getUUID(),
                txDate,
                tx.getDateTime().atOffset(ZoneOffset.UTC).toString(),
                typeName,
                round2(grossAmt),
                tx.getCurrencyCode(),
                shares,
                unitPrice,
                round2(PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.FEE))),
                round2(PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.TAX))),
                portfolioName,
                accountName,
                emptyToNull(tx.getNote())
            ));
        }
        txs.sort(Comparator.comparing(InstrumentTransaction::dateTime).reversed());

        return Optional.of(new InstrumentDetail(fileId, currency, secInfo, position, prices, txs));
    }

    public InstrumentsListReport computeInstruments(String fileId, Client client, boolean includeRetired) {
        // Pre-index taxonomy category paths per security UUID
        Map<String, List<InstrumentTaxonomyRef>> taxBySecUuid = new HashMap<>();
        for (Taxonomy tax : client.getTaxonomies()) {
            String taxName = tax.getName();
            for (Classification top : tax.getRoot().getChildren()) {
                collectSecurityTaxonomies(taxName, top, "", taxBySecUuid);
            }
        }

        List<InstrumentMetadata> list = new ArrayList<>();
        for (Security s : client.getSecurities()) {
            if (!includeRetired && s.isRetired()) {
                continue;
            }
            List<SecurityPrice> prices = s.getPrices();
            int priceCount = prices != null ? prices.size() : 0;
            LocalDate latestDate = priceCount > 0 ? prices.get(priceCount - 1).getDate() : null;
            if (latestDate == null && s.getLatest() != null) {
                latestDate = s.getLatest().getDate();
            }
            list.add(new InstrumentMetadata(
                s.getUUID(),
                s.getName(),
                emptyToNull(s.getIsin()),
                emptyToNull(s.getWkn()),
                emptyToNull(s.getTickerSymbol()),
                s.getCurrencyCode(),
                emptyToNull(s.getFeed()),
                emptyToNull(s.getFeedURL()),
                emptyToNull(s.getLatestFeed()),
                emptyToNull(s.getLatestFeedURL()),
                s.isRetired(),
                emptyToNull(s.getNote()),
                priceCount,
                latestDate,
                List.copyOf(taxBySecUuid.getOrDefault(s.getUUID(), List.of()))
            ));
        }
        list.sort(Comparator.comparing(InstrumentMetadata::name, Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER)));
        return new InstrumentsListReport(fileId, List.copyOf(list));
    }

    private static void collectSecurityTaxonomies(String taxName, Classification node, String prefix,
                                                  Map<String, List<InstrumentTaxonomyRef>> out) {
        String path = prefix.isEmpty() ? node.getName() : prefix + " / " + node.getName();
        for (Classification.Assignment a : node.getAssignments()) {
            if (a.getInvestmentVehicle() instanceof Security sec) {
                out.computeIfAbsent(sec.getUUID(), k -> new ArrayList<>())
                    .add(new InstrumentTaxonomyRef(taxName, path));
            }
        }
        for (Classification child : node.getChildren()) {
            collectSecurityTaxonomies(taxName, child, path, out);
        }
    }

    public DividendsReport computeDividends(String fileId, Client rawClient, String filter,
                                            LocalDate from, LocalDate to, String requestedCurrency) {
        String normalizedFilter = normalizeFilter(filter);
        Client client = applyFilter(rawClient, normalizedFilter);
        String currency = resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = createConverter(rawClient, currency);
        Interval interval = resolveInterval(client, from, to);

        record MonthKey(int year, int month) implements Comparable<MonthKey> {
            @Override
            public int compareTo(MonthKey o) {
                int c = Integer.compare(this.year, o.year);
                return c != 0 ? c : Integer.compare(this.month, o.month);
            }
        }

        double totalDividends = 0.0;
        double totalInterest = 0.0;
        double totalTaxes = 0.0;

        Map<MonthKey, double[]> monthAgg = new TreeMap<>(); // [div, int, tax]
        Map<Integer, double[]> yearAgg = new TreeMap<>();
        Map<String, SecurityDivAcc> secAgg = new LinkedHashMap<>();
        List<DividendPayment> payments = new ArrayList<>();

        for (Account account : client.getAccounts()) {
            for (AccountTransaction tx : account.getTransactions()) {
                AccountTransaction.Type type = tx.getType();
                if (type != AccountTransaction.Type.DIVIDENDS
                        && type != AccountTransaction.Type.INTEREST
                        && type != AccountTransaction.Type.INTEREST_CHARGE) {
                    continue;
                }
                LocalDate date = tx.getDateTime().toLocalDate();
                if (date.isBefore(interval.getStart()) || date.isAfter(interval.getEnd())) {
                    continue;
                }

                Money grossConverted = converter.convert(date, tx.getGrossValue());
                Money taxConverted = converter.convert(date, tx.getUnitSum(Transaction.Unit.Type.TAX));
                Money netConverted = converter.convert(date, tx.getMonetaryAmount());

                double gross = PpNumberUtil.money(grossConverted);
                double tax = PpNumberUtil.money(taxConverted);
                double net = PpNumberUtil.money(netConverted);

                MonthKey mk = new MonthKey(date.getYear(), date.getMonthValue());
                double[] mVals = monthAgg.computeIfAbsent(mk, k -> new double[3]);
                double[] yVals = yearAgg.computeIfAbsent(date.getYear(), k -> new double[3]);

                if (type == AccountTransaction.Type.DIVIDENDS) {
                    totalDividends += gross;
                    mVals[0] += gross;
                    yVals[0] += gross;
                    if (tx.getSecurity() != null) {
                        Security s = tx.getSecurity();
                        SecurityDivAcc acc = secAgg.computeIfAbsent(s.getUUID(),
                            k -> new SecurityDivAcc(s.getUUID(), s.getName(), emptyToNull(s.getIsin())));
                        acc.total += gross;
                        acc.count++;
                        if (acc.lastDate == null || date.isAfter(acc.lastDate)) {
                            acc.lastDate = date;
                        }
                    }
                } else if (type == AccountTransaction.Type.INTEREST) {
                    totalInterest += gross;
                    mVals[1] += gross;
                    yVals[1] += gross;
                } else {
                    totalInterest -= gross;
                    mVals[1] -= gross;
                    yVals[1] -= gross;
                }

                totalTaxes += tax;
                mVals[2] += tax;
                yVals[2] += tax;

                payments.add(new DividendPayment(
                    tx.getUUID(),
                    date,
                    tx.getSecurity() != null ? tx.getSecurity().getUUID() : null,
                    tx.getSecurity() != null ? tx.getSecurity().getName() : null,
                    account.getUUID(),
                    account.getName(),
                    type.name(),
                    round2(gross),
                    round2(tax),
                    round2(net),
                    currency,
                    PpNumberUtil.shares(tx.getShares())
                ));
            }
        }

        payments.sort(Comparator.comparing(DividendPayment::date).reversed());

        List<MonthlyEarnings> byMonth = monthAgg.entrySet().stream()
            .map(e -> {
                double[] v = e.getValue();
                return new MonthlyEarnings(
                    e.getKey().year(),
                    e.getKey().month(),
                    String.format("%04d-%02d", e.getKey().year(), e.getKey().month()),
                    round2(v[0]),
                    round2(v[1]),
                    round2(v[2]),
                    round2(v[0] + v[1] - v[2])
                );
            })
            .toList();

        List<YearlyEarnings> byYear = yearAgg.entrySet().stream()
            .map(e -> {
                double[] v = e.getValue();
                return new YearlyEarnings(
                    e.getKey(),
                    round2(v[0]),
                    round2(v[1]),
                    round2(v[2]),
                    round2(v[0] + v[1] - v[2])
                );
            })
            .toList();

        List<SecurityDividends> bySecurity = secAgg.values().stream()
            .map(a -> new SecurityDividends(a.uuid, a.name, a.isin, round2(a.total), a.count, a.lastDate))
            .sorted(Comparator.comparingDouble(SecurityDividends::totalAmount).reversed())
            .toList();

        return new DividendsReport(
            fileId,
            normalizedFilter,
            currency,
            interval.getStart(),
            interval.getEnd(),
            round2(totalDividends),
            round2(totalInterest),
            round2(totalTaxes),
            round2(totalDividends + totalInterest - totalTaxes),
            byMonth,
            byYear,
            bySecurity,
            payments
        );
    }

    private static final class SecurityDivAcc {
        final String uuid;
        final String name;
        final String isin;
        double total;
        int count;
        LocalDate lastDate;

        SecurityDivAcc(String uuid, String name, String isin) {
            this.uuid = uuid;
            this.name = name;
            this.isin = isin;
        }
    }

    public TaxonomiesReport computeTaxonomies(String fileId, Client rawClient, String filter,
                                              LocalDate asOf, String requestedCurrency) {
        String normalizedFilter = normalizeFilter(filter);
        Client client = applyFilter(rawClient, normalizedFilter);
        LocalDate date = asOf != null ? asOf : LocalDate.now();
        String currency = resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = createConverter(rawClient, currency);

        ClientSnapshot snapshot = ClientSnapshot.create(client, converter, date);
        double totalValue = PpNumberUtil.money(snapshot.getMonetaryAssets());
        Map<name.abuchen.portfolio.model.InvestmentVehicle, AssetPosition> positionsByVehicle =
            snapshot.getPositionsByVehicle();

        List<TaxonomyTree> trees = new ArrayList<>();
        for (Taxonomy taxonomy : rawClient.getTaxonomies()) {
            GroupByTaxonomy grouped = snapshot.groupByTaxonomy(taxonomy);
            AssetCategory unassignedCat = null;
            double unassigned = 0.0;
            for (AssetCategory cat : grouped.asList()) {
                if (Classification.UNASSIGNED_ID.equals(cat.getClassification().getId())) {
                    unassignedCat = cat;
                    unassigned = PpNumberUtil.money(cat.getValuation());
                }
            }

            List<TaxonomyCategoryNode> topNodes = new ArrayList<>();
            int[] colorIdx = {0};
            for (Classification child : taxonomy.getRoot().getChildren()) {
                topNodes.add(buildCategoryNode(child, positionsByVehicle, totalValue, colorIdx));
            }
            if (unassigned > 0.0 && unassignedCat != null) {
                List<TaxonomyLeafItem> unItems = toLeafItems(unassignedCat, totalValue);
                List<TaxonomyPositionItem> unPositions = toPositionItems(unassignedCat, totalValue);
                topNodes.add(new TaxonomyCategoryNode(
                    Classification.UNASSIGNED_ID,
                    "Unassigned",
                    "#94a3b8",
                    null,
                    round2(unassigned),
                    totalValue > 0 ? PpNumberUtil.weight(unassigned / totalValue) : 0.0,
                    List.of(),
                    unItems,
                    unPositions
                ));
            }

            trees.add(new TaxonomyTree(
                taxonomy.getId(),
                taxonomy.getName(),
                round2(totalValue),
                round2(unassigned),
                topNodes
            ));
        }

        return new TaxonomiesReport(fileId, normalizedFilter, currency, date, trees);
    }

    private static final int MAX_TAXONOMY_HISTORY_POINTS = 140;

    public Optional<TaxonomyHistoryReport> computeTaxonomyHistory(String fileId, Client rawClient,
                                                                  String taxonomyId, String filter,
                                                                  LocalDate from, LocalDate to,
                                                                  String requestedCurrency) {
        Taxonomy taxonomy = rawClient.getTaxonomy(taxonomyId);
        if (taxonomy == null) {
            return Optional.empty();
        }
        String normalizedFilter = normalizeFilter(filter);
        Client client = applyFilter(rawClient, normalizedFilter);
        String currency = resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = createConverter(rawClient, currency);
        Interval interval = resolveInterval(client, from, to);

        List<LocalDate> sampleDates = sampleDates(interval.getStart(), interval.getEnd(), MAX_TAXONOMY_HISTORY_POINTS);

        // Track top-level categories in taxonomy order + optional Unassigned
        record CatMeta(String id, String name, String color) {}
        Map<String, CatMeta> metaById = new LinkedHashMap<>();
        int colorIdx = 0;
        for (Classification child : taxonomy.getRoot().getChildren()) {
            String color = child.getColor() != null && !child.getColor().isBlank()
                ? child.getColor()
                : FALLBACK_COLORS[colorIdx % FALLBACK_COLORS.length];
            metaById.put(child.getId(), new CatMeta(child.getId(), child.getName(), color));
            colorIdx++;
        }

        // Map every descendant classification ID to its top-level category ID so GroupByTaxonomy leaf buckets roll up cleanly
        Map<String, String> toTopLevelId = new HashMap<>();
        for (Classification top : taxonomy.getRoot().getChildren()) {
            mapDescendantsToTop(top, top.getId(), toTopLevelId);
        }

        Map<String, double[]> seriesByTopId = new LinkedHashMap<>();
        for (String topId : metaById.keySet()) {
            seriesByTopId.put(topId, new double[sampleDates.size()]);
        }
        double[] unassignedSeries = new double[sampleDates.size()];
        boolean hasNonZeroUnassigned = false;

        for (int i = 0; i < sampleDates.size(); i++) {
            LocalDate d = sampleDates.get(i);
            ClientSnapshot snap = ClientSnapshot.create(client, converter, d);
            GroupByTaxonomy grouped = snap.groupByTaxonomy(taxonomy);
            for (AssetCategory cat : grouped.asList()) {
                double val = PpNumberUtil.money(cat.getValuation());
                if (val <= 0.0) continue;
                String clsId = cat.getClassification().getId();
                if (Classification.UNASSIGNED_ID.equals(clsId)) {
                    unassignedSeries[i] += val;
                    hasNonZeroUnassigned = true;
                } else {
                    String topId = toTopLevelId.getOrDefault(clsId, clsId);
                    double[] arr = seriesByTopId.get(topId);
                    if (arr != null) {
                        arr[i] += val;
                    } else {
                        unassignedSeries[i] += val;
                        hasNonZeroUnassigned = true;
                    }
                }
            }
        }

        List<TaxonomyHistoryCategory> categories = new ArrayList<>();
        for (Map.Entry<String, double[]> entry : seriesByTopId.entrySet()) {
            double[] arr = entry.getValue();
            boolean anyPositive = false;
            List<Double> vals = new ArrayList<>(arr.length);
            for (double v : arr) {
                double r = round2(v);
                if (r > 0.0) anyPositive = true;
                vals.add(r);
            }
            if (!anyPositive) continue;
            CatMeta meta = metaById.get(entry.getKey());
            categories.add(new TaxonomyHistoryCategory(meta.id(), meta.name(), meta.color(), vals));
        }

        // Sort categories by latest value descending (largest stack at bottom)
        categories.sort((a, b) -> {
            double la = a.values().isEmpty() ? 0.0 : a.values().get(a.values().size() - 1);
            double lb = b.values().isEmpty() ? 0.0 : b.values().get(b.values().size() - 1);
            return Double.compare(lb, la);
        });

        if (hasNonZeroUnassigned) {
            List<Double> uVals = new ArrayList<>(unassignedSeries.length);
            for (double v : unassignedSeries) {
                uVals.add(round2(v));
            }
            categories.add(new TaxonomyHistoryCategory(
                Classification.UNASSIGNED_ID, "Unassigned", "#94a3b8", uVals));
        }

        return Optional.of(new TaxonomyHistoryReport(
            fileId,
            normalizedFilter,
            taxonomy.getId(),
            taxonomy.getName(),
            currency,
            interval.getStart(),
            interval.getEnd(),
            sampleDates,
            categories
        ));
    }

    private static void mapDescendantsToTop(Classification node, String topId, Map<String, String> out) {
        out.put(node.getId(), topId);
        for (Classification child : node.getChildren()) {
            mapDescendantsToTop(child, topId, out);
        }
    }

    private static List<LocalDate> sampleDates(LocalDate start, LocalDate end, int maxPoints) {
        long totalDays = java.time.temporal.ChronoUnit.DAYS.between(start, end);
        if (totalDays <= 0) {
            return List.of(start);
        }
        int steps = (int) Math.min(totalDays, Math.max(1, maxPoints - 1));
        List<LocalDate> result = new ArrayList<>(steps + 1);
        for (int i = 0; i <= steps; i++) {
            long offsetDays = Math.round((double) totalDays * i / steps);
            LocalDate d = start.plusDays(offsetDays);
            if (result.isEmpty() || !result.get(result.size() - 1).equals(d)) {
                result.add(d);
            }
        }
        if (!result.get(result.size() - 1).equals(end)) {
            result.add(end);
        }
        return result;
    }

    private TaxonomyCategoryNode buildCategoryNode(
            Classification cls,
            Map<name.abuchen.portfolio.model.InvestmentVehicle, AssetPosition> positionsByVehicle,
            double totalValue,
            int[] colorIdx) {
        List<TaxonomyCategoryNode> children = new ArrayList<>();
        for (Classification child : cls.getChildren()) {
            children.add(buildCategoryNode(child, positionsByVehicle, totalValue, colorIdx));
        }

        // Accumulate direct assignments on this classification node, splitting by PP assignment weight
        Map<String, Double> directValuesByUuid = new LinkedHashMap<>();
        Map<String, AssetPosition> posRefByUuid = new HashMap<>();
        for (Classification.Assignment assignment : cls.getAssignments()) {
            AssetPosition basePos = positionsByVehicle.get(assignment.getInvestmentVehicle());
            if (basePos == null) continue;
            double baseVal = PpNumberUtil.money(basePos.getValuation());
            if (baseVal <= 0.0) continue;
            double fraction = (double) assignment.getWeight() / Classification.ONE_HUNDRED_PERCENT;
            double allocatedVal = baseVal * fraction;
            if (allocatedVal <= 0.0) continue;
            String uuid = basePos.getInvestmentVehicle().getUUID();
            directValuesByUuid.merge(uuid, allocatedVal, Double::sum);
            posRefByUuid.putIfAbsent(uuid, basePos);
        }

        List<TaxonomyLeafItem> items = new ArrayList<>();
        List<TaxonomyPositionItem> positions = new ArrayList<>();
        double directValue = 0.0;
        for (Map.Entry<String, Double> entry : directValuesByUuid.entrySet()) {
            String uuid = entry.getKey();
            double val = entry.getValue();
            directValue += val;
            AssetPosition pos = posRefByUuid.get(uuid);
            Security sec = pos.getSecurity();
            boolean isSec = sec != null;
            double roundedVal = round2(val);
            double w = totalValue > 0 ? PpNumberUtil.weight(val / totalValue) : 0.0;
            items.add(new TaxonomyLeafItem(
                isSec ? "SECURITY" : "ACCOUNT",
                uuid,
                pos.getDescription(),
                roundedVal,
                w
            ));
            positions.add(new TaxonomyPositionItem(
                uuid,
                uuid,
                pos.getDescription(),
                isSec ? emptyToNull(sec.getTickerSymbol()) : null,
                isSec ? "security" : "account",
                roundedVal,
                w
            ));
        }
        items.sort(Comparator.comparingDouble(TaxonomyLeafItem::value).reversed());
        positions.sort(Comparator.comparingDouble(TaxonomyPositionItem::marketValue).reversed());

        double childrenValue = children.stream().mapToDouble(TaxonomyCategoryNode::actualValue).sum();
        double actualValue = directValue + childrenValue;
        double actualWeight = totalValue > 0 ? PpNumberUtil.weight(actualValue / totalValue) : 0.0;
        Double targetWeight = cls.getWeight() > 0
            ? PpNumberUtil.weight((double) cls.getWeight() / Classification.ONE_HUNDRED_PERCENT)
            : null;
        String color = cls.getColor() != null && !cls.getColor().isBlank()
            ? cls.getColor()
            : FALLBACK_COLORS[(colorIdx[0]++) % FALLBACK_COLORS.length];

        return new TaxonomyCategoryNode(
            cls.getId(),
            cls.getName(),
            color,
            targetWeight,
            round2(actualValue),
            actualWeight,
            children,
            items,
            positions
        );
    }

    private List<TaxonomyLeafItem> toLeafItems(AssetCategory cat, double totalValue) {
        List<TaxonomyLeafItem> items = new ArrayList<>();
        for (AssetPosition pos : cat.getPositions()) {
            double val = PpNumberUtil.money(pos.getValuation());
            if (val <= 0.0) continue;
            boolean isSec = pos.getSecurity() != null;
            items.add(new TaxonomyLeafItem(
                isSec ? "SECURITY" : "ACCOUNT",
                pos.getInvestmentVehicle().getUUID(),
                pos.getDescription(),
                round2(val),
                totalValue > 0 ? PpNumberUtil.weight(val / totalValue) : 0.0
            ));
        }
        items.sort(Comparator.comparingDouble(TaxonomyLeafItem::value).reversed());
        return items;
    }

    private List<TaxonomyPositionItem> toPositionItems(AssetCategory cat, double totalValue) {
        List<TaxonomyPositionItem> positions = new ArrayList<>();
        for (AssetPosition pos : cat.getPositions()) {
            double val = PpNumberUtil.money(pos.getValuation());
            if (val <= 0.0) continue;
            Security sec = pos.getSecurity();
            boolean isSec = sec != null;
            String uuid = pos.getInvestmentVehicle().getUUID();
            positions.add(new TaxonomyPositionItem(
                uuid,
                uuid,
                pos.getDescription(),
                isSec ? emptyToNull(sec.getTickerSymbol()) : null,
                isSec ? "security" : "account",
                round2(val),
                totalValue > 0 ? PpNumberUtil.weight(val / totalValue) : 0.0
            ));
        }
        positions.sort(Comparator.comparingDouble(TaxonomyPositionItem::marketValue).reversed());
        return positions;
    }

    public TransactionsPage computeTransactions(String fileId, Client rawClient, String filter,
                                                LocalDate from, LocalDate to, String requestedCurrency,
                                                Set<String> types, String securityUuid, String search,
                                                int limit, int offset) {
        return computeTransactions(
            fileId, rawClient, filter, from, to, requestedCurrency, types, securityUuid, search,
            "date", "desc", limit, offset);
    }

    public TransactionsPage computeTransactions(String fileId, Client rawClient, String filter,
                                                LocalDate from, LocalDate to, String requestedCurrency,
                                                Set<String> types, String securityUuid, String search,
                                                String sortBy, String sortDir,
                                                int limit, int offset) {
        String normalizedFilter = normalizeFilter(filter);
        Client client = applyFilter(rawClient, normalizedFilter);
        String currency = resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = createConverter(rawClient, currency);

        String searchLower = search != null && !search.isBlank() ? search.trim().toLowerCase(Locale.ROOT) : null;
        List<TransactionItem> all = new ArrayList<>();

        for (TransactionPair<?> pair : client.getAllTransactions()) {
            Transaction tx = pair.getTransaction();
            LocalDate date = tx.getDateTime().toLocalDate();
            if (from != null && date.isBefore(from)) continue;
            if (to != null && date.isAfter(to)) continue;

            String source;
            String typeName;
            String portfolioUuid = null;
            String portfolioName = null;
            String accountUuid = null;
            String accountName = null;

            if (tx instanceof PortfolioTransaction pt) {
                source = "PORTFOLIO";
                typeName = pt.getType().name();
                if (pair.getOwner() instanceof Portfolio p) {
                    portfolioUuid = p.getUUID();
                    portfolioName = p.getName();
                    if (p.getReferenceAccount() != null) {
                        accountUuid = p.getReferenceAccount().getUUID();
                        accountName = p.getReferenceAccount().getName();
                    }
                }
            } else if (tx instanceof AccountTransaction at) {
                source = "ACCOUNT";
                typeName = at.getType().name();
                if (pair.getOwner() instanceof Account a) {
                    accountUuid = a.getUUID();
                    accountName = a.getName();
                }
            } else {
                continue;
            }

            if (types != null && !types.isEmpty() && !types.contains(typeName)) {
                continue;
            }

            Security sec = tx.getSecurity();
            if (securityUuid != null && !securityUuid.isBlank()) {
                if (sec == null || !securityUuid.equals(sec.getUUID())) {
                    continue;
                }
            }

            if (searchLower != null) {
                boolean matches = containsIgnoreCase(sec != null ? sec.getName() : null, searchLower)
                    || containsIgnoreCase(sec != null ? sec.getIsin() : null, searchLower)
                    || containsIgnoreCase(portfolioName, searchLower)
                    || containsIgnoreCase(accountName, searchLower)
                    || containsIgnoreCase(tx.getNote(), searchLower);
                if (!matches) continue;
            }

            double amount = PpNumberUtil.money(tx.getMonetaryAmount());
            double amountInReporting = PpNumberUtil.money(converter.convert(date, tx.getMonetaryAmount()));
            double shares = PpNumberUtil.shares(tx.getShares());
            Double price = shares > 0.0 ? round4(amount / shares) : null;

            all.add(new TransactionItem(
                tx.getUUID(),
                date,
                tx.getDateTime().atOffset(ZoneOffset.UTC).toString(),
                source,
                typeName,
                round2(amount),
                tx.getCurrencyCode(),
                round2(amountInReporting),
                shares,
                price,
                round2(PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.FEE))),
                round2(PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.TAX))),
                sec != null ? sec.getUUID() : null,
                sec != null ? sec.getName() : null,
                sec != null ? emptyToNull(sec.getIsin()) : null,
                portfolioUuid,
                portfolioName,
                accountUuid,
                accountName,
                emptyToNull(tx.getNote())
            ));
        }

        all.sort(buildTransactionComparator(sortBy, sortDir));

        int totalCount = all.size();
        int safeOffset = Math.max(0, Math.min(offset, totalCount));
        int safeLimit = Math.max(1, Math.min(limit, 1000));
        int endIdx = Math.min(totalCount, safeOffset + safeLimit);
        List<TransactionItem> page = all.subList(safeOffset, endIdx);

        return new TransactionsPage(fileId, normalizedFilter, currency, totalCount, safeLimit, safeOffset, List.copyOf(page));
    }

    private static Comparator<TransactionItem> buildTransactionComparator(String sortBy, String sortDir) {
        String key = (sortBy == null || sortBy.isBlank()) ? "date" : sortBy.trim().toLowerCase(Locale.ROOT);
        String dir = (sortDir == null || sortDir.isBlank()) ? "desc" : sortDir.trim().toLowerCase(Locale.ROOT);
        boolean ascending = switch (dir) {
            case "asc" -> true;
            case "desc" -> false;
            default -> throw new IllegalArgumentException(
                "Invalid sortDir '" + sortDir + "'. Expected 'asc' or 'desc'.");
        };

        Comparator<String> ciNullsLast = Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER);
        Comparator<TransactionItem> primary = switch (key) {
            case "date" -> Comparator.comparing(TransactionItem::dateTime);
            case "type" -> Comparator.comparing(TransactionItem::type, ciNullsLast);
            case "security" -> Comparator.comparing(TransactionItem::securityName, ciNullsLast);
            case "account" -> Comparator.comparing(
                tx -> tx.portfolioName() != null ? tx.portfolioName() : tx.accountName(),
                ciNullsLast);
            case "shares" -> Comparator.comparingDouble(TransactionItem::shares);
            case "amount" -> Comparator.comparingDouble(TransactionItem::amountInReportingCurrency);
            case "fees" -> Comparator.comparingDouble(TransactionItem::fees);
            case "taxes" -> Comparator.comparingDouble(TransactionItem::taxes);
            default -> throw new IllegalArgumentException(
                "Invalid sortBy '" + sortBy
                    + "'. Expected one of: date, type, security, account, shares, amount, fees, taxes.");
        };

        Comparator<TransactionItem> ordered = ascending ? primary : primary.reversed();
        return ordered
            .thenComparing(TransactionItem::dateTime, Comparator.reverseOrder())
            .thenComparing(TransactionItem::uuid, Comparator.nullsLast(Comparator.naturalOrder()));
    }

    public QuoteRefreshCoreResult refreshQuotes(Client client) {
        int updated = 0;
        int failed = 0;
        int skipped = 0;
        List<String> errors = new ArrayList<>();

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
            try {
                QuoteFeedData data = feed.getHistoricalQuotes(security, true);
                if (!data.getErrors().isEmpty()) {
                    failed++;
                    errors.add(security.getName() + ": " + data.getErrors().get(0).getMessage());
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
                errors.add(security.getName() + ": " + e.getMessage());
            }
        }

        return new QuoteRefreshCoreResult(updated, failed, skipped, errors);
    }

    public TradesReport computeTrades(String fileId, Client rawClient, String filter,
                                      String requestedCurrency, String statusFilter,
                                      String securityUuid, String sortBy, String sortDir) {
        String normalizedFilter = normalizeFilter(filter);
        Client client = applyFilter(rawClient, normalizedFilter);
        String currency = resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = createConverter(rawClient, currency);

        String normalizedStatus = (statusFilter == null || statusFilter.isBlank())
            ? "all"
            : statusFilter.trim().toLowerCase(Locale.ROOT);
        if (!Set.of("all", "open", "closed").contains(normalizedStatus)) {
            throw new IllegalArgumentException(
                "Invalid status '" + statusFilter + "'. Expected one of: all, open, closed.");
        }

        List<Security> targetSecurities;
        if (securityUuid != null && !securityUuid.isBlank()) {
            String targetUuid = securityUuid.trim();
            targetSecurities = client.getSecurities().stream()
                .filter(s -> targetUuid.equals(s.getUUID()))
                .toList();
        } else {
            targetSecurities = client.getSecurities();
        }

        TradeCollector collector = new TradeCollector(client, converter);
        List<TradeItem> items = new ArrayList<>();
        List<String> warnings = new ArrayList<>();

        for (Security security : targetSecurities) {
            try {
                List<Trade> collected = collector.collect(security);
                int idx = 0;
                for (Trade trade : collected) {
                    boolean closed = trade.isClosed();
                    if ("open".equals(normalizedStatus) && closed) {
                        idx++;
                        continue;
                    }
                    if ("closed".equals(normalizedStatus) && !closed) {
                        idx++;
                        continue;
                    }

                    LocalDate entryDate = trade.getStart().toLocalDate();
                    LocalDate exitDate = trade.getEnd().map(dt -> dt.toLocalDate()).orElse(null);
                    Portfolio portfolio = trade.getPortfolio();
                    String portfolioUuid = portfolio != null ? portfolio.getUUID() : "none";
                    String portfolioName = portfolio != null ? portfolio.getName() : null;
                    String id = security.getUUID() + ":" + portfolioUuid + ":" + entryDate + ":"
                        + (exitDate != null ? exitDate : "open") + ":" + idx;

                    items.add(new TradeItem(
                        id,
                        security.getUUID(),
                        security.getName(),
                        emptyToNull(security.getTickerSymbol()),
                        portfolioName,
                        closed ? "CLOSED" : "OPEN",
                        PpNumberUtil.shares(trade.getShares()),
                        entryDate,
                        exitDate,
                        trade.getHoldingPeriod(),
                        round2(PpNumberUtil.money(trade.getEntryValue())),
                        round2(PpNumberUtil.money(trade.getExitValue())),
                        round2(PpNumberUtil.money(trade.getProfitLoss())),
                        PpNumberUtil.rate(trade.getReturn()),
                        PpNumberUtil.rate(trade.getIRR()),
                        currency
                    ));
                    idx++;
                }
            } catch (TradeCollectorException e) {
                warnings.add(security.getName() + ": " + e.getReason().name());
            }
        }

        items.sort(buildTradeComparator(sortBy, sortDir));

        int total = items.size();
        int openCount = 0;
        int closedCount = 0;
        int winningCount = 0;
        int losingCount = 0;
        double totalProfitLoss = 0.0;
        double returnSum = 0.0;
        int returnCount = 0;
        long holdingDaysSum = 0L;

        for (TradeItem t : items) {
            if ("CLOSED".equals(t.status())) {
                closedCount++;
            } else {
                openCount++;
            }
            if (t.profitLoss() > 0.0) {
                winningCount++;
            } else if (t.profitLoss() < 0.0) {
                losingCount++;
            }
            totalProfitLoss += t.profitLoss();
            if (t.returnPct() != null) {
                returnSum += t.returnPct();
                returnCount++;
            }
            holdingDaysSum += t.holdingPeriodDays();
        }

        Double winRate = total > 0 ? PpNumberUtil.rate((double) winningCount / total) : null;
        Double avgReturn = returnCount > 0 ? PpNumberUtil.rate(returnSum / returnCount) : null;
        Double avgHoldingDays = total > 0 ? round2((double) holdingDaysSum / total) : null;

        TradesSummary summary = new TradesSummary(
            total,
            openCount,
            closedCount,
            winningCount,
            losingCount,
            winRate,
            round2(totalProfitLoss),
            avgReturn,
            avgHoldingDays
        );

        return new TradesReport(fileId, normalizedFilter, currency, normalizedStatus, summary, List.copyOf(items), warnings);
    }

    private static Comparator<TradeItem> buildTradeComparator(String sortBy, String sortDir) {
        String key = (sortBy == null || sortBy.isBlank()) ? "entryDate" : sortBy.trim();
        String dir = (sortDir == null || sortDir.isBlank()) ? "desc" : sortDir.trim().toLowerCase(Locale.ROOT);
        boolean ascending = switch (dir) {
            case "asc" -> true;
            case "desc" -> false;
            default -> throw new IllegalArgumentException(
                "Invalid sortDir '" + sortDir + "'. Expected 'asc' or 'desc'.");
        };

        Comparator<String> ciOrdered = Comparator.nullsLast(
            ascending ? String.CASE_INSENSITIVE_ORDER : String.CASE_INSENSITIVE_ORDER.reversed());
        Comparator<Double> dblOrdered = Comparator.nullsLast(
            ascending ? Comparator.<Double>naturalOrder() : Comparator.<Double>reverseOrder());
        Comparator<LocalDate> dateOrdered = Comparator.nullsLast(
            ascending ? Comparator.<LocalDate>naturalOrder() : Comparator.<LocalDate>reverseOrder());

        Comparator<TradeItem> ordered = switch (key) {
            case "entryDate" -> Comparator.comparing(TradeItem::entryDate, dateOrdered);
            case "exitDate" -> Comparator.comparing(TradeItem::exitDate, dateOrdered);
            case "security" -> Comparator.comparing(TradeItem::securityName, ciOrdered);
            case "shares" -> ascending
                ? Comparator.comparingDouble(TradeItem::shares)
                : Comparator.comparingDouble(TradeItem::shares).reversed();
            case "entryValue" -> ascending
                ? Comparator.comparingDouble(TradeItem::entryValue)
                : Comparator.comparingDouble(TradeItem::entryValue).reversed();
            case "exitValue" -> ascending
                ? Comparator.comparingDouble(TradeItem::exitValue)
                : Comparator.comparingDouble(TradeItem::exitValue).reversed();
            case "profitLoss" -> ascending
                ? Comparator.comparingDouble(TradeItem::profitLoss)
                : Comparator.comparingDouble(TradeItem::profitLoss).reversed();
            case "returnPct" -> Comparator.comparing(TradeItem::returnPct, dblOrdered);
            case "irr" -> Comparator.comparing(TradeItem::irr, dblOrdered);
            case "holdingPeriodDays" -> ascending
                ? Comparator.comparingLong(TradeItem::holdingPeriodDays)
                : Comparator.comparingLong(TradeItem::holdingPeriodDays).reversed();
            default -> throw new IllegalArgumentException(
                "Invalid sortBy '" + sortBy
                    + "'. Expected one of: entryDate, exitDate, security, shares, entryValue, exitValue, profitLoss, returnPct, irr, holdingPeriodDays.");
        };

        return ordered
            .thenComparing(TradeItem::entryDate, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(TradeItem::id);
    }

    private static String normalizeFilter(String filter) {
        return (filter == null || filter.isBlank()) ? "all" : filter.trim();
    }

    private static String emptyToNull(String value) {
        return (value == null || value.isBlank()) ? null : value;
    }

    private static boolean containsIgnoreCase(String value, String lowerNeedle) {
        return value != null && value.toLowerCase(Locale.ROOT).contains(lowerNeedle);
    }

    private static double round2(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    private static double round4(double value) {
        return Math.round(value * 10000.0) / 10000.0;
    }
}
