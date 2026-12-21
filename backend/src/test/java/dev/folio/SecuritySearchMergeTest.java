package dev.folio;

import static dev.folio.FakeSearch.BAYER;
import static dev.folio.FakeSearch.BAYER_AT_PP;
import static dev.folio.FakeSearch.coin;
import static dev.folio.FakeSearch.pp;
import static dev.folio.FakeSearch.yahoo;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import dev.folio.core.model.SearchModels.QuoteOffer;
import dev.folio.core.model.SearchModels.SecurityHit;
import dev.folio.core.model.SearchModels.SecurityListing;
import dev.folio.core.search.FeedState;
import dev.folio.core.search.FileView;
import dev.folio.core.search.FileView.Known;
import dev.folio.core.search.HitMerger;
import dev.folio.core.search.Lookup;
import dev.folio.core.search.OfferId;
import dev.folio.core.search.QuoteProbe;
import dev.folio.core.search.SecuritySource;
import dev.folio.core.search.SourceHit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.stream.IntStream;
import name.abuchen.portfolio.online.SecuritySearchProvider.ResultItem;
import org.junit.jupiter.api.Test;

/** One hit per security, the best match first, its best listing and quote feed on top. */
class SecuritySearchMergeTest {

    private static final FileView EURO_FILE = new FileView("EUR", List.of());
    private static final FeedState.Lookup SIGNED_OUT = (feed, ticker) -> switch (feed) {
        case "PP" -> new FeedState(FeedState.NEEDS_LOGIN, 3);
        default -> new FeedState(FeedState.READY, 1);
    };

    /** The hits of one source as the service gets them. */
    private static List<SourceHit> from(String source, String query, ResultItem... items) {
        return from(source, Lookup.text(query), items);
    }

    private static List<SourceHit> from(String source, Lookup asked, ResultItem... items) {
        try {
            return new SecuritySource(source, source, false, lookup -> List.of(items)).search(asked);
        } catch (Exception e) {
            throw new AssertionError(e);
        }
    }

    @SafeVarargs
    private static List<SecurityHit> merge(FileView file, String query, List<SourceHit>... answers) {
        List<SourceHit> hits = new ArrayList<>();
        for (List<SourceHit> a : answers) hits.addAll(a);
        return new HitMerger(file, SIGNED_OUT, List.of("PP", "YAHOO", "COINGECKO")).merge(query, hits);
    }

    private static List<String> names(List<SecurityHit> hits) {
        return hits.stream().map(SecurityHit::name).toList();
    }

    private static List<String> tickers(SecurityHit hit) {
        return hit.listings().stream().map(SecurityListing::ticker).toList();
    }

    @Test
    void aHitWithoutIsinJoinsTheSecurityThatListsItsTicker() {
        List<SourceHit> yahoo = from("YAHOO", "bayer", yahoo("Bayer AG                      N", "BAYN.DE", "GER"),
            yahoo("Bayer AG                      N", "BAYN.MI", "MIL"));
        List<SourceHit> pp = from("PP", "bayer", BAYER_AT_PP);
        // The result does not depend on who answers first.
        for (List<SecurityHit> hits : List.of(merge(EURO_FILE, "bayer", yahoo, pp), merge(EURO_FILE, "bayer", pp, yahoo))) {
            assertEquals(2, hits.size());
            SecurityHit bayer = hits.get(0);
            assertEquals(BAYER, bayer.key());
            assertEquals("Bayer AG", bayer.name(), "not the exchange's capitals");
            assertEquals("SHARE", bayer.type());
            assertEquals(List.of("YAHOO", "PP"), bayer.listings().get(0).offers().stream().map(QuoteOffer::feed).toList());
            assertEquals("t~BAYN.MI", hits.get(1).key());
            assertEquals("Bayer AG", hits.get(1).name(), "without Yahoo's padding and share class");
        }
    }

