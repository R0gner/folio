package dev.folio.fixtures;

import dev.folio.fixtures.FixtureBuilder.Member;
import dev.folio.fixtures.FixtureBuilder.Step;
import java.time.LocalDate;
import java.time.Month;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.AttributeType;
import name.abuchen.portfolio.model.Bookmark;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.LimitPrice;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.money.Values;

/** The named scenarios. Each is realistic PP data; names are generic, ISINs fake (valid check digits). */
public final class Presets {

    /** A scenario: {@code scale} only matters for the generated bulk presets (large, huge). */
    public record Preset(String name, String description, boolean ciRoundTrip, Builder builder) {
        public Client build(long seed, LocalDate asOf, double scale) {
            FixtureBuilder b = new FixtureBuilder("EUR", seed, asOf);
            builder.build(b, scale);
            return b.finish();
        }
    }

    @FunctionalInterface
    public interface Builder {
        void build(FixtureBuilder b, double scale);
    }

    /** Fixed default reference date, so a seed alone determines the file. */
    public static final LocalDate DEFAULT_AS_OF = LocalDate.of(2025, 12, 31);
    public static final long DEFAULT_SEED = 42;

    private static final Map<String, Preset> ALL = new LinkedHashMap<>();

    static {
        add("empty", "No accounts, depots or securities; base currency EUR.", true, (b, s) -> { });
        add("edge-basic", "One EUR account + depot: deposit, buy, daily price moves, dividend on 2024-02-29, partial sell, removal.",
            true, Presets::edgeBasic);
        add("multi-currency", "EUR reporting with USD/GBP/CHF/JPY accounts and securities, FX transfers, FX buys and dividends, two watchlists.",
            true, Presets::multiCurrency);
        add("retired", "Retired accounts, depot and securities (some with balances/holdings) next to active ones.",
            true, Presets::retired);
        add("oversell", "A sell of more shares than held (as an imported broken file looks) next to a normal position.",
            true, Presets::oversell);
        add("negative-cash", "Accounts driven below zero by buys, removals, fees and interest charges.",
            true, Presets::negativeCash);
        add("unicode", "Emoji, HTML-like text, quotes, very long names, RTL and CJK text in names and notes.",
            true, Presets::unicode);
        add("taxonomies-deep", "Six-level taxonomy plus a flat one; assignments summing to 100%, below and above it.",
            true, Presets::taxonomiesDeep);
        add("plans", "Investment plans: weekly, bi-weekly, monthly, quarterly, yearly; buy, deposit, removal, interest.",
            true, Presets::plans);
        add("client-filters", "Two depots with their accounts and PP's grouped accounts: all, half, mixed shares, one with a deleted "
            + "account, one with deleted ones only.", true, Presets::clientFilters);
        add("large", "About 20 years, 500 securities, 20,000 bookings, daily prices for 10% of securities (scale 1).",
            true, (b, s) -> LargeGenerator.generate(b, s));
        add("huge", "Like large, five times the size (load tests).", false, (b, s) -> LargeGenerator.generate(b, 5 * s));
    }

    private static void add(String name, String description, boolean ciRoundTrip, Builder builder) {
        ALL.put(name, new Preset(name, description, ciRoundTrip, builder));
    }

    public static List<Preset> all() {
        return List.copyOf(ALL.values());
    }

    public static Optional<Preset> find(String name) {
        return Optional.ofNullable(ALL.get(name));
    }

    private Presets() {}

    // ---- presets -----------------------------------------------------------------------------

    private static void edgeBasic(FixtureBuilder b, double scale) {
        Account cash = b.account("Cash Account", "EUR");
        Portfolio depot = b.depot("Brokerage Depot", cash);
        Security etf = b.security("Generic World Equity ETF", "EUR");
        etf.setTickerSymbol("GWEQ");
        LocalDate start = LocalDate.of(2023, 1, 2);
        b.prices(etf, start, b.asOf, 80, 0.07, 0.18, Step.DAILY);

        b.deposit(cash, start, 10_000);
        b.buy(depot, cash, etf, LocalDate.of(2023, 1, 10), 50, 1.50, 0);
        b.buy(depot, cash, etf, LocalDate.of(2023, 6, 15), 25, 1.50, 0);
        b.dividend(cash, etf, LocalDate.of(2024, Month.FEBRUARY, 29), 75, 0.45, 0.26375, 0);
        b.sell(depot, cash, etf, LocalDate.of(2024, 9, 16), 30, 1.50, 12.40);
        b.removal(cash, LocalDate.of(2025, 3, 3), 500);
        b.interest(cash, LocalDate.of(2025, 6, 30), 18.20, 4.80);
    }

