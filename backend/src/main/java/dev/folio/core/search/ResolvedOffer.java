package dev.folio.core.search;

import dev.folio.core.model.Nullable;
import name.abuchen.portfolio.online.SecuritySearchProvider.ResultItem;

/**
 * An offer with PP's result row behind it, ready to create the security from.
 *
 * @param quoteCurrency unit the quotes come in, see {@link QuoteProbe#unit}; null when neither listing nor feed says
 */
public record ResolvedOffer(OfferId offer, ResultItem item, String name, @Nullable String quoteCurrency) {}
