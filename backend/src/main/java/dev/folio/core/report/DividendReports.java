package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.DividendPayment;
import dev.folio.core.model.CoreModels.DividendsReport;
import dev.folio.core.model.CoreModels.MonthlyEarnings;
import dev.folio.core.model.CoreModels.SecurityDividends;
import dev.folio.core.model.CoreModels.YearlyEarnings;
import java.time.LocalDate;
import java.util.ArrayList;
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
import name.abuchen.portfolio.util.Interval;

/** Dividend and interest payments with monthly, yearly and per-security aggregates. */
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
                            k -> new SecurityDivAcc(s.getUUID(), s.getName(), blankToNull(s.getIsin())));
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
            scope.filter(),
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
}
