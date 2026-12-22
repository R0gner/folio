package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.AccountCost;
import dev.folio.core.model.CoreModels.CostCalendar;
import dev.folio.core.model.CoreModels.CostCalendarCell;
import dev.folio.core.model.CoreModels.CostCalendarRow;
import dev.folio.core.model.CoreModels.CostReport;
import dev.folio.core.model.CoreModels.MonthlyCost;
import dev.folio.core.model.CoreModels.QuarterlyCost;
import dev.folio.core.model.CoreModels.SecurityCost;
import dev.folio.core.model.CoreModels.YearlyCost;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.MutableMoney;
import name.abuchen.portfolio.snapshot.filter.ReadOnlyAccount;
import name.abuchen.portfolio.snapshot.filter.ReadOnlyPortfolio;
import name.abuchen.portfolio.util.Interval;

/**
 * Fees and taxes reports (with refunds subtracted, matching PP core's ClientPerformanceSnapshot):
 * monthly/quarterly/yearly bars, year x month calendar, per-security and per-account breakdowns.
 */
public final class CostReports {

    public enum Kind {
        FEES(AccountTransaction.Type.FEES, AccountTransaction.Type.FEES_REFUND, Transaction.Unit.Type.FEE),
        TAXES(AccountTransaction.Type.TAXES, AccountTransaction.Type.TAX_REFUND, Transaction.Unit.Type.TAX);

        final AccountTransaction.Type paidType;
        final AccountTransaction.Type refundType;
        final Transaction.Unit.Type unitType;

        Kind(AccountTransaction.Type paidType, AccountTransaction.Type refundType, Transaction.Unit.Type unitType) {
            this.paidType = paidType;
            this.refundType = refundType;
            this.unitType = unitType;
        }
    }

    private record MonthKey(int year, int month) implements Comparable<MonthKey> {
        @Override
        public int compareTo(MonthKey o) {
            int c = Integer.compare(this.year, o.year);
            return c != 0 ? c : Integer.compare(this.month, o.month);
        }
    }

    private record QuarterKey(int year, int quarter) implements Comparable<QuarterKey> {
        @Override
        public int compareTo(QuarterKey o) {
            int c = Integer.compare(this.year, o.year);
            return c != 0 ? c : Integer.compare(this.quarter, o.quarter);
        }
    }

    private CostReports() {}

    public static CostReport fees(String fileId, Client rawClient, String filter,
                                  LocalDate from, LocalDate to, String requestedCurrency) {
        return compute(Kind.FEES, fileId, rawClient, filter, from, to, requestedCurrency);
    }

    public static CostReport taxes(String fileId, Client rawClient, String filter,
                                   LocalDate from, LocalDate to, String requestedCurrency) {
        return compute(Kind.TAXES, fileId, rawClient, filter, from, to, requestedCurrency);
    }