    @Test
    void anAnswerToAnIsinIsThatSecurityEvenIfTheSourceNamesNoIsin() {
        String fund = "DE0008474024";
        List<SecurityHit> hits = merge(EURO_FILE, fund, from("PP", Lookup.isin(fund), pp("DWS AKKUMULA", fund, "Mutual Fund", "HJUN.DU EUR XDUS")),
            from("YAHOO", Lookup.isin(fund), yahoo("DWS ESG Akkumula", "HJUN.F", "FRA")));
        assertEquals(1, hits.size());
        assertEquals("DWS ESG Akkumula", hits.get(0).name());
        assertEquals(List.of("HJUN.DU", "HJUN.F"), tickers(hits.get(0)));
        SecurityListing frankfurt = hits.get(0).listings().get(1);
        assertNull(frankfurt.currency(), "still nobody states it");
        assertEquals(fund, OfferId.decode(frankfurt.offers().get(0).id()).isin());
    }

    @Test
    void theNameIsNeitherTheExchangesAbbreviationNorCutOff() {
        String whole = "Vanguard FTSE All-World UCITS ETF USD Accumulation";
        List<SecurityHit> hits = merge(EURO_FILE, "vanguard",
            from("PP", "vanguard", pp("VANG FTSE AW USDA", "IE00BK5BQT80", "ETF", "VWCE.DE EUR XETR", "VWRA.L USD XLON")),
            from("YAHOO", "vanguard", yahoo("Vanguard FTSE All-World UCITS E", "IE00BK5BQT80.SG", "STU"), yahoo(whole, "VWRA.L", "LSE")));
        assertEquals(List.of(whole), names(hits));
        assertEquals("SAP SE", merge(EURO_FILE, "sap", from("PP", "sap", pp("SAP SE", "DE0007164600", "Common Stock", "SAP.DE EUR XETR"))).get(0).name());
    }

    @Test
    void whatAHitSaysDoesNotDependOnWhichSourceWasFaster() {
        String isin = "DE0008474024";
        List<SourceHit> pp = from("PP", Lookup.isin(isin), pp("DWS Akkumula", isin, "Mutual Fund", "HJUN.DU EUR XDUS"));
        List<SourceHit> yahoo = from("YAHOO", Lookup.isin(isin), yahoo("Something else", "OTHER", "NMS"));
        assertEquals(merge(EURO_FILE, isin, pp, yahoo), merge(EURO_FILE, isin, yahoo, pp));
    }

    @Test
    void aTickerThatIsAnIsinIdentifiesTheSecurity() {
        List<SecurityHit> hits = merge(EURO_FILE, "vanguard", from("YAHOO", "vanguard", yahoo("Vanguard FTSE All-World", "IE00BK5BQT80.SG", "STU")),
            from("PP", "vanguard", pp("VANG FTSE AW USDA", "IE00BK5BQT80", "ETF", "VWCE.DE EUR XETR")));
        assertEquals(List.of("IE00BK5BQT80"), hits.stream().map(SecurityHit::key).toList());
    }

    @Test
    void theCurrencyOfAYahooRowIsOnlyWhatAnotherSourceStatesForItsTicker() {
        List<SecurityHit> hits = merge(EURO_FILE, "apple", from("YAHOO", "apple", yahoo("Apple Inc.", "AAPL", "NMS")));
        assertNull(hits.get(0).listings().get(0).currency(), "PP would store the file's EUR for dollar quotes");

        hits = merge(EURO_FILE, "apple", from("YAHOO", "apple", yahoo("Apple Inc.", "AAPL", "NMS")),
            from("PP", "apple", pp("APPLE INC", "US0378331005", "common stock", "AAPL USD XNAS", "APC.DE EUR XETR")));
        assertEquals(1, hits.size());
        SecurityListing nasdaq = hits.get(0).listings().get(1);
        assertEquals("AAPL", nasdaq.ticker());
        assertEquals("USD", nasdaq.currency());
        QuoteOffer yahoo = nasdaq.offers().get(0);
        assertEquals("YAHOO", yahoo.feed());
        OfferId offer = OfferId.decode(yahoo.id());
        assertEquals("USD", offer.currency());
        assertEquals("US0378331005", offer.isin(), "the offer passes on what PP knows");
    }

