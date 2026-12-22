package dev.folio.core.report;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.Comparator;
import java.util.Optional;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Exporter;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.TaxonomyJSONExporter;
import name.abuchen.portfolio.util.TextUtil;

/** Classifications as the JSON files PP desktop exports and imports. */
public final class TaxonomyExport {

    private TaxonomyExport() {}

    public static Optional<CsvExport.Result> one(Client client, String taxonomyId) {
        return Optional.ofNullable(client.getTaxonomy(taxonomyId))
            .map(taxonomy -> write(new TaxonomyJSONExporter(inOrder(taxonomy))));
    }

    /** A list of all, which PP desktop imports as well. */
    public static CsvExport.Result all(Client client) {
        Client copies = new Client();
        client.getTaxonomies().forEach(taxonomy -> copies.addTaxonomy(inOrder(taxonomy)));
        return write(new TaxonomyJSONExporter.AllTaxonomies(copies));
    }

    /** PP writes the top level in stored order, not in the order it shows; ids are not part of the file. */
    private static Taxonomy inOrder(Taxonomy taxonomy) {
        Taxonomy copy = taxonomy.copy();
        copy.getRoot().getChildren().sort(Comparator.comparingInt(Classification::getRank));
        return copy;
    }

    private static CsvExport.Result write(Exporter exporter) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        try {
            exporter.export(out);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
        return new CsvExport.Result(TextUtil.sanitizeFilename(exporter.getName()) + ".json", out.toByteArray());
    }
}
