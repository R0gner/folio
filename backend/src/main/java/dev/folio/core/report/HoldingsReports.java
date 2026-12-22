package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.ClientViews;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.CashHoldingItem;
import dev.folio.core.model.CoreModels.HoldingGroup;
import dev.folio.core.model.CoreModels.HoldingItem;
import dev.folio.core.model.CoreModels.HoldingsGrouping;
import dev.folio.core.model.CoreModels.HoldingsReport;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.CostMethod;
import name.abuchen.portfolio.model.InvestmentVehicle;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.TaxesAndFees;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.MutableMoney;
import name.abuchen.portfolio.money.Quote;
import name.abuchen.portfolio.snapshot.AccountSnapshot;
import name.abuchen.portfolio.snapshot.AssetCategory;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.PortfolioSnapshot;
import name.abuchen.portfolio.snapshot.SecurityPosition;
import name.abuchen.portfolio.snapshot.filter.ReadOnlyAccount;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceRecord;
import name.abuchen.portfolio.snapshot.security.LazySecurityPerformanceSnapshot;
import name.abuchen.portfolio.util.Interval;

/** Security positions (FIFO cost basis, gains, TTWROR, IRR) and cash balances as of a date. */
public final class HoldingsReports {

    private static final Comparator<HoldingItem> ITEM_ORDER = Comparator.comparing(HoldingItem::closed)
        .thenComparing(Comparator.comparingDouble(HoldingItem::marketValue).reversed())
        .thenComparing(Comparator.comparingDouble((HoldingItem h) -> Math.abs(h.totalGain())).reversed());

    private HoldingsReports() {}

