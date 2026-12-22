package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.CoreStrings.containsIgnoreCase;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.ErrorCode;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.TradeGroup;
import dev.folio.core.model.CoreModels.TradeGroupMember;
import dev.folio.core.model.CoreModels.TradeItem;
import dev.folio.core.model.CoreModels.TradeWarning;
import dev.folio.core.model.CoreModels.TradesReport;
import dev.folio.core.model.CoreModels.TradesSummary;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Function;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.snapshot.security.SnapshotCache;
import name.abuchen.portfolio.snapshot.trades.Trade;
import name.abuchen.portfolio.snapshot.trades.TradeCategory;
import name.abuchen.portfolio.snapshot.trades.TradeCollector;
import name.abuchen.portfolio.snapshot.trades.TradeCollectorException;
import name.abuchen.portfolio.snapshot.trades.TradeGrouping;
import name.abuchen.portfolio.snapshot.trades.TradesGroupedByTaxonomy;

/** Round-trip trades from PP's TradeCollector with a win/loss summary, on request in groups with their sums. */
public final class TradeReports {

    private TradeReports() {}

    public static TradesReport trades(String fileId, Client rawClient, String filter,
                                      String requestedCurrency, TradeQuery query) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Client client = scope.client();
        String currency = scope.currency();
        String status = oneOf("status", query.status(), "all", "open", "closed");
        String result = oneOf("result", query.result(), "all", "profit", "loss");
        String lots = oneOf("lots", query.lots(), "combined", "separate");
        String groupBy = blankToNull(query.groupBy());
        String search = query.search() == null ? "" : query.search().trim().toLowerCase(Locale.ROOT);

        List<Security> targetSecurities;
        if (query.securityUuid() != null && !query.securityUuid().isBlank()) {
            String targetUuid = query.securityUuid().trim();
            targetSecurities = client.getSecurities().stream()
                .filter(s -> targetUuid.equals(s.getUUID()))
                .toList();
        } else {
            targetSecurities = client.getSecurities();
        }

        TradeCollector collector = new TradeCollector(client, scope.converter(),
            "separate".equals(lots) ? TradeGrouping.PER_LOT : TradeGrouping.COMBINED, new SnapshotCache());
        List<TradeItem> items = new ArrayList<>();
        Map<Trade, String> shown = new LinkedHashMap<>();
        List<TradeWarning> warnings = new ArrayList<>();
        Map<String, Integer> numbers = new HashMap<>();
        int unfiltered = 0;

        for (Security security : targetSecurities) {
            try {
                List<Trade> collected = collector.collect(security);
                for (Trade trade : collected) {
                    unfiltered++;
                    boolean closed = trade.isClosed();
                    LocalDate entryDate = trade.getStart().toLocalDate();
                    LocalDate exitDate = trade.getEnd().map(dt -> dt.toLocalDate()).orElse(null);
                    Portfolio portfolio = trade.getPortfolio();
                    // Numbered among the trades of the same depot and days, in PP's order. No booking UUIDs: PP
                    // splits a lot that is sold in parts into copies with a new UUID on every call.
                    String key = security.getUUID() + ":" + (portfolio != null ? portfolio.getUUID() : "none") + ":"
                        + entryDate + ":" + (exitDate != null ? exitDate : "open");
                    String id = key + ":" + numbers.merge(key, 1, Integer::sum);
                    if ("open".equals(status) && closed || "closed".equals(status) && !closed) continue;
                    if ("profit".equals(result) && !trade.getProfitLoss().isPositive()) continue;
                    if ("loss".equals(result) && !trade.isLoss()) continue;
                    if (!search.isEmpty() && !matches(trade, search)) continue;

                    String portfolioName = portfolio != null ? portfolio.getName() : null;
                    shown.put(trade, id);
                    items.add(new TradeItem(
                        id,
                        security.getUUID(),
                        security.getName(),
                        blankToNull(security.getTickerSymbol()),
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
                }
            } catch (TradeCollectorException e) {
                warnings.add(new TradeWarning(security.getUUID(), security.getName(), e.getReason().name()));
            }
        }

        items.sort(comparator(query.sortBy(), query.sortDir()));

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
                // Only closed trades have a result; break-even ones are neither won nor lost.
                if (t.profitLoss() > 0.0) {
                    winningCount++;
                } else if (t.profitLoss() < 0.0) {
                    losingCount++;
                }
            } else {
                openCount++;
            }
            totalProfitLoss += t.profitLoss();
            if (t.returnPct() != null) {
                returnSum += t.returnPct();
                returnCount++;
            }
            holdingDaysSum += t.holdingPeriodDays();
        }

        int decided = winningCount + losingCount;
        Double winRate = decided > 0 ? PpNumberUtil.rate((double) winningCount / decided) : null;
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

