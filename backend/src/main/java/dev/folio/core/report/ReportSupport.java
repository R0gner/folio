package dev.folio.core.report;

import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import java.time.ZoneOffset;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.snapshot.ClientSnapshot;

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

    /** The classification's own color, or a palette color by position when the user never set one. */
    static String colorOf(Classification cls, int fallbackIndex) {
        return cls.getColor() != null && !cls.getColor().isBlank() ? cls.getColor() : fallbackColor(fallbackIndex);
    }

    /** Share of {@code value} in {@code total} as a rounded weight, 0 when there is no total. */
    static double share(double value, double total) {
        return total > 0.0 ? PpNumberUtil.weight(value / total) : 0.0;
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
     * Who a transaction belongs to: the depot (plus its reference account) for portfolio transactions,
     * the cash account for account transactions. Null for anything else.
     */
    record TxOwner(String source, String type, String portfolioUuid, String portfolioName,
                   String accountUuid, String accountName) {

        static TxOwner of(TransactionPair<?> pair) {
            Transaction tx = pair.getTransaction();
            if (tx instanceof PortfolioTransaction pt) {
                if (pair.getOwner() instanceof Portfolio p) {
                    Account ref = p.getReferenceAccount();
                    return new TxOwner("PORTFOLIO", pt.getType().name(), p.getUUID(), p.getName(),
                        ref != null ? ref.getUUID() : null, ref != null ? ref.getName() : null);
                }
                return new TxOwner("PORTFOLIO", pt.getType().name(), null, null, null, null);
            }
            if (tx instanceof AccountTransaction at) {
                if (pair.getOwner() instanceof Account a) {
                    return new TxOwner("ACCOUNT", at.getType().name(), null, null, a.getUUID(), a.getName());
                }
                return new TxOwner("ACCOUNT", at.getType().name(), null, null, null, null);
            }
            return null;
        }
    }
}
