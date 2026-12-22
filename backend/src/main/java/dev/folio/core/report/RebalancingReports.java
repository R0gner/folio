package dev.folio.core.report;

import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.RebalancingCategory;
import dev.folio.core.model.CoreModels.RebalancingPosition;
import dev.folio.core.model.CoreModels.RebalancingReport;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import name.abuchen.portfolio.math.Rebalancer.RebalancingSolution;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentVehicle;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientSnapshot;

/** Target against actual value of every category of a taxonomy, and what to buy or sell to get there. */
public final class RebalancingReports {

    private static final Comparator<RebalancingPosition> POSITION_ORDER =
        Comparator.comparing(RebalancingPosition::change, Comparator.nullsLast(Comparator.reverseOrder()))
            .thenComparing(RebalancingPosition::name, Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER))
            .thenComparing(RebalancingPosition::uuid);

    private RebalancingReports() {}

    public static Optional<RebalancingReport> rebalancing(String fileId, Client rawClient, String taxonomyId,
                                                          String filter, LocalDate asOf, String requestedCurrency,
                                                          BigDecimal amountToInvest, boolean includeNotHeld) {
        Taxonomy taxonomy = rawClient.getTaxonomy(taxonomyId);
        if (taxonomy == null) return Optional.empty();
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        LocalDate date = asOf != null ? asOf : LocalDate.now();
        ClientSnapshot snapshot = ClientSnapshot.create(scope.client(), scope.converter(), date);
        Money toInvest = Money.of(scope.currency(), Values.Amount.factorize(amountToInvest.doubleValue()));
        RebalancingModel model = new RebalancingModel(taxonomy, snapshot, toInvest, includeNotHeld);
        RebalancingModel.Category root = model.root();
        return Optional.of(new RebalancingReport(fileId, scope.filter(), scope.currency(), date,
            taxonomy.getId(), taxonomy.getName(),
            PpNumberUtil.money(root.actual),
            unassigned(snapshot, taxonomy),
            ReportSupport.overAssigned(taxonomy, snapshot),
            amountToInvest.doubleValue(),
            weightsComplete(root),
            partlyAssigned(taxonomy, model, toInvest),
            root.children.stream().map(child -> category(child, root)).toList(),
            positions(taxonomy, model, snapshot, scope.converter(), date)));
    }

    /**
     * PP's unassigned category, as in the allocation. Not the total less {@code root.actual}: something assigned to
     * more than 100 % counts there with more than its value.
     */
    private static double unassigned(ClientSnapshot snapshot, Taxonomy taxonomy) {
        return snapshot.groupByTaxonomy(taxonomy).asList().stream()
            .filter(c -> Classification.UNASSIGNED_ID.equals(c.getClassification().getId()))
            .mapToDouble(c -> PpNumberUtil.money(c.getValuation()))
            .sum();
    }

    private static RebalancingCategory category(RebalancingModel.Category node, RebalancingModel.Category parent) {
        Classification classification = node.classification;
        return new RebalancingCategory(classification.getId(), classification.getName(), ReportSupport.colorOf(classification),
            PpNumberUtil.weight(classification.getWeight() / (double) Classification.ONE_HUNDRED_PERCENT),
            parent.actual.isZero() ? null
                : PpNumberUtil.weight(node.actual.getAmount() / (double) parent.actual.getAmount()),
            PpNumberUtil.money(node.target),
            PpNumberUtil.money(node.actual),
            PpNumberUtil.money(node.target.subtract(node.actual)),
            weightsComplete(node),
            node.children.stream().map(child -> category(child, node)).toList());
    }

    private static boolean weightsComplete(RebalancingModel.Category node) {
        return node.children.isEmpty() || node.classification.getChildrenWeight() == Classification.ONE_HUNDRED_PERCENT;
    }

    /** Whether changes of partly (or over-) assigned positions keep the buys and sells from adding up. */
    private static boolean partlyAssigned(Taxonomy taxonomy, RebalancingModel model, Money toInvest) {
        Map<InvestmentVehicle, Integer> weights = new HashMap<>();
        collectWeights(taxonomy.getRoot(), weights);
        Money sum = Money.of(toInvest.getCurrencyCode(), 0);
        boolean partly = false;
        for (Map.Entry<InvestmentVehicle, Integer> entry : weights.entrySet()) {
            Money change = model.takesPart(entry.getKey()) ? model.solution().getMoney(entry.getKey()) : null;
            if (change == null || change.isZero()) continue;
            sum = sum.add(change);
            partly |= entry.getValue() != Classification.ONE_HUNDRED_PERCENT;
        }
        return partly && !sum.equals(toInvest);
    }

    private static void collectWeights(Classification node, Map<InvestmentVehicle, Integer> weights) {
        node.getAssignments().forEach(a -> weights.merge(a.getInvestmentVehicle(), a.getWeight(), Integer::sum));
        node.getChildren().forEach(child -> collectWeights(child, weights));
    }

    /** One entry per security or account however many categories it is in: the solver finds one amount for each. */
    private static List<RebalancingPosition> positions(Taxonomy taxonomy, RebalancingModel model,
                                                       ClientSnapshot snapshot, CurrencyConverter converter, LocalDate date) {
        RebalancingSolution solution = model.solution();
        Map<InvestmentVehicle, List<String>> categories = new LinkedHashMap<>();
        collect(taxonomy.getRoot(), categories);

        List<RebalancingPosition> positions = new ArrayList<>();
        categories.forEach((vehicle, names) -> {
            AssetPosition held = snapshot.getPositionsByVehicle().get(vehicle);
            double value = held == null ? 0 : PpNumberUtil.money(held.getValuation());
            boolean included = taxonomy.isUsedForRebalancing(vehicle);
            Money change = model.takesPart(vehicle) ? solution.getMoney(vehicle) : null;
            if (value == 0 && (change == null || change.isZero())) return;
            positions.add(new RebalancingPosition(
                vehicle instanceof Security ? "SECURITY" : "ACCOUNT", vehicle.getUUID(), vehicle.getName(), names, value, included,
                change == null ? null : PpNumberUtil.money(change),
                change != null && vehicle instanceof Security security ? shares(security, change, converter, date) : null,
                change != null && change.isNegative() && change.getAmount() + (held == null ? 0 : held.getValuation().getAmount()) < 0,
                change == null || solution.isExact(vehicle),
                change != null && solution.isAmbigous(vehicle)));
        });
        positions.sort(POSITION_ORDER);
        return positions;
    }

    private static void collect(Classification node, Map<InvestmentVehicle, List<String>> categories) {
        node.getAssignments().forEach(a -> {
            List<String> names = categories.computeIfAbsent(a.getInvestmentVehicle(), v -> new ArrayList<>());
            if (node.getParent() != null) names.add(node.getName());
        });
        node.getChildren().forEach(child -> collect(child, categories));
    }

    /** As PP's "delta shares" column; null without a currency or price. */
    private static Double shares(Security security, Money change, CurrencyConverter converter, LocalDate date) {
        String currency = security.getCurrencyCode();
        if (currency == null) return null;
        long price = security.getSecurityPrice(date).getValue();
        if (price == 0) return null;
        long amount = converter.with(currency).convert(date, change).getAmount();
        return PpNumberUtil.shares(Math.round(amount * Values.Share.divider() * Values.Quote.dividerToMoney() / price));
    }
}