    @Test
    void quotesKeepTheUnitTheyComeInUnlessPortfolioPerformanceConvertsThem() {
        assertEquals("GBP", QuoteProbe.unit("GBP", "GBX"), "PP divides the pence itself");
        assertEquals("GBX", QuoteProbe.unit("GBX", "GBP"));
        assertEquals("ZAC", QuoteProbe.unit("ZAR", "ZAC"), "cents stay cents: PP converts only pounds");
        assertEquals("USD", QuoteProbe.unit("EUR", "USD"));
        assertEquals("USD", QuoteProbe.unit(null, "USD"));
        assertEquals("EUR", QuoteProbe.unit("EUR", null), "a feed that does not say delivers the listing's");
    }

    @Test
    void aTickerListedInTwoCurrenciesLeavesAnUnstatedOneOpen() {
        List<SecurityHit> hits = merge(EURO_FILE, "etf", from("PP", "etf", pp("SOME ETF", "IE00B1YZSC51", "etf", "ETF.L USD XLON", "ETF.L GBX XLON")),
            from("YAHOO", "etf", yahoo("Some ETF", "ETF.L", "LSE")));
        assertEquals(java.util.Arrays.asList("USD", "GBX", null), hits.get(0).listings().stream().map(SecurityListing::currency).toList());
    }

    @Test
    void theFilesCurrencyComesFirstThenPortfolioPerformancesOrder() {
        List<SourceHit> bayer = from("PP", "bayer", BAYER_AT_PP);
        assertEquals(List.of("BAYN.DE", "BAYN.F", "BAYZF", "BAYN.SW"), tickers(merge(EURO_FILE, "bayer", bayer).get(0)));
        assertEquals(List.of("BAYN.SW", "BAYZF", "BAYN.DE", "BAYN.F"),
            tickers(merge(new FileView("CHF", List.of()), "bayer", bayer).get(0)));
        // London quotes in pence: closer to a pound file than dollars.
        assertEquals(List.of("SHEL.L", "SHEL", "SHELL.AS"), tickers(merge(new FileView("GBP", List.of()), "shell",
            from("PP", "shell", pp("SHELL PLC", "GB00BP6MXD84", "common stock", "SHEL USD XNYS", "SHEL.L GBp XLON", "SHELL.AS EUR XAMS"))).get(0)));
    }

    @Test
    void theListingWhoseTickerWasTypedComesFirst() {
        List<SourceHit> shell = from("PP", "shel.l",
            pp("SHELL PLC", "GB00BP6MXD84", "common stock", "SHEL USD XNYS", "R6C0.DE EUR XETR", "SHEL.L GBX XLON"));
        assertEquals(List.of("SHEL.L", "R6C0.DE", "SHEL"), tickers(merge(EURO_FILE, " shel.l ", shell).get(0)));
        assertEquals(List.of("R6C0.DE", "SHEL", "SHEL.L"), tickers(merge(EURO_FILE, "shell", shell).get(0)));
    }

