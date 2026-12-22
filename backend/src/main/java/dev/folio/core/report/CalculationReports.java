package dev.folio.core.report;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.CalculationBooking;
import dev.folio.core.model.CoreModels.CalculationItem;
import dev.folio.core.model.CoreModels.CalculationLine;
import dev.folio.core.model.CoreModels.PerformanceCalculation;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.Category;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.CategoryType;
import name.abuchen.portfolio.snapshot.ClientPerformanceSnapshot.Position;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.filter.ReadOnlyAccount;
import name.abuchen.portfolio.util.Interval;

/**
 * PP's "Performance calculation": the categories of {@link ClientPerformanceSnapshot} with their positions, and
 * the bookings behind the positions that belong to no security. All amounts come from PP; only the sign of
 * fees, taxes and removals is turned so that the lines add up.
 */
public final class CalculationReports {

    private CalculationReports() {}

    public static PerformanceCalculation calculation(String fileId, Client rawClient, String filter,
                                                     LocalDate from, LocalDate to, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Interval interval = scope.interval(from, to);
        ClientPerformanceSnapshot snapshot = new ClientPerformanceSnapshot(scope.client(), scope.converter(), interval);

        List<CalculationLine> lines = new ArrayList<>();
        // PP leaves a gap when bookings are converted (each is rounded, and a trade may carry another exchange rate
        // than the day's) or when more shares were sold than held. It is shown rather than hidden.
        Money gap = snapshot.getValue(CategoryType.FINAL_VALUE)
            .subtract(snapshot.getValue(CategoryType.INITIAL_VALUE, CategoryType.TRANSFERS))
            .subtract(snapshot.getAbsoluteDelta());
        for (CategoryType type : CategoryType.values()) {
            Category category = snapshot.getCategoryByType(type);
            boolean cost = type == CategoryType.FEES || type == CategoryType.TAXES;
            List<CalculationItem> items = switch (type) {
                case INITIAL_VALUE -> assets(snapshot.getStartClientSnapshot());
                case FINAL_VALUE -> assets(snapshot.getEndClientSnapshot());
                case TRANSFERS -> transfers(category, scope, interval);
                default -> category.getPositions().stream().map(p -> item(type, p, cost, snapshot, scope.converter())).toList();
            };
            if (type == CategoryType.FINAL_VALUE && !gap.isZero()) {
                lines.add(new CalculationLine("DIFFERENCE", PpNumberUtil.money(gap), List.of()));
            }
            lines.add(new CalculationLine(type.name(), signed(category.getValuation(), cost), items));
        }
        return new PerformanceCalculation(fileId, scope.filter(), scope.currency(), interval.getStart(), interval.getEnd(),
            PpNumberUtil.money(snapshot.getAbsoluteDelta()), lines);
    }

    /** Securities and cash accounts with a value on the snapshot's day, largest first. */
    private static List<CalculationItem> assets(ClientSnapshot snapshot) {
        return snapshot.getAssetPositions()
            .filter(p -> !p.getValuation().isZero())
            .sorted(Comparator.comparingLong((AssetPosition p) -> p.getValuation().getAmount()).reversed()
                .thenComparing(AssetPosition::getDescription))
            .map(p -> {
                boolean security = p.getSecurity() != null;
                // a filtered client wraps accounts in read-only copies with fresh uuids
                String uuid = !security && p.getInvestmentVehicle() instanceof Account a
                    ? ReadOnlyAccount.unwrap(a).getUUID() : p.getInvestmentVehicle().getUUID();
                return new CalculationItem(security ? "SECURITY" : "ACCOUNT", uuid, p.getDescription(),
                    PpNumberUtil.money(p.getValuation()), null, List.of());
            })
            .toList();
    }

    private static CalculationItem item(CategoryType type, Position position, boolean cost,
                                        ClientPerformanceSnapshot snapshot, CurrencyConverter converter) {
        double amount = signed(position.getValue(), cost);
        if (position.getSecurity() != null) {
            Money currencyGain = position.getForexGain();
            return new CalculationItem("SECURITY", position.getSecurity().getUUID(), position.getSecurity().getName(), amount,
                currencyGain != null && !currencyGain.isZero() ? PpNumberUtil.money(currencyGain) : null, List.of());
        }
        return switch (type) {
            case CURRENCY_GAINS -> new CalculationItem("CURRENCY", null, position.getLabel(), amount, null, List.of());
            case EARNINGS -> new CalculationItem("INTEREST", null, null, amount, null,
                bookings(snapshot.getEarnings(), type, converter));
            case FEES -> new CalculationItem("OTHER", null, null, amount, null,
                bookings(snapshot.getFees(), type, converter));
            case TAXES -> new CalculationItem("OTHER", null, null, amount, null,
                bookings(snapshot.getTaxes(), type, converter));
            default -> throw new IllegalStateException("position without security in " + type);
        };
    }

