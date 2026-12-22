package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.ClientViews;
import dev.folio.core.ExternalIds;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.AccountItem;
import dev.folio.core.model.CoreModels.AccountsSummary;
import dev.folio.core.model.CoreModels.LedgerEntry;
import dev.folio.core.model.CoreModels.LedgerPosition;
import dev.folio.core.model.CoreModels.LedgerReport;
import dev.folio.core.model.CoreModels.PortfolioItem;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.MoneyCollectors;
import name.abuchen.portfolio.snapshot.AccountSnapshot;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.PortfolioSnapshot;
import name.abuchen.portfolio.snapshot.SecurityPosition;

/** Accounts & depots list and the per-account / per-depot ledger. */
public final class AccountReports {

    private AccountReports() {}

    public static AccountsSummary accounts(String fileId, Client client, LocalDate asOf, String requestedCurrency) {
        LocalDate date = asOf != null ? asOf : LocalDate.now();
        String currency = ClientViews.resolveCurrency(client, requestedCurrency);
        CurrencyConverter converter = ClientViews.createConverter(client, currency);
        ClientSnapshot snapshot = ClientSnapshot.create(client, converter, date);

        Map<String, PortfolioSnapshot> portfolioSnaps = new HashMap<>();
        for (PortfolioSnapshot ps : snapshot.getPortfolios()) {
            portfolioSnaps.put(ps.getPortfolio().getUUID(), ps);
        }
        Map<String, AccountSnapshot> accountSnaps = new HashMap<>();
        for (AccountSnapshot as : snapshot.getAccounts()) {
            accountSnaps.put(as.getAccount().getUUID(), as);
        }

        List<PortfolioItem> portfolios = new ArrayList<>();
        for (Portfolio p : client.getPortfolios()) {
            PortfolioSnapshot ps = portfolioSnaps.get(p.getUUID());
            double mv = ps != null ? PpNumberUtil.money(ps.getValue()) : 0.0;
            int posCount = ps != null ? (int) ps.getPositions().stream()
                .filter(pos -> pos.getShares() > 0).count() : 0;
            portfolios.add(new PortfolioItem(
                p.getUUID(),
                p.getName(),
                p.getReferenceAccount() != null ? p.getReferenceAccount().getUUID() : null,
                p.isRetired(),
                mv,
                posCount,
                blankToNull(p.getNote()),
                p.getTransactions().size()
            ));
        }

        List<AccountItem> accounts = new ArrayList<>();
        for (Account a : client.getAccounts()) {
            AccountSnapshot as = accountSnaps.get(a.getUUID());
            double nativeBal = as != null ? PpNumberUtil.money(as.getUnconvertedFunds()) : 0.0;
            double reportingBal = as != null ? PpNumberUtil.money(as.getFunds()) : 0.0;
            accounts.add(new AccountItem(
                a.getUUID(),
                a.getName(),
                a.getCurrencyCode(),
                a.isRetired(),
                nativeBal,
                reportingBal,
                blankToNull(a.getNote()),
                a.getTransactions().size()
            ));
        }

        double securitiesTotal = PpNumberUtil.money(snapshot.getJointPortfolio().getValue());
        // The "Active" view lists only active items, so its sums leave the retired ones out.
        double activeCash = PpNumberUtil.money(snapshot.getAccounts().stream()
            .filter(as -> !as.getAccount().isRetired())
            .map(AccountSnapshot::getFunds)
            .collect(MoneyCollectors.sum(currency)));
        double activeSecurities = PpNumberUtil.money(snapshot.getPortfolios().stream()
            .filter(ps -> !ps.getPortfolio().isRetired())
            .map(PortfolioSnapshot::getValue)
            .collect(MoneyCollectors.sum(currency)));
        return new AccountsSummary(fileId, currency, date, round2(ReportSupport.cashValue(snapshot)), securitiesTotal,
            round2(activeCash), round2(activeSecurities), portfolios, accounts);
    }

    /**
     * Read-only statement of one cash account or depot. Entries are newest first; for accounts the running
     * balance follows PP's own credit/debit classification of each transaction type, accumulated in date order.
     */
    public static Optional<LedgerReport> ledger(String fileId, Client client, String ownerUuid, LocalDate asOf,
                                                String requestedCurrency, int limit, int offset) {
        LocalDate date = asOf != null ? asOf : LocalDate.now();
        String currency = ClientViews.resolveCurrency(client, requestedCurrency);
        CurrencyConverter converter = ClientViews.createConverter(client, currency);

        for (Account account : client.getAccounts()) {
            if (account.getUUID().equals(ownerUuid)) {
                return Optional.of(accountLedger(fileId, account, converter, date, asOf != null, limit, offset));
            }
        }
        for (Portfolio portfolio : client.getPortfolios()) {
            if (portfolio.getUUID().equals(ownerUuid)) {
                return Optional.of(portfolioLedger(fileId, portfolio, converter, date, asOf != null, limit, offset));
            }
        }
        return Optional.empty();
    }

