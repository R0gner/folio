package dev.folio.core.ops;

import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.model.CoreModels.SecurityInfo;
import dev.folio.core.model.Nullable;
import dev.folio.core.search.FileView;
import dev.folio.core.search.OfferId;
import dev.folio.core.search.OfferResolver;
import dev.folio.core.search.ResolvedOffer;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Supplier;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityProperty;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.util.Isin;

/**
 * {@code instrument.createFromSearch}: PP's own search result creates the security, so feed, feed URL and feed
 * properties are what PP desktop would store. Only the currency is never left to PP, which falls back to the
 * file's base currency where a source states none: a US share would keep dollar quotes as euros.
 */
final class CreateFromSearch {

    private CreateFromSearch() {}

    public record Input(
        @Doc(value = "Offer id of a search hit: one listing with one quote feed.", required = true) String offer,
        @Doc("Currency the quotes come in, as the quote preview states it (PP's code, GBX for London's pence). "
            + "Required when the listing states none; any other currency is refused.") String currency,
        @Doc("Display name. Defaults to the one the offer's source uses, which can differ from the name of the search hit.") String name,
        @Doc("ISIN; must be unique in the file. Defaults to the one of the search hit.") String isin,
        @Doc("WKN. Defaults to the one of the search hit.") String wkn,
        @Doc("Free-text note.") String note,
        @Doc("Keep prices by hand: create the security with PP's MANUAL feed instead of the offer's.") Boolean manualQuotes
    ) {}

    /** @param quotesPending the historical quotes are being loaded in the background and arrive with a later revision */
    public record Created(SecurityInfo security, boolean quotesPending) {}

    static Operation<Input> operation(Supplier<? extends OfferResolver> offers) {
        return Operation.of("instrument.createFromSearch", "Create a security from an offer of the security search, "
                + "with the feed settings Portfolio Performance uses. Its historical quotes load in the background afterwards.",
            Input.class, "INSTRUMENT_CREATED",
            in -> offers.get().resolve(Inputs.required(in.offer(), "offer"), Boolean.TRUE.equals(in.manualQuotes())),
            (client, in, ctx) -> apply(client, in, ctx, (ResolvedOffer) ctx.prepared()));
    }

    private static OpOutcome apply(Client client, Input in, OpContext ctx, ResolvedOffer resolved) {
        OfferId offer = resolved.offer();
        String name = trimToNull(in.name()) != null ? in.name().trim() : resolved.name();
        String isin = trimToNull(in.isin()) != null ? in.isin().trim().toUpperCase(Locale.ROOT) : offer.isin();
        String currency = currency(in.currency(), name, offer.currency(), resolved.quoteCurrency());
        boolean manual = Boolean.TRUE.equals(in.manualQuotes());

        Security sec = resolved.item().create(client);
        sec.setName(name);
        sec.setIsin(isin);
        sec.setWkn(trimToNull(in.wkn()) != null ? in.wkn().trim() : offer.wkn());
        sec.setCurrencyCode(currency);
        sec.setNote(trimToNull(in.note()));
        if (manual) {
            sec.setFeed(QuoteFeed.MANUAL);
            sec.setFeedURL(null);
            sec.setLatestFeed(null);
            sec.setLatestFeedURL(null);
            sec.removePropertyIf(p -> p.getType() == SecurityProperty.Type.FEED);
        }
        requireNew(client, sec);
        client.addSecurity(sec);
        if (!manual) ctx.loadQuotesAfterwards(sec.getUUID());
        return OpOutcome.changed(sec.getUUID(), new Created(InstrumentOps.info(sec), !manual),
            "Created instrument '" + name + "' (" + sec.getUUID() + ") from the security search").on(name);
    }

    /**
     * The unit the quotes come in; an open or contradicting one is an error, never a guess.
     *
     * @param listed what the search shows for the listing
     * @param quoted what the quotes are in, where that is known
     */
    private static String currency(@Nullable String wanted, String name, @Nullable String listed, @Nullable String quoted) {
        String choice = trimToNull(wanted) == null ? null : pence(wanted.trim());
        if (choice == null) {
            if (listed != null) return quoted != null ? quoted : listed;
            throw new CoreValidationException(ErrorCode.SEARCH_CURRENCY_REQUIRED, Map.of("name", name),
                "No source states the currency of '" + name + "'; set 'currency'"
                    + (quoted == null ? "." : " (its quotes are in " + quoted + ")."));
        }
        String currency = InstrumentOps.optionalCurrency(choice);
        if (quoted != null && !quoted.equals(currency)) {
            throw new CoreValidationException(ErrorCode.SEARCH_CURRENCY_MISMATCH,
                Map.of("name", name, "currency", currency, "expected", quoted),
                "'" + name + "' is quoted in " + quoted + " here, not in " + currency + ".");
        }
        return currency;
    }

    /** London's pence are GBX in PP; upper-casing "GBp" would make them pounds. */
    private static String pence(String currency) {
        return "GBp".equals(currency) ? "GBX" : currency;
    }

    /** The search marks such a hit as already in the file, by the same rule. */
    private static void requireNew(Client client, Security sec) {
        if (sec.getIsin() != null && !sec.getIsin().matches(Isin.PATTERN)) {
            throw new CoreValidationException("'isin' must be 12 characters like DE000BAY0017.");
        }
        FileView.Known existing = FileView.of(client).find(FileView.known(sec));
        if (existing != null) {
            throw new CoreDuplicateException(ErrorCode.INSTRUMENT_EXISTS, Map.of("name", existing.name(), "uuid", existing.uuid()),
                "The file already has '" + existing.name() + "' (uuid=" + existing.uuid() + ").");
        }
    }
}