    private static List<CalculationBooking> bookings(List<TransactionPair<?>> pairs, CategoryType type,
                                                     CurrencyConverter converter) {
        List<CalculationBooking> result = new ArrayList<>();
        for (TransactionPair<?> pair : pairs) {
            if (pair.getTransaction().getSecurity() != null || !(pair.getTransaction() instanceof AccountTransaction tx)) {
                continue;
            }
            result.add(booking(pair, share(tx, type, converter), false, converter));
        }
        return newestFirst(result);
    }

    /**
     * What a booking adds to earnings, fees or taxes, in the reporting currency and signed by what it does to the
     * value. PP lists the bookings of a category but not the share of each, so it is read the way PP sums it up.
     */
    static Money share(Transaction tx, CategoryType type, CurrencyConverter converter) {
        Transaction.Unit.Type unit = type == CategoryType.FEES ? Transaction.Unit.Type.FEE : Transaction.Unit.Type.TAX;
        if (!(tx instanceof AccountTransaction booking)) {
            return tx.getUnitSum(unit, converter).multiply(-1);
        }
        LocalDate date = tx.getDateTime().toLocalDate();
        return switch (booking.getType()) {
            case DIVIDENDS, INTEREST -> type == CategoryType.EARNINGS
                ? converter.convert(date, tx.getGrossValue())
                : tx.getUnitSum(unit, converter).multiply(-1);
            case FEES_REFUND, TAX_REFUND -> converter.convert(date, tx.getMonetaryAmount());
            default -> converter.convert(date, tx.getMonetaryAmount()).multiply(-1);
        };
    }

    /** Deposits and removals; deliveries count as both do in PP. */
    private static List<CalculationItem> transfers(Category category, ReportScope scope, Interval interval) {
        List<CalculationBooking> in = new ArrayList<>();
        List<CalculationBooking> out = new ArrayList<>();
        for (Account account : scope.client().getAccounts()) {
            for (AccountTransaction tx : account.getTransactions()) {
                if (!interval.contains(tx.getDateTime())) continue;
                TransactionPair<?> pair = new TransactionPair<>(account, tx);
                if (tx.getType() == AccountTransaction.Type.DEPOSIT) {
                    in.add(booking(pair, tx.getMonetaryAmount(), false, scope.converter()));
                } else if (tx.getType() == AccountTransaction.Type.REMOVAL) {
                    out.add(booking(pair, tx.getMonetaryAmount(), true, scope.converter()));
                }
            }
        }
        for (Portfolio portfolio : scope.client().getPortfolios()) {
            for (PortfolioTransaction tx : portfolio.getTransactions()) {
                if (!interval.contains(tx.getDateTime())) continue;
                TransactionPair<?> pair = new TransactionPair<>(portfolio, tx);
                if (tx.getType() == PortfolioTransaction.Type.DELIVERY_INBOUND) {
                    in.add(booking(pair, tx.getMonetaryAmount(), false, scope.converter()));
                } else if (tx.getType() == PortfolioTransaction.Type.DELIVERY_OUTBOUND) {
                    out.add(booking(pair, tx.getMonetaryAmount(), true, scope.converter()));
                }
            }
        }
        // PP always adds these two positions, deposits first
        Position deposits = category.getPositions().get(0);
        Position removals = category.getPositions().get(1);
        List<CalculationItem> items = new ArrayList<>();
        if (!in.isEmpty()) {
            items.add(new CalculationItem("DEPOSITS", null, null, signed(deposits.getValue(), false), null, newestFirst(in)));
        }
        if (!out.isEmpty()) {
            items.add(new CalculationItem("REMOVALS", null, null, signed(removals.getValue(), true), null, newestFirst(out)));
        }
        return items;
    }

    private static CalculationBooking booking(TransactionPair<?> pair, Money amount, boolean negative,
                                              CurrencyConverter converter) {
        Transaction tx = pair.getTransaction();
        LocalDate date = tx.getDateTime().toLocalDate();
        ReportSupport.TxOwner owner = ReportSupport.TxOwner.of(pair);
        return new CalculationBooking(date, owner.type(),
            owner.portfolioName() != null ? owner.portfolioName() : owner.accountName(),
            tx.getSecurity() != null ? tx.getSecurity().getName() : null,
            signed(converter.convert(date, amount), negative));
    }

    private static List<CalculationBooking> newestFirst(List<CalculationBooking> bookings) {
        return bookings.stream().sorted(Comparator.comparing(CalculationBooking::date).reversed()).toList();
    }

    private static double signed(Money money, boolean negative) {
        return PpNumberUtil.amount(negative ? -money.getAmount() : money.getAmount());
    }
}
