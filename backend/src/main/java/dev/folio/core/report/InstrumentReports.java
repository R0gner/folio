package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.ClientViews;
import dev.folio.core.FeedSettings;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.PriceChange;
import dev.folio.core.PriceRange;
import dev.folio.core.QuoteCompleteness;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.CoreModels.InstrumentDetail;
import dev.folio.core.model.CoreModels.InstrumentMetadata;
import dev.folio.core.model.CoreModels.InstrumentPosition;
import dev.folio.core.model.CoreModels.InstrumentTaxonomyRef;
import dev.folio.core.model.CoreModels.InstrumentTransaction;
import dev.folio.core.model.CoreModels.InstrumentsListReport;
import dev.folio.core.model.CoreModels.PricePoint;
import dev.folio.core.model.CoreModels.SecurityEventInfo;
import dev.folio.core.model.CoreModels.SecurityInfo;
import dev.folio.core.model.CoreModels.SecurityRisk;
import dev.folio.core.report.ReportSupport.SharePrice;
import dev.folio.core.report.ReportSupport.TxOwner;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.CostMethod;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.PortfolioTransferEntry;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityEvent;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.TaxesAndFees;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Quote;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceRecord;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import name.abuchen.portfolio.util.Interval;

/** Security master data list and the per-security detail (position, prices, transactions). */
public final class InstrumentReports {

    private InstrumentReports() {}

    public static Optional<InstrumentDetail> detail(String fileId, Client rawClient, String securityUuid,
                                                    String filter, LocalDate from, LocalDate to,
                                                    String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Client client = scope.client();
        Security security = rawClient.getSecurities().stream()
            .filter(s -> securityUuid.equals(s.getUUID()))
            .findFirst()
            .orElse(null);
        if (security == null) {
            return Optional.empty();
        }
        Interval interval = scope.interval(from, to);

        PriceChange price = PriceChange.of(security, interval.getEnd());
        String feed = blankToNull(security.getFeed());
        String latestFeed = blankToNull(security.getLatestFeed());
        SecurityInfo secInfo = new SecurityInfo(
            security.getUUID(),
            security.getName(),
            blankToNull(security.getIsin()),
            blankToNull(security.getWkn()),
            blankToNull(security.getTickerSymbol()),
            security.getCurrencyCode(),
            feed,
            feed != null ? blankToNull(QuoteSourceCatalog.feedName(feed)) : null,
            latestFeed,
            latestFeed != null ? blankToNull(QuoteSourceCatalog.feedName(latestFeed)) : null,
            blankToNull(security.getTargetCurrencyCode()),
            blankToNull(security.getCalendar()),
            blankToNull(security.getNote()),
            security.isRetired(),
            price.latestValue(),
            price.latestDate(),
            price.pct(),
            price.previousDate()
        );

        // Indices (PP: securities without currency) have no quote currency to convert into.
        CurrencyConverter toSecurityCurrency = security.getCurrencyCode() != null
            ? scope.converter().with(security.getCurrencyCode())
            : null;

        // The position block covers all time like Holdings; the period only selects prices and bookings.
        Interval positionInterval = ClientViews.allTime(client, LocalDate.now());
        LazySecurityPerformanceSnapshot secPerf =
            LazySecurityPerformanceSnapshot.create(client, scope.converter(), positionInterval);
        Optional<LazySecurityPerformanceRecord> recOpt = secPerf.getRecord(security);

        InstrumentPosition position;
        if (recOpt.isPresent()) {
            LazySecurityPerformanceRecord rec = recOpt.get();
            long scaledShares = rec.getSharesHeld();
            double costBasis = PpNumberUtil.money(rec.getCost(CostMethod.FIFO, TaxesAndFees.INCLUDED));
            Quote avgQuote = scaledShares > 0L
                ? rec.getCostPerSharesHeld(CostMethod.FIFO, TaxesAndFees.INCLUDED)
                : null;
            Double avgInSecurityCurrency = null;
            if (scaledShares > 0L && toSecurityCurrency != null) {
                // Converted booking by booking like PP's price chart, not the average at one rate.
                LazySecurityPerformanceRecord quoted = scope.currency().equals(security.getCurrencyCode())
                    ? rec
                    : LazySecurityPerformanceSnapshot.create(client, toSecurityCurrency, positionInterval)
                        .getRecord(security).orElseThrow();
                avgInSecurityCurrency = PpNumberUtil.quote(
                    quoted.getCostPerSharesHeld(CostMethod.FIFO, TaxesAndFees.INCLUDED));
            }
            position = new InstrumentPosition(
                PpNumberUtil.shares(scaledShares),
                round2(PpNumberUtil.money(rec.getMarketValue())),
                round2(costBasis),
                PpNumberUtil.quote(avgQuote),
                avgInSecurityCurrency,
                round2(PpNumberUtil.money(rec.getCapitalGainsOnHoldings(CostMethod.FIFO))),
                // Without a quote PP values the position from its bookings: no gain percentage to show.
                costBasis != 0.0 && price.latest() != null
                    ? PpNumberUtil.rate(rec.getCapitalGainsOnHoldingsPercent(CostMethod.FIFO))
                    : null,
                round2(PpNumberUtil.money(rec.getRealizedCapitalGains(CostMethod.FIFO).getCapitalGains())),
                round2(PpNumberUtil.money(rec.getSumOfDividends())),
                PpNumberUtil.rate(rec.getIrr()),
                PpNumberUtil.rate(rec.getTrueTimeWeightedRateOfReturn())
            );
        } else {
            position = new InstrumentPosition(0.0, 0.0, 0.0, 0.0, null, 0.0, null, 0.0, 0.0, null, null);
        }

        SecurityRisk risk = LazySecurityPerformanceSnapshot.create(client, scope.converter(), interval)
            .getRecord(security).map(rec -> RiskReports.ofSecurity(rec, interval)).orElse(null);

        // Like PP's price chart: the latest quote ends the line. "Max" of a security without bookings is its whole
        // history, whenever the file's first booking was.
        boolean wholeHistory = from == null && client.getAllTransactions().stream()
            .noneMatch(pair -> pair.getTransaction().getSecurity() != null
                && securityUuid.equals(pair.getTransaction().getSecurity().getUUID()));
        List<PricePoint> prices = security.getPricesIncludingLatest().stream()
            .filter(p -> (wholeHistory || !p.getDate().isBefore(interval.getStart())) && !p.getDate().isAfter(interval.getEnd()))
            .map(p -> new PricePoint(p.getDate(), PpNumberUtil.quoteValue(p.getValue())))
            .toList();

        List<InstrumentTransaction> txs = new ArrayList<>();
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            Transaction tx = pair.getTransaction();
            if (tx.getSecurity() == null || !securityUuid.equals(tx.getSecurity().getUUID())) {
                continue;
            }
            LocalDate txDate = tx.getDateTime().toLocalDate();
            if (!interval.contains(txDate)) {
                continue;
            }
            TxOwner owner = TxOwner.of(pair);
            if (owner == null) {
                continue;
            }

            double shares = PpNumberUtil.shares(tx.getShares());
            double amount = PpNumberUtil.money(tx.getMonetaryAmount());
            SharePrice sharePrice = SharePrice.of(tx, scope.converter());
            // Execution price as PP shows it (gross value per share, forex unit honored), in the
            // security's quote currency so it sits on the same axis as the price history.
            Double grossPricePerShare = null;
            if (toSecurityCurrency != null && tx instanceof PortfolioTransaction ptx && ptx.getShares() > 0) {
                double q = PpNumberUtil.quote(ptx.getGrossPricePerShare(toSecurityCurrency));
                grossPricePerShare = q > 0.0 ? q : null;
            }

            txs.add(new InstrumentTransaction(
                tx.getUUID(),
                txDate,
                ReportSupport.dateTime(tx),
                owner.type(),
                round2(amount),
                tx.getCurrencyCode(),
                shares,
                sharePrice.booked(),
                sharePrice.paid(),
                sharePrice.paidCurrency(),
                ReportSupport.fxRate(tx),
                grossPricePerShare,
                ReportSupport.fees(tx),
                ReportSupport.taxes(tx),
                owner.portfolioName(),
                owner.accountName(),
                tx.getCrossEntry() instanceof PortfolioTransferEntry transfer
                    ? ((Portfolio) transfer.getCrossOwner(tx)).getName() : null,
                blankToNull(tx.getNote()),
                ReportSupport.exDate(tx),
                blankToNull(tx.getSource())
            ));
        }
        txs.sort(Comparator.comparing(InstrumentTransaction::dateTime).reversed());

