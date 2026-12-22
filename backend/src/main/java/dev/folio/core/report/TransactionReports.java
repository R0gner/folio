package dev.folio.core.report;

import static dev.folio.core.CoreStrings.blankToNull;
import static dev.folio.core.CoreStrings.containsIgnoreCase;
import static dev.folio.core.PpNumberUtil.round2;
import static dev.folio.core.PpNumberUtil.round4;

import dev.folio.core.ClientViews;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.ExternalIds;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.TransactionItem;
import dev.folio.core.model.CoreModels.TransactionsPage;
import dev.folio.core.ops.PlanOps;
import dev.folio.core.report.ReportSupport.TxOwner;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import java.util.Locale;
import java.util.Set;
import java.util.function.Predicate;
import name.abuchen.portfolio.model.AccountTransferEntry;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.CrossEntry;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;

/** The filtered, sorted and paged list of all account and depot transactions. */
public final class TransactionReports {

    private TransactionReports() {}

    /**
     * Returns all transactions matching the same scope and filters as {@link #transactions}.
     * Used by both the paginated report and {@link CsvExport}.
     */
    static List<TransactionPair<?>> matchingPairs(Client rawClient, String normalizedFilter,
                                                  LocalDate from, LocalDate to,
                                                  Set<String> types, String securityUuid, String plan, String search) {
        // Depot/account filters list the real bookings like PP desktop; only category filters need PP's
        // filtered client (weighted, synthetic copies).
        Predicate<TransactionPair<?>> listed = ClientViews.listingFilter(rawClient, normalizedFilter);
        if (blankToNull(plan) != null) {
            if (listed == null) throw new IllegalArgumentException("'plan' cannot be combined with a category filter.");
            listed = listed.and(bookedBy(rawClient, plan));
        }
        Client client = listed != null ? rawClient : ClientViews.applyFilter(rawClient, normalizedFilter);

        String searchLower = search != null && !search.isBlank() ? search.trim().toLowerCase(Locale.ROOT) : null;
        List<TransactionPair<?>> matched = new ArrayList<>();

        for (TransactionPair<?> pair : client.getAllTransactions()) {
            if (listed != null && !listed.test(pair)) continue;
            Transaction tx = pair.getTransaction();
            LocalDate date = tx.getDateTime().toLocalDate();
            if (from != null && date.isBefore(from)) continue;
            if (to != null && date.isAfter(to)) continue;

            TxOwner owner = TxOwner.of(pair);
            if (owner == null) {
                continue;
            }
            if (types != null && !types.isEmpty() && !types.contains(owner.type())) {
                continue;
            }

            Security sec = tx.getSecurity();
            if (securityUuid != null && !securityUuid.isBlank()) {
                if (sec == null || !securityUuid.equals(sec.getUUID())) {
                    continue;
                }
            }

            if (searchLower != null) {
                boolean matches = containsIgnoreCase(sec != null ? sec.getName() : null, searchLower)
                    || containsIgnoreCase(sec != null ? sec.getIsin() : null, searchLower)
                    || containsIgnoreCase(owner.portfolioName(), searchLower)
                    || containsIgnoreCase(owner.accountName(), searchLower)
                    || containsIgnoreCase(tx.getNote(), searchLower);
                if (!matches) continue;
            }

            matched.add(pair);
        }
        return matched;
    }