    private static void multiCurrency(FixtureBuilder b, double scale) {
        Account eur = b.account("EUR Cash", "EUR");
        Account usd = b.account("USD Cash", "USD");
        Account gbp = b.account("GBP Cash", "GBP");
        Account chf = b.account("CHF Cash", "CHF");
        Account jpy = b.account("JPY Cash", "JPY");
        Portfolio main = b.depot("Main Depot (EUR)", eur);
        Portfolio us = b.depot("US Depot", usd);

        LocalDate start = LocalDate.of(2022, 1, 3);
        Security eurEtf = b.security("Generic Euro Stoxx ETF", "EUR");
        Security usTech = b.security("Generic US Tech Inc.", "USD");
        Security usDiv = b.security("Generic US Dividend Corp.", "USD");
        Security ukCo = b.security("Generic UK Utilities plc", "GBP");
        Security chCo = b.security("Generic Swiss Pharma AG", "CHF");
        Security jpCo = b.security("Generic Japan Motors KK", "JPY");
        b.prices(eurEtf, start, b.asOf, 42, 0.06, 0.16, Step.DAILY);
        b.prices(usTech, start, b.asOf, 150, 0.12, 0.30, Step.DAILY);
        b.prices(usDiv, start, b.asOf, 60, 0.04, 0.15, Step.DAILY);
        b.prices(ukCo, start, b.asOf, 9.5, 0.02, 0.14, Step.WEEKLY);
        b.prices(chCo, start, b.asOf, 95, 0.05, 0.17, Step.WEEKLY);
        b.prices(jpCo, start, b.asOf, 2400, 0.05, 0.22, Step.WEEKLY);

        b.deposit(eur, start, 60_000);
        b.transfer(eur, usd, LocalDate.of(2022, 1, 5), 15_000);
        b.transfer(eur, gbp, LocalDate.of(2022, 1, 5), 4_000);
        b.transfer(eur, jpy, LocalDate.of(2022, 1, 6), 3_000);
        b.deposit(chf, LocalDate.of(2022, 1, 6), 2_000);

        b.buy(main, eur, eurEtf, LocalDate.of(2022, 1, 10), 200, 4.90, 0);
        b.buy(us, usd, usTech, LocalDate.of(2022, 1, 12), 40, 1.00, 0);
        b.buy(us, usd, usDiv, LocalDate.of(2022, 1, 12), 100, 1.00, 0);
        b.buy(main, eur, usDiv, LocalDate.of(2022, 3, 1), 50, 4.90, 0);   // USD security, EUR account: forex unit
        b.buy(main, gbp, ukCo, LocalDate.of(2022, 2, 1), 300, 6.00, 15.00); // UK stamp duty as tax
        b.buy(main, eur, chCo, LocalDate.of(2022, 2, 15), 15, 9.90, 0);
        b.buy(main, jpy, jpCo, LocalDate.of(2022, 2, 16), 100, 500, 0);

        for (int y = 2022; y <= b.asOf.getYear(); y++) {
            for (int q : new int[] {3, 6, 9, 12}) {
                LocalDate d = LocalDate.of(y, q, 15);
                if (d.isAfter(b.asOf)) continue;
                AccountTransaction paid = b.dividend(usd, usDiv, d, 100, 0.55, 0.15, 0);
                paid.setExDate(d.minusDays(14).atStartOfDay());
                paid.setSource("Dividend_statement_" + d + "_with_a_rather_long_file_name.pdf");
                b.dividend(eur, usDiv, d, 50, 0.55, 0.26375, 0); // forex dividend into EUR
            }
            LocalDate h = LocalDate.of(y, 5, 20);
            if (!h.isAfter(b.asOf)) {
                b.dividend(gbp, ukCo, h, 300, 0.42, 0, 0);
                b.dividend(eur, chCo, h.plusDays(1), 15, 3.20, 0.35, 0);
                b.dividend(eur, eurEtf, h.plusDays(2), 200, 0.90, 0.26375, 0);
            }
        }
        b.sell(us, usd, usTech, LocalDate.of(2024, 7, 9), 15, 1.00, 0);
        b.transfer(usd, eur, LocalDate.of(2024, 7, 12), 2_000);
        b.transfer(gbp, eur, LocalDate.of(2025, 1, 8), 500);
        b.interest(usd, LocalDate.of(2024, 12, 31), 120, 18);
        b.cash(jpy, AccountTransaction.Type.FEES, LocalDate.of(2025, 1, 31), 1_100, "Custody fee");
        b.securityTransfer(main, us, usDiv, LocalDate.of(2025, 4, 1), 10);

        // Watchlists, so the route smoke sees real rows on /watchlists: with no fixture watchlist the
        // axe row-name violation #552 could not show up in any CI or nightly scenario.
        name.abuchen.portfolio.model.Watchlist tech = new name.abuchen.portfolio.model.Watchlist();
        tech.setName("Tech & Dividends");
        tech.addSecurity(usTech);
        tech.addSecurity(usDiv);
        tech.addSecurity(jpCo);
        b.client.addWatchlist(tech);
        name.abuchen.portfolio.model.Watchlist europe = new name.abuchen.portfolio.model.Watchlist();
        europe.setName("Europe");
        europe.addSecurity(eurEtf);
        europe.addSecurity(ukCo);
        b.client.addWatchlist(europe);

        // One attribute of every kind on the largest position, with a long name, plus PP's logo (never shown).
        b.attribute(eurEtf, "ter", 0.0022);
        b.attribute(eurEtf, "aum", Values.AmountPlain.factorize(1_234_567_890.12));
        b.attribute(eurEtf, "vendor", "Generic Investment Management and Fund Services (Luxembourg) S.A.");
        b.attribute(eurEtf, "logo", "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");
        b.attributeType("sell-above", "Sell above", LimitPrice.class, AttributeType.LimitPriceConverter.class);
        b.attributeType("buy-below", "Buy below", LimitPrice.class, AttributeType.LimitPriceConverter.class);
        b.attributeType("target-value", "Target value", Long.class, AttributeType.AmountConverter.class);
        b.attributeType("target-shares", "Target shares", Long.class, AttributeType.ShareConverter.class);
        b.attributeType("fair-price", "Fair price", Long.class, AttributeType.QuoteConverter.class);
        b.attributeType("tax-free", "Partial tax exemption for private investors (percentage)", Double.class, AttributeType.PercentPlainConverter.class);
        b.attributeType("reviewed", "Reviewed on", LocalDate.class, AttributeType.DateConverter.class);
        b.attributeType("accumulating", "Accumulating", Boolean.class, AttributeType.BooleanConverter.class);
        b.attributeType("factsheet", "Factsheet", Bookmark.class, AttributeType.BookmarkConverter.class);
        b.attribute(eurEtf, "sell-above", new LimitPrice(LimitPrice.RelationalOperator.GREATER_OR_EQUAL, Values.Quote.factorize(120.5)));
        b.attribute(eurEtf, "buy-below", new LimitPrice(LimitPrice.RelationalOperator.SMALLER, Values.Quote.factorize(95)));
        b.attribute(eurEtf, "target-value", Values.Amount.factorize(25_000));
        b.attribute(eurEtf, "target-shares", Values.Share.factorize(300));
        b.attribute(eurEtf, "fair-price", Values.Quote.factorize(78.1234));
        b.attribute(eurEtf, "tax-free", 30.0);
        b.attribute(eurEtf, "reviewed", LocalDate.of(2025, 11, 3));
        b.attribute(eurEtf, "accumulating", false);
        b.attribute(eurEtf, "factsheet", new Bookmark("Factsheet", "https://example.com/factsheet.pdf"));

        // Grouped holdings and allocation: a divided security, a divided account, a long name, an unassigned rest.
        Taxonomy classes = b.taxonomy("Asset Classes");
        Classification equity = b.category(classes.getRoot(), "Equity", "#1f77b4", 60);
        Classification income = b.category(classes.getRoot(), "Dividend payers and other income-oriented investments", "#ff7f0e", 30);
        Classification cash = b.category(classes.getRoot(), "Cash", "#2ca02c", 10);
        for (Security s : List.of(eurEtf, usTech, jpCo)) b.assign(equity, s, 100);
        b.assign(equity, usDiv, 40);
        b.assign(income, usDiv, 60);
        b.assign(income, ukCo, 100);
        for (Account a : List.of(eur, usd, gbp)) b.assign(cash, a, 100);
        b.assign(income, jpy, 50);
        b.assign(cash, jpy, 50);
    }

