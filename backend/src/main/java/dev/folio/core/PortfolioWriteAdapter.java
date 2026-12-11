package dev.folio.core;

import dev.folio.core.model.CoreModels.SecurityInfo;
import dev.folio.core.model.WriteModels.*;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Collectors;
import name.abuchen.portfolio.datatransfer.ImportAction;
import name.abuchen.portfolio.datatransfer.actions.CheckCurrenciesAction;
import name.abuchen.portfolio.datatransfer.actions.CheckSecurityRelatedValuesAction;
import name.abuchen.portfolio.datatransfer.actions.CheckTransactionDateAction;
import name.abuchen.portfolio.datatransfer.actions.CheckValidTypesAction;
import name.abuchen.portfolio.datatransfer.actions.DetectDuplicatesAction;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.AccountTransaction;
import name.abuchen.portfolio.model.AccountTransferEntry;
import name.abuchen.portfolio.model.BuySellEntry;
import name.abuchen.portfolio.model.Classification;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.PortfolioTransaction;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.SecurityPrice;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
import name.abuchen.portfolio.online.QuoteFeed;
import name.abuchen.portfolio.online.QuoteFeedData;
import name.abuchen.portfolio.online.SecuritySearchProvider;
import name.abuchen.portfolio.snapshot.AccountSnapshot;
import name.abuchen.portfolio.snapshot.ClientSnapshot;
import name.abuchen.portfolio.snapshot.SecurityPosition;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * Core adapter for v0.2.0 mutations, PP validation/duplicate detection, security search,
 * instrument management, and broker reconciliation. Zero HTTP/Javalin imports.
 */
public class PortfolioWriteAdapter {

    private static final Logger log = LoggerFactory.getLogger(PortfolioWriteAdapter.class);
    private static final Pattern EXTERNAL_REF_PATTERN = Pattern.compile("\\[ref:([^\\]]+)\\]");

    public static class CoreValidationException extends RuntimeException {
        public CoreValidationException(String message) { super(message); }
    }

    public static class CoreDuplicateException extends RuntimeException {
        public CoreDuplicateException(String message) { super(message); }
    }

    public static class CoreNotFoundException extends RuntimeException {
        public CoreNotFoundException(String message) { super(message); }
    }

    private final PortfolioClientAdapter readAdapter;

    public PortfolioWriteAdapter(PortfolioClientAdapter readAdapter) {
        this.readAdapter = readAdapter;
    }

    /**
     * Validates all transactions and detects duplicates BEFORE mutating {@code client}.
     * When {@code dryRun} is true, returns the exact preview without mutating {@code client}.
     * Caller MUST hold {@code managed.lock().writeLock()} when {@code dryRun} is false.
     */
    public BatchTransactionCoreResult applyTransactionBatch(Client client, BatchTransactionRequest request,
                                                            boolean dryRun) {
        if (request == null || request.transactions() == null || request.transactions().isEmpty()) {
            throw new CoreValidationException("Request must include a non-empty 'transactions' list.");
        }

        boolean skipDuplicates = request.skipDuplicates() == null || request.skipDuplicates();
        String source = (request.source() == null || request.source().isBlank()) ? "folio-api" : request.source().trim();

        Map<String, Security> securitiesByUuid = new HashMap<>();
        for (Security s : client.getSecurities()) securitiesByUuid.put(s.getUUID(), s);
        Map<String, Portfolio> portfoliosByUuid = new HashMap<>();
        for (Portfolio p : client.getPortfolios()) portfoliosByUuid.put(p.getUUID(), p);
        Map<String, Account> accountsByUuid = new HashMap<>();
        for (Account a : client.getAccounts()) accountsByUuid.put(a.getUUID(), a);

        Set<String> existingExternalIds = extractExistingExternalIds(client);
        Set<String> batchExternalIds = new HashSet<>();

        DetectDuplicatesAction duplicateDetector = new DetectDuplicatesAction(client);
        CheckTransactionDateAction checkDate = new CheckTransactionDateAction();
        CheckValidTypesAction checkTypes = new CheckValidTypesAction();
        CheckCurrenciesAction checkCurrencies = new CheckCurrenciesAction();
        CheckSecurityRelatedValuesAction checkSecurityValues = new CheckSecurityRelatedValuesAction();

        List<PreparedWrite> prepared = new ArrayList<>();
        List<SkippedDuplicateItem> skipped = new ArrayList<>();
        List<String> warnings = new ArrayList<>();
        List<String> validationErrors = new ArrayList<>();

        for (int i = 0; i < request.transactions().size(); i++) {
            CreateTransactionItem item = request.transactions().get(i);
            if (item == null) {
                validationErrors.add("transactions[" + i + "]: item must not be null");
                continue;
            }
            if (item.type() == null || item.type().isBlank()) {
                validationErrors.add("transactions[" + i + "]: 'type' is required");
                continue;
            }
            if (item.date() == null) {
                validationErrors.add("transactions[" + i + "]: 'date' is required");
                continue;
            }
            if (item.amount() == null || item.amount() < 0) {
                validationErrors.add("transactions[" + i + "]: 'amount' must be >= 0");
                continue;
            }

            String typeStr = item.type().trim().toUpperCase(Locale.ROOT);
            String extId = emptyToNull(item.externalId());
            if (extId != null && (extId.contains("[") || extId.contains("]"))) {
                validationErrors.add("transactions[" + i + "]: 'externalId' must not contain '[' or ']'");
                continue;
            }
            // Fix #16: Prevent note injection of fake [ref:...] externalId tags
            if (item.note() != null && item.note().toLowerCase(Locale.ROOT).contains("[ref:")) {
                validationErrors.add("transactions[" + i + "]: 'note' must not contain '[ref:' (use 'externalId' field instead)");
                continue;
            }

            // 1. Portable [ref:<externalId>] idempotency check
            if (extId != null && (existingExternalIds.contains(extId) || batchExternalIds.contains(extId))) {
                String reason = "Duplicate externalId [ref:" + extId + "]";
                if (!skipDuplicates) {
                    throw new CoreDuplicateException("transactions[" + i + "]: " + reason);
                }
                skipped.add(new SkippedDuplicateItem(i, typeStr, item.date(), extId, reason));
                continue;
            }

            String note = formatNoteWithExternalId(item.note(), extId);
            LocalDateTime dateTime = item.date().atStartOfDay();
            // Fix #14: Default currency to the booking account's currency before falling back to client baseCurrency
            String currency = resolveDefaultCurrency(client, typeStr, item, portfoliosByUuid, accountsByUuid);

            try {
                PreparedWrite pw = prepareSingle(
                    i, typeStr, item, dateTime, currency, note, source,
                    securitiesByUuid, portfoliosByUuid, accountsByUuid,
                    duplicateDetector, checkDate, checkTypes, checkCurrencies, checkSecurityValues
                );
                if (pw.duplicateReason != null) {
                    // Fix #11: When a NEW unique externalId is supplied, do NOT skip/409 on PP heuristic match — emit warning instead
                    if (extId != null) {
                        warnings.add("transactions[" + i + "] (" + extId + "): " + pw.duplicateReason);
                    } else {
                        if (!skipDuplicates) {
                            throw new CoreDuplicateException("transactions[" + i + "]: " + pw.duplicateReason);
                        }
                        skipped.add(new SkippedDuplicateItem(i, typeStr, item.date(), null, pw.duplicateReason));
                        continue;
                    }
                }
                if (extId != null) {
                    batchExternalIds.add(extId);
                }
                prepared.add(pw);
            } catch (CoreValidationException e) {
                validationErrors.add("transactions[" + i + "]: " + e.getMessage());
            }
        }

        if (!validationErrors.isEmpty()) {
            throw new CoreValidationException("Batch validation failed (" + validationErrors.size() + " error(s)): "
                + String.join("; ", validationErrors));
        }

        List<CreatedTransactionSummary> created = new ArrayList<>(prepared.size());
        for (PreparedWrite pw : prepared) {
            if (!dryRun) {
                pw.commit.run();
            }
            created.add(new CreatedTransactionSummary(
                pw.index,
                pw.uuid,
                pw.type,
                pw.date,
                round2(pw.amount),
                pw.currency,
                pw.externalId
            ));
        }

        return new BatchTransactionCoreResult(dryRun, created, skipped, warnings);
    }

