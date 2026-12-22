package dev.folio.core.ops;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.PpNumberUtil;
import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ClientProperties;
import name.abuchen.portfolio.model.Portfolio;

/** File-level settings. */
public final class FileOps {

    private FileOps() {}

    public record UpdateInput(
        @Doc("ISO 4217 base (reporting) currency. Only for files without any transactions yet, e.g. right after "
            + "creating a new file.")
        String baseCurrency,
        @Doc("Risk-free rate of return the Sharpe ratio is measured against, as a ratio per year (0.02 = 2 %), "
            + "greater than -1 and at most 1.")
        Double riskFreeRate
    ) {}

    public record FileState(String baseCurrency, double riskFreeRate) {}

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("file.update", "Change file-level settings.", UpdateInput.class, "FILE_UPDATED",
                (client, in, ctx) -> {
                    String before = client.getBaseCurrency();
                    if (in.baseCurrency() != null) {
                        String currency = AccountOps.currency(client, Inputs.required(in.baseCurrency(), "baseCurrency"));
                        if (!currency.equals(client.getBaseCurrency()) && hasTransactions(client)) {
                            throw new CoreValidationException("The base currency can only change while the file has "
                                + "no transactions.");
                        }
                        client.setBaseCurrency(currency);
                    }
                    ClientProperties properties = new ClientProperties(client);
                    double rateBefore = properties.getRiskFreeRateOfReturn();
                    if (in.riskFreeRate() != null) {
                        double rate = in.riskFreeRate();
                        if (!(rate > -1 && rate <= 1)) {
                            throw new CoreValidationException("riskFreeRate must be a ratio greater than -1 and at most 1 "
                                + "(0.02 = 2 %).");
                        }
                        rate = PpNumberUtil.rate(rate);
                        if (rate != rateBefore) properties.setRiskFreeRateOfReturn(rate);
                    }
                    FileState state = new FileState(client.getBaseCurrency(), properties.getRiskFreeRateOfReturn());
                    List<FieldChange> values = FieldChange.between(
                        values(new FileState(before, rateBefore)), values(state));
                    String summary = "Base currency " + state.baseCurrency() + ", risk-free rate " + percent(state.riskFreeRate());
                    return values.isEmpty()
                        ? OpOutcome.unchanged(null, state, summary)
                        : OpOutcome.changed(null, state, summary).withValues(values);
                })
        );
    }

    private static Map<String, String> values(FileState state) {
        Map<String, String> values = new LinkedHashMap<>();
        values.put("baseCurrency", state.baseCurrency());
        values.put("riskFreeRate", percent(state.riskFreeRate()));
        return values;
    }

    /** 0.0235 as "2.35 %". A stored "NaN" stays as it is. */
    private static String percent(double rate) {
        return (Double.isFinite(rate)
            ? BigDecimal.valueOf(rate).movePointRight(2).stripTrailingZeros().toPlainString() : rate) + " %";
    }

    private static boolean hasTransactions(Client client) {
        for (Account a : client.getAccounts()) if (!a.getTransactions().isEmpty()) return true;
        for (Portfolio p : client.getPortfolios()) if (!p.getTransactions().isEmpty()) return true;
        return false;
    }
}