    private static void clientFilters(FixtureBuilder b, double scale) {
        Account own = b.account("Own Cash", "EUR");
        Account joint = b.account("Joint Cash", "EUR");
        Portfolio ownDepot = b.depot("Own Depot", own);
        Portfolio jointDepot = b.depot("Joint Depot", joint);
        Security world = b.security("Generic World ETF", "EUR");
        Security bonds = b.security("Generic Bond ETF", "EUR");
        LocalDate start = LocalDate.of(2023, 1, 2);
        b.prices(world, start, b.asOf, 80, 0.07, 0.18, Step.DAILY);
        b.prices(bonds, start, b.asOf, 100, 0.02, 0.05, Step.DAILY);

        b.deposit(own, start, 10_000);
        b.deposit(joint, start, 30_000);
        b.buy(ownDepot, own, world, LocalDate.of(2023, 1, 10), 60, 1.50, 0);
        b.buy(jointDepot, joint, world, LocalDate.of(2023, 2, 6), 100, 4.90, 0);
        b.buy(jointDepot, joint, bonds, LocalDate.of(2023, 2, 7), 120, 4.90, 0);
        b.transfer(joint, own, LocalDate.of(2023, 9, 1), 2_000);
        // Paid from the account of the other depot: the booking crosses the border of most groups.
        b.buy(ownDepot, joint, bonds, LocalDate.of(2024, 3, 4), 10, 4.90, 0);
        b.dividend(joint, world, LocalDate.of(2024, 6, 14), 100, 1.10, 0.26375, 0);
        b.dividend(own, world, LocalDate.of(2024, 6, 14), 60, 1.10, 0.26375, 0);
        b.sell(jointDepot, joint, world, LocalDate.of(2025, 5, 12), 40, 4.90, 21.30);
        b.interest(joint, LocalDate.of(2025, 6, 30), 40, 10.55);

        b.group("Own", new Member(ownDepot, 100), new Member(own, 100));
        b.group("Half of the joint accounts", new Member(jointDepot, 50), new Member(joint, 50));
        b.group("My share of everything", new Member(ownDepot, 100), new Member(jointDepot, 50),
            new Member(own, 100), new Member(joint, 25));
        b.group("With a deleted account", new Member(ownDepot, 100), new Member(null, 100));
        b.group("Only deleted accounts", new Member(null, 100), new Member(null, 50));
    }

