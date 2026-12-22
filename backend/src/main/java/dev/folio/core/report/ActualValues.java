package dev.folio.core.report;

import java.time.LocalDate;
import java.util.Map;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Classification.Assignment;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentVehicle;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientSnapshot;

/** What the categories of a taxonomy are worth, rounded per assignment as in PP desktop's {@code TaxonomyModel}. */
public final class ActualValues {

    private final String currency;
    private final Map<InvestmentVehicle, AssetPosition> positions;

    ActualValues(ClientSnapshot snapshot) {
        currency = snapshot.getCurrencyCode();
        positions = snapshot.getPositionsByVehicle();
    }

    /** Of the whole file, today, in its base currency. */
    public static ActualValues today(Client client) {
        ReportScope scope = ReportScope.of("", client, null, null);
        return new ActualValues(ClientSnapshot.create(scope.client(), scope.converter(), LocalDate.now()));
    }

    public Money of(Assignment assignment) {
        AssetPosition position = positions.get(assignment.getInvestmentVehicle());
        return position == null ? nothing() : share(position.getValuation(), assignment.getWeight());
    }

    /** The category with everything below it. */
    public Money of(Classification category) {
        Money sum = direct(category);
        for (Classification child : category.getChildren()) sum = sum.add(of(child));
        return sum;
    }

    Money direct(Classification category) {
        Money sum = nothing();
        for (Assignment assignment : category.getAssignments()) sum = sum.add(of(assignment));
        return sum;
    }

    static Money share(Money money, int weight) {
        return Money.of(money.getCurrencyCode(),
            Math.round(money.getAmount() * weight / (double) Classification.ONE_HUNDRED_PERCENT));
    }

    private Money nothing() {
        return Money.of(currency, 0);
    }
}
