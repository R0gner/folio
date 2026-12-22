package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.ClientViews;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.TaxonomiesReport;
import dev.folio.core.model.CoreModels.TaxonomyCategoryNode;
import dev.folio.core.model.CoreModels.TaxonomyHistoryCategory;
import dev.folio.core.model.CoreModels.TaxonomyHistoryReport;
import dev.folio.core.model.CoreModels.TaxonomyLeafItem;
import dev.folio.core.model.CoreModels.TaxonomyPositionItem;
import dev.folio.core.model.CoreModels.TaxonomyTree;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentVehicle;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.snapshot.AssetCategory;
import name.abuchen.portfolio.snapshot.AssetPosition;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.GroupByTaxonomy;
import name.abuchen.portfolio.util.Interval;

/** Taxonomy trees (target vs. actual weights) and their sampled value history. */
public final class TaxonomyReports {

    private static final int MAX_HISTORY_POINTS = 140;

    // Ties broken by name and uuid: PP's unassigned bucket comes from a hash map, so equal values would
    // otherwise come out in a different order after a restart.
    private static final Comparator<TaxonomyLeafItem> LEAF_ORDER =
        Comparator.comparingDouble(TaxonomyLeafItem::value).reversed()
            .thenComparing(TaxonomyLeafItem::name, Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparing(TaxonomyLeafItem::uuid);
    private static final Comparator<TaxonomyPositionItem> POSITION_ORDER =
        Comparator.comparingDouble(TaxonomyPositionItem::marketValue).reversed()
            .thenComparing(TaxonomyPositionItem::name, Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparing(TaxonomyPositionItem::uuid);

    private TaxonomyReports() {}

    public static TaxonomiesReport taxonomies(String fileId, Client rawClient, String filter,
                                              LocalDate asOf, String requestedCurrency) {
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        LocalDate date = asOf != null ? asOf : LocalDate.now();

        ClientSnapshot snapshot = ClientSnapshot.create(scope.client(), scope.converter(), date);
        double totalValue = PpNumberUtil.money(snapshot.getMonetaryAssets());
        Map<InvestmentVehicle, AssetPosition> positionsByVehicle =
            snapshot.getPositionsByVehicle();

        List<TaxonomyTree> trees = new ArrayList<>();
        for (Taxonomy taxonomy : rawClient.getTaxonomies()) {
            GroupByTaxonomy grouped = snapshot.groupByTaxonomy(taxonomy);
            AssetCategory unassignedCat = null;
            double unassigned = 0.0;
            for (AssetCategory cat : grouped.asList()) {
                if (Classification.UNASSIGNED_ID.equals(cat.getClassification().getId())) {
                    unassignedCat = cat;
                    unassigned = PpNumberUtil.money(cat.getValuation());
                }
            }

            List<TaxonomyCategoryNode> topNodes = new ArrayList<>();
            for (Classification child : ClientViews.children(taxonomy.getRoot())) {
                topNodes.add(buildCategoryNode(child, positionsByVehicle, totalValue));
            }
            if (unassigned != 0.0 && unassignedCat != null) {
                List<TaxonomyLeafItem> unItems = toLeafItems(unassignedCat, totalValue);
                List<TaxonomyPositionItem> unPositions = toPositionItems(unassignedCat, totalValue);
                topNodes.add(new TaxonomyCategoryNode(
                    Classification.UNASSIGNED_ID,
                    ReportSupport.UNASSIGNED_NAME,
                    ReportSupport.UNASSIGNED_COLOR,
                    null,
                    round2(unassigned),
                    ReportSupport.share(unassigned, totalValue),
                    List.of(),
                    unItems,
                    unPositions
                ));
            }

            trees.add(new TaxonomyTree(
                taxonomy.getId(),
                taxonomy.getName(),
                round2(totalValue),
                round2(unassigned),
                ReportSupport.overAssigned(taxonomy, snapshot),
                topNodes
            ));
        }

        return new TaxonomiesReport(fileId, scope.filter(), scope.currency(), date, trees);
    }

    public static Optional<TaxonomyHistoryReport> history(String fileId, Client rawClient,
                                                                  String taxonomyId, String filter,
                                                                  LocalDate from, LocalDate to,
                                                                  String requestedCurrency) {
        Taxonomy taxonomy = rawClient.getTaxonomy(taxonomyId);
        if (taxonomy == null) {
            return Optional.empty();
        }
        ReportScope scope = ReportScope.of(fileId, rawClient, filter, requestedCurrency);
        Interval interval = scope.interval(from, to);

        List<LocalDate> sampleDates = sampleDates(interval.getStart(), interval.getEnd(), MAX_HISTORY_POINTS);

        // Track top-level categories in taxonomy order + optional Unassigned
        record CatMeta(String id, String name, String color) {}
        Map<String, CatMeta> metaById = new LinkedHashMap<>();
        for (Classification child : ClientViews.children(taxonomy.getRoot())) {
            metaById.put(child.getId(), new CatMeta(child.getId(), child.getName(),
                ReportSupport.colorOf(child)));
        }

        // Map every descendant classification ID to its top-level category ID so GroupByTaxonomy leaf buckets roll up cleanly
        Map<String, String> toTopLevelId = new HashMap<>();
        for (Classification top : ClientViews.children(taxonomy.getRoot())) {
            mapDescendantsToTop(top, top.getId(), toTopLevelId);
        }

        Map<String, double[]> seriesByTopId = new LinkedHashMap<>();
        for (String topId : metaById.keySet()) {
            seriesByTopId.put(topId, new double[sampleDates.size()]);
        }
        double[] unassignedSeries = new double[sampleDates.size()];
        boolean hasNonZeroUnassigned = false;
        double[] totals = new double[sampleDates.size()];

        for (int i = 0; i < sampleDates.size(); i++) {
            LocalDate d = sampleDates.get(i);
            ClientSnapshot snap = ClientSnapshot.create(scope.client(), scope.converter(), d);
            GroupByTaxonomy grouped = snap.groupByTaxonomy(taxonomy);
            totals[i] = PpNumberUtil.money(snap.getMonetaryAssets());
            for (AssetCategory cat : grouped.asList()) {
                // Negative values (loans, overdrawn accounts) stay: the chart draws them below the zero line.
                double val = PpNumberUtil.money(cat.getValuation());
                if (val == 0.0) continue;
                String clsId = cat.getClassification().getId();
                if (Classification.UNASSIGNED_ID.equals(clsId)) {
                    unassignedSeries[i] += val;
                    hasNonZeroUnassigned = true;
                } else {
                    String topId = toTopLevelId.getOrDefault(clsId, clsId);
                    double[] arr = seriesByTopId.get(topId);
                    if (arr != null) {
                        arr[i] += val;
                    } else {
                        unassignedSeries[i] += val;
                        hasNonZeroUnassigned = true;
                    }
                }
            }
        }

        List<TaxonomyHistoryCategory> categories = new ArrayList<>();
        for (Map.Entry<String, double[]> entry : seriesByTopId.entrySet()) {
            List<Double> values = Arrays.stream(entry.getValue()).mapToObj(PpNumberUtil::round2).toList();
            if (values.stream().allMatch(v -> v == 0.0)) continue;
            CatMeta meta = metaById.get(entry.getKey());
            categories.add(new TaxonomyHistoryCategory(meta.id(), meta.name(), meta.color(), values, weights(entry.getValue(), totals)));
        }

        // Sort categories by latest value descending (largest stack at bottom)
        categories.sort((a, b) -> {
            double la = a.values().isEmpty() ? 0.0 : a.values().get(a.values().size() - 1);
            double lb = b.values().isEmpty() ? 0.0 : b.values().get(b.values().size() - 1);
            return Double.compare(lb, la);
        });

        if (hasNonZeroUnassigned) {
            categories.add(new TaxonomyHistoryCategory(
                Classification.UNASSIGNED_ID, ReportSupport.UNASSIGNED_NAME, ReportSupport.UNASSIGNED_COLOR,
                Arrays.stream(unassignedSeries).mapToObj(PpNumberUtil::round2).toList(), weights(unassignedSeries, totals)));
        }

        return Optional.of(new TaxonomyHistoryReport(
            fileId,
            scope.filter(),
            taxonomy.getId(),
            taxonomy.getName(),
            scope.currency(),
            interval.getStart(),
            interval.getEnd(),
            sampleDates,
            categories
        ));
    }

    /** Like PP's `AssetCategory.getShare`, but signed: a loan has a negative share, as in the values. */
    private static List<Double> weights(double[] values, double[] totals) {
        List<Double> weights = new ArrayList<>(values.length);
        for (int i = 0; i < values.length; i++) {
            weights.add(ReportSupport.share(values[i], totals[i]));
        }
        return weights;
    }

    private static void mapDescendantsToTop(Classification node, String topId, Map<String, String> out) {
        out.put(node.getId(), topId);
        for (Classification child : node.getChildren()) {
            mapDescendantsToTop(child, topId, out);
        }
    }

    private static List<LocalDate> sampleDates(LocalDate start, LocalDate end, int maxPoints) {
        long totalDays = ChronoUnit.DAYS.between(start, end);
        if (totalDays <= 0) {
            return List.of(start);
        }
        int steps = (int) Math.min(totalDays, Math.max(1, maxPoints - 1));
        List<LocalDate> result = new ArrayList<>(steps + 1);
        for (int i = 0; i <= steps; i++) {
            long offsetDays = Math.round((double) totalDays * i / steps);
            LocalDate d = start.plusDays(offsetDays);
            if (result.isEmpty() || !result.get(result.size() - 1).equals(d)) {
                result.add(d);
            }
        }
        if (!result.get(result.size() - 1).equals(end)) {
            result.add(end);
        }
        return result;
    }

    private static TaxonomyCategoryNode buildCategoryNode(
            Classification cls,
            Map<InvestmentVehicle, AssetPosition> positionsByVehicle,
            double totalValue) {
        List<TaxonomyCategoryNode> children = new ArrayList<>();
        for (Classification child : ClientViews.children(cls)) {
            children.add(buildCategoryNode(child, positionsByVehicle, totalValue));
        }

        // Accumulate direct assignments on this classification node, splitting by PP assignment weight
        Map<String, Double> directValuesByUuid = new LinkedHashMap<>();
        Map<String, AssetPosition> posRefByUuid = new HashMap<>();
        for (Classification.Assignment assignment : cls.getAssignments()) {
            AssetPosition basePos = positionsByVehicle.get(assignment.getInvestmentVehicle());
            if (basePos == null) continue;
            // Negative positions (loans, overdrawn accounts) count like in PP's TaxonomyModel, so the
            // category weights add up to 100 % of the net total.
            double baseVal = PpNumberUtil.money(basePos.getValuation());
            double fraction = (double) assignment.getWeight() / Classification.ONE_HUNDRED_PERCENT;
            double allocatedVal = baseVal * fraction;
            if (allocatedVal == 0.0) continue;
            String uuid = basePos.getInvestmentVehicle().getUUID();
            directValuesByUuid.merge(uuid, allocatedVal, Double::sum);
            posRefByUuid.putIfAbsent(uuid, basePos);
        }

        List<TaxonomyLeafItem> items = new ArrayList<>();
        List<TaxonomyPositionItem> positions = new ArrayList<>();
        double directValue = 0.0;
        for (Map.Entry<String, Double> entry : directValuesByUuid.entrySet()) {
            String uuid = entry.getKey();
            double val = entry.getValue();
            directValue += val;
            AssetPosition pos = posRefByUuid.get(uuid);
            items.add(leafItem(pos, val, totalValue));
            positions.add(positionItem(pos, val, totalValue));
        }
        items.sort(LEAF_ORDER);
        positions.sort(POSITION_ORDER);

        double childrenValue = children.stream().mapToDouble(TaxonomyCategoryNode::actualValue).sum();
        double actualValue = directValue + childrenValue;
        Double actualWeight = ReportSupport.share(actualValue, totalValue);
        Double targetWeight = cls.getWeight() > 0
            ? PpNumberUtil.weight((double) cls.getWeight() / Classification.ONE_HUNDRED_PERCENT)
            : null;

        return new TaxonomyCategoryNode(
            cls.getId(),
            cls.getName(),
            ReportSupport.colorOf(cls),
            targetWeight,
            round2(actualValue),
            actualWeight,
            children,
            items,
            positions
        );
    }

    private static List<TaxonomyLeafItem> toLeafItems(AssetCategory cat, double totalValue) {
        List<TaxonomyLeafItem> items = new ArrayList<>();
        for (AssetPosition pos : cat.getPositions()) {
            double val = PpNumberUtil.money(pos.getValuation());
            if (val == 0.0) continue;
            items.add(leafItem(pos, val, totalValue));
        }
        items.sort(LEAF_ORDER);
        return items;
    }

    private static List<TaxonomyPositionItem> toPositionItems(AssetCategory cat, double totalValue) {
        List<TaxonomyPositionItem> positions = new ArrayList<>();
        for (AssetPosition pos : cat.getPositions()) {
            double val = PpNumberUtil.money(pos.getValuation());
            if (val == 0.0) continue;
            positions.add(positionItem(pos, val, totalValue));
        }
        positions.sort(POSITION_ORDER);
        return positions;
    }

    private static TaxonomyLeafItem leafItem(AssetPosition pos, double value, double totalValue) {
        return new TaxonomyLeafItem(
            pos.getSecurity() != null ? "SECURITY" : "ACCOUNT",
            pos.getInvestmentVehicle().getUUID(),
            pos.getDescription(),
            round2(value),
            ReportSupport.share(value, totalValue)
        );
    }

    private static TaxonomyPositionItem positionItem(AssetPosition pos, double value, double totalValue) {
        Security sec = pos.getSecurity();
        String uuid = pos.getInvestmentVehicle().getUUID();
        return new TaxonomyPositionItem(
            uuid,
            uuid,
            pos.getDescription(),
            sec != null ? blankToNull(sec.getTickerSymbol()) : null,
            sec != null ? "security" : "account",
            round2(value),
            ReportSupport.share(value, totalValue)
        );
    }
}
