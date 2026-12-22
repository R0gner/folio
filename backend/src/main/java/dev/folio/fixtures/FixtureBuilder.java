package dev.folio.fixtures;

import dev.folio.core.ClientFilters;
import dev.folio.core.ConfigurationSets;
import java.lang.reflect.Field;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.DayOfWeek;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.UUID;
import java.util.stream.Collectors;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.AccountTransferEntry;
import name.abuchen.portfolio.model.AttributeType;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.ConfigurationSet;
import name.abuchen.portfolio.model.ConfigurationSet.Configuration;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.PortfolioTransferEntry;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.Transaction.Unit;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.online.QuoteFeed;

/**
 * Builds a PP {@link Client} in memory the way PP's own dialogs book things (buy/sell as {@link BuySellEntry}
 * with its cross entry, transfers as {@link AccountTransferEntry} with the forex unit on the source side,
 * dividends with tax/fee/forex units). Everything random comes from one seeded {@link Random}; {@link #finish()}
 * replaces PP's random UUIDs and wall-clock timestamps so the same seed always writes the same file.
 */
final class FixtureBuilder {

    static final double AMOUNT = 100d;       // Values.Amount factor
    static final double SHARE = 100_000_000d; // Values.Share factor
    static final double QUOTE = 100_000_000d; // Values.Quote factor

    /** Units of a currency per EUR; a fake but smooth curve so every booking on a date uses the same rate. */
    private static final Map<String, Double> PER_EUR = Map.of(
        "EUR", 1.0, "USD", 1.10, "GBP", 0.86, "CHF", 0.95, "JPY", 160.0);

    final Client client = new Client();
    final Random rnd;
    private final Random ids;
    final long seed;
    final LocalDate asOf;
    private int isinCounter;
    private final Map<String, List<Member>> groups = new LinkedHashMap<>();

    FixtureBuilder(String baseCurrency, long seed, LocalDate asOf) {
        this.seed = seed;
        this.rnd = new Random(seed);
        this.ids = new Random(seed * 0x9E3779B97F4A7C15L + 1);
        this.asOf = asOf;
        client.setBaseCurrency(baseCurrency);
    }

    // ---- master data -------------------------------------------------------------------------

    Account account(String name, String currency) {
        Account a = new Account(name);
        a.setCurrencyCode(currency);
        client.addAccount(a);
        return a;
    }

    Portfolio depot(String name, Account reference) {
        Portfolio p = new Portfolio(name);
        p.setReferenceAccount(reference);
        client.addPortfolio(p);
        return p;
    }

    /** A manually priced security (feed MANUAL, so Folio's quote refresh never goes online for it). */
    Security security(String name, String currency) {
        Security s = new Security(name, currency);
        s.setIsin(fakeIsin(isinCounter++));
        s.setFeed(QuoteFeed.MANUAL);
        client.addSecurity(s);
        return s;
    }

    /** "XF" (no real country) + 9 alphanumerics + a valid ISIN check digit. */
    static String fakeIsin(int n) {
        String body = "XF" + String.format("%09d", n).replace('0', 'A');
        return body + isinCheckDigit(body);
    }

    static int isinCheckDigit(String body) {
        StringBuilder digits = new StringBuilder();
        for (char c : body.toCharArray()) digits.append(Character.isDigit(c) ? String.valueOf(c) : String.valueOf(c - 'A' + 10));
        int sum = 0;
        boolean dbl = true;
        for (int i = digits.length() - 1; i >= 0; i--) {
            int d = digits.charAt(i) - '0';
            if (dbl) {
                d *= 2;
                if (d > 9) d -= 9;
            }
            sum += d;
            dbl = !dbl;
        }
        return (10 - sum % 10) % 10;
    }

    // ---- prices ------------------------------------------------------------------------------

    enum Step { DAILY, WEEKLY, MONTHLY }

