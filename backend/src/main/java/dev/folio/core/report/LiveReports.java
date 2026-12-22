package dev.folio.core.report;

import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.PpNumberUtil;
import java.time.LocalDate;
import java.util.Set;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.snapshot.ClientSnapshot;

/** What the last trading day did to a selection. {@link ContributorReports} says which securities did it. */
public final class LiveReports {

    /** @param held uuids of the securities the selection holds today */
    public record Day(String filter, String currency, LocalDate day, double totalValue, double change, Double changePct,
                      Set<String> held) {}

    private LiveReports() {}

    public static Day day(String fileId, Client rawClient, String filter, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        LocalDate today = LocalDate.now();
        ClientSnapshot snapshot = ClientSnapshot.create(scope.client(), scope.converter(), today);
        DayChange change = DayChange.upTo(scope, today);
        return new Day(scope.filter(), scope.currency(), change.date(),
            round2(PpNumberUtil.money(snapshot.getMonetaryAssets())), round2(change.amount()), change.pct(),
            uuids(snapshot));
    }

    /** Uuids of the securities the whole file holds today. */
    public static Set<String> held(Client client) {
        ReportScope scope = ReportScope.of("", client, null, null);
        return uuids(ClientSnapshot.create(scope.client(), scope.converter(), LocalDate.now()));
    }

    private static Set<String> uuids(ClientSnapshot snapshot) {
        return snapshot.getJointPortfolio().getPositionsBySecurity().keySet().stream().map(Security::getUUID)
            .collect(Collectors.toUnmodifiableSet());
    }
}
