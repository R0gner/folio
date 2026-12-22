package dev.folio.core.report;

import static org.junit.jupiter.api.Assertions.*;

import dev.folio.core.ClientViews;
import dev.folio.core.PortfolioClientAdapter;
import dev.folio.core.model.CoreModels.*;
import dev.folio.fixtures.Presets;
import java.time.LocalDate;
import java.util.List;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.snapshot.AssetCategory;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

/** The shares in the allocation over time equal PP's own share of each category on the same date. */
class TaxonomyHistoryTest {

    private final PortfolioClientAdapter adapter = new PortfolioClientAdapter();

    @ParameterizedTest
    @ValueSource(strings = {"taxonomies-deep", "unicode"})
    void sharesAreThoseOfPortfolioPerformance(String preset) {
        Client client = build(preset);
        for (Taxonomy taxonomy : client.getTaxonomies()) {
            TaxonomyHistoryReport history = history(client, taxonomy, Presets.DEFAULT_AS_OF.minusMonths(6));
            for (int i = 0; i < history.dates().size(); i += 20) {
                List<AssetCategory> expected = ClientSnapshot
                    .create(client, ClientViews.createConverter(client, "EUR"), history.dates().get(i))
                    .groupByTaxonomy(taxonomy).asList();
                for (TaxonomyHistoryCategory category : history.categories()) {
                    double share = expected.stream().filter(c -> c.getClassification().getId().equals(category.id()))
                        .mapToDouble(AssetCategory::getShare).sum();
                    assertEquals(share, category.weights().get(i), 0.0001, category.name());
                }
            }
        }
    }

    @Test
    void noShareWithoutAPositiveTotal() {
        Client client = build("taxonomies-deep");
        LocalDate first = client.getAllTransactions().stream()
            .map(t -> t.getTransaction().getDateTime().toLocalDate()).min(LocalDate::compareTo).orElseThrow();
        TaxonomyHistoryReport history = history(client, client.getTaxonomies().get(0), first.minusYears(1));
        assertFalse(history.categories().isEmpty());
        for (TaxonomyHistoryCategory category : history.categories()) {
            assertEquals(0.0, category.values().get(0));
            assertNull(category.weights().get(0));
            assertNotNull(category.weights().get(history.dates().size() - 1));
        }
    }

    private TaxonomyHistoryReport history(Client client, Taxonomy taxonomy, LocalDate from) {
        return adapter.computeTaxonomyHistory("f", client, taxonomy.getId(), "all", from, Presets.DEFAULT_AS_OF, "EUR")
            .orElseThrow();
    }

    private static Client build(String preset) {
        return Presets.find(preset).orElseThrow().build(Presets.DEFAULT_SEED, Presets.DEFAULT_AS_OF, 1);
    }
}
