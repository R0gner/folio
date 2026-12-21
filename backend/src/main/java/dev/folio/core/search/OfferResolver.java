package dev.folio.core.search;

/** Finds the search result an offer id stands for; asks the source again when its answer is no longer cached. */
public interface OfferResolver {

    /**
     * May take as long as a search and a quote download.
     *
     * @param manualQuotes the feed will not be used, so it is not asked for the unit of its quotes
     * @throws dev.folio.core.CodedException when the source does not have the offer any more
     */
    ResolvedOffer resolve(String offerId, boolean manualQuotes);
}
