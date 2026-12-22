package dev.folio.core.report;

import dev.folio.core.ClientViews;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import name.abuchen.portfolio.math.Rebalancer;
import name.abuchen.portfolio.math.Rebalancer.FixedSumRebalancer;
import name.abuchen.portfolio.math.Rebalancer.RebalancingConstraint;
import name.abuchen.portfolio.math.Rebalancer.RebalancingSolution;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Classification.Assignment;
import name.abuchen.portfolio.model.InvestmentVehicle;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientSnapshot;

/**
 * Actual and target values of a taxonomy and the amounts that lead from one to the other. The solver
 * ({@link Rebalancer}) is PP core; the values and constraints it gets are built in PP desktop's UI
 * ({@code TaxonomyModel}, {@code RecalculateTargetsAttachedModel}), ported here unchanged. Beyond PP, what is
 * not held can be left out: the solver then sees it as little as what is not used for rebalancing.
 */
final class RebalancingModel {

    /** A category with the value of its own assignments, of its whole branch, and what the branch should have. */
    static final class Category {
        final Classification classification;
        final List<Category> children = new ArrayList<>();
        final Money direct;
        final Money actual;
        Money target;

        private Category(Classification classification, ActualValues values) {
            this.classification = classification;
            direct = values.direct(classification);
            Money sum = direct;
            for (Classification child : ClientViews.children(classification)) {
                Category category = new Category(child, values);
                children.add(category);
                sum = sum.add(category.actual);
            }
            actual = sum;
        }

        /** The sub-categories share what the category's own assignments leave of its target. */
        private void setTarget(Money value) {
            target = value;
            for (Category child : children) {
                child.setTarget(ActualValues.share(value.subtract(direct), child.classification.getWeight()));
            }
        }
    }

    private final Taxonomy taxonomy;
    private final Category root;
    private final RebalancingSolution solution;
    private final ClientSnapshot snapshot;
    /** Not held and not needed to reach a target; empty when everything assigned takes part, as in PP. */
    private final Set<InvestmentVehicle> leftOut = new HashSet<>();

    /** The amount a category without sub-categories to share it among has to gain or lose. */
    private record Leaf(Classification classification, Money change) {}

    /** {@code toInvest} is spread over the positions on top (negative: withdrawn); as in PP the targets stay those without it. */
    RebalancingModel(Taxonomy taxonomy, ClientSnapshot snapshot, Money toInvest, boolean includeNotHeld) {
        this.taxonomy = taxonomy;
        this.snapshot = snapshot;
        root = new Category(taxonomy.getRoot(), new ActualValues(snapshot));
        // What is not assigned stays as it is, so the assigned part is what gets distributed.
        root.setTarget(ActualValues.share(root.actual, taxonomy.getRoot().getWeight()));

        if (!includeNotHeld) leaveOutWhatIsNotHeld(toInvest);
        Money nothing = Money.of(snapshot.getCurrencyCode(), 0);
        FixedSumRebalancer rebalancer = new FixedSumRebalancer(toInvest);
        List<InvestmentVehicle> inexact = new ArrayList<>();
        collectConstraints(root, rebalancer, Map.of(), inexact, nothing, toInvest, new ArrayList<>());
        solution = rebalancer.solve();
        solution.markAllAsInexact(inexact);
    }

    Category root() {
        return root;
    }

    RebalancingSolution solution() {
        return solution;
    }

    /** Whether the solver may give the security or account an amount. */
    boolean takesPart(InvestmentVehicle vehicle) {
        return taxonomy.isUsedForRebalancing(vehicle) && !leftOut.contains(vehicle);
    }

