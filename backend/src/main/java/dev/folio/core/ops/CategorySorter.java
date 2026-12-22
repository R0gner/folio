package dev.folio.core.ops;

import dev.folio.core.report.ActualValues;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Classification.Assignment;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.util.TextUtil;

/**
 * PP desktop's "Sort by: type, name" and "type, actual value" (its {@code AbstractNodeTreeViewer}, which needs the
 * UI): categories first, then the assignments, equal ones in their previous order.
 */
record CategorySorter(Comparator<Classification> categories, Comparator<Assignment> assignments) {

    static CategorySorter byName() {
        return new CategorySorter(comparing(Classification::getName, TextUtil::compare),
            comparing(a -> a.getInvestmentVehicle().getName(), TextUtil::compare));
    }

    static CategorySorter byValue(Client client) {
        ActualValues values = ActualValues.today(client);
        Map<Classification, Money> byCategory = new IdentityHashMap<>();
        return new CategorySorter(comparing(c -> byCategory.computeIfAbsent(c, values::of), Comparator.reverseOrder()),
            comparing((Assignment a) -> values.of(a), Comparator.reverseOrder()));
    }

    void sort(Classification node, boolean recursive) {
        node.getChildren().sort(Comparator.comparingInt(Classification::getRank));
        node.getChildren().sort(categories);
        List<Assignment> assigned = new ArrayList<>(node.getAssignments());
        assigned.sort(Comparator.comparingInt(Assignment::getRank));
        assigned.sort(assignments);
        int rank = 0;
        for (Classification child : node.getChildren()) child.setRank(rank++);
        for (Assignment assignment : assigned) assignment.setRank(rank++);
        if (recursive) node.getChildren().forEach(child -> sort(child, true));
    }

    private static <T, K> Comparator<T> comparing(Function<T, K> key, Comparator<? super K> order) {
        return Comparator.comparing(key, order);
    }
}
