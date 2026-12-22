package dev.folio.core.report;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.model.CoreModels.InstrumentTransaction;
import dev.folio.core.model.CoreModels.TransactionItem;
import dev.folio.fixtures.Presets;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Transaction.Unit;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** The price of a booking leaves out the fees and taxes listed beside it and is in the currency it was paid in. */
class SharePriceTest {

    private static final LocalDate TODAY = Presets.DEFAULT_AS_OF;
    private static final Set<String> TRADES = Set.of("BUY", "SELL", "DELIVERY_INBOUND", "DELIVERY_OUTBOUND");
    private Client client;
    private Security usd;

    @BeforeEach
    void build() {
        client = Presets.find("multi-currency").orElseThrow().build(Presets.DEFAULT_SEED, TODAY, 1);
        usd = client.getSecurities().stream().filter(s -> "Generic US Dividend Corp.".equals(s.getName())).findFirst().orElseThrow();
        // 10 shares at 64 USD, 0.90 EUR per USD: 576 EUR before 6 EUR of fees and 4 EUR of taxes.
        deliver(PortfolioTransaction.Type.DELIVERY_INBOUND, 586);
        deliver(PortfolioTransaction.Type.DELIVERY_OUTBOUND, 566);
    }

    private void deliver(PortfolioTransaction.Type type, double amount) {
        PortfolioTransaction tx = new PortfolioTransaction(type);
        tx.setDateTime(LocalDate.of(2025, 6, 2).atStartOfDay());
        tx.setSecurity(usd);
        tx.setShares(Values.Share.factorize(10));
        tx.setMonetaryAmount(eur(amount));
        tx.addUnit(new Unit(Unit.Type.FEE, eur(6)));
        tx.addUnit(new Unit(Unit.Type.TAX, eur(4)));
        tx.addUnit(new Unit(Unit.Type.GROSS_VALUE, eur(576), Money.of("USD", Values.Amount.factorize(640)), new BigDecimal("0.9")));
        client.getPortfolios().get(0).addTransaction(tx);
    }

    private static Money eur(double amount) {
        return Money.of("EUR", Values.Amount.factorize(amount));
    }

    private List<TransactionItem> listed() {
        return TransactionReports.transactions("f", client, null, null, null, null, null, null, null, null, null, null, 1000, 0)
            .transactions();
    }

    @Test
    void sharesTimesPriceWithFeesAndTaxesIsTheAmount() {
        List<TransactionItem> trades = listed().stream().filter(tx -> TRADES.contains(tx.type())).toList();
        assertEquals(TRADES, trades.stream().map(TransactionItem::type).collect(Collectors.toSet()));
        assertTrue(trades.stream().anyMatch(tx -> tx.fxRate() == null && tx.fees() > 0));
        for (TransactionItem tx : trades) {
            boolean in = tx.type().equals("BUY") || tx.type().equals("DELIVERY_INBOUND");
            double costs = tx.fees() + tx.taxes();
            double gross = tx.shares() * tx.paidPrice() * (tx.fxRate() == null ? 1 : tx.fxRate());
            assertEquals(tx.amount(), in ? gross + costs : gross - costs, 0.02, tx.toString());
            assertEquals(in ? tx.amount() - costs : tx.amount() + costs, tx.shares() * tx.price(), 0.02, tx.toString());
        }
        for (TransactionItem tx : trades.stream().filter(tx -> tx.type().startsWith("DELIVERY")).toList()) {
            assertEquals(64, tx.paidPrice(), 1e-9);
            assertEquals("USD", tx.paidPriceCurrency());
            assertEquals(57.6, tx.price(), 1e-9);
        }
    }

    @Test
    void theSecurityPageHasThePricesOfTheTransactionList() {
        Map<String, TransactionItem> listed = listed().stream().collect(Collectors.toMap(TransactionItem::uuid, Function.identity()));
        List<InstrumentTransaction> own = InstrumentReports.detail("f", client, usd.getUUID(), null, null, TODAY, null)
            .orElseThrow().transactions();
        assertTrue(own.stream().anyMatch(tx -> tx.type().equals("DIVIDENDS") && tx.fxRate() != null));
        for (InstrumentTransaction tx : own) {
            TransactionItem same = listed.get(tx.uuid());
            assertEquals(same.price(), tx.price());
            assertEquals(same.paidPrice(), tx.paidPrice());
            assertEquals(same.paidPriceCurrency(), tx.paidPriceCurrency());
            assertEquals(same.fxRate(), tx.fxRate());
            if (TRADES.contains(tx.type())) assertEquals(tx.grossPricePerShare(), tx.paidPrice());
        }
    }
}
