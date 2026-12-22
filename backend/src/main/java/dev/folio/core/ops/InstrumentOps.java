package dev.folio.core.ops;

import dev.folio.core.ErrorCode;
import dev.folio.core.HistoryDifference;
import dev.folio.core.WarningCode;
import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.FeedSettings;
import dev.folio.core.PortfolioWriteAdapter;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.PriceChange;
import dev.folio.core.QuoteDownload;
import dev.folio.core.model.CoreModels.SecurityInfo;
import dev.folio.core.model.Nullable;
import dev.folio.core.model.WriteModels.AssignTaxonomiesRequest;
import dev.folio.core.model.WriteModels.AssignedTaxonomyResult;
import dev.folio.core.model.WriteModels.TaxonomyAssignmentInput;
import dev.folio.core.model.WriteModels.WriteWarning;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Locale;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityEvent;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeedData;

/** Security (instrument) operations: master data, quotes, events, taxonomy assignment. */
public final class InstrumentOps {

    private InstrumentOps() {}

    private static final String FEED_PROPERTIES = "What the feed needs besides ticker and URL, by PP property name, e.g. "
        + "GENERIC-JSON-DATE and GENERIC-JSON-CLOSE (JSON paths). GET /quote-feeds lists them per feed.";

    public record CreateInput(
        @Doc(value = "Display name.", required = true) String name,
        @Doc("ISIN; must be unique in the file.") String isin,
        @Doc("WKN.") String wkn,
        @Doc("Ticker symbol, e.g. 'SAP.DE' for Yahoo.") String ticker,
        @Doc("ISO 4217 currency of the quotes. Defaults to the file's base currency.") String currency,
        @Doc("ISO 4217 target currency for exchange-rate securities (PP 'Zielwährung').") String targetCurrency,
        @Doc("Trading calendar id, e.g. 'de', 'nyse'. Empty = PP default.") String calendar,
        @Doc("PP quote feed id for historical quotes, e.g. YAHOO, GENERIC_HTML_TABLE, MANUAL (default).") String feed,
        @Doc("URL for URL-based historical feeds.") String feedUrl,
        @Doc("PP quote feed id for the latest (intraday) quote. Empty = same as 'feed'.") String latestFeed,
        @Doc("URL for a URL-based latest-quote feed.") String latestFeedUrl,
        @Doc(FEED_PROPERTIES) java.util.Map<String, String> feedProperties,
        @Doc("Free-text note.") String note,
        @Doc("Download historical quotes right after creating it.") Boolean fetchQuotes
    ) {}