    private record PreparedWrite(
        int index,
        String uuid,
        String type,
        LocalDate date,
        double amount,
        String currency,
        String externalId,
        String duplicateReason,
        Runnable commit
    ) {}

    private PreparedWrite prepareSingle(
            int index, String typeStr, CreateTransactionItem item,
            LocalDateTime dateTime, String currency, String note, String source,
            Map<String, Security> securities, Map<String, Portfolio> portfolios, Map<String, Account> accounts,
            DetectDuplicatesAction dupDetector,
            CheckTransactionDateAction checkDate,
            CheckValidTypesAction checkTypes,
            CheckCurrenciesAction checkCurrencies,
            CheckSecurityRelatedValuesAction checkSecurityValues) {

        long scaledAmount = Values.Amount.factorize(item.amount());
        String extId = emptyToNull(item.externalId());

        if ("BUY".equals(typeStr) || "SELL".equals(typeStr)) {
            if (item.amount() <= 0) throw new CoreValidationException(typeStr + " requires amount > 0");
            if (item.shares() == null || item.shares() <= 0) throw new CoreValidationException(typeStr + " requires shares > 0");
            Security sec = requireEntity(securities, item.securityUuid(), "securityUuid");
            Portfolio portfolio = requireEntity(portfolios, item.portfolioUuid(), "portfolioUuid");
            Account account = item.accountUuid() != null && !item.accountUuid().isBlank()
                ? requireEntity(accounts, item.accountUuid(), "accountUuid")
                : portfolio.getReferenceAccount();
            if (account == null) {
                throw new CoreValidationException(typeStr + " requires accountUuid (portfolio has no reference account)");
            }

            BuySellEntry entry = new BuySellEntry(portfolio, account);
            entry.setDate(dateTime);
            entry.setType(PortfolioTransaction.Type.valueOf(typeStr));
            entry.setSecurity(sec);
            entry.setShares(Values.Share.factorize(item.shares()));
            entry.setMonetaryAmount(Money.of(currency, scaledAmount));
            entry.setNote(note);
            entry.setSource(source);

            attachUnits(entry.getPortfolioTransaction(), currency, item.fees(), item.taxes(), item.fxRate(), sec);

            checkStatus(checkDate.process(entry, account, portfolio));
            checkStatus(checkTypes.process(entry, account, portfolio));
            checkStatus(checkCurrencies.process(entry, account, portfolio));
            checkStatus(checkSecurityValues.process(entry, account, portfolio));

            ImportAction.Status dupStatus = dupDetector.process(entry, account, portfolio);
            String dupReason = dupStatus.getCode() == ImportAction.Status.Code.WARNING
                ? "Potential duplicate detected by PP core: " + dupStatus.getMessage()
                : null;

            return new PreparedWrite(
                index, entry.getPortfolioTransaction().getUUID(), typeStr, item.date(),
                item.amount(), currency, extId, dupReason, entry::insert
            );
        }

        if ("DELIVERY_INBOUND".equals(typeStr) || "DELIVERY_OUTBOUND".equals(typeStr)) {
            if (item.shares() == null || item.shares() <= 0) throw new CoreValidationException(typeStr + " requires shares > 0");
            Security sec = requireEntity(securities, item.securityUuid(), "securityUuid");
            Portfolio portfolio = requireEntity(portfolios, item.portfolioUuid(), "portfolioUuid");

            PortfolioTransaction tx = new PortfolioTransaction();
            tx.setDateTime(dateTime);
            tx.setType(PortfolioTransaction.Type.valueOf(typeStr));
            tx.setSecurity(sec);
            tx.setShares(Values.Share.factorize(item.shares()));
            tx.setMonetaryAmount(Money.of(currency, scaledAmount));
            tx.setNote(note);
            tx.setSource(source);

            attachUnits(tx, currency, item.fees(), item.taxes(), item.fxRate(), sec);

            checkStatus(checkDate.process(tx, portfolio));
            checkStatus(checkTypes.process(tx, portfolio));
            checkStatus(checkCurrencies.process(tx, portfolio));
            checkStatus(checkSecurityValues.process(tx, portfolio));

            ImportAction.Status dupStatus = dupDetector.process(tx, portfolio);
            String dupReason = dupStatus.getCode() == ImportAction.Status.Code.WARNING
                ? "Potential duplicate detected by PP core: " + dupStatus.getMessage()
                : null;

            return new PreparedWrite(
                index, tx.getUUID(), typeStr, item.date(),
                item.amount(), currency, extId, dupReason, () -> portfolio.addTransaction(tx)
            );
        }

        if ("TRANSFER".equals(typeStr)) {
            if (item.amount() <= 0) throw new CoreValidationException("TRANSFER requires amount > 0");
            // Fix #12: Reject unsupported fees/taxes/fxRate on TRANSFER instead of silently ignoring
            if ((item.fees() != null && item.fees() > 0) || (item.taxes() != null && item.taxes() > 0)
                    || (item.fxRate() != null && item.fxRate() > 0)) {
                throw new CoreValidationException("TRANSFER does not support fees, taxes, or fxRate");
            }
            Account fromAcc = requireEntity(accounts, item.fromAccountUuid(), "fromAccountUuid");
            Account toAcc = requireEntity(accounts, item.toAccountUuid(), "toAccountUuid");
            if (fromAcc.getUUID().equals(toAcc.getUUID())) {
                throw new CoreValidationException("TRANSFER requires distinct fromAccountUuid and toAccountUuid");
            }

            AccountTransferEntry entry = new AccountTransferEntry(fromAcc, toAcc);
            entry.setDate(dateTime);
            entry.setCurrencyCode(currency);
            entry.setAmount(scaledAmount);
            entry.setNote(note);
            entry.setSource(source);

            checkStatus(checkDate.process(entry, fromAcc, toAcc));
            checkStatus(checkCurrencies.process(entry, fromAcc, toAcc));

            ImportAction.Status dupStatus = dupDetector.process(entry, fromAcc, toAcc);
            String dupReason = dupStatus.getCode() == ImportAction.Status.Code.WARNING
                ? "Potential duplicate detected by PP core: " + dupStatus.getMessage()
                : null;

            return new PreparedWrite(
                index, entry.getSourceTransaction().getUUID(), typeStr, item.date(),
                item.amount(), currency, extId, dupReason, entry::insert
            );
        }

        // Account transactions: DEPOSIT, REMOVAL, DIVIDENDS, INTEREST, INTEREST_CHARGE, TAXES, TAX_REFUND, FEES, FEE_REFUND
        AccountTransaction.Type accType;
        try {
            accType = AccountTransaction.Type.valueOf(typeStr);
        } catch (IllegalArgumentException e) {
            throw new CoreValidationException("Unsupported transaction type: " + typeStr);
        }
        if (accType == AccountTransaction.Type.BUY || accType == AccountTransaction.Type.SELL
                || accType == AccountTransaction.Type.TRANSFER_IN || accType == AccountTransaction.Type.TRANSFER_OUT) {
            throw new CoreValidationException("Use BUY/SELL or TRANSFER instead of " + typeStr);
        }
        if (item.amount() <= 0) {
            throw new CoreValidationException(typeStr + " requires amount > 0");
        }
        Account account = requireEntity(accounts, item.accountUuid(), "accountUuid");
        Security sec = (item.securityUuid() != null && !item.securityUuid().isBlank())
            ? requireEntity(securities, item.securityUuid(), "securityUuid")
            : null;
        if (accType == AccountTransaction.Type.DIVIDENDS && sec == null) {
            throw new CoreValidationException("DIVIDENDS requires securityUuid");
        }
        // Fix #12: Allow FEE/TAX units only on DIVIDENDS and INTEREST (prevents PP double-counting on FEES/TAXES/DEPOSIT/etc.)
        boolean allowUnits = accType == AccountTransaction.Type.DIVIDENDS || accType == AccountTransaction.Type.INTEREST;
        if (!allowUnits && ((item.fees() != null && item.fees() > 0) || (item.taxes() != null && item.taxes() > 0))) {
            throw new CoreValidationException(typeStr + " does not support fees or taxes units");
        }

        AccountTransaction tx = new AccountTransaction();
        tx.setDateTime(dateTime);
        tx.setType(accType);
        tx.setMonetaryAmount(Money.of(currency, scaledAmount));
        tx.setSecurity(sec);
        if (item.shares() != null && item.shares() > 0) {
            tx.setShares(Values.Share.factorize(item.shares()));
        }
        tx.setNote(note);
        tx.setSource(source);

        if (allowUnits) {
            attachUnits(tx, currency, item.fees(), item.taxes(), item.fxRate(), sec);
        }

        checkStatus(checkDate.process(tx, account));
        checkStatus(checkTypes.process(tx, account));
        checkStatus(checkCurrencies.process(tx, account));
        checkStatus(checkSecurityValues.process(tx, account));

        ImportAction.Status dupStatus = dupDetector.process(tx, account);
        String dupReason = dupStatus.getCode() == ImportAction.Status.Code.WARNING
            ? "Potential duplicate detected by PP core: " + dupStatus.getMessage()
            : null;

        return new PreparedWrite(
            index, tx.getUUID(), typeStr, item.date(),
            item.amount(), currency, extId, dupReason, () -> account.addTransaction(tx)
        );
    }

