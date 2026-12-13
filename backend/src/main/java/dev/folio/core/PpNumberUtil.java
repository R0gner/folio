package dev.folio.core;

import dev.folio.core.CoreErrors.CoreValidationException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.AccountTransferEntry;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Quote;
import name.abuchen.portfolio.money.Values;

/**
 * Converts Portfolio Performance scaled integer values to standard decimal numbers
 * without losing precision or re-implementing financial formulas.
 */
public final class PpNumberUtil {

    private PpNumberUtil() {}

    /**
     * {@code value} scaled the way PP stores it ({@link Values#factorize}), but rejected instead of silently
     * changed when PP cannot store it: beyond the range of a long (PP clamps) or a non-zero value that rounds
     * to zero at PP's precision.
     */
    public static long factorize(Values<?> values, double value, String field) {
        if (!Double.isFinite(value) || Math.abs(value * values.factor()) >= 0x1p63) {
            throw new CoreValidationException("'" + field + "' " + value + " is too large to store.");
        }
        long scaled = values.factorize(value);
        if (scaled == 0 && value != 0) {
            throw new CoreValidationException("'" + field + "' " + value + " rounds to 0 at the "
                + values.precision() + " decimal(s) a portfolio file stores.");
        }
        return scaled;
    }

    public static double money(Money money) {
        if (money == null) {
            return 0.0;
        }
        return amount(money.getAmount());
    }

    public static double amount(long scaledAmount) {
        return BigDecimal.valueOf(scaledAmount)
            .divide(BigDecimal.valueOf(Values.Amount.factor()), 2, RoundingMode.HALF_UP)
            .doubleValue();
    }

    /**
     * Rate of a cash transfer in the write convention: target currency per 1 unit of source currency, null
     * between accounts of one currency. PP's own forex unit sits on the source side with the inverse rate.
     */
    public static Double transferFxRate(AccountTransferEntry entry) {
        AccountTransaction src = entry.getSourceTransaction();
        AccountTransaction tgt = entry.getTargetTransaction();
        if (src.getCurrencyCode().equals(tgt.getCurrencyCode()) || src.getAmount() == 0) return null;
        return BigDecimal.valueOf(tgt.getAmount()).divide(BigDecimal.valueOf(src.getAmount()), 10, RoundingMode.HALF_UP)
            .doubleValue();
    }

    public static double shares(long scaledShares) {
        return BigDecimal.valueOf(scaledShares)
            .divide(BigDecimal.valueOf(Values.Share.factor()), 8, RoundingMode.HALF_UP)
            .stripTrailingZeros()
            .doubleValue();
    }

    public static double quote(Quote quote) {
        if (quote == null) {
            return 0.0;
        }
        return quoteValue(quote.getAmount());
    }

    public static double quoteValue(long scaledQuote) {
        return BigDecimal.valueOf(scaledQuote)
            .divide(BigDecimal.valueOf(Values.Quote.factor()), 6, RoundingMode.HALF_UP)
            .stripTrailingZeros()
            .doubleValue();
    }

    /**
     * Rounds a rate/ratio (fraction, e.g. 0.0723 = 7.23%) to 8 decimal places.
     * Returns null for NaN or Infinite values (undefined for the interval).
     */
    public static Double rate(Double value) {
        if (value == null || value.isNaN() || value.isInfinite()) {
            return null;
        }
        double rounded = BigDecimal.valueOf(value)
            .setScale(8, RoundingMode.HALF_UP)
            .doubleValue();
        // Avoid -0.0 in JSON output
        return rounded == 0.0 ? 0.0 : rounded;
    }

    public static double weight(double value) {
        if (Double.isNaN(value) || Double.isInfinite(value)) {
            return 0.0;
        }
        double rounded = BigDecimal.valueOf(value)
            .setScale(8, RoundingMode.HALF_UP)
            .doubleValue();
        return rounded == 0.0 ? 0.0 : rounded;
    }

    /** Rounds an already converted decimal for display; not a replacement for PP math. */
    public static double round2(double value) {
        return Math.round(value * 100.0) / 100.0;
    }

    public static double round4(double value) {
        return Math.round(value * 10000.0) / 10000.0;
    }
}