    /** @param groupBy id of a classification to group by as well, or null; empty when the file does not have it */
    public static Optional<HoldingsReport> holdings(String fileId, Client rawClient, String filter, LocalDate asOf,
                                                    String requestedCurrency, boolean includeZero, String groupBy) {
        Taxonomy taxonomy = groupBy != null ? rawClient.getTaxonomy(groupBy) : null;
        if (groupBy != null && taxonomy == null) {
            return Optional.empty();
        }
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Client client = scope.client();
        LocalDate date = asOf != null ? asOf : LocalDate.now();

        ClientSnapshot snapshot = ClientSnapshot.create(client, scope.converter(), date);
        double totalValue = PpNumberUtil.money(snapshot.getMonetaryAssets());
        double securitiesValue = PpNumberUtil.money(snapshot.getJointPortfolio().getValue());
        double cashValue = ReportSupport.cashValue(snapshot);

        Interval fullInterval = ClientViews.allTime(client, date);
        LazySecurityPerformanceSnapshot secPerf =
            LazySecurityPerformanceSnapshot.create(client, scope.converter(), fullInterval);

        // PP's consistency check flags a depot whose shares of a security went negative (sold more than held);
        // such a position stays in the list (PP values it too) and is marked instead of silently dropping out.
        Set<String> negativeInDepot = new HashSet<>();
        for (PortfolioSnapshot ps : snapshot.getPortfolios()) {
            for (SecurityPosition pos : ps.getPositions()) {
                if (pos.getShares() < 0L) negativeInDepot.add(pos.getSecurity().getUUID());
            }
        }

        List<HoldingItem> holdings = new ArrayList<>();
        for (LazySecurityPerformanceRecord rec : secPerf.getRecords()) {
            long scaledShares = rec.getSharesHeld();
            Security sec = rec.getSecurity();
            boolean negativeShares = negativeInDepot.contains(sec.getUUID());
            if (!includeZero && scaledShares == 0L && !negativeShares) {
                continue;
            }
            double shares = PpNumberUtil.shares(scaledShares);
            SecurityPrice latestPrice = ReportSupport.quoteOrNull(rec.getLatestSecurityPrice());
            Double currentPrice = latestPrice != null ? PpNumberUtil.quoteValue(latestPrice.getValue()) : null;
            LocalDate priceDate = latestPrice != null ? latestPrice.getDate() : null;

            double marketValue = PpNumberUtil.money(rec.getMarketValue());
            Money costMoney = rec.getCost(CostMethod.FIFO, TaxesAndFees.INCLUDED);
            double costBasis = PpNumberUtil.money(costMoney);
            Quote avgPriceQuote = scaledShares > 0L
                ? rec.getCostPerSharesHeld(CostMethod.FIFO, TaxesAndFees.INCLUDED)
                : null;
            double avgPrice = PpNumberUtil.quote(avgPriceQuote);
            double unrealizedGain = PpNumberUtil.money(rec.getCapitalGainsOnHoldings(CostMethod.FIFO));
            // Without a quote PP values the position from its bookings: no gain percentage to show.
            Double unrealizedGainPct = costBasis != 0.0 && latestPrice != null
                ? PpNumberUtil.rate(rec.getCapitalGainsOnHoldingsPercent(CostMethod.FIFO))
                : null;
            double realizedGain = PpNumberUtil.money(rec.getRealizedCapitalGains(CostMethod.FIFO).getCapitalGains());
            double totalGain = PpNumberUtil.money(rec.getDelta());
            Double ttwror = PpNumberUtil.rate(rec.getTrueTimeWeightedRateOfReturn());
            Double irr = PpNumberUtil.rate(rec.getIrr());
            Double deltaPct = PpNumberUtil.rate(rec.getDeltaPercent());
            Double totalGainPct = deltaPct != null ? deltaPct : ttwror;
            boolean closed = scaledShares == 0L;
            double dividendsTotal = PpNumberUtil.money(rec.getSumOfDividends());

            holdings.add(new HoldingItem(
                sec.getUUID(),
                sec.getName(),
                blankToNull(sec.getIsin()),
                blankToNull(sec.getWkn()),
                blankToNull(sec.getTickerSymbol()),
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
                ReportSupport.share(marketValue, totalValue),
                round2(dividendsTotal),
                sec.isRetired(),
                negativeShares,
                RiskReports.ofSecurity(rec, fullInterval)
            ));
        }
        holdings.sort(ITEM_ORDER);

        List<CashHoldingItem> cashAccounts = new ArrayList<>();
        for (AccountSnapshot as : snapshot.getAccounts()) {
            double nativeBal = PpNumberUtil.money(as.getUnconvertedFunds());
            double reportingBal = PpNumberUtil.money(as.getFunds());
            if (!includeZero && Math.abs(nativeBal) < 0.005 && Math.abs(reportingBal) < 0.005) {
                continue;
            }
            cashAccounts.add(new CashHoldingItem(
                // a filtered client wraps accounts in read-only copies with fresh uuids
                ReadOnlyAccount.unwrap(as.getAccount()).getUUID(),
                as.getAccount().getName(),
                as.getAccount().getCurrencyCode(),
                round2(nativeBal),
                round2(reportingBal),
                ReportSupport.share(reportingBal, totalValue)
            ));
        }

        return Optional.of(new HoldingsReport(
            fileId,
            scope.filter(),
            scope.currency(),
            date,
            round2(totalValue),
            round2(securitiesValue),
            round2(cashValue),
            ReportSupport.share(cashValue, totalValue),
            holdings,
            cashAccounts,
            taxonomy != null ? grouping(taxonomy, snapshot, secPerf, holdings, cashAccounts, totalValue) : null
        ));
    }