    private static void retired(FixtureBuilder b, double scale) {
        LocalDate start = LocalDate.of(2019, 1, 2);
        Account active = b.account("Active Cash", "EUR");
        Account oldSavings = b.account("Old Savings (closed, zero balance)", "EUR");
        Account residual = b.account("Old Broker Cash (retired, residual balance)", "EUR");
        Portfolio activeDepot = b.depot("Active Depot", active);
        Portfolio closedDepot = b.depot("Closed Depot (retired, empty)", residual);
        Portfolio retiredHeld = b.depot("Retired Depot (still holding)", residual);

        Security live = b.security("Generic Active Fund", "EUR");
        Security delisted = b.security("Generic Delisted Corp. (retired)", "EUR");
        Security retiredHeldSec = b.security("Generic Retired But Held Fund", "EUR");
        Security neverTraded = b.security("Generic Retired Watch-only Stock", "EUR");
        b.prices(live, start, b.asOf, 50, 0.06, 0.18, Step.DAILY);
        b.prices(delisted, start, LocalDate.of(2021, 6, 30), 20, -0.20, 0.35, Step.WEEKLY);
        b.prices(retiredHeldSec, start, LocalDate.of(2023, 12, 29), 110, 0.03, 0.12, Step.WEEKLY);
        b.prices(neverTraded, start, LocalDate.of(2020, 12, 31), 8, 0.0, 0.25, Step.MONTHLY);

        b.deposit(oldSavings, start, 5_000);
        b.transfer(oldSavings, active, LocalDate.of(2020, 3, 2), 5_000);
        b.deposit(active, start, 10_000);
        b.deposit(residual, start, 8_000);

        b.buy(activeDepot, active, live, LocalDate.of(2019, 2, 1), 100, 4.95, 0);
        b.buy(closedDepot, residual, delisted, LocalDate.of(2019, 2, 4), 200, 4.95, 0);
        b.sell(closedDepot, residual, delisted, LocalDate.of(2021, 6, 28), 200, 4.95, 0);
        b.buy(retiredHeld, residual, retiredHeldSec, LocalDate.of(2019, 3, 1), 20, 4.95, 0);
        b.dividend(residual, retiredHeldSec, LocalDate.of(2022, 4, 20), 20, 2.10, 0.26375, 0);
        b.removal(residual, LocalDate.of(2023, 1, 16), 3_000);

        oldSavings.setRetired(true);
        residual.setRetired(true);
        closedDepot.setRetired(true);
        retiredHeld.setRetired(true);
        delisted.setRetired(true);
        retiredHeldSec.setRetired(true);
        neverTraded.setRetired(true);
    }

