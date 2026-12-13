package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.TradeItem;
import dev.folio.core.model.CoreModels.TradeWarning;
import dev.folio.core.model.CoreModels.TradesReport;
import dev.folio.core.model.CoreModels.TradesSummary;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.snapshot.trades.Trade;
import name.abuchen.portfolio.snapshot.trades.TradeCollector;
import name.abuchen.portfolio.snapshot.trades.TradeCollectorException;

/** Round-trip trades from PP's TradeCollector with a win/loss summary. */
public final class TradeReports {

    private TradeReports() {}

    public static TradesReport trades(String fileId, Client rawClient, String filter,
                                      String requestedCurrency, String statusFilter,
                                      String securityUuid, String sortBy, String sortDir) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Client client = scope.client();
        String currency = scope.currency();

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

        TradeCollector collector = new TradeCollector(client, scope.converter());
        List<TradeItem> items = new ArrayList<>();
        List<TradeWarning> warnings = new ArrayList<>();

        for (Security security : targetSecurities) {
            try {
                List<Trade> collected = collector.collect(security);
                for (Trade trade : collected) {
                    boolean closed = trade.isClosed();
                    if ("open".equals(normalizedStatus) && closed) {
                        continue;
                    }
                    if ("closed".equals(normalizedStatus) && !closed) {
                        continue;
                    }

                    LocalDate entryDate = trade.getStart().toLocalDate();
                    LocalDate exitDate = trade.getEnd().map(dt -> dt.toLocalDate()).orElse(null);
                    Portfolio portfolio = trade.getPortfolio();
                    String portfolioUuid = portfolio != null ? portfolio.getUUID() : "none";
                    String portfolioName = portfolio != null ? portfolio.getName() : null;
                    // Keyed by the trade's own first and last booking: PP's trade order for bookings at the
                    // same time is not stable across loads, so a running index would change after a restart.
                    String id = security.getUUID() + ":" + portfolioUuid + ":" + entryDate + ":"
                        + (exitDate != null ? exitDate : "open") + ":"
                        + trade.getTransactions().get(0).getTransaction().getUUID()
                        + (closed ? ":" + trade.getLastTransaction().getTransaction().getUUID() : "");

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

        items.sort(comparator(sortBy, sortDir));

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

        return new TradesReport(fileId, scope.filter(), currency, normalizedStatus, summary, List.copyOf(items), warnings);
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