    private static CostReport compute(Kind kind, String fileId, Client rawClient, String filter,
                                      LocalDate from, LocalDate to, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Client client = scope.client();
        String currency = scope.currency();
        CurrencyConverter converter = scope.converter();
        Interval interval = scope.interval(from, to);

        BucketAcc grand = new BucketAcc(currency);
        TreeMap<MonthKey, BucketAcc> monthAgg = new TreeMap<>();
        Map<QuarterKey, BucketAcc> quarterAgg = new TreeMap<>();
        Map<Integer, BucketAcc> yearAgg = new TreeMap<>();
        BucketAcc[] monthOfYearTotals = new BucketAcc[12];
        for (int m = 0; m < 12; m++) {
            monthOfYearTotals[m] = new BucketAcc(currency);
        }
        Map<String, SecurityAcc> secAgg = new LinkedHashMap<>();
        Map<String, OwnerAcc> ownerAgg = new LinkedHashMap<>();

        Map<String, Account> realAccountByTxUuid = new HashMap<>();
        for (Account real : rawClient.getAccounts()) {
            for (AccountTransaction t : real.getTransactions()) {
                realAccountByTxUuid.put(t.getUUID(), real);
            }
        }

        // Mirror PP's ClientPerformanceSnapshot: account bookings + earning units + portfolio transaction units.
        for (Account account : client.getAccounts()) {
            Account fallbackAccount = ReadOnlyAccount.unwrap(account);
            for (AccountTransaction tx : account.getTransactions()) {
                LocalDate date = tx.getDateTime().toLocalDate();
                if (!interval.contains(date)) {
                    continue;
                }
                Account rawAccount = realAccountByTxUuid.getOrDefault(tx.getUUID(), fallbackAccount);
                AccountTransaction.Type type = tx.getType();
                if (type == kind.paidType) {
                    Money paid = converter.convert(date, tx.getMonetaryAmount());
                    if (!paid.isZero()) {
                        recordEntry(currency, date, paid, false, tx.getSecurity(),
                            rawAccount.getUUID(), "ACCOUNT", rawAccount.getName(),
                            grand, monthAgg, quarterAgg, yearAgg, monthOfYearTotals, secAgg, ownerAgg);
                    }
                } else if (type == kind.refundType) {
                    Money refund = converter.convert(date, tx.getMonetaryAmount());
                    if (!refund.isZero()) {
                        recordEntry(currency, date, refund, true, tx.getSecurity(),
                            rawAccount.getUUID(), "ACCOUNT", rawAccount.getName(),
                            grand, monthAgg, quarterAgg, yearAgg, monthOfYearTotals, secAgg, ownerAgg);
                    }
                } else if (type == AccountTransaction.Type.DIVIDENDS || type == AccountTransaction.Type.INTEREST) {
                    Money unit = tx.getUnitSum(kind.unitType, converter);
                    if (!unit.isZero()) {
                        recordEntry(currency, date, unit, false, tx.getSecurity(),
                            rawAccount.getUUID(), "ACCOUNT", rawAccount.getName(),
                            grand, monthAgg, quarterAgg, yearAgg, monthOfYearTotals, secAgg, ownerAgg);
                    }
                }
            }
        }

        for (Portfolio portfolio : client.getPortfolios()) {
            Portfolio rawPortfolio = ReadOnlyPortfolio.unwrap(portfolio);
            for (PortfolioTransaction tx : portfolio.getTransactions()) {
                LocalDate date = tx.getDateTime().toLocalDate();
                if (!interval.contains(date)) {
                    continue;
                }
                Money unit = tx.getUnitSum(kind.unitType, converter);
                if (!unit.isZero()) {
                    recordEntry(currency, date, unit, false, tx.getSecurity(),
                        rawPortfolio.getUUID(), "PORTFOLIO", rawPortfolio.getName(),
                        grand, monthAgg, quarterAgg, yearAgg, monthOfYearTotals, secAgg, ownerAgg);
                }
            }
        }

        // Periods without a booking between the first and the last one count as zero: a chart needs an even time axis.
        if (!monthAgg.isEmpty()) {
            YearMonth last = YearMonth.of(monthAgg.lastKey().year(), monthAgg.lastKey().month());
            for (YearMonth m = YearMonth.of(monthAgg.firstKey().year(), monthAgg.firstKey().month()); m.isBefore(last); m = m.plusMonths(1)) {
                monthAgg.computeIfAbsent(new MonthKey(m.getYear(), m.getMonthValue()), k -> new BucketAcc(currency));
                quarterAgg.computeIfAbsent(new QuarterKey(m.getYear(), (m.getMonthValue() - 1) / 3 + 1), k -> new BucketAcc(currency));
                yearAgg.computeIfAbsent(m.getYear(), k -> new BucketAcc(currency));
            }
        }

        List<MonthlyCost> byMonth = monthAgg.entrySet().stream()
            .map(e -> {
                BucketAcc b = e.getValue();
                return new MonthlyCost(
                    e.getKey().year(),
                    e.getKey().month(),
                    String.format("%04d-%02d", e.getKey().year(), e.getKey().month()),
                    b.paidValue(),
                    b.refundsValue(),
                    b.netValue(),
                    b.count
                );
            })
            .toList();

        List<QuarterlyCost> byQuarter = quarterAgg.entrySet().stream()
            .map(e -> {
                BucketAcc b = e.getValue();
                return new QuarterlyCost(
                    e.getKey().year(),
                    e.getKey().quarter(),
                    String.format("%04d-Q%d", e.getKey().year(), e.getKey().quarter()),
                    b.paidValue(),
                    b.refundsValue(),
                    b.netValue(),
                    b.count
                );
            })
            .toList();

        List<YearlyCost> byYear = yearAgg.entrySet().stream()
            .map(e -> {
                BucketAcc b = e.getValue();
                return new YearlyCost(
                    e.getKey(),
                    b.paidValue(),
                    b.refundsValue(),
                    b.netValue(),
                    b.count
                );
            })
            .toList();

        List<Integer> calendarYears = new ArrayList<>(yearAgg.keySet());
        calendarYears.sort(Collections.reverseOrder());
        List<CostCalendarRow> calendarRows = new ArrayList<>(calendarYears.size());
        for (int year : calendarYears) {
            List<CostCalendarCell> cells = new ArrayList<>(12);
            for (int m = 1; m <= 12; m++) {
                BucketAcc b = monthAgg.get(new MonthKey(year, m));
                cells.add(b != null ? b.toCalendarCell(m) : emptyCell(m));
            }
            BucketAcc yBucket = yearAgg.get(year);
            calendarRows.add(new CostCalendarRow(
                year,
                cells,
                yBucket.paidValue(),
                yBucket.refundsValue(),
                yBucket.netValue(),
                yBucket.count
            ));
        }

        List<CostCalendarCell> monthTotals = new ArrayList<>(12);
        for (int m = 1; m <= 12; m++) {
            BucketAcc b = monthOfYearTotals[m - 1];
            monthTotals.add(b.count > 0 ? b.toCalendarCell(m) : emptyCell(m));
        }

        CostCalendar calendar = new CostCalendar(
            calendarRows,
            monthTotals,
            grand.paidValue(),
            grand.refundsValue(),
            grand.netValue(),
            grand.count
        );

        List<SecurityCost> bySecurity = secAgg.values().stream()
            .map(a -> new SecurityCost(
                a.uuid,
                a.name,
                a.isin,
                a.bucket.paidValue(),
                a.bucket.refundsValue(),
                a.bucket.netValue(),
                a.bucket.count,
                a.lastDate))
            .sorted(Comparator.comparingDouble(SecurityCost::net).reversed()
                .thenComparing(SecurityCost::name))
            .toList();

        List<AccountCost> byAccount = ownerAgg.values().stream()
            .map(a -> new AccountCost(
                a.uuid,
                a.kind,
                a.name,
                a.bucket.paidValue(),
                a.bucket.refundsValue(),
                a.bucket.netValue(),
                a.bucket.count,
                a.lastDate))
            .sorted(Comparator.comparingDouble(AccountCost::net).reversed()
                .thenComparing(AccountCost::name))
            .toList();

        return new CostReport(
            fileId,
            scope.filter(),
            currency,
            kind.name(),
            interval.getStart(),
            interval.getEnd(),
            grand.paidValue(),
            grand.refundsValue(),
            grand.netValue(),
            byMonth,
            byQuarter,
            byYear,
            calendar,
            bySecurity,
            byAccount
        );
    }