    private static LedgerReport accountLedger(String fileId, Account account, CurrencyConverter converter,
                                              LocalDate date, boolean upToDate, int limit, int offset) {
        AccountSnapshot snap = AccountSnapshot.create(account, converter, date);
        List<AccountTransaction> sorted = Transaction.sortByDate(upTo(account.getTransactions(), date, upToDate));

        List<LedgerEntry> entries = new ArrayList<>(sorted.size());
        long running = 0L;
        for (AccountTransaction tx : sorted) {
            long signed = tx.getType().isCredit() ? tx.getAmount() : -tx.getAmount();
            running += signed;
            Object counterparty = tx.getCrossEntry() != null ? tx.getCrossEntry().getCrossOwner(tx) : null;
            entries.add(ledgerEntry(tx, tx.getType().name(), PpNumberUtil.amount(signed),
                PpNumberUtil.amount(running), PpNumberUtil.shares(tx.getShares()), counterparty));
        }
        Collections.reverse(entries);
        Page<LedgerEntry> page = Page.of(entries, limit, offset);

        return new LedgerReport(
            fileId, account.getUUID(), "ACCOUNT", account.getName(), account.getCurrencyCode(),
            converter.getTermCurrency(), date, account.isRetired(), blankToNull(account.getNote()),
            PpNumberUtil.money(snap.getUnconvertedFunds()), PpNumberUtil.money(snap.getFunds()),
            null, null, List.of(),
            page.total(), page.limit(), page.offset(), page.items());
    }

    private static LedgerReport portfolioLedger(String fileId, Portfolio portfolio, CurrencyConverter converter,
                                                LocalDate date, boolean upToDate, int limit, int offset) {
        PortfolioSnapshot snap = PortfolioSnapshot.create(portfolio, converter, date);
        double total = PpNumberUtil.money(snap.getValue());

        List<LedgerPosition> positions = new ArrayList<>();
        for (SecurityPosition pos : snap.getPositions()) {
            if (pos.getShares() == 0L) continue;
            Security sec = pos.getSecurity();
            SecurityPrice price = ReportSupport.quoteOrNull(pos.getPrice());
            double value = PpNumberUtil.money(converter.convert(date, pos.calculateValue()));
            positions.add(new LedgerPosition(
                sec.getUUID(), sec.getName(), blankToNull(sec.getIsin()), sec.getCurrencyCode(),
                PpNumberUtil.shares(pos.getShares()),
                price != null ? PpNumberUtil.quoteValue(price.getValue()) : null,
                price != null ? price.getDate() : null,
                value,
                ReportSupport.share(value, total)));
        }
        positions.sort(Comparator.comparingDouble(LedgerPosition::marketValue).reversed()
            .thenComparing(LedgerPosition::name, String.CASE_INSENSITIVE_ORDER));

        List<PortfolioTransaction> sorted = Transaction.sortByDate(upTo(portfolio.getTransactions(), date, upToDate));
        List<LedgerEntry> entries = new ArrayList<>(sorted.size());
        for (PortfolioTransaction tx : sorted) {
            double shares = PpNumberUtil.shares(tx.getShares());
            Object counterparty = tx.getCrossEntry() != null ? tx.getCrossEntry().getCrossOwner(tx) : null;
            entries.add(ledgerEntry(tx, tx.getType().name(), PpNumberUtil.money(tx.getMonetaryAmount()), null,
                tx.getType().isLiquidation() ? -shares : shares, counterparty));
        }
        Collections.reverse(entries);
        Page<LedgerEntry> page = Page.of(entries, limit, offset);

        Account ref = portfolio.getReferenceAccount();
        return new LedgerReport(
            fileId, portfolio.getUUID(), "PORTFOLIO", portfolio.getName(), converter.getTermCurrency(),
            converter.getTermCurrency(), date, portfolio.isRetired(), blankToNull(portfolio.getNote()),
            total, total,
            ref != null ? ref.getUUID() : null, ref != null ? ref.getName() : null, positions,
            page.total(), page.limit(), page.offset(), page.items());
    }

    /** The bookings up to and including {@code date} when the caller asked for a statement as of that day. */
    private static <T extends Transaction> List<T> upTo(List<T> transactions, LocalDate date, boolean cut) {
        List<T> out = new ArrayList<>(transactions.size());
        for (T tx : transactions) {
            if (!cut || !tx.getDateTime().toLocalDate().isAfter(date)) out.add(tx);
        }
        return out;
    }

    private static LedgerEntry ledgerEntry(Transaction tx, String type, double amount, Double balance,
                                           double shares, Object counterparty) {
        Security sec = tx.getSecurity();
        String cpUuid = null;
        String cpName = null;
        if (counterparty instanceof Account a) {
            cpUuid = a.getUUID();
            cpName = a.getName();
        } else if (counterparty instanceof Portfolio p) {
            cpUuid = p.getUUID();
            cpName = p.getName();
        }
        String[] noteAndRef = ExternalIds.split(tx.getNote());
        return new LedgerEntry(
            tx.getUUID(),
            tx.getDateTime().toLocalDate(),
            ReportSupport.dateTime(tx),
            type,
            round2(amount),
            tx.getCurrencyCode(),
            balance != null ? round2(balance) : null,
            shares,
            ReportSupport.fees(tx),
            ReportSupport.taxes(tx),
            sec != null ? sec.getUUID() : null,
            sec != null ? sec.getName() : null,
            cpUuid,
            cpName,
            noteAndRef[0],
            noteAndRef[1],
            ReportSupport.exDate(tx),
            blankToNull(tx.getSource()));
    }
}
