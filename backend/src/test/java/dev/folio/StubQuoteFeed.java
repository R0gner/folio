package dev.folio;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import name.abuchen.portfolio.model.LatestSecurityPrice;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.QuoteFeedException;

/**
 * Quote feed without network, known to PP's {@code Factory} only between {@link #install} and {@link #uninstall}
 * so other tests see PP's own feed list. A test scripts the answers per ticker symbol; an unknown ticker gets an
 * empty answer. Like PP's feeds for web pages, the host of the feed URL is the source the requests are grouped by.
 */
final class StubQuoteFeed implements QuoteFeed {

    static final String ID = "FOLIO-TEST-STUB";

    interface Answer<T> {
        T get() throws QuoteFeedException;
    }

    /** Called on the requesting thread with the security the feed was given, before the scripted answer. */
    interface Listener {
        void asked(Security security, String source) throws QuoteFeedException;
    }

    record Script(Answer<QuoteFeedData> closes, Answer<Optional<LatestSecurityPrice>> latest,
                  HistoricalUpdatePolicy policy, Optional<String> identity, AtomicInteger requests) {

        static Script merge(QuoteFeedData closes, LatestSecurityPrice latest) {
            return new Script(() -> closes, () -> Optional.ofNullable(latest), HistoricalUpdatePolicy.MERGE,
                Optional.empty(), new AtomicInteger());
        }

        Script withPolicy(HistoricalUpdatePolicy newPolicy, String newIdentity) {
            return new Script(closes, latest, newPolicy, Optional.ofNullable(newIdentity), requests);
        }

        Script withCloses(Answer<QuoteFeedData> answer) {
            return new Script(answer, latest, policy, identity, requests);
        }

        Script withLatest(Answer<Optional<LatestSecurityPrice>> answer) {
            return new Script(closes, answer, policy, identity, requests);
        }
    }

    private static final Map<String, Script> SCRIPTS = new ConcurrentHashMap<>();
    private static final Listener NOBODY = (security, source) -> {};
    private static volatile Listener listener = NOBODY;

    static void install() {
        Factory.getQuoteFeedProvider().add(new StubQuoteFeed());
    }

    static void uninstall() {
        Factory.getQuoteFeedProvider().removeIf(StubQuoteFeed.class::isInstance);
        reset();
    }

    static void script(String ticker, Script script) {
        SCRIPTS.put(ticker, script);
    }

    static void listen(Listener newListener) {
        listener = newListener;
    }

    static void reset() {
        SCRIPTS.clear();
        listener = NOBODY;
    }

    static LatestSecurityPrice quote(LocalDate date, double value) {
        return new LatestSecurityPrice(date, Values.Quote.factorize(value));
    }

    static QuoteFeedData closes(LatestSecurityPrice... prices) {
        QuoteFeedData data = new QuoteFeedData();
        data.addAllPrices(List.of(prices));
        return data;
    }

    private static Script scriptOf(Security security) {
        Script script = security.getTickerSymbol() == null ? null : SCRIPTS.get(security.getTickerSymbol());
        return script != null ? script : Script.merge(new QuoteFeedData(), null);
    }

    @Override
    public String getId() {
        return ID;
    }

    @Override
    public String getName() {
        return "Folio test stub";
    }

    @Override
    public QuoteFeedData getHistoricalQuotes(Security security, boolean collectRawResponse) throws QuoteFeedException {
        Script script = scriptOf(security);
        script.requests().incrementAndGet();
        listener.asked(security, getGroupingCriterion(security));
        return script.closes().get();
    }

    @Override
    public Optional<LatestSecurityPrice> getLatestQuote(Security security) throws QuoteFeedException {
        Script script = scriptOf(security);
        script.requests().incrementAndGet();
        listener.asked(security, getLatestGroupingCriterion(security));
        return script.latest().get();
    }

    @Override
    public String getGroupingCriterion(Security security) {
        return getCriterionFrom(security.getFeedURL());
    }

    @Override
    public String getLatestGroupingCriterion(Security security) {
        return getCriterionFrom(security.getLatestFeed() != null ? security.getLatestFeedURL() : security.getFeedURL());
    }

    @Override
    public HistoricalUpdatePolicy getHistoricalUpdatePolicy(Security security) {
        return scriptOf(security).policy();
    }

    @Override
    public Optional<String> getHistoricalDataIdentity(Security security) {
        return scriptOf(security).identity();
    }
}