    private static void attachUnits(Transaction tx, String currency, Double fees, Double taxes,
                                    Double fxRate, Security sec) {
        if (fees != null && fees > 0) {
            tx.addUnit(new Transaction.Unit(
                Transaction.Unit.Type.FEE,
                Money.of(currency, Values.Amount.factorize(fees))
            ));
        }
        if (taxes != null && taxes > 0) {
            tx.addUnit(new Transaction.Unit(
                Transaction.Unit.Type.TAX,
                Money.of(currency, Values.Amount.factorize(taxes))
            ));
        }
        if (fxRate != null && fxRate > 0 && sec != null && sec.getCurrencyCode() != null
                && !sec.getCurrencyCode().equalsIgnoreCase(currency)) {
            BigDecimal rate = BigDecimal.valueOf(fxRate);
            Money gross = tx.getGrossValue();
            long forexAmt = BigDecimal.valueOf(gross.getAmount())
                .divide(rate, 0, RoundingMode.HALF_UP)
                .longValue();
            tx.addUnit(new Transaction.Unit(
                Transaction.Unit.Type.GROSS_VALUE,
                gross,
                Money.of(sec.getCurrencyCode(), forexAmt),
                rate
            ));
        }
    }

    private static void checkStatus(ImportAction.Status status) {
        if (status != null && status.getCode() == ImportAction.Status.Code.ERROR) {
            throw new CoreValidationException(status.getMessage());
        }
    }

