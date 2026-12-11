package dev.folio.core.ops;

import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.PortfolioWriteAdapter.InstrumentCoreMutation;
import dev.folio.core.model.WriteModels.AssignTaxonomiesRequest;
import dev.folio.core.model.WriteModels.AssignedTaxonomyResult;
import dev.folio.core.model.WriteModels.CreateInstrumentRequest;
import dev.folio.core.model.WriteModels.PatchInstrumentRequest;
import dev.folio.core.model.WriteModels.TaxonomyAssignmentInput;
import java.util.List;

/** Security (instrument) operations. */
public final class InstrumentOps {

    private InstrumentOps() {}

    public record CreateInput(
        @Doc(value = "Display name.", required = true) String name,
        @Doc("ISIN; must be unique in the file.") String isin,
        @Doc("WKN.") String wkn,
        @Doc("Ticker symbol, e.g. 'SAP.DE' for Yahoo.") String ticker,
        @Doc("ISO 4217 currency of the quotes. Defaults to the file's base currency.") String currency,
        @Doc("PP quote feed id for historical quotes, e.g. YAHOO, GENERIC_HTML_TABLE, MANUAL (default).") String feed,
        @Doc("Feed URL for URL-based feeds.") String feedUrl,
        @Doc("Free-text note.") String note,
        @Doc("Download historical quotes right after creating it.") Boolean fetchQuotes
    ) {}

    public record UpdateInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc("New display name.") String name,
        @Doc("ISIN; must stay unique in the file.") String isin,
        @Doc("WKN; empty string clears it.") String wkn,
        @Doc("Ticker symbol; empty string clears it.") String ticker,
        @Doc("ISO 4217 currency. Only allowed while the security has no transactions.") String currency,
        @Doc("PP quote feed id for historical quotes.") String feed,
        @Doc("Feed URL; empty string clears it.") String feedUrl,
        @Doc("Note; empty string clears it.") String note,
        @Doc("Retired (inactive) flag.") Boolean retired,
        @Doc("Download historical quotes after the update.") Boolean fetchQuotes
    ) {}

    public record ClassifyInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc(value = "Replaces the security's assignments in every taxonomy listed here; other taxonomies stay "
            + "untouched. Weights of one taxonomy may not exceed 10000 (= 100%).", required = true)
        List<TaxonomyAssignmentInput> assignments
    ) {}

    public record Classified(String uuid, List<AssignedTaxonomyResult> assigned) {}

    static List<Operation<?>> all(PortfolioWriteAdapter adapter) {
        return List.of(
            Operation.of("instrument.create", "Create a security (ISIN duplicate check, optional quote download).",
                CreateInput.class, "INSTRUMENT_CREATED",
                (client, in, ctx) -> {
                    InstrumentCoreMutation res = adapter.createInstrument(client, new CreateInstrumentRequest(
                        in.name(), in.isin(), in.wkn(), in.ticker(), in.currency(), in.feed(), in.feedUrl(),
                        in.note(), Boolean.TRUE.equals(in.fetchQuotes()) && !ctx.preview(), null));
                    return OpOutcome.changed(res.security().uuid(), res,
                        "Created instrument '" + res.security().name() + "' (" + res.security().uuid() + ")");
                }),
            Operation.of("instrument.update", "Change master data, quote feed or retired flag of a security. "
                    + "Omitted fields stay unchanged.",
                UpdateInput.class, "INSTRUMENT_UPDATED",
                (client, in, ctx) -> {
                    String uuid = Inputs.required(in.uuid(), "uuid");
                    InstrumentCoreMutation res = adapter.patchInstrument(client, uuid, new PatchInstrumentRequest(
                        in.name(), in.isin(), in.wkn(), in.ticker(), in.currency(), in.feed(), in.feedUrl(),
                        in.note(), in.retired(), Boolean.TRUE.equals(in.fetchQuotes()) && !ctx.preview(), null));
                    return OpOutcome.changed(uuid, res,
                        "Updated instrument '" + res.security().name() + "' (" + uuid + ")");
                }),
            Operation.of("instrument.classify", "Assign a security to taxonomy categories (weight 10000 = 100%).",
                ClassifyInput.class, "TAXONOMY_ASSIGNED",
                (client, in, ctx) -> {
                    String uuid = Inputs.required(in.uuid(), "uuid");
                    List<AssignedTaxonomyResult> assigned = adapter.assignTaxonomies(client, uuid,
                        new AssignTaxonomiesRequest(null, null, in.assignments()), false);
                    return OpOutcome.changed(uuid, new Classified(uuid, assigned),
                        "Assigned " + assigned.size() + " taxonomy classification(s) for instrument " + uuid);
                })
        );
    }
}
