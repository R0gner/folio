package dev.folio.core;

import dev.folio.core.model.ImportModels.ImportDuplicateOf;
import name.abuchen.portfolio.datatransfer.ImportAction;
import name.abuchen.portfolio.datatransfer.actions.DetectDuplicatesAction;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.AccountTransferEntry;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.PortfolioTransferEntry;
import name.abuchen.portfolio.model.Transaction;

import java.util.List;

/**
 * Names the booking PP's {@link DetectDuplicatesAction} found. The action only says that there is one, so it is
 * asked again with one booking at a time; what counts as a duplicate stays PP's rule alone.
 * Apply it to an item PP has flagged, with the same context, then read {@link #found()}.
 */
final class BookedDuplicates implements ImportAction {
    private final Client client;
    private final DetectDuplicatesAction detector;
    private final OneBookingAccount account = new OneBookingAccount();
    private final OneBookingPortfolio portfolio = new OneBookingPortfolio();
    private ImportDuplicateOf found;

    BookedDuplicates(Client client, DetectDuplicatesAction detector) {
        this.client = client;
        this.detector = detector;
    }

    /** The booking of the item applied last; null when none was found. */
    ImportDuplicateOf found() {
        return found;
    }

    void reset() {
        found = null;
    }

    @Override
    public Status process(AccountTransaction transaction, Account target) {
        return search(transaction, target);
    }

    @Override
    public Status process(PortfolioTransaction transaction, Portfolio target) {
        return search(transaction, target);
    }

    /** In PP's order: bookings of savings plans, the cash account, the depot. */
    @Override
    public Status process(BuySellEntry entry, Account cash, Portfolio depot) {
        PortfolioTransaction purchase = entry.getPortfolioTransaction();
        for (var plan : client.getPlans()) {
            if (plan.getSecurity() == null || !plan.getSecurity().equals(purchase.getSecurity())) continue;
            Transaction booked = detector.findInvestmentPlanTransaction(purchase, plan.getTransactions());
            if (booked != null) return found(booked, null);
        }
        search(entry.getAccountTransaction(), cash);
        return found != null ? Status.OK_STATUS : search(purchase, depot);
    }

    @Override
    public Status process(AccountTransferEntry entry, Account source, Account target) {
        return search(entry.getSourceTransaction(), source);
    }

    @Override
    public Status process(PortfolioTransferEntry entry, Portfolio source, Portfolio target) {
        return search(entry.getTargetTransaction(), source);
    }

    private Status search(AccountTransaction transaction, Account target) {
        for (AccountTransaction booked : target.getTransactions()) {
            account.booking = booked;
            if (isDuplicate(detector.process(transaction, account))) return found(booked, target);
        }
        return Status.OK_STATUS;
    }

    private Status search(PortfolioTransaction transaction, Portfolio target) {
        for (PortfolioTransaction booked : target.getTransactions()) {
            portfolio.booking = booked;
            if (isDuplicate(detector.process(transaction, portfolio))) return found(booked, target);
        }
        return Status.OK_STATUS;
    }

    private static boolean isDuplicate(Status status) {
        return status.getCode() == Status.Code.WARNING;
    }

    /** A purchase or sale is looked up in its cash account, but its depot is where people look for it. */
    private Status found(Transaction booked, Object owner) {
        Object place = booked.getCrossEntry() instanceof BuySellEntry entry ? entry.getPortfolio()
            : owner != null ? owner : ownerOf(booked);
        found = new ImportDuplicateOf(
            place instanceof Portfolio p ? p.getUUID() : place instanceof Account a ? a.getUUID() : null,
            place instanceof Portfolio p ? p.getName() : place instanceof Account a ? a.getName() : null,
            booked.getDateTime().toLocalDate());
        return Status.OK_STATUS;
    }

    private Object ownerOf(Transaction booked) {
        return client.getPortfolios().stream().filter(p -> p.getTransactions().contains(booked)).findFirst().orElse(null);
    }

    private static final class OneBookingAccount extends Account {
        private AccountTransaction booking;

        @Override
        public List<AccountTransaction> getTransactions() {
            return booking == null ? List.of() : List.of(booking);
        }
    }

    private static final class OneBookingPortfolio extends Portfolio {
        private PortfolioTransaction booking;

        @Override
        public List<PortfolioTransaction> getTransactions() {
            return booking == null ? List.of() : List.of(booking);
        }
    }
}
