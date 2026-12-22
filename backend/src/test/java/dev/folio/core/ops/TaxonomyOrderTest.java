package dev.folio.core.ops;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ops.TaxonomyOps.StructureCategory;
import dev.folio.core.ops.TaxonomyOps.StructureTaxonomy;
import dev.folio.core.report.TaxonomyReports;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Classification.Assignment;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.Values;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Copying and ordering taxonomies and categories, and the switch "used for rebalancing", as PP desktop does them. */
class TaxonomyOrderTest {

    private static final ObjectMapper JSON = new ObjectMapper();

    private final Client client = new Client();
    private final Portfolio portfolio = new Portfolio("Depot");
    private Taxonomy taxonomy;
    private Classification root;
    private Classification zinc;
    private Classification apple;
    private Classification mango;
    private Security big;
    private Security small;

    /** Zinc (0), "Small" (1), Apple (2), Mango (3) on the top level; Mango holds "Pear" and "Fig". */
    @BeforeEach
    void build() {
        client.addPortfolio(portfolio);
        big = held("Big", 100);
        small = held("Small", 10);
        taxonomy = new Taxonomy("Mix");
        root = new Classification("root", "Mix");
        taxonomy.setRootNode(root);
        client.addTaxonomy(taxonomy);
        zinc = category(root, "Zinc", 0);
        apple = category(root, "Apple", 2);
        mango = category(root, "Mango", 3);
        assign(root, small, 5000, 1);
        assign(apple, small, 5000, 0);
        Classification pear = category(mango, "Pear", 0);
        assign(category(mango, "Fig", 1), big, 10000, 0);
        assign(pear, held("Tiny", 1), 10000, 0);
    }

    private Security held(String name, long shares) {
        Security security = new Security(name, "EUR");
        security.addPrice(new SecurityPrice(LocalDate.now().minusDays(2), Values.Quote.factorize(1)));
        client.addSecurity(security);
        portfolio.addTransaction(new PortfolioTransaction(LocalDate.now().minusDays(1).atStartOfDay(), "EUR", 100, security,
            shares * Values.Share.factor(), PortfolioTransaction.Type.DELIVERY_INBOUND, 0, 0));
        return security;
    }

    private static Classification category(Classification parent, String name, int rank) {
        Classification category = new Classification(parent, name.toLowerCase(java.util.Locale.ROOT), name);
        category.setRank(rank);
        parent.addChild(category);
        return category;
    }

    private static void assign(Classification category, Security security, int weight, int rank) {
        Assignment assignment = new Assignment(security, weight);
        assignment.setRank(rank);
        category.addAssignment(assignment);
    }

    @SuppressWarnings("unchecked")
    private OpOutcome run(String name, Map<String, Object> input) {
        Operation<Object> op = (Operation<Object>) TaxonomyOps.all().stream().filter(o -> o.name().equals(name)).findFirst().orElseThrow();
        return op.apply(client, JSON.convertValue(input, op.inputType()), new OpContext(false, "test", new ArrayList<>(), e -> {}));
    }

    /** What PP's tree shows on this level: categories and assignments together, by rank. */
    private static List<String> rows(Classification node) {
        record Row(int rank, String name) {}
        return Stream.concat(node.getChildren().stream().map(c -> new Row(c.getRank(), c.getName())),
                node.getAssignments().stream().map(a -> new Row(a.getRank(), "=" + a.getInvestmentVehicle().getName())))
            .sorted(java.util.Comparator.comparingInt(Row::rank)).map(Row::name).toList();
    }

    @Test
    void aFileSortedInPpIsShownInPpsOrder() {
        zinc.setRank(9); // PP changes the rank only, the stored list keeps its order
        StructureTaxonomy shown = TaxonomyOps.describe("f", client).taxonomies().getFirst();
        assertEquals(List.of("Apple", "Mango", "Zinc"), shown.categories().stream().map(StructureCategory::name).toList());
        assertEquals(List.of("Apple", "Mango", "Zinc"), TaxonomyReports.taxonomies("f", client, null, null, null)
            .taxonomies().getFirst().categories().stream().map(c -> c.name()).limit(3).toList());
    }

    @Test
    void handOrderKeepsTheAssignmentsInTheirPlace() {
        run("category.reorder", Map.of("taxonomyId", taxonomy.getId(), "ids", List.of("mango", "zinc", "apple")));
        assertEquals(List.of("Mango", "=Small", "Zinc", "Apple"), rows(root));

        run("category.update", Map.of("taxonomyId", taxonomy.getId(), "id", "apple", "position", 0));
        assertEquals(List.of("Apple", "=Small", "Mango", "Zinc"), rows(root));

        run("category.create", Map.of("taxonomyId", taxonomy.getId(), "name", "New"));
        assertEquals(List.of("Apple", "=Small", "Mango", "Zinc", "New"), rows(root));

        run("category.delete", Map.of("taxonomyId", taxonomy.getId(), "id", "mango"));
        assertEquals(List.of("Apple", "=Small", "Zinc", "New"), rows(root));
    }