    private static void oversell(FixtureBuilder b, double scale) {
        LocalDate start = LocalDate.of(2023, 1, 2);
        Account cash = b.account("Cash Account", "EUR");
        Portfolio depot = b.depot("Depot", cash);
        Security over = b.security("Generic Oversold Stock", "EUR");
        Security normal = b.security("Generic Normal Stock", "EUR");
        b.prices(over, start, b.asOf, 30, 0.05, 0.25, Step.DAILY);
        b.prices(normal, start, b.asOf, 70, 0.05, 0.20, Step.DAILY);

        b.deposit(cash, start, 5_000);
        b.buy(depot, cash, over, LocalDate.of(2023, 2, 1), 10, 1.00, 0);
        b.buy(depot, cash, normal, LocalDate.of(2023, 2, 1), 20, 1.00, 0);
        // PP core's model accepts this (only PP's dialogs warn); broker imports with a missing buy look exactly so.
        BuySellEntry e = b.sell(depot, cash, over, LocalDate.of(2024, 5, 6), 15, 1.00, 0);
        e.setNote("Sells 15 shares while only 10 are held");
        b.sell(depot, cash, normal, LocalDate.of(2024, 5, 6), 5, 1.00, 0);
        b.dividend(cash, over, LocalDate.of(2024, 8, 1), 10, 0.40, 0.26375, 0);
    }

    private static void negativeCash(FixtureBuilder b, double scale) {
        LocalDate start = LocalDate.of(2023, 1, 2);
        Account cash = b.account("Overdrawn Cash", "EUR");
        Account margin = b.account("Margin Account USD", "USD");
        Portfolio depot = b.depot("Depot", cash);
        Portfolio marginDepot = b.depot("Margin Depot", margin);
        Security s = b.security("Generic Expensive Stock", "EUR");
        Security us = b.security("Generic Leveraged US Stock", "USD");
        b.prices(s, start, b.asOf, 250, 0.03, 0.20, Step.DAILY);
        b.prices(us, start, b.asOf, 120, 0.03, 0.35, Step.DAILY);

        b.deposit(cash, start, 1_000);
        b.buy(depot, cash, s, LocalDate.of(2023, 1, 16), 10, 4.95, 0);  // ~2,500 with 1,000 cash
        b.removal(cash, LocalDate.of(2023, 3, 1), 400);
        b.cash(cash, AccountTransaction.Type.FEES, LocalDate.of(2023, 3, 31), 25, "Overdraft fee");
        b.cash(cash, AccountTransaction.Type.INTEREST_CHARGE, LocalDate.of(2023, 6, 30), 61.30, "Overdraft interest");
        b.buy(marginDepot, margin, us, LocalDate.of(2023, 4, 3), 50, 2.00, 0); // margin account never funded
        b.cash(margin, AccountTransaction.Type.INTEREST_CHARGE, LocalDate.of(2023, 12, 29), 310.75, "Margin interest");
        b.deposit(cash, LocalDate.of(2024, 1, 15), 500);
    }

