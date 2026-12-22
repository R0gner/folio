package dev.folio.core.report;

import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.InvestmentVehicle;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.filter.ReadOnlyAccount;
import name.abuchen.portfolio.snapshot.filter.ReadOnlyPortfolio;

/** Small mapping helpers shared by the report calculators. No financial math lives here. */
final class ReportSupport {

    static final String UNASSIGNED_NAME = "Unassigned";
    static final String UNASSIGNED_COLOR = "#94a3b8";

    private static final String[] FALLBACK_COLORS = {
        "#6366f1", "#10b981", "#f59e0b", "#ec4899", "#06b6d4",
        "#8b5cf6", "#ef4444", "#14b8a6", "#f97316", "#84cc16"
    };

    private ReportSupport() {}

    static String fallbackColor(int index) {
        return FALLBACK_COLORS[index % FALLBACK_COLORS.length];
    }

    /** The category's own color, or a palette color by its place among its siblings when the user never set one. */
    static String colorOf(Classification cls) {
        return cls.getColor() != null && !cls.getColor().isBlank() ? cls.getColor()
            : fallbackColor(cls.getParent().getChildren().indexOf(cls));
    }

    /** Share of {@code value} in {@code total} as a rounded weight; null when the total is not positive. */
    static Double share(double value, double total) {
        return total > 0.0 ? PpNumberUtil.weight(value / total) : null;
    }

    /**
     * Names of the positions that the categories together count with more than their value. PP only marks
     * such weights in its editor and adds up to more than the total as well.
     */
    static List<String> overAssigned(Taxonomy taxonomy, ClientSnapshot snapshot) {
        Map<InvestmentVehicle, Integer> weights = new HashMap<>();
        for (Classification category : taxonomy.getRoot().getChildren()) {
            category.accept(new Taxonomy.Visitor() {
                @Override
                public void visit(Classification classification, Classification.Assignment assignment) {
                    weights.merge(assignment.getInvestmentVehicle(), assignment.getWeight(), Integer::sum);
                }
            });
        }
        Map<InvestmentVehicle, AssetPosition> positions = snapshot.getPositionsByVehicle();
        return weights.entrySet().stream()
            .filter(e -> e.getValue() > Classification.ONE_HUNDRED_PERCENT)
            .map(e -> positions.get(e.getKey()))
            .filter(p -> p != null && !p.getValuation().isZero())
            .map(AssetPosition::getDescription)
            .sorted()
            .toList();
    }

    /**
     * The price unless it is PP's placeholder for "no quote" (none at all, or a zero value); PP then values
     * the position from its bookings, so the price must not be shown as a quote.
     */
    static SecurityPrice quoteOrNull(SecurityPrice price) {
        return price != null && price.getValue() != 0L ? price : null;
    }

    /** Ex-dividend date stored on a dividend, else null. */
    static LocalDate exDate(Transaction tx) {
        return tx instanceof AccountTransaction at && at.getExDate() != null ? at.getExDate().toLocalDate() : null;
    }

    static double cashValue(ClientSnapshot snapshot) {
        return snapshot.getAccounts().stream()
            .mapToDouble(a -> PpNumberUtil.money(a.getFunds()))
            .sum();
    }

    static String dateTime(Transaction tx) {
        return tx.getDateTime().atOffset(ZoneOffset.UTC).toString();
    }

    static double fees(Transaction tx) {
        return round2(PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.FEE)));
    }

    static double taxes(Transaction tx) {
        return round2(PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.TAX)));
    }

    /**
     * Who a transaction belongs to: the depot for portfolio transactions, for a buy or sell also the cash
     * account it was booked on (deliveries and depot transfers move no cash, so they name none); the cash
     * account for account transactions. Null for anything else.
     */
    record TxOwner(String source, String type, String portfolioUuid, String portfolioName,
                   String accountUuid, String accountName) {

        static TxOwner of(TransactionPair<?> pair) {
            Transaction tx = pair.getTransaction();
            if (tx instanceof PortfolioTransaction pt) {
                if (pair.getOwner() instanceof Portfolio owner) {
                    // filtered clients wrap owners in read-only copies with fresh uuids
                    Portfolio p = ReadOnlyPortfolio.unwrap(owner);
                    Account cash = pt.getCrossEntry() instanceof BuySellEntry e
                        ? ReadOnlyAccount.unwrap(e.getAccount())
                        : null;
                    return new TxOwner("PORTFOLIO", pt.getType().name(), p.getUUID(), p.getName(),
                        cash != null ? cash.getUUID() : null, cash != null ? cash.getName() : null);
                }
                return new TxOwner("PORTFOLIO", pt.getType().name(), null, null, null, null);
            }
            if (tx instanceof AccountTransaction at) {
                if (pair.getOwner() instanceof Account owner) {
                    Account a = ReadOnlyAccount.unwrap(owner);
                    return new TxOwner("ACCOUNT", at.getType().name(), null, null, a.getUUID(), a.getName());
                }
                return new TxOwner("ACCOUNT", at.getType().name(), null, null, null, null);
            }
            return null;
        }
    }
}
