package dev.folio.core;

import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import name.abuchen.portfolio.checks.Issue;
import name.abuchen.portfolio.checks.impl.SharesHeldConsistencyCheck;
import name.abuchen.portfolio.model.Client;

/**
 * PP's own consistency findings that Folio reports instead of rejecting a change: PP desktop books a sale of
 * more shares than a depot holds and then flags the negative position in its consistency check.
 */
public final class ConsistencyChecks {

    private ConsistencyChecks() {}

    /** One PP message per depot and security whose shares are negative, e.g. "Security 'X' in portfolio 'Y' has negative shares: -2". */
    public static Set<String> negativeShares(Client client) {
        List<Issue> issues = new SharesHeldConsistencyCheck().execute(client);
        Set<String> labels = new LinkedHashSet<>();
        for (Issue issue : issues) {
            labels.add(issue.getLabel());
        }
        return labels;
    }
}