        List<TradeGroup> groups = groupBy == null ? null : groups(scope, groupBy, shown, items, query);
        return new TradesReport(fileId, scope.filter(), currency, status, summary, unfiltered,
            List.copyOf(items), groups, warnings);
    }

    private static String oneOf(String name, String value, String... allowed) {
        if (value == null || value.isBlank()) return allowed[0];
        String normalized = value.trim().toLowerCase(Locale.ROOT);
        if (!List.of(allowed).contains(normalized)) {
            throw new IllegalArgumentException(
                "Invalid " + name + " '" + value + "'. Expected one of: " + String.join(", ", allowed) + ".");
        }
        return normalized;
    }

    private static boolean matches(Trade trade, String search) {
        return containsIgnoreCase(trade.getSecurity().getName(), search)
            || containsIgnoreCase(trade.getSecurity().getTickerSymbol(), search)
            || trade.getPortfolio() != null && containsIgnoreCase(trade.getPortfolio().getName(), search);
    }

    /** The groups and their sums are PP's; a security is grouped as a category of its own. */
    private static List<TradeGroup> groups(ReportScope scope, String groupBy, Map<Trade, String> shown,
                                           List<TradeItem> sorted, TradeQuery query) {
        Taxonomy taxonomy = TradeQuery.BY_SECURITY.equals(groupBy)
            ? oneCategoryPerSecurity(shown.keySet())
            : scope.rawClient().getTaxonomy(groupBy);
        if (taxonomy == null) {
            throw new CoreNotFoundException(ErrorCode.TAXONOMY_NOT_FOUND, Map.of("id", groupBy),
                "No taxonomy with id '" + groupBy + "' in file '" + scope.fileId() + "'.");
        }
        Map<String, Integer> position = new HashMap<>();
        for (TradeItem item : sorted) position.put(item.id(), position.size());

        List<TradeGroup> groups = new ArrayList<>();
        for (TradeCategory category : new TradesGroupedByTaxonomy(
                taxonomy, List.copyOf(shown.keySet()), scope.converter()).asList()) {
            Map<String, Double> weights = new HashMap<>();
            for (TradeCategory.TradeAssignment part : category.getTradeAssignments()) {
                weights.merge(shown.get(part.getTrade()), part.getWeight(), Double::sum);
            }
            Classification classification = category.getTaxonomyClassification();
            boolean unassigned = Classification.UNASSIGNED_ID.equals(classification.getId());
            groups.add(new TradeGroup(
                classification.getId(),
                unassigned ? ReportSupport.UNASSIGNED_NAME : classification.getName(),
                path(classification),
                PpNumberUtil.money(category.getTotalEntryValue()),
                PpNumberUtil.money(category.getTotalExitValue()),
                PpNumberUtil.money(category.getTotalProfitLoss()),
                PpNumberUtil.rate(category.getAverageReturn()),
                PpNumberUtil.rate(category.getAverageIRR()),
                category.getAverageHoldingPeriod(),
                weights.entrySet().stream()
                    .sorted(Comparator.comparing(e -> position.get(e.getKey())))
                    .map(e -> new TradeGroupMember(e.getKey(), PpNumberUtil.weight(e.getValue())))
                    .toList()));
        }
        groups.sort(groupComparator(query, position));
        return groups;
    }

    private static Taxonomy oneCategoryPerSecurity(Collection<Trade> trades) {
        Taxonomy taxonomy = new Taxonomy(TradeQuery.BY_SECURITY);
        Classification root = new Classification(TradeQuery.BY_SECURITY, TradeQuery.BY_SECURITY);
        taxonomy.setRootNode(root);
        trades.stream().map(Trade::getSecurity).distinct().forEach(security -> {
            Classification category = new Classification(root, security.getUUID(), security.getName());
            category.addAssignment(new Classification.Assignment(security));
            root.addChild(category);
        });
        return taxonomy;
    }

    private static List<String> path(Classification classification) {
        LinkedList<String> path = new LinkedList<>();
        Classification parent = classification.getParent();
        while (parent != null && parent.getParent() != null) {
            path.addFirst(parent.getName());
            parent = parent.getParent();
        }
        return path;
    }

    /** Like the trades by the sums of the group; dates and shares have none, there its first trade decides. */
    private static Comparator<TradeGroup> groupComparator(TradeQuery query, Map<String, Integer> position) {
        Function<TradeGroup, Double> sum = switch (query.sortBy() == null ? "" : query.sortBy().trim()) {
            case "entryValue" -> TradeGroup::entryValue;
            case "exitValue" -> TradeGroup::exitValue;
            case "profitLoss" -> TradeGroup::profitLoss;
            case "returnPct" -> TradeGroup::returnPct;
            case "irr" -> TradeGroup::irr;
            case "holdingPeriodDays" -> g -> (double) g.averageHoldingPeriodDays();
            default -> null;
        };
        boolean ascending = "asc".equalsIgnoreCase(query.sortDir());
        Comparator<TradeGroup> order;
        if (sum != null) {
            order = Comparator.comparing(sum, Comparator.nullsLast(
                ascending ? Comparator.<Double>naturalOrder() : Comparator.<Double>reverseOrder()));
        } else if ("security".equals(query.sortBy())) {
            order = Comparator.comparing(TradeGroup::name,
                ascending ? String.CASE_INSENSITIVE_ORDER : String.CASE_INSENSITIVE_ORDER.reversed());
        } else {
            order = Comparator.comparing(g -> position.get(g.trades().get(0).tradeId()));
        }
        // What has no category stays at the end, whatever its sums are.
        return Comparator.<TradeGroup, Boolean>comparing(g -> Classification.UNASSIGNED_ID.equals(g.id()))
            .thenComparing(order).thenComparing(TradeGroup::name).thenComparing(TradeGroup::id);
    }

    private static Comparator<TradeItem> comparator(String sortBy, String sortDir) {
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
}