    private static void unicode(FixtureBuilder b, double scale) {
        LocalDate start = LocalDate.of(2024, 1, 2);
        String longName = "Generic Very Long Name Global Sustainable Multi-Factor Equity Income Accumulating Share Class "
            .repeat(4).trim();
        Account cash = b.account("Konto 💶 <b>Cash</b> & \"Quotes\" 'single'", "EUR");
        Account rtl = b.account("حساب نقدي عام", "EUR");
        Portfolio depot = b.depot("Depot 🚀 Ünïcödé — ✓", cash);
        Portfolio hebrew = b.depot("תיק השקעות כללי", rtl);

        Security emoji = b.security("🚀 Rocket Growth Fund 👨‍👩‍👧‍👦", "EUR");
        Security html = b.security("<b>x</b> <script>alert(1)</script> & Co. Holdings", "EUR");
        Security quotes = b.security("\"Double\" 'Single' `Back` „Low“ «Guillemets» Fund", "EUR");
        Security lng = b.security(longName, "EUR");
        Security arabic = b.security("صندوق الأسهم العالمية العام", "EUR");
        Security cjk = b.security("汎用株式ファンド 通用股票基金 일반 주식 펀드", "EUR");
        for (Security s : List.of(emoji, html, quotes, lng, arabic, cjk)) b.prices(s, start, b.asOf, 25, 0.05, 0.2, Step.WEEKLY);
        emoji.setNote("Line one\nLine two with tab\tand emoji 🧪");
        html.setNote("<i>not italic</i> &amp; &lt;escaped&gt; ]]> <![CDATA[x]]>");
        arabic.setNote("ملاحظة: هذا نص من اليمين إلى اليسار مع رقم 123 و English mixed in.");
        cash.setNote("Zero​width space and non breaking space");
        hebrew.setNote("הערה עם טקסט מימין לשמאל");

        b.deposit(cash, start, 20_000).setNote("Einzahlung 💰 «Start»");
        b.deposit(rtl, start, 5_000).setNote("إيداع أولي");
        LocalDate d = LocalDate.of(2024, 1, 10);
        for (Security s : List.of(emoji, html, quotes, lng, cjk)) {
            b.buy(depot, cash, s, d, 20, 1.00, 0).setNote("Kauf von " + s.getName());
        }
        b.buy(hebrew, rtl, arabic, d, 40, 1.00, 0).setNote("شراء — קנייה");
        b.dividend(cash, emoji, LocalDate.of(2024, 6, 14), 20, 0.5, 0.26375, 0).setNote("Dividende 🎉 <b>bold?</b>");

        Taxonomy t = b.taxonomy("Kategorien 🗂️ <i>tags</i>");
        Classification c1 = b.category(t.getRoot(), "Wachstum 🌱", "#4caf50", 50);
        Classification c2 = b.category(t.getRoot(), "\"Quoted\" & <Escaped>", "#2196f3", 50);
        b.assign(c1, emoji, 100);
        b.assign(c1, cjk, 100);
        b.assign(c2, html, 100);
        b.assign(c2, quotes, 100);
    }

