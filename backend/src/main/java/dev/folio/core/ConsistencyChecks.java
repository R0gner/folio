package dev.folio.core;

import dev.folio.core.model.WriteModels.WriteWarning;
import java.text.MessageFormat;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import name.abuchen.portfolio.Messages;
import name.abuchen.portfolio.checks.Issue;
import name.abuchen.portfolio.checks.impl.SharesHeldConsistencyCheck;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.PortfolioSnapshot;
import name.abuchen.portfolio.snapshot.SecurityPosition;

/**
 * PP's own consistency findings that Folio reports instead of rejecting a change: PP desktop books a sale of
 * more shares than a depot holds and then flags the negative position in its consistency check.
 */
public final class ConsistencyChecks {

    private static final LocalDate ALL_TRANSACTIONS = LocalDate.MAX;

    private ConsistencyChecks() {}

    /** One PP warning per depot and security whose shares are negative, e.g. "Security 'X' in portfolio 'Y' has negative shares: -2". */
    public static List<WriteWarning> negativeShares(Client client) {
        List<Issue> issues = new SharesHeldConsistencyCheck().execute(client);
        if (issues.isEmpty()) return List.of();
        Set<String> labels = new LinkedHashSet<>();
        for (Issue issue : issues) labels.add(issue.getLabel());
        CurrencyConverter converter = ClientViews.createConverter(client, client.getBaseCurrency());
        List<WriteWarning> warnings = new ArrayList<>();
        Set<String> emitted = new HashSet<>();
        for (Portfolio portfolio : client.getPortfolios()) {
            PortfolioSnapshot snapshot = PortfolioSnapshot.create(portfolio, converter, ALL_TRANSACTIONS);
            for (SecurityPosition position : snapshot.getPositions()) {
                if (position.getShares() >= 0 || position.getSecurity() == null) continue;
                String shares = Values.Share.format(position.getShares());
                String label = MessageFormat.format(Messages.IssueInconsistentSharesHeld,
                    position.getSecurity(), portfolio, shares);
                if (!labels.contains(label)) continue;
                warnings.add(WriteWarning.of(WarningCode.NEGATIVE_SHARES,
                    Map.of("security", position.getSecurity().getName(), "portfolio", portfolio.getName(), "shares",
                        PpNumberUtil.shares(position.getShares())),
                    label));
                emitted.add(label);
            }
        }
        // A PP check issue the snapshot did not reproduce still reaches the caller, just without params.
        for (String label : labels) {
            if (!emitted.contains(label)) {
                warnings.add(WriteWarning.of(WarningCode.NEGATIVE_SHARES, Map.of(), label));
            }
        }
        return warnings;
    }
}
