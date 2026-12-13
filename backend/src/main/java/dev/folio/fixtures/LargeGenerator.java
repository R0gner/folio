package dev.folio.fixtures;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Taxonomy;

/**
 * A long-running, consistent portfolio: one day-by-day simulation over 20 years in which every security follows a
 * random walk, cash is tracked so buys stay funded and sells never exceed holdings. At scale 1 it has 500
 * securities and about 20,000 bookings; daily prices are stored for 10% of the securities, month-end prices for
 * the rest.
 */
final class LargeGenerator {

    private static final int YEARS = 20;
    private static final String[] CURRENCIES = {"EUR", "EUR", "EUR", "EUR", "EUR", "EUR", "EUR", "USD", "USD", "GBP", "CHF"};

    private final FixtureBuilder b;
    private final Random rnd;
    private final int nSec;
    private final Security[] secs;
    private final double[] price;
    private final double[] drift;
    private final double[] vol;
    private final double[] yield;
    private final int[] listedFrom;
    private final int[] delistedAt;
    private final boolean[] daily;
    private final List<List<SecurityPrice>> priceBuffers = new ArrayList<>();
    private final Depot[] depots;
    private final Account eur;
    private final Account usd;
    private final Account savings;
    private final long[] cash; // per account index, in Values.Amount units
    private final List<Account> accounts;
    private int bookings;

    /** A depot with its open positions (swap-remove list for O(1) random picks). */
    private static final class Depot {
        final Portfolio portfolio;
        final Account account;
        final String[] allowed;
        final double[] shares;
        final int[] pos;
        final List<Integer> held = new ArrayList<>();

        Depot(Portfolio portfolio, Account account, int nSec, String... allowed) {
            this.portfolio = portfolio;
            this.account = account;
            this.allowed = allowed;
            this.shares = new double[nSec];
            this.pos = new int[nSec];
            Arrays.fill(pos, -1);
        }

        void add(int s, double delta) {
            shares[s] += delta;
            if (shares[s] > 1e-9 && pos[s] < 0) {
                pos[s] = held.size();
                held.add(s);
            } else if (shares[s] <= 1e-9 && pos[s] >= 0) {
                shares[s] = 0;
                int last = held.remove(held.size() - 1);
                if (last != s) {
                    held.set(pos[s], last);
                    pos[last] = pos[s];
                }
                pos[s] = -1;
            }
        }

        boolean accepts(String currency) {
            for (String c : allowed) if (c.equals(currency)) return true;
            return false;
        }
    }

    static void generate(FixtureBuilder b, double scale) {
        new LargeGenerator(b, scale).run(Math.max(200, (int) Math.round(20_000 * scale)));
    }

    private LargeGenerator(FixtureBuilder b, double scale) {
        this.b = b;
        this.rnd = b.rnd;
        this.nSec = Math.max(10, (int) Math.round(500 * scale));
        LocalDate start = b.asOf.minusYears(YEARS);

        eur = b.account("Main Cash EUR", "EUR");
        usd = b.account("Broker Cash USD", "USD");
        savings = b.account("Savings EUR", "EUR");
        accounts = List.of(eur, usd, savings);
        cash = new long[accounts.size()];
        depots = new Depot[] {
            new Depot(b.depot("Main Depot", eur), eur, nSec, "EUR", "USD", "GBP", "CHF"),
            new Depot(b.depot("US Depot", usd), usd, nSec, "USD"),
            new Depot(b.depot("Retirement Depot", savings), savings, nSec, "EUR"),
        };

        secs = new Security[nSec];
        price = new double[nSec];
        drift = new double[nSec];
        vol = new double[nSec];
        yield = new double[nSec];
        listedFrom = new int[nSec];
        delistedAt = new int[nSec];
        daily = new boolean[nSec];
        int totalDays = (int) (b.asOf.toEpochDay() - start.toEpochDay());
        for (int i = 0; i < nSec; i++) {
            String ccy = CURRENCIES[rnd.nextInt(CURRENCIES.length)];
            String kind = switch (rnd.nextInt(4)) {
                case 0 -> "Equity ETF";
                case 1 -> "Bond Fund";
                case 2 -> "Industrial Corp.";
                default -> "Dividend Stock";
            };
            secs[i] = b.security(String.format("Generic %s %04d", kind, i + 1), ccy);
            secs[i].setTickerSymbol(String.format("GEN%04d", i + 1));
            price[i] = 10 + rnd.nextDouble() * 290;
            drift[i] = -0.02 + rnd.nextDouble() * 0.12;
            vol[i] = kind.equals("Bond Fund") ? 0.05 + rnd.nextDouble() * 0.05 : 0.15 + rnd.nextDouble() * 0.25;
            yield[i] = kind.equals("Industrial Corp.") ? 0 : 0.005 + rnd.nextDouble() * 0.035;
            listedFrom[i] = rnd.nextDouble() < 0.7 ? 0 : rnd.nextInt(totalDays * 3 / 4);
            delistedAt[i] = rnd.nextDouble() < 0.05 ? listedFrom[i] + 400 + rnd.nextInt(Math.max(1, totalDays - listedFrom[i] - 400)) : Integer.MAX_VALUE;
            daily[i] = i % 10 == 0;
            priceBuffers.add(new ArrayList<>());
        }
    }