    private static void taxonomiesDeep(FixtureBuilder b, double scale) {
        LocalDate start = LocalDate.of(2023, 1, 2);
        Account cash = b.account("Cash Account", "EUR");
        Portfolio depot = b.depot("Depot", cash);
        Security de = b.security("Generic German Large Cap ETF", "EUR");
        Security fr = b.security("Generic French Mid Cap Fund", "EUR");
        Security us = b.security("Generic US Total Market ETF", "USD");
        Security em = b.security("Generic Emerging Markets ETF", "EUR");
        Security bond = b.security("Generic Euro Government Bond ETF", "EUR");
        Security mixed = b.security("Generic 60/40 Balanced Fund", "EUR");
        Security partial = b.security("Generic Half-classified Fund", "EUR");
        Security over = b.security("Generic Over-classified Fund", "EUR");
        List<Security> all = List.of(de, fr, us, em, bond, mixed, partial, over);
        for (Security s : all) b.prices(s, start, b.asOf, 40 + 10 * b.rnd.nextDouble(), 0.05, 0.18, Step.WEEKLY);
        b.deposit(cash, start, 50_000);
        for (Security s : all) b.buy(depot, cash, s, LocalDate.of(2023, 1, 13), 100, 1.00, 0);

        Taxonomy t = b.taxonomy("Asset Allocation (deep)");
        Classification root = t.getRoot();
        Classification equity = b.category(root, "Equity", "#1f77b4", 70);
        Classification fixed = b.category(root, "Fixed Income", "#ff7f0e", 25);
        Classification cashCat = b.category(root, "Cash", "#2ca02c", 5);
        Classification developed = b.category(equity, "Developed Markets", "#3b8bc2", 80);
        Classification emerging = b.category(equity, "Emerging Markets", "#6baed6", 20);
        Classification europe = b.category(developed, "Europe", "#08519c", 40);
        Classification america = b.category(developed, "North America", "#4292c6", 50); // siblings sum to 90%
        Classification germany = b.category(europe, "Germany", "#084594", 60);
        Classification france = b.category(europe, "France", "#2171b5", 40);
        Classification deLarge = b.category(germany, "Large Cap", "#08306b", 100);
        Classification frMid = b.category(france, "Mid Cap", "#4a6fa5", 100);
        Classification gov = b.category(fixed, "Government", "#fd8d3c", 100);

        b.assign(deLarge, de, 100);
        b.assign(frMid, fr, 100);
        b.assign(america, us, 100);
        b.assign(emerging, em, 100);
        b.assign(gov, bond, 100);
        b.assign(deLarge, mixed, 60);   // 60 + 40 = 100%
        b.assign(gov, mixed, 40);
        b.assign(america, partial, 50); // only 50% classified: rest is "unassigned"
        b.assign(emerging, over, 70);   // 70 + 50 = 120%: invalid, but found in hand-edited files
        b.assign(gov, over, 50);
        b.assign(cashCat, cash, 100);

        Taxonomy regions = b.taxonomy("Regions (flat)");
        Classification eu = b.category(regions.getRoot(), "Europe", "#e41a1c", 0);
        Classification na = b.category(regions.getRoot(), "North America", "#377eb8", 0);
        Classification other = b.category(regions.getRoot(), "Other", "#4daf4a", 0);
        for (Security s : List.of(de, fr, bond)) b.assign(eu, s, 100);
        b.assign(na, us, 100);
        b.assign(other, em, 100);
    }

