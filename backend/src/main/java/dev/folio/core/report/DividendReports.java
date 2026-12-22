package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.AccountEarnings;
import dev.folio.core.model.CoreModels.DividendPayment;
import dev.folio.core.model.CoreModels.DividendsReport;
import dev.folio.core.model.CoreModels.EarningsCalendar;
import dev.folio.core.model.CoreModels.EarningsCalendarCell;
import dev.folio.core.model.CoreModels.EarningsCalendarRow;
import dev.folio.core.model.CoreModels.MonthlyEarnings;
import dev.folio.core.model.CoreModels.QuarterlyEarnings;
import dev.folio.core.model.CoreModels.SecurityDividends;
import dev.folio.core.model.CoreModels.SecurityEarningsYear;
import dev.folio.core.model.CoreModels.YearlyEarnings;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.MutableMoney;
import name.abuchen.portfolio.snapshot.filter.ReadOnlyAccount;
import name.abuchen.portfolio.util.Interval;

/** Dividend and interest payments with monthly, quarterly, yearly, calendar, per-security and per-account aggregates. */
public final class DividendReports {

    private DividendReports() {}

    public static DividendsReport dividends(String fileId, Client rawClient, String filter,
                                            LocalDate from, LocalDate to, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Client client = scope.client();
        String currency = scope.currency();
        CurrencyConverter converter = scope.converter();
        Interval interval = scope.interval(from, to);

        record MonthKey(int year, int month) implements Comparable<MonthKey> {
            @Override
            public int compareTo(MonthKey o) {
                int c = Integer.compare(this.year, o.year);
                return c != 0 ? c : Integer.compare(this.month, o.month);
            }
        }

        record QuarterKey(int year, int quarter) implements Comparable<QuarterKey> {
            @Override
            public int compareTo(QuarterKey o) {
                int c = Integer.compare(this.year, o.year);
                return c != 0 ? c : Integer.compare(this.quarter, o.quarter);
            }
        }

        MutableMoney totalDividends = MutableMoney.of(currency);
        MutableMoney totalInterest = MutableMoney.of(currency);
        MutableMoney totalTaxes = MutableMoney.of(currency);
        int grandCount = 0;

        TreeMap<MonthKey, BucketAcc> monthAgg = new TreeMap<>();
        Map<QuarterKey, BucketAcc> quarterAgg = new TreeMap<>();
        Map<Integer, BucketAcc> yearAgg = new TreeMap<>();
        BucketAcc[] monthOfYearTotals = new BucketAcc[12];
        for (int m = 0; m < 12; m++) {
            monthOfYearTotals[m] = new BucketAcc(currency);
        }
        Map<String, SecurityDivAcc> secAgg = new LinkedHashMap<>();
        Map<String, AccountDivAcc> accAgg = new LinkedHashMap<>();
        List<DividendPayment> payments = new ArrayList<>();

        for (Account account : client.getAccounts()) {
            Account rawAccount = ReadOnlyAccount.unwrap(account);
            for (AccountTransaction tx : account.getTransactions()) {
                AccountTransaction.Type type = tx.getType();
                if (type != AccountTransaction.Type.DIVIDENDS
                        && type != AccountTransaction.Type.INTEREST
                        && type != AccountTransaction.Type.INTEREST_CHARGE) {
                    continue;
                }
                LocalDate date = tx.getDateTime().toLocalDate();
                if (!interval.contains(date)) {
                    continue;
                }

                Money grossConverted = converter.convert(date, tx.getGrossValue());
                Money taxConverted = converter.convert(date, tx.getUnitSum(Transaction.Unit.Type.TAX));
                Money netConverted = converter.convert(date, tx.getMonetaryAmount());

                MonthKey mk = new MonthKey(date.getYear(), date.getMonthValue());
                QuarterKey qk = new QuarterKey(date.getYear(), (date.getMonthValue() - 1) / 3 + 1);
                BucketAcc mBucket = monthAgg.computeIfAbsent(mk, k -> new BucketAcc(currency));
                BucketAcc qBucket = quarterAgg.computeIfAbsent(qk, k -> new BucketAcc(currency));
                BucketAcc yBucket = yearAgg.computeIfAbsent(date.getYear(), k -> new BucketAcc(currency));
                BucketAcc moyBucket = monthOfYearTotals[date.getMonthValue() - 1];

                AccountDivAcc acctAcc = accAgg.computeIfAbsent(rawAccount.getUUID(),
                    k -> new AccountDivAcc(rawAccount.getUUID(), rawAccount.getName(), currency));

                if (type == AccountTransaction.Type.DIVIDENDS) {
                    totalDividends.add(grossConverted);
                    mBucket.dividends.add(grossConverted);
                    qBucket.dividends.add(grossConverted);
                    yBucket.dividends.add(grossConverted);
                    moyBucket.dividends.add(grossConverted);
                    acctAcc.dividends.add(grossConverted);
                    if (tx.getSecurity() != null) {
                        Security s = tx.getSecurity();
                        SecurityDivAcc acc = secAgg.computeIfAbsent(s.getUUID(),
                            k -> new SecurityDivAcc(s.getUUID(), s.getName(), blankToNull(s.getIsin()), currency));
                        acc.total.add(grossConverted);
                        acc.months.computeIfAbsent(YearMonth.from(date), k -> MutableMoney.of(currency)).add(grossConverted);
                        acc.count++;
                        if (acc.lastDate == null || date.isAfter(acc.lastDate)) {
                            acc.lastDate = date;
                        }
                    }
                } else if (type == AccountTransaction.Type.INTEREST) {
                    totalInterest.add(grossConverted);
                    mBucket.interest.add(grossConverted);
                    qBucket.interest.add(grossConverted);
                    yBucket.interest.add(grossConverted);
                    moyBucket.interest.add(grossConverted);
                    acctAcc.interest.add(grossConverted);
                } else {
                    totalInterest.subtract(grossConverted);
                    mBucket.interest.subtract(grossConverted);
                    qBucket.interest.subtract(grossConverted);
                    yBucket.interest.subtract(grossConverted);
                    moyBucket.interest.subtract(grossConverted);
                    acctAcc.interest.subtract(grossConverted);
                }

                totalTaxes.add(taxConverted);
                mBucket.taxes.add(taxConverted);
                qBucket.taxes.add(taxConverted);
                yBucket.taxes.add(taxConverted);
                moyBucket.taxes.add(taxConverted);
                acctAcc.taxes.add(taxConverted);

                grandCount++;
                mBucket.count++;
                qBucket.count++;
                yBucket.count++;
                moyBucket.count++;
                acctAcc.count++;
                if (acctAcc.lastDate == null || date.isAfter(acctAcc.lastDate)) {
                    acctAcc.lastDate = date;
                }

                payments.add(new DividendPayment(
                    tx.getUUID(),
                    date,
                    tx.getSecurity() != null ? tx.getSecurity().getUUID() : null,
                    tx.getSecurity() != null ? tx.getSecurity().getName() : null,
                    rawAccount.getUUID(),
                    rawAccount.getName(),
                    type.name(),
                    round2(PpNumberUtil.money(grossConverted)),
                    round2(PpNumberUtil.money(taxConverted)),
                    round2(PpNumberUtil.money(netConverted)),
                    currency,
                    PpNumberUtil.shares(tx.getShares())
                ));
            }
        }

        payments.sort(Comparator.comparing(DividendPayment::date).reversed());

        // Periods without a booking between the first and the last one count as zero: a chart needs an even time axis.
        if (!monthAgg.isEmpty()) {
            YearMonth last = YearMonth.of(monthAgg.lastKey().year(), monthAgg.lastKey().month());
            for (YearMonth m = YearMonth.of(monthAgg.firstKey().year(), monthAgg.firstKey().month()); m.isBefore(last); m = m.plusMonths(1)) {
                monthAgg.computeIfAbsent(new MonthKey(m.getYear(), m.getMonthValue()), k -> new BucketAcc(currency));
                quarterAgg.computeIfAbsent(new QuarterKey(m.getYear(), (m.getMonthValue() - 1) / 3 + 1), k -> new BucketAcc(currency));
                yearAgg.computeIfAbsent(m.getYear(), k -> new BucketAcc(currency));
            }
        }

        List<MonthlyEarnings> byMonth = monthAgg.entrySet().stream()
            .map(e -> {
                BucketAcc b = e.getValue();
                return new MonthlyEarnings(
                    e.getKey().year(),
                    e.getKey().month(),
                    String.format("%04d-%02d", e.getKey().year(), e.getKey().month()),
                    b.dividendsValue(),
                    b.interestValue(),
                    b.taxesValue(),
                    b.netValue(),
                    b.count
                );
            })
            .toList();

        List<QuarterlyEarnings> byQuarter = quarterAgg.entrySet().stream()
            .map(e -> {
                BucketAcc b = e.getValue();
                return new QuarterlyEarnings(
                    e.getKey().year(),
                    e.getKey().quarter(),
                    String.format("%04d-Q%d", e.getKey().year(), e.getKey().quarter()),
                    b.dividendsValue(),
                    b.interestValue(),
                    b.taxesValue(),
                    b.netValue(),
                    b.count
                );
            })
            .toList();

        List<YearlyEarnings> byYear = yearAgg.entrySet().stream()
            .map(e -> {
                BucketAcc b = e.getValue();
                return new YearlyEarnings(
                    e.getKey(),
                    b.dividendsValue(),
                    b.interestValue(),
                    b.taxesValue(),
                    b.netValue(),
                    b.count
                );
            })
            .toList();

        List<Integer> calendarYears = new ArrayList<>(yearAgg.keySet());
        calendarYears.sort(Collections.reverseOrder());
        List<EarningsCalendarRow> calendarRows = new ArrayList<>(calendarYears.size());
        for (int year : calendarYears) {
            List<EarningsCalendarCell> cells = new ArrayList<>(12);
            for (int m = 1; m <= 12; m++) {
                BucketAcc b = monthAgg.get(new MonthKey(year, m));
                cells.add(b != null ? b.toCalendarCell(m) : emptyCell(m));
            }
            BucketAcc yBucket = yearAgg.get(year);
            MutableMoney running = MutableMoney.of(currency);
            List<Double> cumulative = new ArrayList<>(12);
            for (int m = 1; m <= 12; m++) {
                BucketAcc b = monthAgg.get(new MonthKey(year, m));
                if (b != null) running.add(b.dividends.toMoney()).add(b.interest.toMoney());
                boolean reached = !YearMonth.of(year, m).isAfter(YearMonth.from(interval.getEnd()));
                cumulative.add(reached ? PpNumberUtil.money(running.toMoney()) : null);
            }
            calendarRows.add(new EarningsCalendarRow(
                year,
                cells,
                yBucket.grossValue(),
                yBucket.netValue(),
                yBucket.count,
                cumulative
            ));
        }

        List<EarningsCalendarCell> monthTotals = new ArrayList<>(12);
        for (int m = 1; m <= 12; m++) {
            BucketAcc b = monthOfYearTotals[m - 1];
            monthTotals.add(b.count > 0 ? b.toCalendarCell(m) : emptyCell(m));
        }

        double totalDiv = PpNumberUtil.money(totalDividends.toMoney());
        double totalInt = PpNumberUtil.money(totalInterest.toMoney());
        double totalTax = PpNumberUtil.money(totalTaxes.toMoney());
        double grandGross = PpNumberUtil.money(totalDividends.toMoney().add(totalInterest.toMoney()));
        double grandNet = PpNumberUtil.money(totalDividends.toMoney().add(totalInterest.toMoney()).subtract(totalTaxes.toMoney()));

        EarningsCalendar calendar = new EarningsCalendar(
            calendarRows,
            monthTotals,
            grandGross,
            grandNet,
            grandCount
        );

        List<SecurityDividends> bySecurity = secAgg.values().stream()
            .map(a -> new SecurityDividends(
                a.uuid,
                a.name,
                a.isin,
                PpNumberUtil.money(a.total.toMoney()),
                a.count,
                a.lastDate,
                a.years(currency)))
            .sorted(Comparator.comparingDouble(SecurityDividends::totalAmount).reversed()
                .thenComparing(SecurityDividends::name))
            .toList();

        List<AccountEarnings> byAccount = accAgg.values().stream()
            .map(a -> new AccountEarnings(
                a.uuid,
                a.name,
                PpNumberUtil.money(a.dividends.toMoney()),
                PpNumberUtil.money(a.interest.toMoney()),
                PpNumberUtil.money(a.dividends.toMoney().add(a.interest.toMoney())),
                PpNumberUtil.money(a.taxes.toMoney()),
                PpNumberUtil.money(a.dividends.toMoney().add(a.interest.toMoney()).subtract(a.taxes.toMoney())),
                a.count,
                a.lastDate))
            .sorted(Comparator.comparingDouble(AccountEarnings::totalAmount).reversed()
                .thenComparing(AccountEarnings::name))
            .toList();

        return new DividendsReport(
            fileId,
            scope.filter(),
            currency,
            interval.getStart(),
            interval.getEnd(),
            totalDiv,
            totalInt,
            totalTax,
            grandNet,
            byMonth,
            byQuarter,
            byYear,
            calendar,
            bySecurity,
            byAccount,
            payments
        );
    }