        List<SecurityEventInfo> events = security.getEvents().stream()
            .sorted(Comparator.comparing(SecurityEvent::getDate).reversed())
            .map(e -> new SecurityEventInfo(e.getDate(), e.getType().name(), blankToNull(e.getDetails())))
            .toList();
        return Optional.of(new InstrumentDetail(fileId, scope.currency(), secInfo, position, prices, txs, events,
            PriceRange.allTime(security, interval.getEnd()), PriceRange.in(security, interval), risk,
            QuoteCompleteness.of(security)));
    }

    public static InstrumentsListReport list(String fileId, Client client, boolean includeRetired) {
        // Pre-index taxonomy category paths per security UUID
        Map<String, List<InstrumentTaxonomyRef>> taxBySecUuid = new HashMap<>();
        for (Taxonomy tax : client.getTaxonomies()) {
            String taxName = tax.getName();
            for (Classification top : ClientViews.children(tax.getRoot())) {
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
                blankToNull(s.getIsin()),
                blankToNull(s.getWkn()),
                blankToNull(s.getTickerSymbol()),
                s.getCurrencyCode(),
                blankToNull(s.getFeed()),
                blankToNull(s.getFeedURL()),
                blankToNull(s.getLatestFeed()),
                blankToNull(s.getLatestFeedURL()),
                FeedSettings.read(s),
                s.isRetired(),
                blankToNull(s.getNote()),
                priceCount,
                latestDate,
                List.copyOf(taxBySecUuid.getOrDefault(s.getUUID(), List.of())),
                blankToNull(s.getTargetCurrencyCode()),
                blankToNull(s.getCalendar())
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
        for (Classification child : ClientViews.children(node)) {
            collectSecurityTaxonomies(taxName, child, path, out);
        }
    }
}
