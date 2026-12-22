package dev.folio.core.model;

import dev.folio.core.ops.Doc;
import java.time.LocalDate;
import java.util.List;

/**
 * The global security search: all of PP's search providers asked at once, one hit per security, and for each
 * listing the quote feeds that serve it. Merging, ranking and preselection happen here, so the web UI and MCP
 * agents see the same answer.
 */
public final class SearchModels {

    private SearchModels() {}

    /**
     * What the sources have answered so far. While {@code complete} is false, ask again with
     * {@code answered} set to this value: the request then waits for the next source instead of polling.
     *
     * @param totalCount hits before {@code limit} was applied
     */
    public record SecuritySearchReport(
        String fileId,
        String query,
        boolean complete,
        @Doc("Number of sources that have finished (answered, failed or timed out)") int answered,
        List<SearchSource> sources,
        @Doc("Best match first; securities of the file rank above online hits") List<SecurityHit> results,
        int totalCount
    ) {}

    /** @param state SKIPPED: the source needs an API key that is not stored, so it was not asked */
    public record SearchSource(
        String id,
        String name,
        @Doc(allowed = {"PENDING", "DONE", "FAILED", "PAUSED", "SKIPPED"}) String state,
        int hits
    ) {}

    /** One hit with every source asked specifically for it. */
    public record SecurityHitReport(
        String fileId,
        SecurityHit hit,
        @Doc("The hit may lack listings and offers of a source that is FAILED or PAUSED; ask again in a moment")
        List<SearchSource> sources
    ) {}

    /**
     * One security, merged over every source that knows it (by ISIN, else by ticker).
     *
     * @param key          identifies the hit in {@code /search/securities/{key}}; stable for the same security
     * @param securityUuid set when the file already contains the security
     */
    public record SecurityHit(
        String key,
        @Nullable String securityUuid,
        String name,
        @Nullable String isin,
        @Nullable String wkn,
        @Doc(allowed = {"SHARE", "ETF", "FUND", "BOND", "CRYPTO", "INDEX", "OTHER"}) String type,
        @Doc("Trading venues, the best one for the file first (its base currency, then PP's order)")
        List<SecurityListing> listings
    ) {}

    /**
     * One trading venue of a security.
     *
     * @param currency null when no source states it (Yahoo's search does not): the caller has to choose one,
     *                 it is never silently the file's base currency. The security gets the unit its quotes really
     *                 come in, which {@link QuotePreview#currency} states; a feed may differ from the listing, for
     *                 example in pence (GBX) instead of pounds (GBP), which is a factor of 100
     */
    public record SecurityListing(
        @Nullable String ticker,
        @Nullable String currency,
        @Nullable @Doc("Exchange code of the source, e.g. XETR") String exchange,
        @Nullable @Doc("Readable name of the exchange") String exchangeName,
        @Doc("Quote feeds for this listing, the preferred one first: usable feeds before blocked ones, "
            + "PP's quote service first when signed in, then feeds without account or key")
        List<QuoteOffer> offers
    ) {}

    /**
     * A quote feed that serves a listing.
     *
     * @param id opaque handle for the quote preview, {@code instrument.createFromSearch} and
     *           {@code instrument.setQuoteSource}; it carries
     *           everything needed to repeat the lookup, so it outlives the server's cache
     */
    public record QuoteOffer(
        String id,
        String feed,
        String feedName,
        @Doc(allowed = {"READY", "NEEDS_LOGIN", "NEEDS_KEY"}) String state,
        @Doc("Whether it also has quotes of the running day, not only closing prices") boolean live
    ) {}

    /** Quotes of an offer as the feed delivers them today; nothing is saved. */
    public record QuotePreview(
        String offer,
        String feed,
        @Nullable @Doc("Unit the quotes really come in and the only currency instrument.createFromSearch accepts for this offer; "
            + "goes before the listing's currency where they differ. Null when neither listing nor feed states it")
        String currency,
        int priceCount,
        @Nullable LocalDate firstDate,
        @Nullable LocalDate lastDate,
        @Doc("Closing prices of the last months, oldest first") List<CoreModels.PricePoint> prices,
        List<String> errors
    ) {}
}