    private static void recordEntry(
        String currency,
        LocalDate date,
        Money amount,
        boolean refund,
        Security security,
        String ownerUuid,
        String ownerKind,
        String ownerName,
        BucketAcc grand,
        Map<MonthKey, BucketAcc> monthAgg,
        Map<QuarterKey, BucketAcc> quarterAgg,
        Map<Integer, BucketAcc> yearAgg,
        BucketAcc[] monthOfYearTotals,
        Map<String, SecurityAcc> secAgg,
        Map<String, OwnerAcc> ownerAgg
    ) {
        grand.record(amount, refund);
        MonthKey mk = new MonthKey(date.getYear(), date.getMonthValue());
        QuarterKey qk = new QuarterKey(date.getYear(), (date.getMonthValue() - 1) / 3 + 1);
        monthAgg.computeIfAbsent(mk, k -> new BucketAcc(currency)).record(amount, refund);
        quarterAgg.computeIfAbsent(qk, k -> new BucketAcc(currency)).record(amount, refund);
        yearAgg.computeIfAbsent(date.getYear(), k -> new BucketAcc(currency)).record(amount, refund);
        monthOfYearTotals[date.getMonthValue() - 1].record(amount, refund);

        if (security != null) {
            SecurityAcc sa = secAgg.computeIfAbsent(security.getUUID(),
                k -> new SecurityAcc(security.getUUID(), security.getName(), blankToNull(security.getIsin()), currency));
            sa.bucket.record(amount, refund);
            if (sa.lastDate == null || date.isAfter(sa.lastDate)) {
                sa.lastDate = date;
            }
        }

        OwnerAcc oa = ownerAgg.computeIfAbsent(ownerUuid,
            k -> new OwnerAcc(ownerUuid, ownerKind, ownerName, currency));
        oa.bucket.record(amount, refund);
        if (oa.lastDate == null || date.isAfter(oa.lastDate)) {
            oa.lastDate = date;
        }
    }

    private static CostCalendarCell emptyCell(int month) {
        return new CostCalendarCell(month, 0.0, 0.0, 0.0, 0);
    }

    private static final class BucketAcc {
        final MutableMoney paid;
        final MutableMoney refunds;
        int count;

        BucketAcc(String currency) {
            this.paid = MutableMoney.of(currency);
            this.refunds = MutableMoney.of(currency);
        }

        void record(Money amount, boolean refund) {
            if (refund) {
                refunds.add(amount);
            } else {
                paid.add(amount);
            }
            count++;
        }

        double paidValue() {
            return PpNumberUtil.money(paid.toMoney());
        }

        double refundsValue() {
            return PpNumberUtil.money(refunds.toMoney());
        }

        double netValue() {
            return PpNumberUtil.money(paid.toMoney().subtract(refunds.toMoney()));
        }

        CostCalendarCell toCalendarCell(int month) {
            return new CostCalendarCell(month, paidValue(), refundsValue(), netValue(), count);
        }
    }

    private static final class SecurityAcc {
        final String uuid;
        final String name;
        final String isin;
        final BucketAcc bucket;
        LocalDate lastDate;

        SecurityAcc(String uuid, String name, String isin, String currency) {
            this.uuid = uuid;
            this.name = name;
            this.isin = isin;
            this.bucket = new BucketAcc(currency);
        }
    }

    private static final class OwnerAcc {
        final String uuid;
        final String kind;
        final String name;
        final BucketAcc bucket;
        LocalDate lastDate;

        OwnerAcc(String uuid, String kind, String name, String currency) {
            this.uuid = uuid;
            this.kind = kind;
            this.name = name;
            this.bucket = new BucketAcc(currency);
        }
    }
}
