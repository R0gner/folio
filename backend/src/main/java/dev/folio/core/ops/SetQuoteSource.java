package dev.folio.core.ops;

import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.QuoteDownload;
import dev.folio.core.QuoteSourceCatalog;
import dev.folio.core.model.CoreModels.PricePoint;
import dev.folio.core.model.CoreModels.SecurityInfo;
import dev.folio.core.model.SearchModels.QuotePreview;
import dev.folio.core.search.OfferResolver;
import dev.folio.core.search.QuoteProbe;
import dev.folio.core.search.ResolvedOffer;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Supplier;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.online.QuoteFeed;

/**
 * {@code instrument.setQuoteSource}: an existing security takes the feed settings of an offer of the security search,
 * like PP desktop's "Find quote provider". Stored prices stay, so the new quotes have to continue them: same
 * currency, same order of magnitude.
 */
final class SetQuoteSource {

    private SetQuoteSource() {}

    public record Input(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc(value = "Offer id from the search hit of this security (key 's~' + uuid): one listing with one quote feed.",
            required = true) String offer
    ) {}

    /** @param quotesPending the quotes are being loaded in the background and arrive with a later revision */
    public record SourceSet(SecurityInfo security, boolean quotesPending) {}

    private record Prepared(ResolvedOffer offer, QuotePreview quotes) {}

    static Operation<Input> operation(Supplier<? extends OfferResolver> offers) {
        return Operation.of("instrument.setQuoteSource", "Give an existing security the quote source of an offer of the "
                + "security search: feed, feed settings and ticker. Stored prices stay; refused when the offer has no quotes, "
                + "another currency or prices far from the stored ones. New quotes load in the background afterwards.",
            Input.class, "INSTRUMENT_UPDATED",
            in -> {
                String offer = Inputs.required(in.offer(), "offer");
                return new Prepared(offers.get().resolve(offer, true), offers.get().quotes(offer));
            },
            (client, in, ctx) -> apply(client, in, ctx, (Prepared) ctx.prepared()));
    }

    private static OpOutcome apply(Client client, Input in, OpContext ctx, Prepared prepared) {
        Security sec = InstrumentOps.require(client, in.uuid());
        requireContinues(sec, prepared.quotes());

        Map<String, Object> before = InstrumentOps.masterData(sec);
        List<String> propertiesBefore = feedProperties(sec);
        Security found = prepared.offer().item().create(new Client());
        String latestTicker = QuoteDownload.latestTicker(sec);
        sec.setFeed(found.getFeed());
        sec.setFeedURL(found.getFeedURL());
        sec.setTickerSymbol(found.getTickerSymbol());
        found.getProperties().filter(p -> p.getType() == SecurityProperty.Type.FEED)
            .forEach(p -> sec.setPropertyValue(p.getType(), p.getName(), p.getValue()));
        keepLatestFeed(sec, latestTicker);

        List<FieldChange> values = FieldChange.between(before, InstrumentOps.masterData(sec));
        boolean changed = !values.isEmpty() || !propertiesBefore.equals(feedProperties(sec));
        SourceSet result = new SourceSet(InstrumentOps.info(sec), changed);
        if (!changed) {
            return OpOutcome.unchanged(sec.getUUID(), result, "'" + sec.getName() + "' already has this quote source")
                .on(sec.getName());
        }
        ctx.loadQuotesAfterwards(sec.getUUID());
        return OpOutcome.changed(sec.getUUID(), result, "Set the quote source of '" + sec.getName() + "' ("
            + sec.getUUID() + ")").on(sec.getName()).withValues(values);
    }

    /** A source of its own for the latest quote is another choice of the user's; it goes on with the ticker it knows. */
    private static void keepLatestFeed(Security sec, String latestTicker) {
        String own = trimToNull(sec.getLatestFeed());
        String pinned = null;
        if (own == null || own.equals(sec.getFeed())) {
            sec.setLatestFeed(null);
            sec.setLatestFeedURL(null);
        } else if (!QuoteFeed.MANUAL.equals(own) && !Objects.equals(latestTicker, sec.getTickerSymbol())) {
            pinned = latestTicker;
        }
        sec.setPropertyValue(SecurityProperty.Type.FEED, QuoteFeed.TICKER_SYMBOL_LATEST, pinned);
    }

    private static List<String> feedProperties(Security sec) {
        return sec.getProperties().map(SecurityProperty::toString).sorted().toList();
    }

    /** New quotes are added to the stored ones, so both must mean the same. */
    private static void requireContinues(Security sec, QuotePreview quotes) {
        String source = QuoteSourceCatalog.feedName(quotes.feed());
        if (quotes.prices().isEmpty()) {
            throw new CoreValidationException(ErrorCode.QUOTE_SOURCE_EMPTY, Map.of("name", sec.getName(), "source", source),
                source + " returned no quotes for '" + sec.getName() + "'"
                    + (quotes.errors().isEmpty() ? "." : ": " + quotes.errors().get(0)));
        }
        String currency = sec.getCurrencyCode();
        // An index has no currency.
        if (currency != null && !currency.equals(quotes.currency())) {
            String expected = quotes.currency() == null ? "?" : quotes.currency();
            throw new CoreValidationException(ErrorCode.SEARCH_CURRENCY_MISMATCH,
                Map.of("name", sec.getName(), "currency", currency, "expected", expected),
                "'" + sec.getName() + "' is quoted in " + expected + " here, not in " + currency + ".");
        }
        List<SecurityPrice> stored = sec.getPrices();
        if (stored.isEmpty()) return;
        SecurityPrice last = stored.get(stored.size() - 1);
        PricePoint nearest = quotes.prices().stream()
            .min(Comparator.comparingLong(p -> Math.abs(ChronoUnit.DAYS.between(last.getDate(), p.date())))).orElseThrow();
        if (!QuoteProbe.plausible(last, nearest.date(), nearest.close())) {
            throw new CoreValidationException(ErrorCode.QUOTE_SOURCE_PRICE_DIFFERS, Map.of("name", sec.getName(), "source", source),
                "The quotes of " + source + " are far from the stored prices of '" + sec.getName() + "' ("
                    + nearest.close() + " on " + nearest.date() + "); probably another security.");
        }
    }
}