    /**
     * Groups as PP's statement of assets does ({@code GroupByTaxonomy}, {@code StatementOfAssetsViewer}): a position
     * divided among categories counts in each with its part of shares, value, cost and gain. PP leaves out positions
     * without a value; those in {@code holdings} (closed ones on request) are listed where they are assigned.
     * One assigned to 70 % and 50 % counts so in all of them. PP does that only for shares and value and spreads the
     * gain 70:50, which then does not fit the value; without such positions both are the same.
     */
    private static HoldingsGrouping grouping(Taxonomy taxonomy, ClientSnapshot snapshot,
                                             LazySecurityPerformanceSnapshot secPerf, List<HoldingItem> holdings,
                                             List<CashHoldingItem> cashAccounts, double totalValue) {
        Map<String, HoldingItem> itemByUuid = holdings.stream()
            .collect(Collectors.toMap(HoldingItem::securityUuid, h -> h));
        Map<String, CashHoldingItem> cashByUuid = cashAccounts.stream()
            .collect(Collectors.toMap(CashHoldingItem::accountUuid, a -> a));
        Map<String, LazySecurityPerformanceRecord> recordByUuid = secPerf.getRecords().stream()
            .collect(Collectors.toMap(r -> r.getSecurity().getUUID(), r -> r));

        Map<String, AssetCategory> valued = new HashMap<>();
        Map<String, Long> wholeShares = new HashMap<>();
        Set<String> grouped = new HashSet<>();
        snapshot.getPositionsByVehicle().values().forEach(p -> wholeShares.put(uuid(p), p.getPosition().getShares()));
        for (AssetCategory category : snapshot.groupByTaxonomy(taxonomy).asList()) {
            valued.put(category.getClassification().getId(), category);
            category.getPositions().forEach(p -> grouped.add(uuid(p)));
        }

        // Listed positions PP has no value for: by category, the rest stays for "unassigned".
        Set<String> unvalued = new HashSet<>(itemByUuid.keySet());
        unvalued.addAll(cashByUuid.keySet());
        unvalued.removeAll(grouped);
        Map<String, Set<String>> unvaluedByCategory = new HashMap<>();
        Set<String> assigned = new HashSet<>();
        List<Classification> categories = ClientViews.children(taxonomy.getRoot());
        for (Classification category : categories) {
            category.accept(new Taxonomy.Visitor() {
                @Override
                public void visit(Classification classification, Classification.Assignment assignment) {
                    String uuid = assignment.getInvestmentVehicle().getUUID();
                    if (unvalued.contains(uuid)) {
                        unvaluedByCategory.computeIfAbsent(category.getId(), id -> new HashSet<>()).add(uuid);
                        assigned.add(uuid);
                    }
                }
            });
        }
        unvalued.removeAll(assigned);
        unvaluedByCategory.put(Classification.UNASSIGNED_ID, unvalued);
        categories.add(new Classification(null, Classification.UNASSIGNED_ID, ReportSupport.UNASSIGNED_NAME));

        List<HoldingGroup> groups = new ArrayList<>();
        for (Classification category : categories) {
            AssetCategory assets = valued.get(category.getId());
            List<HoldingItem> items = new ArrayList<>();
            List<CashHoldingItem> cash = new ArrayList<>();
            Map<String, Double> parts = new LinkedHashMap<>();
            MutableMoney cost = MutableMoney.of(snapshot.getCurrencyCode());
            MutableMoney gain = MutableMoney.of(snapshot.getCurrencyCode());
            MutableMoney cashValue = MutableMoney.of(snapshot.getCurrencyCode());

            for (AssetPosition position : assets != null ? assets.getPositions() : List.<AssetPosition>of()) {
                String uuid = uuid(position);
                long shares = position.getPosition().getShares();
                long whole = wholeShares.getOrDefault(uuid, shares);
                boolean divided = shares != whole;
                CashHoldingItem account = cashByUuid.get(uuid);
                HoldingItem item = itemByUuid.get(uuid);
                Money value = position.getValuation();
                if (account != null) {
                    cashValue.add(value);
                    cash.add(divided ? part(account, value, (double) shares / whole, totalValue) : account);
                } else if (item != null) {
                    LazySecurityPerformanceRecord record = recordByUuid.get(uuid);
                    Money itemCost = part(record.getCost(CostMethod.FIFO, TaxesAndFees.INCLUDED), shares, whole);
                    Money itemGain = part(record.getCapitalGainsOnHoldings(CostMethod.FIFO), shares, whole);
                    cost.add(itemCost);
                    gain.add(itemGain);
                    items.add(divided ? part(item, record, shares, whole, value, itemCost, itemGain, totalValue) : item);
                } else {
                    continue;
                }
                if (divided) parts.put(uuid, PpNumberUtil.weight((double) shares / whole));
            }
            for (String uuid : unvaluedByCategory.getOrDefault(category.getId(), Set.of())) {
                if (itemByUuid.containsKey(uuid)) items.add(itemByUuid.get(uuid));
                else cash.add(cashByUuid.get(uuid));
            }
            if (items.isEmpty() && cash.isEmpty()) continue;
            items.sort(ITEM_ORDER);
            cash.sort(Comparator.comparing(CashHoldingItem::name).thenComparing(CashHoldingItem::accountUuid));

            double value = assets != null ? PpNumberUtil.money(assets.getValuation()) : 0.0;
            // PP has no percentage here; the sums of the category give what PP shows for one position.
            boolean anyReturn = items.stream().anyMatch(i -> i.unrealizedGainPct() != null);
            Double gainPct = anyReturn && cost.getAmount() != 0L
                ? PpNumberUtil.rate((double) gain.getAmount() / cost.getAmount())
                : null;
            groups.add(new HoldingGroup(
                category.getId(),
                category.getName(),
                category.getParent() != null ? ReportSupport.colorOf(category) : ReportSupport.UNASSIGNED_COLOR,
                round2(value),
                ReportSupport.share(value, totalValue),
                round2(PpNumberUtil.money(cost.toMoney())),
                round2(PpNumberUtil.money(gain.toMoney())),
                gainPct,
                round2(PpNumberUtil.money(cashValue.toMoney())),
                ReportSupport.share(PpNumberUtil.money(cashValue.toMoney()), totalValue),
                items,
                cash,
                parts
            ));
        }
        return new HoldingsGrouping(taxonomy.getId(), taxonomy.getName(),
            ReportSupport.overAssigned(taxonomy, snapshot), groups);
    }