    private void run(int targetBookings) {
        LocalDate start = b.asOf.minusYears(YEARS);
        List<LocalDate> days = new ArrayList<>();
        for (LocalDate d = start; !d.isAfter(b.asOf); d = d.plusDays(1)) if (FixtureBuilder.isTradingDay(d)) days.add(d);

        // Spread the random bookings over the trading days; the monthly deposit comes on top.
        int monthly = YEARS * 12 * 2;
        int[] perDay = new int[days.size()];
        for (int i = 0; i < Math.max(0, targetBookings - monthly); i++) perDay[rnd.nextInt(days.size())]++;

        double sqrtDt = Math.sqrt(1d / 260d);
        int startEpoch = (int) start.toEpochDay();
        for (int di = 0; di < days.size(); di++) {
            LocalDate d = days.get(di);
            int dayOffset = (int) d.toEpochDay() - startEpoch;
            boolean monthEnd = di == days.size() - 1 || days.get(di + 1).getMonthValue() != d.getMonthValue();
            for (int s = 0; s < nSec; s++) {
                if (dayOffset < listedFrom[s] || dayOffset > delistedAt[s]) continue;
                price[s] *= Math.exp((drift[s] - 0.5 * vol[s] * vol[s]) / 260d + vol[s] * sqrtDt * rnd.nextGaussian());
                if (daily[s] || monthEnd || dayOffset == listedFrom[s]) {
                    priceBuffers.get(s).add(new SecurityPrice(d, FixtureBuilder.quote(price[s])));
                }
            }
            if (di == 0 || days.get(di - 1).getMonthValue() != d.getMonthValue()) {
                deposit(eur, d, 1_500 + rnd.nextInt(10) * 250);
                deposit(savings, d, 300);
            }
            for (int k = 0; k < perDay[di]; k++) randomBooking(d, dayOffset);
            for (int s = 0; s < nSec; s++) if (delistedAt[s] == dayOffset) delist(s, d);
        }
        for (int s = 0; s < nSec; s++) secs[s].addAllPrices(priceBuffers.get(s));
        addTaxonomy();
    }

    private void randomBooking(LocalDate d, int dayOffset) {
        double r = rnd.nextDouble();
        Depot depot = depots[rnd.nextDouble() < 0.6 ? 0 : 1 + rnd.nextInt(2)];
        if (r < 0.42 || depot.held.isEmpty()) {
            buy(depot, d, dayOffset);
        } else if (r < 0.58) {
            sell(depot, d);
        } else if (r < 0.88) {
            dividend(depot, d);
        } else if (r < 0.92) {
            fxTransfer(d);
        } else if (r < 0.95) {
            int i = rnd.nextInt(accounts.size());
            double gross = 1 + rnd.nextInt(5000) / 100d;
            book(accounts.get(i), b.interest(accounts.get(i), d, gross, Math.round(gross * 26.375) / 100d));
        } else if (r < 0.97) {
            book(eur, b.cash(eur, AccountTransaction.Type.FEES, d, 5 + rnd.nextInt(20), "Account fee"));
        } else if (r < 0.99) {
            if (cash[0] > FixtureBuilder.amount(2_000)) book(eur, b.removal(eur, d, 500 + rnd.nextInt(1500)));
            else deposit(eur, d, 1_000);
        } else {
            securityTransfer(d);
        }
    }

    private void buy(Depot depot, LocalDate d, int dayOffset) {
        int s = -1;
        for (int attempt = 0; attempt < 20 && s < 0; attempt++) {
            int c = rnd.nextInt(nSec);
            if (dayOffset >= listedFrom[c] && dayOffset < delistedAt[c] && depot.accepts(secs[c].getCurrencyCode())) s = c;
        }
        if (s < 0) {
            deposit(depot.account, d, 500);
            return;
        }
        BigDecimal rate = FixtureBuilder.rate(secs[s].getCurrencyCode(), depot.account.getCurrencyCode(), d);
        double px = round2(price[s]);
        double budget = 300 + rnd.nextInt(4700);
        double priceAcc = px * rate.doubleValue();
        double shares = budget >= priceAcc ? Math.floor(budget / priceAcc) : Math.floor(budget / priceAcc * 10_000) / 10_000;
        if (shares <= 0) shares = 1;
        double fee = Math.round((1 + budget * 0.0025) * 100) / 100d;
        long need = FixtureBuilder.amount(shares * priceAcc + fee) + 100;
        int ai = accounts.indexOf(depot.account);
        if (cash[ai] < need) deposit(depot.account, d, Math.ceil((need - cash[ai]) / FixtureBuilder.AMOUNT / 100) * 100 + 500);
        var e = b.trade(PortfolioTransaction.Type.BUY, depot.portfolio, depot.account, secs[s], d, shares, px, fee, 0, null);
        book(depot.account, e.getAccountTransaction());
        depot.add(s, shares);
    }