    private static void plans(FixtureBuilder b, double scale) {
        LocalDate start = LocalDate.of(2024, 1, 2);
        Account cash = b.account("Plan Cash", "EUR");
        Account salary = b.account("Salary Account", "EUR");
        Portfolio depot = b.depot("Plan Depot", cash);
        Security world = b.security("Generic World ETF (savings plan)", "EUR");
        Security em = b.security("Generic EM ETF (savings plan)", "EUR");
        Security bond = b.security("Generic Bond ETF (savings plan)", "EUR");
        Security gold = b.security("Generic Gold ETC (savings plan)", "EUR");
        for (Security s : List.of(world, em, bond, gold)) b.prices(s, start, b.asOf, 30 + 40 * b.rnd.nextDouble(), 0.06, 0.15, Step.DAILY);
        b.deposit(cash, start, 30_000);
        b.deposit(salary, start, 10_000);

        PlanSpec[] specs = {
            new PlanSpec("Monthly World ETF", InvestmentPlan.Type.PURCHASE_OR_DELIVERY, world, 1, LocalDate.of(2024, 1, 15), 250, 1.50, true),
            new PlanSpec("Quarterly EM ETF", InvestmentPlan.Type.PURCHASE_OR_DELIVERY, em, 3, LocalDate.of(2024, 2, 1), 600, 0, false),
            new PlanSpec("Yearly Bond ETF", InvestmentPlan.Type.PURCHASE_OR_DELIVERY, bond, 12, LocalDate.of(2024, 1, 3), 2_000, 2.50, false),
            new PlanSpec("Weekly Gold ETC", InvestmentPlan.Type.PURCHASE_OR_DELIVERY, gold, InvestmentPlan.WEEKS_THRESHOLD + 1, LocalDate.of(2025, 6, 2), 25, 0, false),
            new PlanSpec("Bi-weekly World ETF", InvestmentPlan.Type.PURCHASE_OR_DELIVERY, world, InvestmentPlan.WEEKS_THRESHOLD + 2, LocalDate.of(2025, 1, 6), 100, 0, false),
            new PlanSpec("Monthly salary deposit", InvestmentPlan.Type.DEPOSIT, null, 1, LocalDate.of(2024, 1, 31), 1_500, 0, true),
            new PlanSpec("Monthly rent removal", InvestmentPlan.Type.REMOVAL, null, 1, LocalDate.of(2024, 2, 1), 900, 0, false),
            new PlanSpec("Quarterly interest", InvestmentPlan.Type.INTEREST, null, 3, LocalDate.of(2024, 3, 29), 40, 0, false),
        };
        for (PlanSpec spec : specs) {
            InvestmentPlan plan = new InvestmentPlan(spec.name);
            plan.setType(spec.type);
            plan.setInterval(spec.interval);
            plan.setStart(spec.start);
            plan.setAmount(FixtureBuilder.amount(spec.amount));
            plan.setFees(FixtureBuilder.amount(spec.fees));
            plan.setAutoGenerate(spec.autoGenerate);
            Account account = spec.type == InvestmentPlan.Type.DEPOSIT || spec.type == InvestmentPlan.Type.REMOVAL ? salary : cash;
            plan.setAccount(account);
            if (spec.security != null) {
                plan.setSecurity(spec.security);
                plan.setPortfolio(depot);
            }
            b.client.addPlan(plan);
            // Executions up to the reference date, booked as PP's plan execution books them.
            for (LocalDate d = spec.start; !d.isAfter(b.asOf); d = next(spec, d)) {
                LocalDate day = FixtureBuilder.isTradingDay(d) ? d : FixtureBuilder.nextTradingDay(d);
                if (day.isAfter(b.asOf)) break;
                switch (spec.type) {
                    case PURCHASE_OR_DELIVERY -> {
                        double price = FixtureBuilder.priceOn(spec.security, day);
                        double shares = Math.floor((spec.amount - spec.fees) / price * 1_000_000d) / 1_000_000d;
                        BuySellEntry e = b.trade(PortfolioTransaction.Type.BUY, depot, cash, spec.security, day,
                            shares, price, spec.fees, 0, null);
                        plan.getTransactions().add(e.getPortfolioTransaction());
                    }
                    case DEPOSIT -> plan.getTransactions().add(b.deposit(account, day, spec.amount));
                    case REMOVAL -> plan.getTransactions().add(b.removal(account, day, spec.amount));
                    case INTEREST -> plan.getTransactions().add(b.interest(account, day, spec.amount, 0));
                }
            }
        }
    }

    private record PlanSpec(String name, InvestmentPlan.Type type, Security security, int interval, LocalDate start,
                            double amount, double fees, boolean autoGenerate) {}

    private static LocalDate next(PlanSpec spec, LocalDate d) {
        if (spec.interval > InvestmentPlan.WEEKS_THRESHOLD) return d.plusWeeks(spec.interval - InvestmentPlan.WEEKS_THRESHOLD);
        LocalDate n = d.plusMonths(spec.interval);
        return n.withDayOfMonth(Math.min(spec.start.getDayOfMonth(), n.lengthOfMonth()));
    }
}