    public static TransactionsPage transactions(String fileId, Client rawClient, String filter,
                                                LocalDate from, LocalDate to, String requestedCurrency,
                                                Set<String> types, String securityUuid, String plan, String search,
                                                String sortBy, String sortDir,
                                                int limit, int offset) {
        String normalizedFilter = ClientViews.normalizeFilter(filter);
        String currency = ClientViews.resolveCurrency(rawClient, requestedCurrency);
        CurrencyConverter converter = ClientViews.createConverter(rawClient, currency);
        boolean isFilteredClient = ClientViews.listingFilter(rawClient, normalizedFilter) == null;
        List<TransactionPair<?>> pairs = matchingPairs(rawClient, normalizedFilter, from, to, types, securityUuid, plan, search);

        // Filtered clients copy cross entries; resolve them on the raw model so counterparty uuids are the
        // real, writable ones.
        Map<String, Transaction> raw = new HashMap<>();
        if (isFilteredClient) {
            for (TransactionPair<?> pair : rawClient.getAllTransactions()) {
                raw.put(pair.getTransaction().getUUID(), pair.getTransaction());
            }
        }

        List<TransactionItem> all = new ArrayList<>(pairs.size());
        for (TransactionPair<?> pair : pairs) {
            Transaction tx = pair.getTransaction();
            LocalDate date = tx.getDateTime().toLocalDate();
            TxOwner owner = TxOwner.of(pair);
            if (owner == null) continue;
            Security sec = tx.getSecurity();

            Transaction rawTx = raw.getOrDefault(tx.getUUID(), tx);
            CrossEntry cross = rawTx.getCrossEntry();
            Party counterparty = cross != null ? Party.of(cross.getCrossOwner(rawTx)) : null;

            String[] noteAndRef = ExternalIds.split(tx.getNote());
            double amount = PpNumberUtil.money(tx.getMonetaryAmount());
            double amountInReporting = PpNumberUtil.money(converter.convert(date, tx.getMonetaryAmount()));
            double shares = PpNumberUtil.shares(tx.getShares());
            // Unit price like PP's "Kurs": gross value per share, fees and taxes excluded (the booking mask's price).
            Double price = shares > 0.0 ? round4(PpNumberUtil.money(tx.getGrossValue()) / shares) : null;

            all.add(new TransactionItem(
                tx.getUUID(),
                date,
                ReportSupport.dateTime(tx),
                owner.source(),
                owner.type(),
                round2(amount),
                tx.getCurrencyCode(),
                round2(amountInReporting),
                shares,
                price,
                ReportSupport.fees(tx),
                ReportSupport.taxes(tx),
                sec != null ? sec.getUUID() : null,
                sec != null ? sec.getName() : null,
                sec != null ? blankToNull(sec.getIsin()) : null,
                owner.portfolioUuid(),
                owner.portfolioName(),
                owner.accountUuid(),
                owner.accountName(),
                noteAndRef[0],
                noteAndRef[1],
                cross instanceof AccountTransferEntry transfer
                    ? PpNumberUtil.transferFxRate(transfer)
                    : tx.getUnit(Transaction.Unit.Type.GROSS_VALUE).map(u -> u.getExchangeRate().doubleValue()).orElse(null),
                cross != null ? cross.getCrossTransaction(rawTx).getUUID() : null,
                counterparty != null ? counterparty.uuid() : null,
                counterparty != null ? counterparty.name() : null,
                ReportSupport.exDate(tx),
                blankToNull(tx.getSource())
            ));
        }

        all.sort(comparator(sortBy, sortDir));
        Page<TransactionItem> page = Page.of(all, limit, offset);

        return new TransactionsPage(fileId, normalizedFilter, currency,
            page.total(), page.limit(), page.offset(), page.items());
    }

    private static Predicate<TransactionPair<?>> bookedBy(Client client, String plan) {
        Set<Transaction> booked = Collections.newSetFromMap(new IdentityHashMap<>());
        try {
            booked.addAll(PlanOps.require(client, plan).getTransactions());
        } catch (CoreNotFoundException e) {
            throw new CoreValidationException(ErrorCode.PLAN_NOT_FOUND, Map.of("name", plan), e.getMessage());
        }
        return pair -> booked.contains(pair.getTransaction());
    }

    private static Comparator<TransactionItem> comparator(String sortBy, String sortDir) {
        String key = (sortBy == null || sortBy.isBlank()) ? "date" : sortBy.trim().toLowerCase(Locale.ROOT);
        String dir = (sortDir == null || sortDir.isBlank()) ? "desc" : sortDir.trim().toLowerCase(Locale.ROOT);
        boolean ascending = switch (dir) {
            case "asc" -> true;
            case "desc" -> false;
            default -> throw new IllegalArgumentException(
                "Invalid sortDir '" + sortDir + "'. Expected 'asc' or 'desc'.");
        };

        Comparator<String> ciNullsLast = Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER);
        Comparator<TransactionItem> primary = switch (key) {
            case "date" -> Comparator.comparing(TransactionItem::dateTime);
            case "type" -> Comparator.comparing(TransactionItem::type, ciNullsLast);
            case "security" -> Comparator.comparing(TransactionItem::securityName, ciNullsLast);
            case "account" -> Comparator.comparing(
                tx -> tx.portfolioName() != null ? tx.portfolioName() : tx.accountName(),
                ciNullsLast);
            case "shares" -> Comparator.comparingDouble(TransactionItem::shares);
            case "amount" -> Comparator.comparingDouble(TransactionItem::amountInReportingCurrency);
            case "fees" -> Comparator.comparingDouble(TransactionItem::fees);
            case "taxes" -> Comparator.comparingDouble(TransactionItem::taxes);
            default -> throw new IllegalArgumentException(
                "Invalid sortBy '" + sortBy
                    + "'. Expected one of: date, type, security, account, shares, amount, fees, taxes.");
        };

        Comparator<TransactionItem> ordered = ascending ? primary : primary.reversed();
        return ordered
            .thenComparing(TransactionItem::dateTime, Comparator.reverseOrder())
            .thenComparing(TransactionItem::uuid, Comparator.nullsLast(Comparator.naturalOrder()));
    }

    /** Owner on the other side of a coupled entry (the cash account of a buy, the target of a transfer). */
    private record Party(String uuid, String name) {
        static Party of(Object owner) {
            if (owner instanceof name.abuchen.portfolio.model.Account a) return new Party(a.getUUID(), a.getName());
            if (owner instanceof name.abuchen.portfolio.model.Portfolio p) return new Party(p.getUUID(), p.getName());
            return null;
        }
    }
}