    @Test
    void theNameTheUserTypedBeatsTheSourcesOrder() {
        List<ResultItem> rows = new ArrayList<>();
        rows.add(pp("BAYERISCHE MOTOREN WERKE AG", "DE0005190003", "common stock", "BMW.DE EUR XETR"));
        // Hundreds of bonds called like their issuer must neither push the share down nor out of the 50 hits kept.
        rows.addAll(IntStream.range(0, 80).<ResultItem>mapToObj(i ->
            pp("Bayer AG", "XS%09d".formatted(i) + "0", null, "B" + i + " EUR XFRA")).toList());
        rows.add(pp("KREDIT BAYER AG", "DE0005190011", "common stock", "KB.DE EUR XETR"));
        rows.add(pp("BAYER CROPSCIENCE LTD", "INE462A01022", "common stock", "BYRCS.NS INR XNSE"));
        rows.add(BAYER_AT_PP);
        List<String> names = names(merge(EURO_FILE, "bayer", from("PP", "bayer", rows.toArray(ResultItem[]::new))));
        assertEquals(List.of("BAYER AG-REG", "BAYER CROPSCIENCE LTD", "BAYERISCHE MOTOREN WERKE AG", "Bayer AG"), names.subList(0, 4));
        assertEquals(SecuritySource.MAX_HITS, names.size());
    }

    @Test
    void exactIsinWknAndTickerComeFirst() {
        ResultItem sap = pp("SAP SE", "DE0007164600", "common stock", "SAP.DE EUR XETR");
        ResultItem named = pp("716460 SAPLING HOLDING", "US0000000001", "common stock", "XYZ USD XNYS");
        for (String query : List.of("DE0007164600", "716460", "SAP.DE", "sap")) {
            assertEquals("SAP SE", names(merge(EURO_FILE, query, from("PP", query, named, sap))).get(0), query);
        }
    }

    @Test
    void theMainCoinComesBeforeItsManyNamesakes() {
        List<SourceHit> coins = from("COINGECKO", "bitcoin", coin("batcat", "batcat", "BTC"),
            coin("harrypotterobamasonic10inu", "HarryPotterObamaSonic10Inu", "BITCOIN"),
            coin("bitcoin-cash", "Bitcoin Cash", "BCH"), coin("bitcoin", "Bitcoin", "BTC"));
        List<SecurityHit> hits = merge(new FileView("CHF", List.of()), "bitcoin", coins);
        assertEquals("Bitcoin", hits.get(0).name());
        assertEquals("c~bitcoin", hits.get(0).key());
        assertEquals("CRYPTO", hits.get(0).type());
        assertEquals(List.of("CHF", "EUR", "USD"), hits.get(0).listings().stream().map(SecurityListing::currency).toList());
        assertEquals("Bitcoin", names(merge(EURO_FILE, "btc", from("COINGECKO", "btc", coin("batcat", "batcat", "BTC"),
            coin("bitcoin", "Bitcoin", "BTC")))).get(0));
        // A fund with the ticker BTC is not the coin.
        assertEquals(3, merge(EURO_FILE, "btc", from("PP", "btc", pp("GRAYSCALE BITCOIN MINI TRUST", "US3896372085", "etp", "BTC USD ARCX")),
            from("COINGECKO", "btc", coin("batcat", "batcat", "BTC"), coin("bitcoin", "Bitcoin", "BTC"))).size());
    }

    @Test
    void securitiesOfTheFileComeFirstAndAreFlagged() {
        FileView file = new FileView("EUR", List.of(
            new Known("u-bmw", "BMW Stammaktie", "DE0005190003", null, "BMW.DE", "EUR", null),
            new Known("u-byr", "Mein Yahoo-Papier", null, null, "BAYN.MI", "EUR", null),
            new Known("u-btc", "Bitcoin", null, null, "BTC", "EUR", "bitcoin"),
            new Known("u-old", "Bayer Altbestand", null, null, null, "EUR", null),
            new Known("u-usd", "Anderes Papier", null, null, "BAYZF", "EUR", null)));
        List<SecurityHit> hits = merge(file, "bayer",
            from("PP", "bayer", pp("BAYERISCHE MOTOREN WERKE AG", "DE0005190003", "common stock", "BMW.DE EUR XETR"), BAYER_AT_PP),
            from("YAHOO", "bayer", yahoo("Bayer AG", "BAYN.MI", "MIL")),
            from("COINGECKO", "bayer", coin("bitcoin", "Bitcoin", "BTC"), coin("batcat", "Bayer Coin", "BTC")));
        List<String> flagged = hits.stream().filter(h -> h.securityUuid() != null).map(SecurityHit::securityUuid).toList();
        assertEquals(java.util.Set.of("u-bmw", "u-byr", "u-btc", "u-old"), java.util.Set.copyOf(flagged));
        assertTrue(hits.subList(0, 4).stream().allMatch(h -> h.securityUuid() != null), hits.toString());
        // BAYZF is in the file in EUR, PP's listing is in USD: another security as far as anyone can tell.
        assertNull(hits.get(4).securityUuid());
        assertEquals(BAYER, hits.get(4).isin());
        SecurityHit own = hits.stream().filter(h -> "u-old".equals(h.securityUuid())).findFirst().orElseThrow();
        assertEquals("s~u-old", own.key());
        assertEquals(Collections.emptyList(), own.listings());
    }

