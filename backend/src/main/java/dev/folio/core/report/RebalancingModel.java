package dev.folio.core.report;

import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import name.abuchen.portfolio.math.Rebalancer;
import name.abuchen.portfolio.math.Rebalancer.FixedSumRebalancer;
import name.abuchen.portfolio.math.Rebalancer.RebalancingConstraint;
import name.abuchen.portfolio.math.Rebalancer.RebalancingSolution;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Classification.Assignment;
import name.abuchen.portfolio.model.InvestmentVehicle;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientSnapshot;

/**
 * Actual and target values of a taxonomy and the amounts that lead from one to the other. The solver
 * ({@link Rebalancer}) is PP core; the values and constraints it gets are built in PP desktop's UI
 * ({@code TaxonomyModel}, {@code RecalculateTargetsAttachedModel}), ported here unchanged.
 */
final class RebalancingModel {

    /** A category with the value of its own assignments, of its whole branch, and what the branch should have. */
    static final class Category {
        final Classification classification;
        final List<Category> children = new ArrayList<>();
        final Money direct;
        final Money actual;
        Money target;

        private Category(Classification classification, ClientSnapshot snapshot) {
            this.classification = classification;
            Money sum = Money.of(snapshot.getCurrencyCode(), 0);
            for (Assignment assignment : classification.getAssignments()) {
                AssetPosition position = snapshot.getPositionsByVehicle().get(assignment.getInvestmentVehicle());
                if (position != null) sum = sum.add(share(position.getValuation(), assignment.getWeight()));
            }
            direct = sum;
            for (Classification child : classification.getChildren()) {
                Category category = new Category(child, snapshot);
                children.add(category);
                sum = sum.add(category.actual);
            }
            actual = sum;
        }

        /** The sub-categories share what the category's own assignments leave of its target. */
        private void setTarget(Money value) {
            target = value;
            for (Category child : children) {
                child.setTarget(share(value.subtract(direct), child.classification.getWeight()));
            }
        }
    }

    private final Taxonomy taxonomy;
    private final Category root;
    private final RebalancingSolution solution;

    /** {@code toInvest} is spread over the positions on top (negative: withdrawn); as in PP the targets stay those without it. */
    RebalancingModel(Taxonomy taxonomy, ClientSnapshot snapshot, Money toInvest) {
        this.taxonomy = taxonomy;
        root = new Category(taxonomy.getRoot(), snapshot);
        // What is not assigned stays as it is, so the assigned part is what gets distributed.
        root.setTarget(share(root.actual, taxonomy.getRoot().getWeight()));

        Money nothing = Money.of(snapshot.getCurrencyCode(), 0);
        FixedSumRebalancer rebalancer = new FixedSumRebalancer(toInvest);
        List<InvestmentVehicle> inexact = new ArrayList<>();
        collectConstraints(root, rebalancer, Map.of(), inexact, nothing, toInvest);
        solution = rebalancer.solve();
        solution.markAllAsInexact(inexact);
    }

    Category root() {
        return root;
    }

    RebalancingSolution solution() {
        return solution;
    }

    private static Money share(Money money, int weight) {
        return Money.of(money.getCurrencyCode(),
            Math.round(money.getAmount() * weight / (double) Classification.ONE_HUNDRED_PERCENT));
    }

    private static double fraction(int weight) {
        return weight / (double) Classification.ONE_HUNDRED_PERCENT;
    }

    private void collectConstraints(Category node, FixedSumRebalancer rebalancer,
                                    Map<InvestmentVehicle, Double> inParents, List<InvestmentVehicle> inexact,
                                    Money unbalancedInParent, Money toInvest) {
        double weight = fraction(node.classification.getWeight());
        Map<InvestmentVehicle, Double> inherited = new HashMap<>();
        inParents.forEach((vehicle, share) -> inherited.put(vehicle, share * weight));

        Money unbalanced = unbalancedInParent;
        List<Category> rebalanced = new ArrayList<>();
        int rebalancedWeight = 0;
        for (Category child : node.children) {
            if (canBeRebalanced(child)) {
                rebalanced.add(child);
                rebalancedWeight += child.classification.getWeight();
            } else {
                // Nothing in this branch may be traded: its difference has to go to the other branches.
                unbalanced = unbalanced.add(child.target).subtract(child.actual);
            }
        }

        if (rebalanced.isEmpty()) {
            Map<InvestmentVehicle, Double> equation = new HashMap<>(inherited);
            for (Assignment assignment : node.classification.getAssignments()) {
                InvestmentVehicle vehicle = assignment.getInvestmentVehicle();
                if (taxonomy.isUsedForRebalancing(vehicle)) equation.merge(vehicle, fraction(assignment.getWeight()), Double::sum);
            }
            rebalancer.addConstraint(new RebalancingConstraint(equation,
                node.target.subtract(node.actual).add(unbalancedInParent).add(toInvest)));
            return;
        }

        // An assignment beside sub-categories lowers what is left for each of them.
        Map<InvestmentVehicle, Double> passedOn = new HashMap<>(inherited);
        for (Assignment assignment : node.classification.getAssignments()) {
            passedOn.merge(assignment.getInvestmentVehicle(), fraction(assignment.getWeight()), Double::sum);
        }
        for (Category child : rebalanced) {
            double ratio = child.classification.getWeight() / (double) rebalancedWeight;
            collectConstraints(child, rebalancer, passedOn, inexact, unbalanced.multiplyAndRound(ratio),
                toInvest.multiplyAndRound(ratio));
            if (!unbalanced.isZero()) collectVehicles(child.classification, inexact);
        }
    }

    private boolean canBeRebalanced(Category node) {
        return node.classification.getAssignments().stream().anyMatch(a -> taxonomy.isUsedForRebalancing(a.getInvestmentVehicle()))
            || node.children.stream().anyMatch(this::canBeRebalanced);
    }

    private static void collectVehicles(Classification node, Collection<InvestmentVehicle> vehicles) {
        node.getAssignments().forEach(a -> vehicles.add(a.getInvestmentVehicle()));
        node.getChildren().forEach(child -> collectVehicles(child, vehicles));
    }
}