    public boolean deleteTransaction(Client client, String uuid) {
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            if (uuid.equals(pair.getTransaction().getUUID())) {
                boolean hadCross = pair.getTransaction().getCrossEntry() != null;
                pair.deleteTransaction(client);
                return hadCross;
            }
        }
        throw new CoreNotFoundException("No transaction with uuid '" + uuid + "' found.");
    }

    public SecuritySearchResponse searchSecurities(String query) {
        if (query == null || query.isBlank()) {
            throw new CoreValidationException("Query parameter 'q' must not be empty.");
        }
        String trimmed = query.trim();
        List<SecuritySearchCandidate> results = new ArrayList<>();
        Set<String> seen = new HashSet<>();

        for (SecuritySearchProvider provider : Factory.getSearchProvider()) {
            try {
                List<SecuritySearchProvider.ResultItem> items = provider.search(trimmed);
                if (items == null) continue;
                for (SecuritySearchProvider.ResultItem item : items) {
                    String dedupeKey = (emptyToNull(item.getIsin()) != null ? item.getIsin() : "")
                        + "|" + (emptyToNull(item.getSymbol()) != null ? item.getSymbol() : "")
                        + "|" + (emptyToNull(item.getName()) != null ? item.getName() : "");
                    if (!seen.add(dedupeKey.toLowerCase(Locale.ROOT))) {
                        continue;
                    }
                    results.add(new SecuritySearchCandidate(
                        item.getName(),
                        emptyToNull(item.getIsin()),
                        emptyToNull(item.getWkn()),
                        emptyToNull(item.getSymbol()),
                        emptyToNull(item.getCurrencyCode()),
                        emptyToNull(item.getFeedId()),
                        null,
                        emptyToNull(item.getExchange()),
                        emptyToNull(item.getSource()) != null ? item.getSource() : provider.getName()
                    ));
                }
            } catch (Exception e) {
                log.warn("SecuritySearchProvider '{}' failed for query '{}': {}", provider.getName(), trimmed, e.getMessage());
            }
        }
        return new SecuritySearchResponse(trimmed, results);
    }

    public record InstrumentCoreMutation(SecurityInfo security, boolean quotesFetched) {}

    public InstrumentCoreMutation createInstrument(Client client, CreateInstrumentRequest req) {
        if (req == null || req.name() == null || req.name().isBlank()) {
            throw new CoreValidationException("Instrument 'name' is required.");
        }
        String isin = emptyToNull(req.isin());
        if (isin != null) {
            for (Security existing : client.getSecurities()) {
                if (isin.equalsIgnoreCase(existing.getIsin())) {
                    throw new CoreDuplicateException(
                        "An instrument with ISIN '" + isin + "' already exists (uuid=" + existing.getUUID() + ").");
                }
            }
        }

        String currency = (req.currency() == null || req.currency().isBlank())
            ? client.getBaseCurrency()
            : req.currency().trim().toUpperCase(Locale.ROOT);
        Security sec = new Security(req.name().trim(), currency);
        sec.setIsin(isin);
        sec.setWkn(emptyToNull(req.wkn()));
        sec.setTickerSymbol(emptyToNull(req.ticker()));
        sec.setFeed(req.feed() != null && !req.feed().isBlank() ? req.feed().trim() : QuoteFeed.MANUAL);
        sec.setFeedURL(emptyToNull(req.feedUrl()));
        sec.setNote(emptyToNull(req.note()));
        client.addSecurity(sec);

        boolean fetched = Boolean.TRUE.equals(req.fetchQuotes()) && fetchQuotesForSingle(sec);
        return new InstrumentCoreMutation(toSecurityInfo(sec), fetched);
    }

    /** Sets PP's retired flag of a cash account or depot; returns the mutated item. */
    public AccountMutationResponse setAccountRetired(String fileId, Client client, String uuid, boolean retired) {
        for (Account account : client.getAccounts()) {
            if (uuid.equals(account.getUUID())) {
                account.setRetired(retired);
                return new AccountMutationResponse(fileId, 0L, null, uuid, "ACCOUNT", account.getName(), retired);
            }
        }
        for (Portfolio portfolio : client.getPortfolios()) {
            if (uuid.equals(portfolio.getUUID())) {
                portfolio.setRetired(retired);
                return new AccountMutationResponse(fileId, 0L, null, uuid, "PORTFOLIO", portfolio.getName(), retired);
            }
        }
        throw new CoreNotFoundException("No account or depot with uuid '" + uuid + "' found.");
    }

    public InstrumentCoreMutation patchInstrument(Client client, String uuid, PatchInstrumentRequest req) {
        if (req == null) {
            throw new CoreValidationException("Patch payload must not be null.");
        }
        Security sec = client.getSecurities().stream()
            .filter(s -> uuid.equals(s.getUUID()))
            .findFirst()
            .orElseThrow(() -> new CoreNotFoundException("No instrument with uuid '" + uuid + "' found."));

        if (req.isin() != null && !req.isin().isBlank()) {
            String newIsin = req.isin().trim();
            for (Security other : client.getSecurities()) {
                if (!other.getUUID().equals(uuid) && newIsin.equalsIgnoreCase(other.getIsin())) {
                    throw new CoreDuplicateException("Another instrument already uses ISIN '" + newIsin + "'.");
                }
            }
            sec.setIsin(newIsin);
        }
        if (req.name() != null && !req.name().isBlank()) sec.setName(req.name().trim());
        if (req.wkn() != null) sec.setWkn(emptyToNull(req.wkn()));
        if (req.ticker() != null) sec.setTickerSymbol(emptyToNull(req.ticker()));
        if (req.currency() != null && !req.currency().isBlank()) {
            String newCurrency = req.currency().trim().toUpperCase(Locale.ROOT);
            // Fix #13: Reject changing currency of a security that already has transactions (preserves PP currency/GROSS_VALUE invariants)
            if (!newCurrency.equalsIgnoreCase(sec.getCurrencyCode()) && sec.hasTransactions(client)) {
                throw new CoreValidationException(
                    "Cannot change currency of instrument '" + sec.getName()
                        + "' because it already has recorded transactions.");
            }
            sec.setCurrencyCode(newCurrency);
        }
        if (req.feed() != null && !req.feed().isBlank()) sec.setFeed(req.feed().trim());
        if (req.feedUrl() != null) sec.setFeedURL(emptyToNull(req.feedUrl()));
        if (req.note() != null) sec.setNote(emptyToNull(req.note()));
        if (req.retired() != null) sec.setRetired(req.retired());

        boolean fetched = Boolean.TRUE.equals(req.fetchQuotes()) && fetchQuotesForSingle(sec);
        return new InstrumentCoreMutation(toSecurityInfo(sec), fetched);
    }

    /**
     * Validates and optionally applies taxonomy classification assignments for a security.
     * Replaces all existing assignments of {@code security} in each targeted taxonomy.
     * Supports single 100% assignment (default weight = 10000) or multi-category weights summing <= 10000.
     */
    public List<AssignedTaxonomyResult> assignTaxonomies(Client client, String securityUuid,
                                                         AssignTaxonomiesRequest req, boolean dryRun) {
        if (req == null || req.assignments() == null || req.assignments().isEmpty()) {
            throw new CoreValidationException("Request must include a non-empty 'assignments' list.");
        }
        Security sec = client.getSecurities().stream()
            .filter(s -> securityUuid.equals(s.getUUID()))
            .findFirst()
            .orElseThrow(() -> new CoreNotFoundException("No instrument with uuid '" + securityUuid + "' found."));

        record ResolvedAssignment(Taxonomy taxonomy, Classification category, String path, int weight) {}
        List<ResolvedAssignment> resolved = new ArrayList<>();
        Map<String, Integer> weightSumByTaxId = new HashMap<>();
        Set<String> seenTaxCat = new HashSet<>();

        for (int i = 0; i < req.assignments().size(); i++) {
            TaxonomyAssignmentInput in = req.assignments().get(i);
            if (in == null || in.taxonomyId() == null || in.taxonomyId().isBlank()) {
                throw new CoreValidationException("assignments[" + i + "]: 'taxonomyId' is required.");
            }
            if (in.categoryId() == null || in.categoryId().isBlank()) {
                throw new CoreValidationException("assignments[" + i + "]: 'categoryId' is required.");
            }
            Taxonomy tax = client.getTaxonomy(in.taxonomyId().trim());
            if (tax == null) {
                throw new CoreNotFoundException("No taxonomy with id '" + in.taxonomyId().trim() + "' found.");
            }
            String catId = in.categoryId().trim();
            String[] pathOut = new String[1];
            Classification cat = findClassification(tax.getRoot(), catId, "", pathOut);
            if (cat == null) {
                throw new CoreNotFoundException(
                    "No category with id '" + catId + "' in taxonomy '" + tax.getName() + "'.");
            }
            int weight = in.weight() != null ? in.weight() : Classification.ONE_HUNDRED_PERCENT;
            if (weight <= 0 || weight > Classification.ONE_HUNDRED_PERCENT) {
                throw new CoreValidationException(
                    "assignments[" + i + "]: 'weight' must be between 1 and " + Classification.ONE_HUNDRED_PERCENT + ".");
            }
            String pairKey = tax.getId() + "::" + cat.getId();
            if (!seenTaxCat.add(pairKey)) {
                throw new CoreValidationException(
                    "Duplicate assignment for taxonomy '" + tax.getId() + "' and category '" + cat.getId() + "'.");
            }
            int newSum = weightSumByTaxId.merge(tax.getId(), weight, Integer::sum);
            if (newSum > Classification.ONE_HUNDRED_PERCENT) {
                throw new CoreValidationException(
                    "Total weight for taxonomy '" + tax.getName() + "' exceeds " + Classification.ONE_HUNDRED_PERCENT
                        + " (got " + newSum + ").");
            }
            resolved.add(new ResolvedAssignment(tax, cat, pathOut[0], weight));
        }

        if (!dryRun) {
            // Remove existing assignments for this security in each targeted taxonomy, then add new ones
            Set<String> clearedTaxIds = new HashSet<>();
            for (ResolvedAssignment r : resolved) {
                if (clearedTaxIds.add(r.taxonomy().getId())) {
                    removeVehicleAssignments(r.taxonomy().getRoot(), sec);
                }
            }
            for (ResolvedAssignment r : resolved) {
                r.category().addAssignment(new Classification.Assignment(sec, r.weight()));
            }
        }

        return resolved.stream()
            .map(r -> new AssignedTaxonomyResult(
                r.taxonomy().getId(),
                r.taxonomy().getName(),
                r.category().getId(),
                r.path(),
                r.weight()))
            .toList();
    }

    private static Classification findClassification(Classification node, String targetId, String prefix, String[] pathOut) {
        for (Classification child : node.getChildren()) {
            String path = prefix.isEmpty() ? child.getName() : prefix + " / " + child.getName();
            if (targetId.equals(child.getId())) {
                pathOut[0] = path;
                return child;
            }
            Classification nested = findClassification(child, targetId, path, pathOut);
            if (nested != null) return nested;
        }
        return null;
    }

    private static void removeVehicleAssignments(Classification node, Security sec) {
        node.getAssignments().removeIf(a -> sec.equals(a.getInvestmentVehicle()));
        for (Classification child : node.getChildren()) {
            removeVehicleAssignments(child, sec);
        }
    }

    private static boolean fetchQuotesForSingle(Security sec) {
        String feedId = sec.getFeed();
        if (feedId == null || feedId.isBlank() || QuoteFeed.MANUAL.equals(feedId)) {
            return false;
        }
        QuoteFeed feed = Factory.getQuoteFeedProvider(feedId);
        if (feed == null) return false;
        try {
            QuoteFeedData data = feed.getHistoricalQuotes(sec, true);
            if (!data.getLatestPrices().isEmpty()) {
                return sec.addAllPrices(
                    data.getLatestPrices().stream()
                        .map(p -> new SecurityPrice(p.getDate(), p.getValue()))
                        .collect(Collectors.toList()));
            }
        } catch (Exception e) {
            log.warn("Quote fetch failed for '{}': {}", sec.getName(), e.getMessage());
        }
        return false;
    }

    public ReconcileResponse reconcile(String fileId, Client rawClient, ReconcileRequest req) {
        if (req == null) {
            throw new CoreValidationException("Reconcile request body is required.");
        }
        LocalDate asOf = req.asOf() != null ? req.asOf() : LocalDate.now();
        double shareTol = req.shareTolerance() != null && req.shareTolerance() >= 0 ? req.shareTolerance() : 0.0001;
        double cashTol = req.cashTolerance() != null && req.cashTolerance() >= 0 ? req.cashTolerance() : 0.01;

        Client holdingsClient = (req.portfolioUuid() != null && !req.portfolioUuid().isBlank())
            ? readAdapter.applyFilter(rawClient, req.portfolioUuid())
            : rawClient;
        CurrencyConverter converter = readAdapter.createConverter(rawClient, rawClient.getBaseCurrency());
        ClientSnapshot holdingsSnap = ClientSnapshot.create(holdingsClient, converter, asOf);

        // Fix #18: Aggregate Folio open holdings (summing shares if two securities share an ISIN)
        // and index under BOTH ISIN and TICKER keys so ticker-only broker rows match ISIN securities.
        class FolioAgg {
            String uuid;
            String isin;
            String ticker;
            String name;
            double shares;
            FolioAgg(String uuid, String isin, String ticker, String name, double shares) {
                this.uuid = uuid; this.isin = isin; this.ticker = ticker; this.name = name; this.shares = shares;
            }
        }
        List<FolioAgg> folioHoldings = new ArrayList<>();
        Map<String, FolioAgg> folioByIsin = new LinkedHashMap<>();
        Map<String, FolioAgg> folioByTicker = new LinkedHashMap<>();

        for (SecurityPosition pos : holdingsSnap.getJointPortfolio().getPositions()) {
            double shares = PpNumberUtil.shares(pos.getShares());
            if (shares <= 0.0) continue;
            Security s = pos.getSecurity();
            String isin = emptyToNull(s.getIsin());
            String ticker = emptyToNull(s.getTickerSymbol());
            String isinKey = isin != null ? isin.toUpperCase(Locale.ROOT) : null;
            String tickerKey = ticker != null ? ticker.toUpperCase(Locale.ROOT) : null;

            FolioAgg existing = isinKey != null ? folioByIsin.get(isinKey)
                : (tickerKey != null ? folioByTicker.get(tickerKey) : null);
            if (existing != null) {
                existing.shares = round6(existing.shares + shares);
            } else {
                FolioAgg agg = new FolioAgg(s.getUUID(), isin, ticker, s.getName(), shares);
                folioHoldings.add(agg);
                if (isinKey != null) folioByIsin.put(isinKey, agg);
                if (tickerKey != null) folioByTicker.put(tickerKey, agg);
            }
        }

        List<HoldingReconcileItem> holdingMatches = new ArrayList<>();
        List<HoldingReconcileItem> holdingDiscrepancies = new ArrayList<>();
        List<HoldingReconcileItem> missingInFolio = new ArrayList<>();
        List<HoldingReconcileItem> missingAtBroker = new ArrayList<>();

        Set<FolioAgg> matchedFolio = new HashSet<>();
        if (req.holdings() != null) {
            // Sum duplicate broker rows sharing the same ISIN or ticker
            record BrokerAggKey(String isinKey, String tickerKey) {}
            class BrokerAgg {
                String isin;
                String ticker;
                double shares;
                BrokerAgg(String isin, String ticker, double shares) {
                    this.isin = isin; this.ticker = ticker; this.shares = shares;
                }
            }
            Map<String, BrokerAgg> brokerAggs = new LinkedHashMap<>();
            for (BrokerHoldingInput bh : req.holdings()) {
                if (bh == null || bh.shares() == null) continue;
                String isin = emptyToNull(bh.isin());
                String ticker = emptyToNull(bh.ticker());
                if (isin == null && ticker == null) {
                    throw new CoreValidationException("Each broker holding must specify 'isin' or 'ticker'.");
                }
                String key = isin != null ? "ISIN:" + isin.toUpperCase(Locale.ROOT)
                    : "TICKER:" + ticker.toUpperCase(Locale.ROOT);
                BrokerAgg existing = brokerAggs.get(key);
                if (existing != null) {
                    existing.shares = round6(existing.shares + bh.shares());
                } else {
                    brokerAggs.put(key, new BrokerAgg(isin, ticker, bh.shares()));
                }
            }

            for (BrokerAgg bh : brokerAggs.values()) {
                FolioAgg match = null;
                if (bh.isin != null) match = folioByIsin.get(bh.isin.toUpperCase(Locale.ROOT));
                if (match == null && bh.ticker != null) match = folioByTicker.get(bh.ticker.toUpperCase(Locale.ROOT));

                if (match == null) {
                    if (bh.shares > shareTol) {
                        missingInFolio.add(new HoldingReconcileItem(
                            bh.isin, bh.ticker, null, bh.isin != null ? bh.isin : bh.ticker,
                            bh.shares, 0.0, round6(bh.shares)));
                    }
                    continue;
                }
                matchedFolio.add(match);
                double diff = round6(bh.shares - match.shares);
                HoldingReconcileItem item = new HoldingReconcileItem(
                    match.isin != null ? match.isin : bh.isin,
                    match.ticker != null ? match.ticker : bh.ticker,
                    match.uuid,
                    match.name,
                    bh.shares,
                    match.shares,
                    diff
                );
                if (Math.abs(diff) <= shareTol) {
                    holdingMatches.add(item);
                } else {
                    holdingDiscrepancies.add(item);
                }
            }
            for (FolioAgg fh : folioHoldings) {
                if (!matchedFolio.contains(fh)) {
                    missingAtBroker.add(new HoldingReconcileItem(
                        fh.isin, fh.ticker, fh.uuid, fh.name, 0.0, fh.shares, round6(-fh.shares)));
                }
            }
        }

        List<CashReconcileItem> cashMatches = new ArrayList<>();
        List<CashReconcileItem> cashDiscrepancies = new ArrayList<>();
        if (req.cashBalances() != null && !req.cashBalances().isEmpty()) {
            ClientSnapshot fullSnap = ClientSnapshot.create(rawClient, converter, asOf);
            Map<String, AccountSnapshot> accSnaps = new HashMap<>();
            for (AccountSnapshot as : fullSnap.getAccounts()) {
                accSnaps.put(as.getAccount().getUUID(), as);
            }
            for (BrokerCashInput bc : req.cashBalances()) {
                if (bc == null || bc.accountUuid() == null || bc.balance() == null) {
                    throw new CoreValidationException("Each cashBalance requires 'accountUuid' and 'balance'.");
                }
                AccountSnapshot as = accSnaps.get(bc.accountUuid());
                if (as == null) {
                    throw new CoreNotFoundException("No account with uuid '" + bc.accountUuid() + "' found.");
                }
                // Fix #19: Reject mismatched cash currency instead of silently ignoring it
                String accountCurrency = as.getAccount().getCurrencyCode();
                if (bc.currency() != null && !bc.currency().isBlank()
                        && !bc.currency().trim().equalsIgnoreCase(accountCurrency)) {
                    throw new CoreValidationException(
                        "Currency mismatch for account '" + as.getAccount().getName()
                            + "': expected '" + accountCurrency + "', got '" + bc.currency().trim() + "'.");
                }
                double folioBal = round2(PpNumberUtil.money(as.getUnconvertedFunds()));
                double brokerBal = round2(bc.balance());
                double diff = round2(brokerBal - folioBal);
                CashReconcileItem item = new CashReconcileItem(
                    as.getAccount().getUUID(),
                    as.getAccount().getName(),
                    accountCurrency,
                    brokerBal,
                    folioBal,
                    diff
                );
                if (Math.abs(diff) <= cashTol) {
                    cashMatches.add(item);
                } else {
                    cashDiscrepancies.add(item);
                }
            }
        }

        boolean reconciled = holdingDiscrepancies.isEmpty()
            && missingInFolio.isEmpty()
            && missingAtBroker.isEmpty()
            && cashDiscrepancies.isEmpty();

        return new ReconcileResponse(
            fileId, asOf, reconciled, shareTol, cashTol,
            holdingMatches, holdingDiscrepancies, missingInFolio, missingAtBroker,
            cashMatches, cashDiscrepancies
        );
    }

    private static String resolveDefaultCurrency(
            Client client, String typeStr, CreateTransactionItem item,
            Map<String, Portfolio> portfolios, Map<String, Account> accounts) {
        if (item.currency() != null && !item.currency().isBlank()) {
            return item.currency().trim().toUpperCase(Locale.ROOT);
        }
        if ("TRANSFER".equals(typeStr) && item.fromAccountUuid() != null) {
            Account from = accounts.get(item.fromAccountUuid().trim());
            if (from != null && from.getCurrencyCode() != null) return from.getCurrencyCode();
        }
        if (item.accountUuid() != null && !item.accountUuid().isBlank()) {
            Account acc = accounts.get(item.accountUuid().trim());
            if (acc != null && acc.getCurrencyCode() != null) return acc.getCurrencyCode();
        }
        if (item.portfolioUuid() != null && !item.portfolioUuid().isBlank()) {
            Portfolio p = portfolios.get(item.portfolioUuid().trim());
            if (p != null && p.getReferenceAccount() != null && p.getReferenceAccount().getCurrencyCode() != null) {
                return p.getReferenceAccount().getCurrencyCode();
            }
        }
        return client.getBaseCurrency();
    }

    private static SecurityInfo toSecurityInfo(Security sec) {
        SecurityPrice latest = sec.getSecurityPrice(LocalDate.now());
        return new SecurityInfo(
            sec.getUUID(),
            sec.getName(),
            emptyToNull(sec.getIsin()),
            emptyToNull(sec.getWkn()),
            emptyToNull(sec.getTickerSymbol()),
            sec.getCurrencyCode(),
            sec.getFeed(),
            emptyToNull(sec.getNote()),
            sec.isRetired(),
            latest != null ? PpNumberUtil.quoteValue(latest.getValue()) : null,
            latest != null ? latest.getDate() : null
        );
    }

    public static Set<String> extractExistingExternalIds(Client client) {
        Set<String> ids = new HashSet<>();
        for (TransactionPair<?> pair : client.getAllTransactions()) {
            String note = pair.getTransaction().getNote();
            if (note == null || note.isBlank()) continue;
            Matcher m = EXTERNAL_REF_PATTERN.matcher(note);
            while (m.find()) {
                ids.add(m.group(1));
            }
        }
        return ids;
    }

    public static String formatNoteWithExternalId(String note, String externalId) {
        String cleanNote = emptyToNull(note);
        if (externalId == null || externalId.isBlank()) {
            return cleanNote;
        }
        String tag = "[ref:" + externalId.trim() + "]";
        if (cleanNote == null) {
            return tag;
        }
        if (cleanNote.contains(tag)) {
            return cleanNote;
        }
        return cleanNote + " " + tag;
    }

    private static <T> T requireEntity(Map<String, T> map, String uuid, String field) {
        if (uuid == null || uuid.isBlank()) {
            throw new CoreValidationException("'" + field + "' is required");
        }
        T entity = map.get(uuid.trim());
        if (entity == null) {
            throw new CoreValidationException("Unknown " + field + ": '" + uuid + "'");
        }
        return entity;
    }

    private static String emptyToNull(String val) {
        return (val == null || val.isBlank()) ? null : val.trim();
    }

    private static double round2(double v) {
        return Math.round(v * 100.0) / 100.0;
    }

    private static double round6(double v) {
        return Math.round(v * 1_000_000.0) / 1_000_000.0;
    }
}