    @Test
    void usableFeedsComeBeforeBlockedOnesAndPortfolioPerformanceFirstWhenSignedIn() {
        ResultItem pp = pp("BAYER AG-REG", BAYER, "common stock", "BAYN.DE EUR XETR");
        ResultItem keyed = new FakeSearch.Item("Bayer AG", "BAYN.XETR", null, null, "Common Stock", "XETR", "EUR", "TWELVEDATA", null, List.of());
        ResultItem yahoo = yahoo("Bayer AG", "BAYN.DE", "GER");
        List<SourceHit> hits = new ArrayList<>(from("TWELVEDATA", "bayer", keyed));
        hits.addAll(from("PP", "bayer", pp));
        hits.addAll(from("YAHOO", "bayer", yahoo));
        FeedState blockedPp = new FeedState(FeedState.NEEDS_LOGIN, 3);
        FeedState readyPp = new FeedState(FeedState.READY, 0);
        FeedState free = new FeedState(FeedState.READY, 1);
        FeedState withKey = new FeedState(FeedState.READY, 2);
        FeedState noKey = new FeedState(FeedState.NEEDS_KEY, 3);
        assertEquals(List.of("PP READY", "YAHOO READY", "TWELVEDATA READY"), offers(hits, readyPp, free, withKey));
        assertEquals(List.of("YAHOO READY", "TWELVEDATA READY", "PP NEEDS_LOGIN"), offers(hits, blockedPp, free, withKey));
        assertEquals(List.of("YAHOO READY", "PP NEEDS_LOGIN", "TWELVEDATA NEEDS_KEY"), offers(hits, blockedPp, free, noKey));
    }

    private static List<String> offers(List<SourceHit> hits, FeedState pp, FeedState yahoo, FeedState twelve) {
        List<SecurityHit> merged = new HitMerger(EURO_FILE, (feed, ticker) -> "PP".equals(feed) ? pp : "YAHOO".equals(feed) ? yahoo : twelve,
            List.of("PP", "YAHOO", "TWELVEDATA")).merge("bayer", hits);
        assertEquals(1, merged.size(), "BAYN at XETR is one listing, however a source writes the ticker");
        assertEquals(1, merged.get(0).listings().size());
        return merged.get(0).listings().get(0).offers().stream().map(o -> o.feed() + " " + o.state()).toList();
    }

    @Test
    void pagingRowsAndMissingValuesNeverReachTheResult() {
        ResultItem nulls = new FakeSearch.Item("Fonds X", "null", "null", "null", null, "null", "null", null, null, List.of());
        List<SecurityHit> hits = merge(EURO_FILE, "fonds", from("YAHOO", "fonds", FakeSearch.moreResults(), nulls));
        assertEquals(1, hits.size());
        SecurityHit hit = hits.get(0);
        assertNull(hit.isin());
        assertNull(hit.wkn());
        assertEquals("OTHER", hit.type());
        assertNull(hit.listings().get(0).ticker());
        assertNull(hit.listings().get(0).currency());
        assertEquals(List.of(), hit.listings().get(0).offers(), "nothing to download from");
    }
}