    private static EarningsCalendarCell emptyCell(int month) {
        return new EarningsCalendarCell(month, 0.0, 0.0, 0.0, 0.0, 0.0, 0);
    }

    private static final class BucketAcc {
        final MutableMoney dividends;
        final MutableMoney interest;
        final MutableMoney taxes;
        int count;

        BucketAcc(String currency) {
            this.dividends = MutableMoney.of(currency);
            this.interest = MutableMoney.of(currency);
            this.taxes = MutableMoney.of(currency);
        }

        double dividendsValue() {
            return PpNumberUtil.money(dividends.toMoney());
        }

        double interestValue() {
            return PpNumberUtil.money(interest.toMoney());
        }

        double taxesValue() {
            return PpNumberUtil.money(taxes.toMoney());
        }

        double grossValue() {
            return PpNumberUtil.money(dividends.toMoney().add(interest.toMoney()));
        }

        double netValue() {
            return PpNumberUtil.money(dividends.toMoney().add(interest.toMoney()).subtract(taxes.toMoney()));
        }

        EarningsCalendarCell toCalendarCell(int month) {
            return new EarningsCalendarCell(
                month,
                grossValue(),
                dividendsValue(),
                interestValue(),
                taxesValue(),
                netValue(),
                count
            );
        }
    }