    /** A filtered client wraps accounts in read-only copies with fresh uuids. */
    private static String uuid(AssetPosition position) {
        InvestmentVehicle vehicle = position.getInvestmentVehicle();
        return (vehicle instanceof Account account ? ReadOnlyAccount.unwrap(account) : vehicle).getUUID();
    }

    /**
     * An amount of the whole position for some of its shares. In double from the start: PP multiplies cents by
     * scaled shares as longs, which overflows for large positions.
     */
    private static Money part(Money whole, long shares, long allShares) {
        return shares == allShares ? whole
            : Money.of(whole.getCurrencyCode(), Math.round((double) whole.getAmount() * shares / allShares));
    }

    private static CashHoldingItem part(CashHoldingItem a, Money value, double part, double totalValue) {
        double funds = PpNumberUtil.money(value);
        return new CashHoldingItem(a.accountUuid(), a.name(), a.accountCurrency(), round2(a.balance() * part),
            round2(funds), ReportSupport.share(funds, totalValue));
    }

    private static HoldingItem part(HoldingItem h, LazySecurityPerformanceRecord rec, long shares, long allShares,
                                    Money value, Money cost, Money gain, double totalValue) {
        double marketValue = PpNumberUtil.money(value);
        return new HoldingItem(
            h.securityUuid(), h.name(), h.isin(), h.wkn(), h.ticker(), h.securityCurrency(),
            PpNumberUtil.shares(shares), h.currentPrice(), h.currentPriceDate(),
            round2(marketValue),
            round2(PpNumberUtil.money(cost)),
            h.averagePurchasePrice(),
            round2(PpNumberUtil.money(gain)),
            h.unrealizedGainPct(),
            round2(PpNumberUtil.money(part(rec.getRealizedCapitalGains(CostMethod.FIFO).getCapitalGains(), shares, allShares))),
            round2(PpNumberUtil.money(part(rec.getDelta(), shares, allShares))),
            h.totalGainPct(), h.ttwror(), h.irr(), h.closed(),
            ReportSupport.share(marketValue, totalValue),
            round2(PpNumberUtil.money(part(rec.getSumOfDividends(), shares, allShares))),
            h.retired(), h.negativeShares(), h.risk());
    }
}