    public record UpdateInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc("New display name.") String name,
        @Doc("ISIN; must stay unique in the file. Empty string clears it.") String isin,
        @Doc("WKN; empty string clears it.") String wkn,
        @Doc("Ticker symbol; empty string clears it.") String ticker,
        @Doc("ISO 4217 currency. Only allowed while the security has no transactions.") String currency,
        @Doc("ISO 4217 target currency (exchange-rate securities); empty string clears it.") String targetCurrency,
        @Doc("Trading calendar id; empty string resets to the PP default.") String calendar,
        @Doc("PP quote feed id for historical quotes.") String feed,
        @Doc("Historical feed URL; empty string clears it.") String feedUrl,
        @Doc("Latest-quote feed id; empty string = same as 'feed'.") String latestFeed,
        @Doc("Latest-quote feed URL; empty string clears it.") String latestFeedUrl,
        @Doc(FEED_PROPERTIES + " Properties not named stay; an empty string clears one.") java.util.Map<String, String> feedProperties,
        @Doc("Note; empty string clears it.") String note,
        @Doc("Retired (inactive) flag.") Boolean retired,
        @Doc("Download historical quotes after the update.") Boolean fetchQuotes
    ) {}

    public record UuidInput(
        @Doc(value = "Security UUID.", required = true) String uuid
    ) {}

    public record RefreshQuotesInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc("Load the whole history and store it in place of the closing prices there are, e.g. after another factor "
            + "or source. Days the feed does not have are dropped; without an answer everything stays. Default false: "
            + "like PP, only new days are added and the last stored one is overwritten.")
        Boolean replaceHistory
    ) {}

    public record PriceInput(
        @Doc(value = "Quote date (YYYY-MM-DD).", required = true) LocalDate date,
        @Doc(value = "Closing price in the security's currency.", required = true) Double close
    ) {}

    public record SetPricesInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc(value = "Prices to insert or overwrite (one per date).", required = true) List<PriceInput> prices
    ) {}

    public record DeletePricesInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc("First date to delete (inclusive). Omit both dates to delete all prices.") LocalDate from,
        @Doc("Last date to delete (inclusive).") LocalDate to
    ) {}

    public record EventInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc(value = "Event date (YYYY-MM-DD).", required = true) LocalDate date,
        @Doc(value = "Event type. STOCK_SPLIT only records the split; it does not adjust shares or prices.",
            required = true, allowed = {"STOCK_SPLIT", "NOTE"})
        String type,
        @Doc("Details: the ratio new:old shares for a split (e.g. '2:1'), or the note text.") String details
    ) {}

    public record SplitInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc(value = "Ex-date of the split: bookings and prices before this date are adjusted.", required = true)
        LocalDate date,
        @Doc(value = "New shares per old shares, e.g. newShares 4 and oldShares 1 for a 4:1 split. Reverse splits "
            + "swap the sides (1:10).", required = true)
        Double newShares,
        @Doc(value = "Old shares of the ratio.", required = true) Double oldShares,
        @Doc("Multiply the shares of every booking of the security before the ex-date (PP wizard default: true).")
        Boolean adjustTransactions,
        @Doc("Divide every historical price before the ex-date (PP wizard default: true).") Boolean adjustPrices
    ) {}

    public record SplitResult(String uuid, LocalDate date, String ratio, int transactionsAdjusted, int pricesAdjusted) {}

    public record DeleteEventInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc(value = "Event date.", required = true) LocalDate date,
        @Doc(value = "Event type.", required = true, allowed = {"STOCK_SPLIT", "NOTE", "DIVIDEND_PAYMENT"}) String type,
        @Doc("Details; required when several events with different details share date and type.") String details
    ) {}

    public record ClassifyInput(
        @Doc(value = "Security UUID.", required = true) String uuid,
        @Doc(value = "Replaces the security's assignments in every taxonomy listed here; other taxonomies stay "
            + "untouched. Weights of one taxonomy may not exceed 10000 (= 100%).", required = true)
        List<TaxonomyAssignmentInput> assignments
    ) {}

    public record InstrumentResult(
        SecurityInfo security,
        boolean quotesFetched,
        @Doc("Set when the fetched closes clearly differ from stored ones of the same days, which stay: the series now "
            + "has a jump. `instrument.refreshQuotes` with `replaceHistory` loads it again.")
        @Nullable HistoryDifference historyDiffers
    ) {}

    public record Classified(String uuid, List<AssignedTaxonomyResult> assigned) {}

    public record PricesChanged(String uuid, int changed, int priceCount) {}

    public record EventState(String uuid, LocalDate date, String type, String details) {}

    public record Deleted(String uuid, String name) {}

    static List<Operation<?>> all(PortfolioWriteAdapter adapter) {
        return List.of(
            Operation.of("instrument.create", "Create a security (ISIN duplicate check, optional quote download).",
                CreateInput.class, "INSTRUMENT_CREATED",
                (client, in, ctx) -> {
                    String name = Inputs.required(in.name(), "name");
                    String isin = trimToNull(in.isin());
                    if (isin != null) requireUniqueIsin(client, isin, null);
                    Security sec = new Security(name, AccountOps.currency(client, in.currency()));
                    sec.setIsin(isin);
                    sec.setWkn(trimToNull(in.wkn()));
                    sec.setTickerSymbol(trimToNull(in.ticker()));
                    sec.setTargetCurrencyCode(optionalCurrency(in.targetCurrency()));
                    sec.setCalendar(trimToNull(in.calendar()));
                    sec.setFeed(trimToNull(in.feed()) != null ? requireFeed(in.feed()) : QuoteFeed.MANUAL);
                    sec.setFeedURL(trimToNull(in.feedUrl()));
                    sec.setLatestFeed(trimToNull(in.latestFeed()) != null ? requireFeed(in.latestFeed()) : null);
                    sec.setLatestFeedURL(trimToNull(in.latestFeedUrl()));
                    if (in.feedProperties() != null) FeedSettings.write(sec, in.feedProperties());
                    sec.setNote(trimToNull(in.note()));
                    client.addSecurity(sec);
                    boolean fetched = Boolean.TRUE.equals(in.fetchQuotes())
                        && fetchHistorical(sec, ctx, false).map(QuoteDownload.Result::changed).orElse(false);
                    return OpOutcome.changed(sec.getUUID(), new InstrumentResult(info(sec), fetched, null),
                        "Created instrument '" + name + "' (" + sec.getUUID() + ")").on(name);
                }),
            Operation.of("instrument.update", "Change master data, quote feeds or retired flag of a security. "
                    + "Omitted fields stay unchanged.",
                UpdateInput.class, "INSTRUMENT_UPDATED",
                (client, in, ctx) -> {
                    Security sec = require(client, in.uuid());
                    java.util.Map<String, Object> before = masterData(sec);
                    if (in.name() != null) sec.setName(Inputs.required(in.name(), "name"));
                    if (in.isin() != null) {
                        String isin = trimToNull(in.isin());
                        if (isin != null) requireUniqueIsin(client, isin, sec);
                        sec.setIsin(isin);
                    }
                    if (in.wkn() != null) sec.setWkn(trimToNull(in.wkn()));
                    if (in.ticker() != null) sec.setTickerSymbol(trimToNull(in.ticker()));
                    if (in.currency() != null) {
                        String currency = AccountOps.currency(client, in.currency());
                        // Changing the currency of a security with bookings breaks PP's GROSS_VALUE/forex units
                        if (!currency.equals(sec.getCurrencyCode()) && sec.hasTransactions(client)) {
                            throw new CoreValidationException(ErrorCode.INSTRUMENT_CURRENCY_LOCKED,
                                java.util.Map.of("name", sec.getName()), "Cannot change currency of instrument '" + sec.getName()
                                + "' because it already has recorded transactions.");
                        }
                        sec.setCurrencyCode(currency);
                    }
                    if (in.targetCurrency() != null) sec.setTargetCurrencyCode(optionalCurrency(in.targetCurrency()));
                    if (in.calendar() != null) sec.setCalendar(trimToNull(in.calendar()));
                    if (in.feed() != null) {
                        sec.setFeed(trimToNull(in.feed()) != null ? requireFeed(in.feed()) : QuoteFeed.MANUAL);
                    }
                    if (in.feedUrl() != null) sec.setFeedURL(trimToNull(in.feedUrl()));
                    if (in.latestFeed() != null) {
                        sec.setLatestFeed(trimToNull(in.latestFeed()) != null ? requireFeed(in.latestFeed()) : null);
                    }
                    if (in.latestFeedUrl() != null) sec.setLatestFeedURL(trimToNull(in.latestFeedUrl()));
                    if (in.feedProperties() != null) FeedSettings.write(sec, in.feedProperties());
                    if (in.note() != null) sec.setNote(trimToNull(in.note()));
                    if (in.retired() != null) sec.setRetired(in.retired());
                    boolean fetch = Boolean.TRUE.equals(in.fetchQuotes());
                    Optional<QuoteDownload.Result> download = fetch ? fetchHistorical(sec, ctx, false) : Optional.empty();
                    boolean fetched = download.map(QuoteDownload.Result::changed).orElse(false);
                    java.util.Map<String, Object> after = masterData(sec);
                    List<FieldChange> values = FieldChange.between(before, after);
                    InstrumentResult result = new InstrumentResult(info(sec), fetched,
                        download.flatMap(QuoteDownload.Result::difference).orElse(null));
                    // The preview cannot know what the feed returns, so a requested fetch counts as a change there.
                    if (values.isEmpty() && !fetched && !(fetch && ctx.preview())) {
                        return OpOutcome.unchanged(sec.getUUID(), result,
                            "No change to instrument '" + sec.getName() + "'").on(sec.getName());
                    }
                    return OpOutcome.changed(sec.getUUID(), result,
                        "Updated instrument '" + sec.getName() + "' (" + sec.getUUID() + ")")
                        .on(sec.getName()).withValues(values);
                }),
            Operation.of("instrument.delete", "Delete a security that has no transactions and no savings plan. "
                    + "Its prices, events, watchlist entries and taxonomy assignments go with it.",
                UuidInput.class, "INSTRUMENT_DELETED",
                (client, in, ctx) -> {
                    Security sec = require(client, in.uuid());
                    if (sec.hasTransactions(client)) {
                        throw new CoreValidationException(ErrorCode.INSTRUMENT_HAS_TRANSACTIONS,
                            java.util.Map.of("name", sec.getName()), "Instrument '" + sec.getName()
                            + "' has transactions; retire it instead.");
                    }
                    for (InvestmentPlan plan : client.getPlans()) {
                        if (plan.getSecurity() == sec) {
                            throw new CoreValidationException(ErrorCode.INSTRUMENT_IN_PLAN,
                                java.util.Map.of("name", sec.getName(), "plan", plan.getName()), "Instrument '" + sec.getName()
                                + "' is used by savings plan '" + plan.getName() + "'.");
                        }
                    }
                    client.removeSecurity(sec);
                    return OpOutcome.changed(sec.getUUID(), new Deleted(sec.getUUID(), sec.getName()),
                        "Deleted instrument '" + sec.getName() + "' (" + sec.getUUID() + ")").on(sec.getName());
                }),
            Operation.of("instrument.setPrices", "Insert or overwrite historical closing prices (manual quotes).",
                SetPricesInput.class, "PRICES_UPDATED",
                (client, in, ctx) -> {
                    Security sec = require(client, in.uuid());
                    List<PriceInput> prices = Inputs.required(in.prices(), "prices");
                    if (prices.isEmpty()) throw new CoreValidationException("'prices' must not be empty.");
                    List<SecurityPrice> parsed = new ArrayList<>(prices.size());
                    for (int i = 0; i < prices.size(); i++) {
                        PriceInput p = prices.get(i);
                        if (p == null || p.date() == null || p.close() == null || p.close() <= 0) {
                            throw new CoreValidationException("prices[" + i + "]: 'date' and 'close' > 0 are required.");
                        }
                        if (!Double.isFinite(p.close()) || p.close() > MAX_QUOTE) {
                            throw new CoreValidationException("prices[" + i + "]: 'close' is larger than a portfolio file can store.");
                        }
                        long scaled = Values.Quote.factorize(p.close());
                        if (PpNumberUtil.quoteValue(scaled) <= 0) {
                            // stored, it would read back (and chart) as a price of 0
                            throw new CoreValidationException("prices[" + i + "]: 'close' rounds to 0 at 6 decimals.");
                        }
                        parsed.add(new SecurityPrice(p.date(), scaled));
                    }
                    for (SecurityPrice p : parsed) sec.addPrice(p, true);
                    return OpOutcome.changed(sec.getUUID(), new PricesChanged(sec.getUUID(), parsed.size(), sec.getPrices().size()),
                        "Set " + parsed.size() + " price(s) of '" + sec.getName() + "'")
                        .on(sec.getName()).withCount(parsed.size()).withValues(priceRange(parsed));
                }),
            Operation.of("instrument.deletePrices", "Delete historical prices in a date range, or all of them.",
                DeletePricesInput.class, "PRICES_DELETED",
                (client, in, ctx) -> {
                    Security sec = require(client, in.uuid());
                    List<SecurityPrice> doomed = sec.getPrices().stream()
                        .filter(p -> (in.from() == null || !p.getDate().isBefore(in.from()))
                            && (in.to() == null || !p.getDate().isAfter(in.to())))
                        .toList();
                    doomed.forEach(sec::removePrice);
                    PricesChanged res = new PricesChanged(sec.getUUID(), doomed.size(), sec.getPrices().size());
                    String summary = "Deleted " + doomed.size() + " price(s) of '" + sec.getName() + "'";
                    OpOutcome out = doomed.isEmpty() ? OpOutcome.unchanged(sec.getUUID(), res, summary)
                        : OpOutcome.changed(sec.getUUID(), res, summary);
                    return out.on(sec.getName()).withCount(doomed.size()).withValues(priceRange(doomed));
                }),
            Operation.of("instrument.refreshQuotes", "Download historical quotes of one security from its feed now.",
                RefreshQuotesInput.class, "QUOTES_REFRESHED",
                (client, in, ctx) -> {
                    Security sec = require(client, in.uuid());
                    if (QuoteFeed.MANUAL.equals(sec.getFeed()) || trimToNull(sec.getFeed()) == null) {
                        throw new CoreValidationException("Instrument '" + sec.getName() + "' uses manual quotes.");
                    }
                    int before = sec.getPrices().size();
                    // The preview cannot know what the feed returns; it reports a change so the commit runs.
                    // A commit that finds no new quotes is a no-op, and the executor then writes nothing.
                    boolean fetched = fetchHistorical(sec, ctx, Boolean.TRUE.equals(in.replaceHistory()))
                        .map(QuoteDownload.Result::changed).orElse(false);
                    if (!ctx.preview() && !fetched) {
                        ctx.warn(WriteWarning.of(WarningCode.NO_NEW_QUOTES, java.util.Map.of("security", sec.getName()),
                            "No new quotes for '" + sec.getName() + "'."));
                    }
                    PricesChanged res = new PricesChanged(sec.getUUID(), sec.getPrices().size() - before,
                        sec.getPrices().size());
                    String summary = "Refreshed quotes of '" + sec.getName() + "'";
                    OpOutcome out = ctx.preview() || fetched ? OpOutcome.changed(sec.getUUID(), res, summary)
                        : OpOutcome.unchanged(sec.getUUID(), res, summary);
                    return out.on(sec.getName()).withCount(Math.max(0, sec.getPrices().size() - before));
                }),
            Operation.of("instrument.addEvent", "Record a stock split or a note on a security's chart.",
                EventInput.class, "EVENT_ADDED",
                (client, in, ctx) -> {
                    Security sec = require(client, in.uuid());
                    SecurityEvent.Type type = eventType(in.type());
                    if (type == SecurityEvent.Type.DIVIDEND_PAYMENT) {
                        throw new CoreValidationException("Events of type " + type.name() + " come from quote feeds.");
                    }
                    String details = trimToNull(in.details());
                    if (type == SecurityEvent.Type.STOCK_SPLIT && !isSplitRatio(details)) {
                        throw new CoreValidationException("STOCK_SPLIT details must be the ratio new:old shares with "
                            + "two different sides, e.g. '2:1'.");
                    }
                    if (type == SecurityEvent.Type.NOTE && details == null) {
                        throw new CoreValidationException("A NOTE event needs a text in 'details'.");
                    }
                    SecurityEvent event = new SecurityEvent(Inputs.required(in.date(), "date"), type, details);
                    sec.addEvent(event);
                    return OpOutcome.changed(sec.getUUID(), eventState(sec, event),
                        "Added " + type.name() + " event on " + in.date() + " to '" + sec.getName() + "'").on(sec.getName())
                        .withValues(eventValues(event, false));
                }),
            Operation.of("instrument.split", "Apply a stock split like PP's split wizard: adjusts the shares of "
                    + "bookings and the historical prices before the ex-date and records a STOCK_SPLIT event.",
                SplitInput.class, "SECURITY_SPLIT",
                (client, in, ctx) -> {
                    Security sec = require(client, in.uuid());
                    LocalDate exDate = Inputs.required(in.date(), "date");
                    java.math.BigDecimal newShares = ratioPart(in.newShares(), "newShares");
                    java.math.BigDecimal oldShares = ratioPart(in.oldShares(), "oldShares");
                    if (newShares.compareTo(oldShares) == 0) {
                        throw new CoreValidationException("newShares and oldShares must differ.");
                    }
                    int txCount = 0;
                    if (!Boolean.FALSE.equals(in.adjustTransactions())) {
                        // Plan all changes first: a reverse split that rounds a booking to 0 shares would flip the
                        // position (#533), so it is rejected before anything is written.
                        List<Object[]> planned = new ArrayList<>();
                        for (var pair : sec.getTransactions(client)) {
                            var tx = pair.getTransaction();
                            if (!tx.getDateTime().toLocalDate().isBefore(exDate) || tx.getShares() == 0) continue;
                            long shares = java.math.BigDecimal.valueOf(tx.getShares()).multiply(newShares)
                                .divide(oldShares, Values.MC).setScale(0, java.math.RoundingMode.HALF_UP).longValue();
                            if (shares <= 0) {
                                throw new CoreValidationException("The ratio " + newShares.stripTrailingZeros().toPlainString() + ":"
                                    + oldShares.stripTrailingZeros().toPlainString() + " leaves the booking of "
                                    + tx.getDateTime().toLocalDate() + " with 0 shares.");
                            }
                            planned.add(new Object[] {tx, shares});
                        }
                        for (Object[] p : planned) {
                            ((name.abuchen.portfolio.model.Transaction) p[0]).setShares((Long) p[1]);
                            txCount++;
                        }
                    }
                    int priceCount = 0;
                    if (!Boolean.FALSE.equals(in.adjustPrices())) {
                        for (SecurityPrice price : sec.getPrices()) {
                            if (!price.getDate().isBefore(exDate)) continue;
                            price.setValue(java.math.BigDecimal.valueOf(price.getValue()).multiply(oldShares)
                                .divide(newShares, Values.MC).setScale(0, java.math.RoundingMode.HALF_UP).longValue());
                            priceCount++;
                        }
                        // The latest quote from before the split is on the old basis too.
                        var latest = sec.getLatest();
                        if (latest != null && latest.getDate() != null && latest.getDate().isBefore(exDate)) {
                            latest.setValue(java.math.BigDecimal.valueOf(latest.getValue()).multiply(oldShares)
                                .divide(newShares, Values.MC).setScale(0, java.math.RoundingMode.HALF_UP).longValue());
                        }
                    }
                    String ratio = newShares.stripTrailingZeros().toPlainString() + ":" + oldShares.stripTrailingZeros().toPlainString();
                    sec.addEvent(new SecurityEvent(exDate, SecurityEvent.Type.STOCK_SPLIT, ratio));
                    return OpOutcome.changed(sec.getUUID(), new SplitResult(sec.getUUID(), exDate, ratio, txCount, priceCount),
                        "Split '" + sec.getName() + "' " + ratio + " on " + exDate + " (" + txCount + " bookings, "
                            + priceCount + " prices adjusted)").on(sec.getName()).withCount(txCount + priceCount)
                        .withValues(List.of(FieldChange.of("date", null, exDate), FieldChange.of("ratio", null, ratio)));
                }),
            Operation.of("instrument.deleteEvent", "Delete a security event, identified by date, type and details.",
                DeleteEventInput.class, "EVENT_DELETED",
                (client, in, ctx) -> {
                    Security sec = require(client, in.uuid());
                    SecurityEvent.Type type = eventType(in.type());
                    String details = trimToNull(in.details());
                    List<SecurityEvent> matches = sec.getEvents().stream()
                        .filter(e -> e.getType() == type && e.getDate().equals(in.date()))
                        .filter(e -> details == null || details.equals(e.getDetails()))
                        .toList();
                    if (matches.isEmpty()) {
                        throw new CoreNotFoundException("No " + type.name() + " event on " + in.date()
                            + " for '" + sec.getName() + "'.");
                    }
                    // Identical events are interchangeable, so deleting one of them is unambiguous.
                    if (matches.stream().map(SecurityEvent::getDetails).distinct().count() > 1) {
                        throw new CoreValidationException(matches.size() + " events with different details match; "
                            + "pass 'details' to pick one.");
                    }
                    sec.removeEvent(matches.get(0));
                    return OpOutcome.changed(sec.getUUID(), eventState(sec, matches.get(0)),
                        "Deleted " + type.name() + " event on " + in.date() + " of '" + sec.getName() + "'").on(sec.getName())
                        .withValues(eventValues(matches.get(0), true));
                }),
            Operation.of("instrument.classify", "Assign a security to taxonomy categories (weight 10000 = 100%).",
                ClassifyInput.class, "TAXONOMY_ASSIGNED",
                (client, in, ctx) -> {
                    String uuid = Inputs.required(in.uuid(), "uuid");
                    List<AssignedTaxonomyResult> assigned = adapter.assignTaxonomies(client, uuid,
                        new AssignTaxonomiesRequest(null, null, in.assignments()), false);
                    return OpOutcome.changed(uuid, new Classified(uuid, assigned),
                        "Assigned " + assigned.size() + " taxonomy classification(s) for instrument " + uuid)
                        .on(require(client, uuid).getName()).withCount(assigned.size())
                        .withValues(assigned.stream().map(a -> FieldChange.of("category", null, a.taxonomyName() + ": "
                            + a.categoryPath() + " (" + (a.weight() / 100.0) + " %)")).toList());
                })
        );
    }

    /** First and last date of the prices an operation set or deleted. */
    private static List<FieldChange> priceRange(List<SecurityPrice> prices) {
        if (prices.isEmpty()) return List.of();
        LocalDate first = prices.stream().map(SecurityPrice::getDate).min(LocalDate::compareTo).orElseThrow();
        LocalDate last = prices.stream().map(SecurityPrice::getDate).max(LocalDate::compareTo).orElseThrow();
        return List.of(FieldChange.of("firstDate", null, first), FieldChange.of("lastDate", null, last));
    }

    /** An event's date, type and text; {@code removed} puts them on the old side. */
    private static List<FieldChange> eventValues(SecurityEvent e, boolean removed) {
        List<FieldChange> out = new ArrayList<>();
        java.util.function.BiConsumer<String, Object> add = (k, v) -> {
            if (v != null) out.add(removed ? FieldChange.of(k, v, null) : FieldChange.of(k, null, v));
        };
        add.accept("date", e.getDate());
        add.accept("eventType", e.getType().name());
        add.accept("details", e.getDetails());
        return out;
    }

    /** The feed's display name ("Yahoo Finance") for the audit log; the id when PP does not know it. */
    private static String feedName(String id) {
        if (id == null) return null;
        QuoteFeed feed = Factory.getQuoteFeedProvider(id);
        return feed != null ? feed.getName() : id;
    }

    private static String feedProperties(Security sec) {
        return trimToNull(FeedSettings.read(sec).entrySet().stream().map(e -> e.getKey() + "=" + e.getValue())
            .collect(java.util.stream.Collectors.joining(", ")));
    }

    /** Master data compared before/after a change to record which fields changed. */
    static java.util.Map<String, Object> masterData(Security sec) {
        java.util.Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("name", sec.getName());
        m.put("isin", sec.getIsin());
        m.put("wkn", sec.getWkn());
        m.put("ticker", sec.getTickerSymbol());
        m.put("currency", sec.getCurrencyCode());
        m.put("targetCurrency", sec.getTargetCurrencyCode());
        m.put("calendar", sec.getCalendar());
        m.put("feed", feedName(sec.getFeed()));
        m.put("feedUrl", sec.getFeedURL());
        m.put("latestFeed", feedName(sec.getLatestFeed()));
        m.put("latestFeedUrl", sec.getLatestFeedURL());
        m.put("feedProperties", feedProperties(sec));
        m.put("note", sec.getNote());
        m.put("retired", sec.isRetired());
        return m;
    }

    public record FeedTestInput(
        @Doc("Existing security UUID to start from; the other fields override its settings for this test only.")
        String uuid,
        @Doc("PP quote feed id, e.g. YAHOO, GENERIC_HTML_TABLE, GENERIC-JSON, PORTFOLIO_REPORT.") String feed,
        @Doc("Feed URL for URL-based feeds.") String feedUrl,
        @Doc("Feed of the latest quote; tested as well unless it is empty (same as 'feed') or MANUAL.") String latestFeed,
        @Doc("URL for a URL-based latest-quote feed.") String latestFeedUrl,
        @Doc(FEED_PROPERTIES) java.util.Map<String, String> feedProperties,
        @Doc("Ticker symbol.") String ticker,
        @Doc("ISIN.") String isin,
        @Doc("WKN.") String wkn,
        @Doc("ISO 4217 currency of the quotes.") String currency
    ) {}

    public record FeedTestResult(String feed, int priceCount, @Nullable LocalDate firstDate, @Nullable LocalDate lastDate,
                                 List<PriceInput> lastPrices, List<String> errors,
                                 @Doc("The latest quote; null when it comes from 'feed' or is MANUAL.") @Nullable LatestTest latest,
                                 @Doc("Set when the closes clearly differ from the stored ones of the same days: a refresh "
                                     + "keeps those, so the series would get a jump.")
                                 @Nullable HistoryDifference historyDiffers) {}

    public record LatestTest(String feed, @Nullable PriceInput price, List<String> errors) {}

    /**
     * Downloads quotes for a throwaway copy of a security, so an agent can try a feed configuration
     * before saving it. {@code base} may be null for a brand-new security. Never touches the file.
     */
    public static FeedTestResult testFeed(Security base, String baseCurrency, FeedTestInput in) {
        Security sec = base != null ? base.deepCopy() : new Security("Feed test", baseCurrency);
        if (trimToNull(in.currency()) != null) sec.setCurrencyCode(optionalCurrency(in.currency()));
        if (in.feed() != null) sec.setFeed(requireFeed(in.feed()));
        if (in.feedUrl() != null) sec.setFeedURL(trimToNull(in.feedUrl()));
        if (in.latestFeed() != null) sec.setLatestFeed(trimToNull(in.latestFeed()) != null ? requireFeed(in.latestFeed()) : null);
        if (in.latestFeedUrl() != null) sec.setLatestFeedURL(trimToNull(in.latestFeedUrl()));
        if (in.feedProperties() != null) FeedSettings.write(sec, in.feedProperties());
        if (in.ticker() != null) sec.setTickerSymbol(trimToNull(in.ticker()));
        if (in.isin() != null) sec.setIsin(trimToNull(in.isin()));
        if (in.wkn() != null) sec.setWkn(trimToNull(in.wkn()));
        String feedId = sec.getFeed();
        boolean manual = trimToNull(feedId) == null || QuoteFeed.MANUAL.equals(feedId);
        LatestTest latest = testLatest(sec);
        if (manual && latest == null) {
            throw new CoreValidationException("Set a quote feed other than MANUAL to test.");
        }
        List<String> errors = new ArrayList<>();
        List<SecurityPrice> prices = new ArrayList<>();
        boolean keepsStored = false;
        if (!manual) try {
            QuoteFeed feed = Factory.getQuoteFeedProvider(feedId);
            QuoteFeedData data = feed.previewHistoricalQuotes(sec);
            data.getErrors().forEach(e -> errors.add(String.valueOf(e.getMessage())));
            prices.addAll(data.getPrices());
            keepsStored = feed.getHistoricalUpdatePolicy(sec) == QuoteFeed.HistoricalUpdatePolicy.MERGE;
        } catch (Exception e) {
            errors.add(e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName());
        }
        prices.sort(java.util.Comparator.comparing(SecurityPrice::getDate));
        List<PriceInput> last = prices.subList(Math.max(0, prices.size() - 5), prices.size()).stream()
            .map(p -> new PriceInput(p.getDate(), PpNumberUtil.quoteValue(p.getValue()))).toList();
        return new FeedTestResult(manual ? QuoteFeed.MANUAL : feedId, prices.size(),
            prices.isEmpty() ? null : prices.get(0).getDate(),
            prices.isEmpty() ? null : prices.get(prices.size() - 1).getDate(), last, errors, latest,
            base != null && keepsStored && errors.isEmpty()
                ? HistoryDifference.between(base.getPrices(), prices).orElse(null) : null);
    }

    private static @Nullable LatestTest testLatest(Security sec) {
        String feedId = trimToNull(sec.getLatestFeed());
        if (feedId == null || QuoteFeed.MANUAL.equals(feedId)) return null;
        try {
            return Factory.getQuoteFeedProvider(feedId).getLatestQuote(QuoteDownload.copyForLatest(sec))
                .map(p -> new LatestTest(feedId, new PriceInput(p.getDate(), PpNumberUtil.quoteValue(p.getValue())), List.of()))
                .orElseGet(() -> new LatestTest(feedId, null, List.of()));
        } catch (Exception e) {
            return new LatestTest(feedId, null, List.of(e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName()));
        }
    }

    public static Security require(Client client, String uuid) {
        String id = Inputs.required(uuid, "uuid");
        return client.getSecurities().stream().filter(s -> id.equals(s.getUUID())).findFirst()
            .orElseThrow(() -> new CoreNotFoundException(ErrorCode.INSTRUMENT_NOT_FOUND, java.util.Map.of("uuid", id),
                "No instrument with uuid '" + id + "' found."));
    }

    private static void requireUniqueIsin(Client client, String isin, Security self) {
        for (Security other : client.getSecurities()) {
            if (other != self && isin.equalsIgnoreCase(other.getIsin())) {
                throw new CoreDuplicateException(ErrorCode.INSTRUMENT_EXISTS, java.util.Map.of("name", other.getName(), "uuid", other.getUUID()), self == null
                    ? "An instrument with ISIN '" + isin + "' already exists (uuid=" + other.getUUID() + ")."
                    : "Another instrument already uses ISIN '" + isin + "' (uuid=" + other.getUUID() + ").");
            }
        }
    }

    private static String requireFeed(String raw) {
        String id = raw.trim();
        if (!QuoteFeed.MANUAL.equals(id) && Factory.getQuoteFeedProvider(id) == null) {
            throw new CoreValidationException("Unknown quote feed '" + id + "'.");
        }
        return id;
    }

    static String optionalCurrency(String raw) {
        if (trimToNull(raw) == null) return null;
        String code = raw.trim().toUpperCase(Locale.ROOT);
        if (name.abuchen.portfolio.money.CurrencyUnit.getInstance(code) == null) {
            throw new CoreValidationException(ErrorCode.CURRENCY_UNKNOWN, java.util.Map.of("currency", raw.trim()),
                "Unknown currency '" + raw + "'.");
        }
        return code;
    }

    /** Largest close a portfolio file can store (PP keeps quotes as long with 8 decimals). */
    private static final double MAX_QUOTE = (double) Long.MAX_VALUE / Values.Quote.factorize(1);

    private static final java.util.regex.Pattern SPLIT_RATIO =
        java.util.regex.Pattern.compile("(\\d+(?:\\.\\d+)?):(\\d+(?:\\.\\d+)?)");

    /** PP's stock split wizard records "new:old" shares, e.g. "2:1" or "3:2"; both sides must be positive. */
    static boolean isSplitRatio(String details) {
        java.util.regex.Matcher m = details == null ? null : SPLIT_RATIO.matcher(details);
        if (m == null || !m.matches()) return false;
        java.math.BigDecimal a = new java.math.BigDecimal(m.group(1));
        java.math.BigDecimal b = new java.math.BigDecimal(m.group(2));
        return a.signum() > 0 && b.signum() > 0 && a.compareTo(b) != 0;
    }

    private static java.math.BigDecimal ratioPart(Double value, String field) {
        if (value == null || !Double.isFinite(value) || value <= 0) {
            throw new CoreValidationException("'" + field + "' must be a number > 0.");
        }
        return java.math.BigDecimal.valueOf(value);
    }

    private static SecurityEvent.Type eventType(String raw) {
        try {
            return SecurityEvent.Type.valueOf(Inputs.required(raw, "type").toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new CoreValidationException("Unknown event type '" + raw + "'.");
        }
    }

    private static EventState eventState(Security sec, SecurityEvent e) {
        return new EventState(sec.getUUID(), e.getDate(), e.getType().name(), e.getDetails());
    }

    /** Loads closing prices and the latest quote from the security's feeds; empty in a preview. */
    private static Optional<QuoteDownload.Result> fetchHistorical(Security sec, OpContext ctx, boolean replaceHistory) {
        return ctx.downloaded(() -> replaceHistory ? QuoteDownload.planReload(sec)
                : QuoteDownload.plan(List.of(sec), (s, feedId) -> true))
            .flatMap(batch -> batch.downloads().get(0).store(sec));
    }

    public static SecurityInfo info(Security sec) {
        PriceChange price = PriceChange.of(sec, LocalDate.now());
        String feed = trimToNull(sec.getFeed());
        String latestFeed = trimToNull(sec.getLatestFeed());
        return new SecurityInfo(sec.getUUID(), sec.getName(), trimToNull(sec.getIsin()), trimToNull(sec.getWkn()),
            trimToNull(sec.getTickerSymbol()), sec.getCurrencyCode(), feed,
            feed != null ? trimToNull(dev.folio.core.QuoteSourceCatalog.feedName(feed)) : null,
            latestFeed,
            latestFeed != null ? trimToNull(dev.folio.core.QuoteSourceCatalog.feedName(latestFeed)) : null,
            trimToNull(sec.getTargetCurrencyCode()), trimToNull(sec.getCalendar()), trimToNull(sec.getNote()),
            sec.isRetired(), price.latestValue(), price.latestDate(), price.pct(), price.previousDate());
    }
}