    private static final class SecurityDivAcc {
        final String uuid;
        final String name;
        final String isin;
        final MutableMoney total;
        final TreeMap<YearMonth, MutableMoney> months = new TreeMap<>();
        int count;
        LocalDate lastDate;

        SecurityDivAcc(String uuid, String name, String isin, String currency) {
            this.uuid = uuid;
            this.name = name;
            this.isin = isin;
            this.total = MutableMoney.of(currency);
        }

        List<SecurityEarningsYear> years(String currency) {
            return months.keySet().stream().map(YearMonth::getYear).distinct().sorted(Comparator.reverseOrder())
                .map(year -> {
                    MutableMoney gross = MutableMoney.of(currency);
                    List<Double> values = new ArrayList<>(12);
                    for (int m = 1; m <= 12; m++) {
                        MutableMoney month = months.get(YearMonth.of(year, m));
                        if (month != null) gross.add(month.toMoney());
                        values.add(month != null ? PpNumberUtil.money(month.toMoney()) : null);
                    }
                    return new SecurityEarningsYear(year, PpNumberUtil.money(gross.toMoney()), values);
                })
                .toList();
        }
    }

    private static final class AccountDivAcc {
        final String uuid;
        final String name;
        final MutableMoney dividends;
        final MutableMoney interest;
        final MutableMoney taxes;
        int count;
        LocalDate lastDate;

        AccountDivAcc(String uuid, String name, String currency) {
            this.uuid = uuid;
            this.name = name;
            this.dividends = MutableMoney.of(currency);
            this.interest = MutableMoney.of(currency);
            this.taxes = MutableMoney.of(currency);
        }
    }
}