    private void sell(Depot depot, LocalDate d) {
        int s = depot.held.get(rnd.nextInt(depot.held.size()));
        double held = depot.shares[s];
        double shares = rnd.nextDouble() < 0.3 ? held : Math.max(Math.floor(held * (0.3 + rnd.nextDouble() * 0.6) * 10_000) / 10_000, Math.min(held, 0.0001));
        sellShares(depot, s, d, shares, null);
    }

    private void sellShares(Depot depot, int s, LocalDate d, double shares, String note) {
        double px = round2(price[s]);
        double fee = 4.95;
        double gross = shares * px * FixtureBuilder.rate(secs[s].getCurrencyCode(), depot.account.getCurrencyCode(), d).doubleValue();
        if (gross < fee * 2) fee = 0;
        double tax = depot.account.getCurrencyCode().equals("EUR") && rnd.nextDouble() < 0.4 ? Math.round(gross * 2.5) / 100d : 0;
        var e = b.trade(PortfolioTransaction.Type.SELL, depot.portfolio, depot.account, secs[s], d, shares, px, fee, tax, note);
        book(depot.account, e.getAccountTransaction());
        depot.add(s, -shares);
    }

    private void dividend(Depot depot, LocalDate d) {
        int s = depot.held.get(rnd.nextInt(depot.held.size()));
        if (yield[s] == 0) {
            buy(depot, d, (int) (d.toEpochDay() - b.asOf.minusYears(YEARS).toEpochDay()));
            return;
        }
        double perShare = Math.max(0.01, round2(price[s] * yield[s] / 4));
        double taxRate = depot.account.getCurrencyCode().equals("USD") ? 0.15 : 0.26375;
        book(depot.account, b.dividend(depot.account, secs[s], d, depot.shares[s], perShare, taxRate, 0));
    }

    private void fxTransfer(LocalDate d) {
        if (cash[0] < FixtureBuilder.amount(3_000)) {
            deposit(eur, d, 3_000);
            return;
        }
        double value = 500 + rnd.nextInt(20) * 100;
        var e = b.transfer(eur, usd, d, value);
        book(eur, e.getSourceTransaction());
        cash[1] += e.getTargetTransaction().getAmount();
    }

    private void securityTransfer(LocalDate d) {
        Depot from = depots[0];
        Depot to = depots[2];
        for (int attempt = 0; attempt < 10 && !from.held.isEmpty(); attempt++) {
            int s = from.held.get(rnd.nextInt(from.held.size()));
            if (!to.accepts(secs[s].getCurrencyCode())) continue;
            double shares = from.shares[s];
            b.securityTransfer(from.portfolio, to.portfolio, secs[s], d, shares, round2(price[s]));
            bookings++;
            from.add(s, -shares);
            to.add(s, shares);
            return;
        }
        deposit(savings, d, 250);
    }

    /** A delisted security: positions are sold on the last day, then it is retired. */
    private void delist(int s, LocalDate d) {
        for (Depot depot : depots) {
            if (depot.shares[s] > 0) sellShares(depot, s, d, depot.shares[s], "Sold on delisting");
        }
        secs[s].setRetired(true);
    }

    private void deposit(Account a, LocalDate d, double value) {
        book(a, b.deposit(a, d, value));
    }

    private void book(Account a, AccountTransaction tx) {
        int i = accounts.indexOf(a);
        long amt = tx.getAmount();
        cash[i] += switch (tx.getType()) {
            case DEPOSIT, INTEREST, DIVIDENDS, SELL, TRANSFER_IN, TAX_REFUND, FEES_REFUND -> amt;
            default -> -amt;
        };
        bookings++;
    }

    /** One asset-class taxonomy over all securities, so allocation views have something to aggregate. */
    private void addTaxonomy() {
        Taxonomy t = b.taxonomy("Asset Classes");
        Classification equity = b.category(t.getRoot(), "Equity", "#1f77b4", 70);
        Classification bonds = b.category(t.getRoot(), "Bonds", "#ff7f0e", 25);
        Classification cashCat = b.category(t.getRoot(), "Cash", "#2ca02c", 5);
        for (Security s : secs) b.assign(s.getName().contains("Bond") ? bonds : equity, s, 100);
        for (Account a : accounts) b.assign(cashCat, a, 100);
    }

    private static double round2(double v) {
        return Math.round(v * 100) / 100d;
    }
}