    /**
     * Nobody can sell what is not there, and a purchase goes to what is held. Only a category that has to grow and
     * holds nothing itself keeps the rest, without what is retired. Leaving something out can make a category
     * untradable and so move its difference to the others, hence the repetition: each one leaves out more.
     */
    private void leaveOutWhatIsNotHeld(Money toInvest) {
        Set<InvestmentVehicle> notHeld = new HashSet<>();
        collectVehicles(taxonomy.getRoot(), notHeld);
        notHeld.removeIf(this::isHeld);
        notHeld.stream().filter(InvestmentVehicle::isRetired).forEach(leftOut::add);

        Set<InvestmentVehicle> needed = new HashSet<>();
        boolean more = true;
        while (more) {
            List<Leaf> leaves = new ArrayList<>();
            collectConstraints(root, new FixedSumRebalancer(toInvest), Map.of(), new ArrayList<>(),
                Money.of(toInvest.getCurrencyCode(), 0), toInvest, leaves);
            needed.clear();
            Set<InvestmentVehicle> notNeeded = new HashSet<>();
            for (Leaf leaf : leaves) {
                List<InvestmentVehicle> own = leaf.classification().getAssignments().stream()
                    .map(Assignment::getInvestmentVehicle).filter(this::takesPart).toList();
                boolean buysNew = leaf.change().isPositive() && own.stream().allMatch(notHeld::contains);
                own.stream().filter(notHeld::contains).forEach((buysNew ? needed : notNeeded)::add);
            }
            notNeeded.removeAll(needed);
            more = leftOut.addAll(notNeeded);
        }
        // The rest is assigned beside sub-categories that take the amount.
        notHeld.removeAll(needed);
        leftOut.addAll(notHeld);
    }

    private boolean isHeld(InvestmentVehicle vehicle) {
        AssetPosition position = snapshot.getPositionsByVehicle().get(vehicle);
        if (position == null) return false;
        // A security without a price has no value but is there.
        return !position.getValuation().isZero()
            || vehicle instanceof Security && position.getPosition().getShares() != 0;
    }

    private static double fraction(int weight) {
        return weight / (double) Classification.ONE_HUNDRED_PERCENT;
    }

    private void collectConstraints(Category node, FixedSumRebalancer rebalancer,
                                    Map<InvestmentVehicle, Double> inParents, List<InvestmentVehicle> inexact,
                                    Money unbalancedInParent, Money toInvest, List<Leaf> leaves) {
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
                if (takesPart(vehicle)) equation.merge(vehicle, fraction(assignment.getWeight()), Double::sum);
            }
            Money change = node.target.subtract(node.actual).add(unbalancedInParent).add(toInvest);
            rebalancer.addConstraint(new RebalancingConstraint(equation, change));
            leaves.add(new Leaf(node.classification, change));
            return;
        }

        // An assignment beside sub-categories lowers what is left for each of them.
        Map<InvestmentVehicle, Double> passedOn = new HashMap<>(inherited);
        for (Assignment assignment : node.classification.getAssignments()) {
            InvestmentVehicle vehicle = assignment.getInvestmentVehicle();
            if (!leftOut.contains(vehicle)) passedOn.merge(vehicle, fraction(assignment.getWeight()), Double::sum);
        }
        for (Category child : rebalanced) {
            double ratio = child.classification.getWeight() / (double) rebalancedWeight;
            collectConstraints(child, rebalancer, passedOn, inexact, unbalanced.multiplyAndRound(ratio),
                toInvest.multiplyAndRound(ratio), leaves);
            if (!unbalanced.isZero()) collectVehicles(child.classification, inexact);
        }
    }

    private boolean canBeRebalanced(Category node) {
        return node.classification.getAssignments().stream().anyMatch(a -> takesPart(a.getInvestmentVehicle()))
            || node.children.stream().anyMatch(this::canBeRebalanced);
    }

    private static void collectVehicles(Classification node, Collection<InvestmentVehicle> vehicles) {
        node.getAssignments().forEach(a -> vehicles.add(a.getInvestmentVehicle()));
        node.getChildren().forEach(child -> collectVehicles(child, vehicles));
    }
}
