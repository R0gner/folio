package dev.folio.fixtures;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.List;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AttributeType.AmountConverter;
import name.abuchen.portfolio.model.AttributeType.ShareConverter;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.Transaction.Unit;
import name.abuchen.portfolio.money.Money;

/**
 * Multiplies every amount and share count of a scenario and leaves the rest (prices, rates, dates, ids, texts)
 * alone. Two such files differ on screen only where an amount or share count shows, which is how the privacy
 * mode is checked.
 */
public final class AmountScaler {

    public static void scale(Client client, int factor) {
        // Both halves of a cross entry are booked in an account or depot, so each is scaled exactly once.
        for (Account a : client.getAccounts()) a.getTransactions().forEach(t -> scale(t, factor));
        for (Portfolio p : client.getPortfolios()) p.getTransactions().forEach(t -> scale(t, factor));
        for (InvestmentPlan plan : client.getPlans()) {
            plan.setAmount(plan.getAmount() * factor);
            plan.setFees(plan.getFees() * factor);
            plan.setTaxes(plan.getTaxes() * factor);
        }
        client.getSettings().getAttributeTypes().toList().forEach(t -> {
            if (!(t.getConverter() instanceof AmountConverter) && !(t.getConverter() instanceof ShareConverter)) return;
            for (Security s : client.getSecurities()) {
                if (s.getAttributes().get(t) instanceof Long value) s.getAttributes().put(t, value * factor);
            }
        });
    }

    private static void scale(Transaction t, int factor) {
        Instant updatedAt = t.getUpdatedAt();
        List<Unit> units = t.getUnits().toList();
        t.clearUnits();
        t.setAmount(t.getAmount() * factor);
        t.setShares(t.getShares() * factor);
        for (Unit u : units) t.addUnit(scaled(u, factor));
        t.setUpdatedAt(updatedAt);
    }

    private static Unit scaled(Unit u, int factor) {
        Money amount = u.getAmount().multiply(factor);
        if (u.getForex() == null) return new Unit(u.getType(), amount);
        Money forex = u.getForex().multiply(factor);
        try {
            return new Unit(u.getType(), amount, forex, u.getExchangeRate());
        } catch (IllegalArgumentException e) {
            // Rounding to cents grew with the factor beyond what PP accepts for this rate: use the exact one.
            BigDecimal exact = BigDecimal.valueOf(amount.getAmount())
                .divide(BigDecimal.valueOf(forex.getAmount()), 10, RoundingMode.HALF_UP);
            return new Unit(u.getType(), amount, forex, exact);
        }
    }

    private AmountScaler() {}
}