    @Test
    void anOrderMustNameEveryCategoryOnce() {
        for (List<String> ids : List.of(List.of("mango", "zinc"), List.of("mango", "zinc", "zinc"), List.of("mango", "zinc", "pear"))) {
            assertThrows(CoreValidationException.class,
                () -> run("category.reorder", Map.of("taxonomyId", taxonomy.getId(), "ids", ids)));
        }
        assertFalse(run("category.reorder", Map.of("taxonomyId", taxonomy.getId(), "ids", List.of("zinc", "apple", "mango"))).changed());
    }

    @Test
    void sortsByNameOnAllLevelsWithTheAssignmentsLast() {
        assertTrue(run("category.sort", Map.of("taxonomyId", taxonomy.getId(), "by", "NAME")).changed());
        assertEquals(List.of("Apple", "Mango", "Zinc", "=Small"), rows(root));
        assertEquals(List.of("Fig", "Pear"), rows(mango));
        assertFalse(run("category.sort", Map.of("taxonomyId", taxonomy.getId(), "by", "NAME")).changed());
    }

    @Test
    void sortsByTheValueOfTheWholeBranch() {
        // Mango 101 (all below it), Apple 5, Zinc 0
        run("category.sort", Map.of("taxonomyId", taxonomy.getId(), "by", "VALUE", "recursive", false));
        assertEquals(List.of("Mango", "Apple", "Zinc", "=Small"), rows(root));
        assertEquals(List.of("Pear", "Fig"), rows(mango), "level below untouched");

        run("category.sort", Map.of("taxonomyId", taxonomy.getId(), "parentId", "mango", "by", "VALUE"));
        assertEquals(List.of("Fig", "Pear"), rows(mango));
    }

    @Test
    void aCopyIsCompleteAndIndependent() {
        taxonomy.setUsedForRebalancing(big, false);
        String id = run("taxonomy.copy", Map.of("id", taxonomy.getId(), "name", "Mix 2")).uuid();
        Taxonomy copy = client.getTaxonomy(id);
        assertEquals(List.of(taxonomy, copy), client.getTaxonomies());
        assertEquals("Mix 2", copy.getRoot().getName());
        assertEquals(rows(root), rows(copy.getRoot()));
        assertFalse(copy.isUsedForRebalancing(big));
        assertNotEquals(zinc.getId(), copy.getRoot().getChildren().getFirst().getId());

        copy.getRoot().getChildren().clear();
        assertEquals(3, root.getChildren().size());
        assertThrows(CoreDuplicateException.class, () -> run("taxonomy.copy", Map.of("id", taxonomy.getId(), "name", "mix")));
    }

    @Test
    void ordersTheTaxonomies() {
        String b = run("taxonomy.create", Map.of("name", "B")).uuid();
        String c = run("taxonomy.create", Map.of("name", "C")).uuid();
        run("taxonomy.reorder", Map.of("ids", List.of(c, taxonomy.getId(), b)));
        assertEquals(List.of("C", "Mix", "B"), client.getTaxonomies().stream().map(Taxonomy::getName).toList());
        assertFalse(run("taxonomy.reorder", Map.of("ids", List.of(c, taxonomy.getId(), b))).changed());
        assertThrows(CoreValidationException.class, () -> run("taxonomy.reorder", Map.of("ids", List.of(c, b))));
    }

    @Test
    void switchesUseForRebalancingPerSecurity() {
        Map<String, Object> off = Map.of("taxonomyId", taxonomy.getId(), "vehicles", List.of(Map.of("uuid", big.getUUID(), "used", false)));
        assertTrue(run("taxonomy.setRebalancing", off).changed());
        assertFalse(taxonomy.isUsedForRebalancing(big));
        assertTrue(taxonomy.isUsedForRebalancing(small));
        assertFalse(run("taxonomy.setRebalancing", off).changed());

        StructureCategory fig = TaxonomyOps.describe("f", client).taxonomies().getFirst().categories().get(2).children().get(1);
        assertFalse(fig.assignments().getFirst().usedForRebalancing());

        Security unassigned = held("Loose", 1);
        assertThrows(CoreValidationException.class, () -> run("taxonomy.setRebalancing", Map.of("taxonomyId", taxonomy.getId(),
            "vehicles", List.of(Map.of("uuid", unassigned.getUUID(), "used", false)))));
    }
}