    /** Geometric random walk on weekdays from {@code from} to {@code to}, stored every day/Friday/month end. */
    void prices(Security s, LocalDate from, LocalDate to, double start, double annualDrift, double annualVol, Step step) {
        List<SecurityPrice> out = new ArrayList<>();
        double p = start;
        double dt = 1d / 260d;
        for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
            if (!isTradingDay(d)) continue;
            p *= Math.exp((annualDrift - 0.5 * annualVol * annualVol) * dt + annualVol * Math.sqrt(dt) * rnd.nextGaussian());
            boolean store = switch (step) {
                case DAILY -> true;
                case WEEKLY -> d.getDayOfWeek() == DayOfWeek.FRIDAY || d.equals(to);
                case MONTHLY -> nextTradingDay(d).getMonthValue() != d.getMonthValue() || d.equals(to);
            };
            if (store) out.add(new SecurityPrice(d, quote(p)));
        }
        s.addAllPrices(out);
    }

    void price(Security s, LocalDate d, double value) {
        s.addPrice(new SecurityPrice(d, quote(value)));
    }

    /** Latest stored price on or before {@code d}. */
    static double priceOn(Security s, LocalDate d) {
        SecurityPrice p = s.getSecurityPrice(d);
        if (p == null || p.getValue() == 0) throw new IllegalStateException("No price for " + s.getName() + " on " + d);
        return p.getValue() / QUOTE;
    }

    static boolean isTradingDay(LocalDate d) {
        return d.getDayOfWeek() != DayOfWeek.SATURDAY && d.getDayOfWeek() != DayOfWeek.SUNDAY;
    }

    static LocalDate nextTradingDay(LocalDate d) {
        LocalDate n = d.plusDays(1);
        while (!isTradingDay(n)) n = n.plusDays(1);
        return n;
    }

    static long quote(double v) {
        // two decimals like most exchange quotes; stored with PP's quote factor
        return Math.round(Math.round(v * 100d) * (QUOTE / 100d));
    }

    static long amount(double v) {
        return Math.round(v * AMOUNT);
    }

    static long shares(double v) {
        return Math.round(v * SHARE);
    }

    /** Units of {@code to} per one unit of {@code from} on date {@code d}, rounded like a broker statement. */
    static BigDecimal rate(String from, String to, LocalDate d) {
        if (from.equals(to)) return BigDecimal.ONE;
        return BigDecimal.valueOf(perEur(to, d) / perEur(from, d)).setScale(6, RoundingMode.HALF_UP);
    }

    private static double perEur(String currency, LocalDate d) {
        if (currency.equals("EUR")) return 1.0;
        double phase = currency.hashCode() % 7;
        double day = d.toEpochDay();
        return PER_EUR.get(currency) * (1 + 0.06 * Math.sin(day / 180d + phase) + 0.02 * Math.sin(day / 23d + phase));
    }

    // ---- bookings ----------------------------------------------------------------------------

    AccountTransaction cash(Account a, AccountTransaction.Type type, LocalDate d, double value, String note) {
        AccountTransaction tx = new AccountTransaction();
        tx.setDateTime(d.atStartOfDay());
        tx.setType(type);
        tx.setMonetaryAmount(Money.of(a.getCurrencyCode(), amount(value)));
        tx.setNote(note);
        a.addTransaction(tx);
        return tx;
    }

    AccountTransaction deposit(Account a, LocalDate d, double value) {
        return cash(a, AccountTransaction.Type.DEPOSIT, d, value, null);
    }

    AccountTransaction removal(Account a, LocalDate d, double value) {
        return cash(a, AccountTransaction.Type.REMOVAL, d, value, null);
    }

    /** Interest with withheld tax: amount is the net, the TAX unit carries the tax (as PP books it). */
    AccountTransaction interest(Account a, LocalDate d, double gross, double tax) {
        AccountTransaction tx = cash(a, AccountTransaction.Type.INTEREST, d, gross - tax, null);
        if (tax > 0) tx.addUnit(new Unit(Unit.Type.TAX, Money.of(a.getCurrencyCode(), amount(tax))));
        return tx;
    }

    BuySellEntry buy(Portfolio p, Account a, Security s, LocalDate d, double shares, double fee, double tax) {
        return trade(PortfolioTransaction.Type.BUY, p, a, s, d, shares, priceOn(s, d), fee, tax, null);
    }

    BuySellEntry sell(Portfolio p, Account a, Security s, LocalDate d, double shares, double fee, double tax) {
        return trade(PortfolioTransaction.Type.SELL, p, a, s, d, shares, priceOn(s, d), fee, tax, null);
    }

    /**
     * Buy or sell at {@code price} (security currency). Fees and taxes are in the account currency; a security
     * in another currency gets the GROSS_VALUE forex unit, like PP's buy/sell dialog.
     */
    BuySellEntry trade(PortfolioTransaction.Type type, Portfolio p, Account a, Security s, LocalDate d,
                       double shares, double price, double fee, double tax, String note) {
        String acc = a.getCurrencyCode();
        String sec = s.getCurrencyCode();
        long grossSec = amount(shares * price);
        BigDecimal rate = rate(sec, acc, d);
        long grossAcc = BigDecimal.valueOf(grossSec).multiply(rate).setScale(0, RoundingMode.HALF_UP).longValue();
        long costs = amount(fee) + amount(tax);
        long total = type == PortfolioTransaction.Type.BUY ? grossAcc + costs : grossAcc - costs;

        BuySellEntry e = new BuySellEntry(p, a);
        e.setType(type);
        e.setDate(d.atStartOfDay());
        e.setSecurity(s);
        e.setShares(shares(shares));
        e.setMonetaryAmount(Money.of(acc, total));
        e.setNote(note);
        PortfolioTransaction ptx = e.getPortfolioTransaction();
        if (fee > 0) ptx.addUnit(new Unit(Unit.Type.FEE, Money.of(acc, amount(fee))));
        if (tax > 0) ptx.addUnit(new Unit(Unit.Type.TAX, Money.of(acc, amount(tax))));
        if (!acc.equals(sec)) ptx.addUnit(new Unit(Unit.Type.GROSS_VALUE, Money.of(acc, grossAcc), Money.of(sec, grossSec), rate));
        e.insert();
        return e;
    }

    /** Dividend of {@code perShare} (security currency) on {@code shares}, net of tax and fee (account currency). */
    AccountTransaction dividend(Account a, Security s, LocalDate d, double shares, double perShare, double taxRate, double fee) {
        String acc = a.getCurrencyCode();
        String sec = s.getCurrencyCode();
        long grossSec = amount(shares * perShare);
        BigDecimal rate = rate(sec, acc, d);
        long grossAcc = BigDecimal.valueOf(grossSec).multiply(rate).setScale(0, RoundingMode.HALF_UP).longValue();
        long tax = Math.round(grossAcc * taxRate);
        long feeAmt = amount(fee);

        AccountTransaction tx = new AccountTransaction();
        tx.setDateTime(d.atStartOfDay());
        tx.setType(AccountTransaction.Type.DIVIDENDS);
        tx.setSecurity(s);
        tx.setShares(shares(shares));
        tx.setMonetaryAmount(Money.of(acc, grossAcc - tax - feeAmt));
        if (tax > 0) tx.addUnit(new Unit(Unit.Type.TAX, Money.of(acc, tax)));
        if (feeAmt > 0) tx.addUnit(new Unit(Unit.Type.FEE, Money.of(acc, feeAmt)));
        if (!acc.equals(sec)) tx.addUnit(new Unit(Unit.Type.GROSS_VALUE, Money.of(acc, grossAcc), Money.of(sec, grossSec), rate));
        a.addTransaction(tx);
        return tx;
    }

    /** Cash transfer; {@code value} is in the source currency. Between currencies the source side carries the forex unit. */
    AccountTransferEntry transfer(Account from, Account to, LocalDate d, double value) {
        AccountTransferEntry e = new AccountTransferEntry(from, to);
        e.setDate(d.atStartOfDay());
        long src = amount(value);
        if (from.getCurrencyCode().equals(to.getCurrencyCode())) {
            e.setCurrencyCode(from.getCurrencyCode());
            e.setAmount(src);
        } else {
            BigDecimal rate = rate(from.getCurrencyCode(), to.getCurrencyCode(), d);
            long tgt = BigDecimal.valueOf(src).multiply(rate).setScale(0, RoundingMode.HALF_UP).longValue();
            Money srcMoney = Money.of(from.getCurrencyCode(), src);
            Money tgtMoney = Money.of(to.getCurrencyCode(), tgt);
            e.getSourceTransaction().setMonetaryAmount(srcMoney);
            e.getTargetTransaction().setMonetaryAmount(tgtMoney);
            e.getSourceTransaction().addUnit(new Unit(Unit.Type.GROSS_VALUE, srcMoney, tgtMoney,
                BigDecimal.ONE.divide(rate, 10, RoundingMode.HALF_UP)));
        }
        e.insert();
        return e;
    }

    /** Moves shares between depots at market value (PP books the value on both sides). */
    PortfolioTransferEntry securityTransfer(Portfolio from, Portfolio to, Security s, LocalDate d, double shares) {
        return securityTransfer(from, to, s, d, shares, priceOn(s, d));
    }

    PortfolioTransferEntry securityTransfer(Portfolio from, Portfolio to, Security s, LocalDate d, double shares, double price) {
        PortfolioTransferEntry e = new PortfolioTransferEntry(from, to);
        e.setDate(d.atStartOfDay());
        e.setSecurity(s);
        e.setShares(shares(shares));
        e.setCurrencyCode(s.getCurrencyCode());
        e.setAmount(amount(shares * price));
        e.insert();
        return e;
    }

    // ---- taxonomies --------------------------------------------------------------------------

    Taxonomy taxonomy(String name) {
        Taxonomy t = new Taxonomy(name);
        Classification root = new Classification(nextId(), name);
        root.setColor("#8c8c8c"); // PP picks a random color otherwise
        t.setRootNode(root);
        client.addTaxonomy(t);
        return t;
    }

    /** A custom attribute of securities, added to PP's default ones. */
    void attributeType(String id, String name, Class<?> type, Class<? extends AttributeType.Converter> converter) {
        AttributeType t = new AttributeType(id);
        t.setName(name);
        t.setColumnLabel(name);
        t.setTarget(Security.class);
        t.setType(type);
        t.setConverter(converter);
        client.getSettings().addAttributeType(t);
    }

    void attribute(Security s, String typeId, Object value) {
        s.getAttributes().put(client.getSettings().getAttributeTypes()
            .filter(t -> typeId.equals(t.getId()) && t.supports(Security.class)).findFirst().orElseThrow(), value);
    }

    Classification category(Classification parent, String name, String color, int weightPercent) {
        Classification c = new Classification(parent, nextId(), name, color);
        c.setWeight(weightPercent * Classification.ONE_HUNDRED_PERCENT / 100);
        c.setRank(parent.getChildren().size());
        parent.addChild(c);
        return c;
    }

    void assign(Classification c, name.abuchen.portfolio.model.InvestmentVehicle v, int weightPercent) {
        Classification.Assignment as = new Classification.Assignment(v, weightPercent * Classification.ONE_HUNDRED_PERCENT / 100);
        as.setRank(c.getAssignments().size());
        c.addAssignment(as);
    }

    /** A member of a group: a depot, an account, or null for one that is no longer in the file. */
    record Member(Object element, int percent) {}

    /** One of PP's grouped accounts; written at the end, when depots and accounts have their final ids. */
    void group(String name, Member... members) {
        groups.put(name, List.of(members));
    }

    private String token(Member m) {
        String uuid = switch (m.element()) {
            case Portfolio p -> p.getUUID();
            case Account a -> a.getUUID();
            case null, default -> nextId();
        };
        return m.percent() == 100 ? uuid : uuid + ":" + m.percent() * Classification.ONE_HUNDRED_PERCENT / 100;
    }

    // ---- determinism -------------------------------------------------------------------------

    String nextId() {
        long msb = (ids.nextLong() & ~0xF000L) | 0x4000L;
        long lsb = (ids.nextLong() & 0x3FFFFFFFFFFFFFFFL) | 0x8000000000000000L;
        return new UUID(msb, lsb).toString();
    }

    /** Replaces PP's random UUIDs and {@code Instant.now()} stamps so a seed always yields byte-identical files. */
    Client finish() {
        Instant stamp = asOf.atStartOfDay().toInstant(ZoneOffset.UTC);
        for (Security s : client.getSecurities()) {
            setField(Security.class, "uuid", s, nextId());
            s.setUpdatedAt(stamp);
        }
        for (Account a : client.getAccounts()) {
            setField(Account.class, "uuid", a, nextId());
            a.setUpdatedAt(stamp);
            for (Transaction t : a.getTransactions()) stamp(t, stamp);
        }
        for (Portfolio p : client.getPortfolios()) {
            setField(Portfolio.class, "uuid", p, nextId());
            p.setUpdatedAt(stamp);
            for (Transaction t : p.getTransactions()) stamp(t, stamp);
        }
        for (Taxonomy t : client.getTaxonomies()) setField(Taxonomy.class, "id", t, nextId());
        if (!groups.isEmpty()) {
            ConfigurationSet set = ConfigurationSets.forUpdate(client, ClientFilters.KEY);
            groups.forEach((name, members) -> set.add(new Configuration(nextId(), name,
                members.stream().map(this::token).collect(Collectors.joining(",")))));
        }
        return client;
    }

    private void stamp(Transaction t, Instant stamp) {
        setField(Transaction.class, "uuid", t, nextId());
        t.setUpdatedAt(stamp);
    }

    private static final Map<String, Field> FIELDS = new java.util.concurrent.ConcurrentHashMap<>();

    private static void setField(Class<?> owner, String name, Object target, Object value) {
        Field f = FIELDS.computeIfAbsent(owner.getName() + "#" + name, k -> {
            try {
                Field field = owner.getDeclaredField(name);
                field.setAccessible(true);
                return field;
            } catch (NoSuchFieldException e) {
                throw new IllegalStateException("PP core changed: no field " + k, e);
            }
        });
        try {
            f.set(target, value);
        } catch (IllegalAccessException e) {
            throw new IllegalStateException(e);
        }
    }
}
