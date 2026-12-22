package dev.folio.core;

import static dev.folio.core.CoreStrings.trimToNull;
import static dev.folio.core.PpNumberUtil.round2;

import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.WarningCode;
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
import java.util.Optional;
import java.util.Set;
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
import name.abuchen.portfolio.model.PortfolioTransferEntry;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.Taxonomy;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.Values;
import name.abuchen.portfolio.online.Factory;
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


    /**
     * Validates all transactions and detects duplicates BEFORE mutating {@code client}, then books them.
     * Dry runs call this on a copy (operation core); the caller holds the write lock.
     */
    public BatchTransactionCoreResult applyTransactionBatch(Client client, BatchTransactionRequest request) {
        if (request == null || request.transactions() == null || request.transactions().isEmpty()) {
            throw new CoreValidationException(ErrorCode.BATCH_VALIDATION_FAILED, Map.of(),
                "Request must include a non-empty 'transactions' list.");
        }

        boolean skipDuplicates = request.skipDuplicates() == null || request.skipDuplicates();
        String source = (request.source() == null || request.source().isBlank()) ? "folio-api" : request.source().trim();

        Map<String, Security> securitiesByUuid = new HashMap<>();
        for (Security s : client.getSecurities()) securitiesByUuid.put(s.getUUID(), s);
        Map<String, Portfolio> portfoliosByUuid = new HashMap<>();
        for (Portfolio p : client.getPortfolios()) portfoliosByUuid.put(p.getUUID(), p);
        Map<String, Account> accountsByUuid = new HashMap<>();
        for (Account a : client.getAccounts()) accountsByUuid.put(a.getUUID(), a);

        Set<String> existingExternalIds = ExternalIds.existing(client);
        Set<String> batchExternalIds = new HashSet<>();

        DetectDuplicatesAction duplicateDetector = new DetectDuplicatesAction(client);
        CheckTransactionDateAction checkDate = new CheckTransactionDateAction();
        CheckValidTypesAction checkTypes = new CheckValidTypesAction();
        CheckCurrenciesAction checkCurrencies = new CheckCurrenciesAction();
        CheckSecurityRelatedValuesAction checkSecurityValues = new CheckSecurityRelatedValuesAction();

        List<PreparedWrite> prepared = new ArrayList<>();
        List<SkippedDuplicateItem> skipped = new ArrayList<>();
        List<WriteWarning> warnings = new ArrayList<>();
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
            // PP has no negative units: they would be dropped and the price per share rewritten.
            String negative = negativeField(item);
            if (negative != null) {
                validationErrors.add("transactions[" + i + "]: '" + negative + "' must be >= 0");
                continue;
            }

            String typeStr = canonicalType(item.type());
            String extId = trimToNull(item.externalId());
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
                    throw new CoreDuplicateException(ErrorCode.DUPLICATE_TRANSACTION, Map.of(),
                        "transactions[" + i + "]: " + reason);
                }
                skipped.add(new SkippedDuplicateItem(i, typeStr, item.date(), extId, reason));
                continue;
            }

            String note = ExternalIds.appendToNote(item.note(), extId);
            if (item.exDate() != null && !"DIVIDENDS".equals(typeStr)) {
                validationErrors.add("transactions[" + i + "]: 'exDate' is only supported on DIVIDENDS");
                continue;
            }
            String itemSource = item.bookingSource() == null ? source : trimToNull(item.bookingSource());
            LocalDateTime dateTime = item.time() != null ? item.date().atTime(item.time()) : item.date().atStartOfDay();
            // Fix #14: Default currency to the booking account's currency before falling back to client baseCurrency
            String currency = resolveDefaultCurrency(client, typeStr, item, portfoliosByUuid, accountsByUuid);

            try {
                PreparedWrite pw = prepareSingle(
                    i, typeStr, item, dateTime, currency, note, itemSource,
                    securitiesByUuid, portfoliosByUuid, accountsByUuid,
                    duplicateDetector, checkDate, checkTypes, checkCurrencies, checkSecurityValues
                );
                if (pw.duplicateReason != null) {
                    // Fix #11: When a NEW unique externalId is supplied, do NOT skip/409 on PP heuristic match — emit warning instead
                    if (extId != null) {
                        warnings.add(WriteWarning.of(WarningCode.DUPLICATE_TRANSACTION,
                            Map.of("externalId", extId), "transactions[" + i + "] (" + extId + "): " + pw.duplicateReason));
                    } else {
                        if (!skipDuplicates) {
                            throw new CoreDuplicateException(ErrorCode.DUPLICATE_TRANSACTION, Map.of(),
                                "transactions[" + i + "]: " + pw.duplicateReason);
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
            throw new CoreValidationException(ErrorCode.BATCH_VALIDATION_FAILED, Map.of(),
                "Batch validation failed (" + validationErrors.size() + " error(s)): "
                + String.join("; ", validationErrors));
        }

        List<CreatedTransactionSummary> created = new ArrayList<>(prepared.size());
        for (PreparedWrite pw : prepared) {
            pw.commit.run();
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

        return new BatchTransactionCoreResult(created, skipped, warnings);
    }

    private static String negativeField(CreateTransactionItem item) {
        if (item.shares() != null && item.shares() < 0) return "shares";
        if (item.fees() != null && item.fees() < 0) return "fees";
        if (item.taxes() != null && item.taxes() < 0) return "taxes";
        if (item.fxRate() != null && item.fxRate() < 0) return "fxRate";
        return null;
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

        long scaledAmount = PpNumberUtil.factorize(Values.Amount, item.amount(), "amount");
        long scaledShares = item.shares() == null ? 0 : PpNumberUtil.factorize(Values.Share, item.shares(), "shares");
        String extId = trimToNull(item.externalId());

        if ("BUY".equals(typeStr) || "SELL".equals(typeStr)) {
            if (scaledAmount <= 0) throw new CoreValidationException(typeStr + " requires amount > 0");
            if (scaledShares <= 0) throw new CoreValidationException(typeStr + " requires shares > 0");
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
            entry.setShares(scaledShares);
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
            if (scaledShares <= 0) throw new CoreValidationException(typeStr + " requires shares > 0");
            Security sec = requireEntity(securities, item.securityUuid(), "securityUuid");
            Portfolio portfolio = requireEntity(portfolios, item.portfolioUuid(), "portfolioUuid");

            PortfolioTransaction tx = new PortfolioTransaction();
            tx.setDateTime(dateTime);
            tx.setType(PortfolioTransaction.Type.valueOf(typeStr));
            tx.setSecurity(sec);
            tx.setShares(scaledShares);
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

        if ("SECURITY_TRANSFER".equals(typeStr)) {
            if (scaledShares <= 0) throw new CoreValidationException("SECURITY_TRANSFER requires shares > 0");
            if ((item.fees() != null && item.fees() > 0) || (item.taxes() != null && item.taxes() > 0)
                    || (item.fxRate() != null && item.fxRate() > 0)) {
                throw new CoreValidationException("SECURITY_TRANSFER does not support fees, taxes, or fxRate");
            }
            Security sec = requireEntity(securities, item.securityUuid(), "securityUuid");
            Portfolio fromP = requireEntity(portfolios, item.portfolioUuid(), "portfolioUuid");
            Portfolio toP = requireEntity(portfolios, item.toPortfolioUuid(), "toPortfolioUuid");
            if (fromP == toP) {
                throw new CoreValidationException("SECURITY_TRANSFER requires distinct portfolioUuid and toPortfolioUuid");
            }
            // Value of the moved shares; PP books it on both sides so performance stays continuous.
            String txCurrency = item.currency() != null && !item.currency().isBlank() ? currency : sec.getCurrencyCode();
            PortfolioTransferEntry entry = new PortfolioTransferEntry(fromP, toP);
            entry.setDate(dateTime);
            entry.setSecurity(sec);
            entry.setShares(scaledShares);
            entry.setCurrencyCode(txCurrency);
            entry.setAmount(scaledAmount);
            entry.setNote(note);
            entry.setSource(source);

            checkStatus(checkDate.process(entry.getSourceTransaction(), fromP));
            ImportAction.Status dupStatus = dupDetector.process(entry.getSourceTransaction(), fromP);
            String dupReason = dupStatus.getCode() == ImportAction.Status.Code.WARNING
                ? "Potential duplicate detected by PP core: " + dupStatus.getMessage()
                : null;
            return new PreparedWrite(
                index, entry.getSourceTransaction().getUUID(), typeStr, item.date(),
                item.amount(), txCurrency, extId, dupReason, entry::insert
            );
        }

        if ("TRANSFER".equals(typeStr)) {
            if (scaledAmount <= 0) throw new CoreValidationException("TRANSFER requires amount > 0");
            // Fix #12: Reject unsupported fees/taxes on TRANSFER instead of silently ignoring
            if ((item.fees() != null && item.fees() > 0) || (item.taxes() != null && item.taxes() > 0)) {
                throw new CoreValidationException("TRANSFER does not support fees or taxes");
            }
            Account fromAcc = requireEntity(accounts, item.fromAccountUuid(), "fromAccountUuid");
            Account toAcc = requireEntity(accounts, item.toAccountUuid(), "toAccountUuid");
            if (fromAcc.getUUID().equals(toAcc.getUUID())) {
                throw new CoreValidationException("TRANSFER requires distinct fromAccountUuid and toAccountUuid");
            }
            boolean forex = !fromAcc.getCurrencyCode().equals(toAcc.getCurrencyCode());
            if (forex && !currency.equals(fromAcc.getCurrencyCode())) {
                throw new CoreValidationException("TRANSFER 'amount' and 'currency' are in the source account's currency ("
                    + fromAcc.getCurrencyCode() + ")");
            }
            if (forex && (item.fxRate() == null || item.fxRate() <= 0)) {
                throw new CoreValidationException("TRANSFER between " + fromAcc.getCurrencyCode() + " and "
                    + toAcc.getCurrencyCode() + " requires fxRate > 0 (" + toAcc.getCurrencyCode() + " per "
                    + fromAcc.getCurrencyCode() + ")");
            }
            if (!forex && item.fxRate() != null && item.fxRate() > 0 && item.fxRate() != 1.0) {
                throw new CoreValidationException("TRANSFER between accounts of the same currency takes no fxRate");
            }

            AccountTransferEntry entry = new AccountTransferEntry(fromAcc, toAcc);
            entry.setDate(dateTime);
            entry.setNote(note);
            entry.setSource(source);
            if (forex) {
                // Same shape as PP's transfer dialog: amounts in each account's currency, the forex unit on the
                // source side with the inverse rate (source per target).
                BigDecimal rate = BigDecimal.valueOf(item.fxRate());
                long targetAmount = BigDecimal.valueOf(scaledAmount).multiply(rate)
                    .setScale(0, RoundingMode.HALF_UP).longValue();
                Money sourceMoney = Money.of(fromAcc.getCurrencyCode(), scaledAmount);
                Money targetMoney = Money.of(toAcc.getCurrencyCode(), targetAmount);
                entry.getSourceTransaction().setMonetaryAmount(sourceMoney);
                entry.getTargetTransaction().setMonetaryAmount(targetMoney);
                entry.getSourceTransaction().addUnit(new Transaction.Unit(Transaction.Unit.Type.GROSS_VALUE,
                    sourceMoney, targetMoney, BigDecimal.ONE.divide(rate, 10, RoundingMode.HALF_UP)));
            } else {
                entry.setCurrencyCode(currency);
                entry.setAmount(scaledAmount);
                checkStatus(checkCurrencies.process(entry, fromAcc, toAcc));
            }

            checkStatus(checkDate.process(entry, fromAcc, toAcc));

            ImportAction.Status dupStatus = dupDetector.process(entry, fromAcc, toAcc);
            String dupReason = dupStatus.getCode() == ImportAction.Status.Code.WARNING
                ? "Potential duplicate detected by PP core: " + dupStatus.getMessage()
                : null;

            return new PreparedWrite(
                index, entry.getSourceTransaction().getUUID(), typeStr, item.date(),
                item.amount(), currency, extId, dupReason, entry::insert
            );
        }

        // Account transactions: DEPOSIT, REMOVAL, DIVIDENDS, INTEREST, INTEREST_CHARGE, TAXES, TAX_REFUND, FEES, FEES_REFUND
        AccountTransaction.Type accType;
        try {
            accType = AccountTransaction.Type.valueOf(typeStr);
        } catch (IllegalArgumentException e) {
            throw new CoreValidationException("Unsupported transaction type: " + typeStr + ". Supported: "
                + String.join(", ", SUPPORTED_TYPES) + ".");
        }
        if (accType == AccountTransaction.Type.BUY || accType == AccountTransaction.Type.SELL
                || accType == AccountTransaction.Type.TRANSFER_IN || accType == AccountTransaction.Type.TRANSFER_OUT) {
            throw new CoreValidationException("Use BUY/SELL or TRANSFER instead of " + typeStr);
        }
        if (scaledAmount <= 0) {
            throw new CoreValidationException(typeStr + " requires amount > 0");
        }
        Account account = requireEntity(accounts, item.accountUuid(), "accountUuid");
        if (item.portfolioUuid() != null && !item.portfolioUuid().isBlank()) {
            requireEntity(portfolios, item.portfolioUuid(), "portfolioUuid");
        }
        Security sec = (item.securityUuid() != null && !item.securityUuid().isBlank())
            ? requireEntity(securities, item.securityUuid(), "securityUuid")
            : null;
        if (accType == AccountTransaction.Type.DIVIDENDS && sec == null) {
            throw new CoreValidationException("DIVIDENDS requires securityUuid");
        }
        // Units as PP's CheckValidTypesAction allows them: taxes on DIVIDENDS and INTEREST, fees on DIVIDENDS only
        // (a FEE/TAX unit on FEES, TAXES, DEPOSIT etc. would be counted twice).
        boolean allowFees = accType == AccountTransaction.Type.DIVIDENDS;
        boolean allowTaxes = allowFees || accType == AccountTransaction.Type.INTEREST;
        if (!allowFees && item.fees() != null && item.fees() > 0) {
            throw new CoreValidationException(typeStr + " does not support fees"
                + (allowTaxes ? " (only taxes)" : " or taxes units"));
        }
        if (!allowTaxes && item.taxes() != null && item.taxes() > 0) {
            throw new CoreValidationException(typeStr + " does not support fees or taxes units");
        }

        AccountTransaction tx = new AccountTransaction();
        tx.setDateTime(dateTime);
        tx.setType(accType);
        tx.setMonetaryAmount(Money.of(currency, scaledAmount));
        tx.setSecurity(sec);
        if (scaledShares > 0) {
            tx.setShares(scaledShares);
        }
        tx.setNote(note);
        tx.setSource(source);
        if (item.exDate() != null) tx.setExDate(item.exDate().atStartOfDay());

        // Every account transaction with a security needs the forex unit when the currencies differ (PP's
        // CheckCurrenciesAction), not only dividends: fees, taxes and refunds on a USD security in a EUR account too.
        attachUnits(tx, currency, allowFees ? item.fees() : null, allowTaxes ? item.taxes() : null, item.fxRate(), sec);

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
                Money.of(currency, PpNumberUtil.factorize(Values.Amount, fees, "fees"))
            ));
        }
        if (taxes != null && taxes > 0) {
            tx.addUnit(new Transaction.Unit(
                Transaction.Unit.Type.TAX,
                Money.of(currency, PpNumberUtil.factorize(Values.Amount, taxes, "taxes"))
            ));
        }
        if (sec != null && sec.getCurrencyCode() != null && !sec.getCurrencyCode().equalsIgnoreCase(currency)) {
            if (fxRate == null || fxRate <= 0) {
                throw new CoreValidationException("Security currency " + sec.getCurrencyCode() + " differs from "
                    + currency + ": requires fxRate > 0 (" + currency + " per " + sec.getCurrencyCode() + ")");
            }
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
        } else if (fxRate != null && fxRate > 0 && fxRate != 1.0) {
            // Dropping it would hide that the amount was probably converted with it.
            throw new CoreValidationException("No fxRate applies: "
                + (sec != null ? "the security and the booking are both in " + currency : "the booking has no security"));
        }
    }

    /**
     * What an update does not name but what depends on what it changed: the currency follows the account (or depot)
     * it came from, and a stored rate holds only for its two currencies. Without this, another account would keep the
     * old currency and another security the old rate.
     */
    public CreateTransactionItem carriedOver(Client client, CreateTransactionItem stored, CreateTransactionItem next,
                                             boolean currencyGiven, boolean rateGiven) {
        String currency = next.currency();
        if (!currencyGiven && !defaultCurrency(client, stored).equals(defaultCurrency(client, next))) {
            currency = defaultCurrency(client, next);
        }
        Double rate = next.fxRate();
        if (!rateGiven) {
            Optional<String> pair = ratePair(client, next, currency);
            if (pair.isEmpty() || !pair.equals(ratePair(client, stored, stored.currency()))) rate = null;
        }
        return new CreateTransactionItem(next.type(), next.date(), next.time(), next.amount(), currency, next.shares(),
            next.fees(), next.taxes(), rate, next.securityUuid(), next.portfolioUuid(), next.toPortfolioUuid(),
            next.accountUuid(), next.fromAccountUuid(), next.toAccountUuid(), next.externalId(), next.note(),
            next.exDate(), next.bookingSource());
    }

    /** The currency a booking gets when none is given. */
    private static String defaultCurrency(Client client, CreateTransactionItem item) {
        String type = canonicalType(item.type());
        if ("SECURITY_TRANSFER".equals(type)) {
            return find(client.getSecurities(), Security::getUUID, item.securityUuid()).map(Security::getCurrencyCode)
                .orElse(client.getBaseCurrency());
        }
        Optional<Account> account = find(client.getAccounts(), Account::getUUID,
            "TRANSFER".equals(type) ? item.fromAccountUuid() : item.accountUuid());
        return account.or(() -> find(client.getPortfolios(), Portfolio::getUUID, item.portfolioUuid())
                .map(Portfolio::getReferenceAccount))
            .map(Account::getCurrencyCode).orElse(client.getBaseCurrency());
    }

    /** The two currencies a booking's rate converts between; empty when it needs none. */
    private static Optional<String> ratePair(Client client, CreateTransactionItem item, String currency) {
        String type = canonicalType(item.type());
        if ("SECURITY_TRANSFER".equals(type)) return Optional.empty();
        Optional<String> other = "TRANSFER".equals(type)
            ? find(client.getAccounts(), Account::getUUID, item.toAccountUuid()).map(Account::getCurrencyCode)
            : find(client.getSecurities(), Security::getUUID, item.securityUuid()).map(Security::getCurrencyCode);
        return other.filter(code -> !code.equalsIgnoreCase(currency)).map(code -> code + "/" + currency);
    }

    private static <T> Optional<T> find(List<T> items, java.util.function.Function<T, String> uuidOf, String uuid) {
        return uuid == null ? Optional.empty()
            : items.stream().filter(i -> uuid.trim().equals(uuidOf.apply(i))).findFirst();
    }

    private static final List<String> SUPPORTED_TYPES = List.of("BUY", "SELL", "DELIVERY_INBOUND",
        "DELIVERY_OUTBOUND", "DEPOSIT", "REMOVAL", "DIVIDENDS", "INTEREST", "INTEREST_CHARGE", "TAXES", "TAX_REFUND",
        "FEES", "FEES_REFUND", "TRANSFER", "SECURITY_TRANSFER");

    /** PP core names the enum FEES_REFUND; FEE_REFUND (singular, like TAX_REFUND) is accepted as an alias. */
    private static String canonicalType(String type) {
        String t = type.trim().toUpperCase(Locale.ROOT);
        return "FEE_REFUND".equals(t) ? "FEES_REFUND" : t;
    }

    private static void checkStatus(ImportAction.Status status) {
        if (status != null && status.getCode() == ImportAction.Status.Code.ERROR) {
            throw new CoreValidationException(status.getMessage());
        }
    }

    /**
     * Describes an existing transaction as the create item that would book it again (either side of a
     * coupled entry resolves to the same item). Inverse of {@link #applyTransactionBatch}.
     */
    public CreateTransactionItem describeTransaction(Client client, String uuid) {
        TransactionPair<?> pair = findPair(client, uuid);
        Transaction tx = pair.getTransaction();
        String[] noteAndRef = ExternalIds.split(tx.getNote());
        LocalDateTime dt = tx.getDateTime();
        java.time.LocalTime time = dt.toLocalTime().equals(java.time.LocalTime.MIDNIGHT) ? null : dt.toLocalTime();
        Object cross = tx.getCrossEntry();

        if (cross instanceof BuySellEntry e) {
            PortfolioTransaction pt = e.getPortfolioTransaction();
            return item(pt.getType().name(), dt, time, pt, e.getPortfolio().getUUID(), null, e.getAccount().getUUID(),
                null, null, noteAndRef);
        }
        if (cross instanceof PortfolioTransferEntry e) {
            PortfolioTransaction src = e.getSourceTransaction();
            return new CreateTransactionItem("SECURITY_TRANSFER", dt.toLocalDate(), time, money(src), src.getCurrencyCode(),
                shares(src), null, null, null, src.getSecurity().getUUID(), e.getSourcePortfolio().getUUID(),
                e.getTargetPortfolio().getUUID(), null, null, null, noteAndRef[1], noteAndRef[0], null,
                storedSource(tx));
        }
        if (cross instanceof AccountTransferEntry e) {
            AccountTransaction src = e.getSourceTransaction();
            return new CreateTransactionItem("TRANSFER", dt.toLocalDate(), time, money(src), src.getCurrencyCode(),
                null, null, null, PpNumberUtil.transferFxRate(e), null, null, null, null, e.getSourceAccount().getUUID(),
                e.getTargetAccount().getUUID(), noteAndRef[1], noteAndRef[0], null, storedSource(tx));
        }
        if (tx instanceof PortfolioTransaction pt) {
            return item(pt.getType().name(), dt, time, pt, pair.getOwner() instanceof Portfolio p ? p.getUUID() : null,
                null, null, null, null, noteAndRef);
        }
        AccountTransaction at = (AccountTransaction) tx;
        return item(at.getType().name(), dt, time, at, null, null,
            pair.getOwner() instanceof Account a ? a.getUUID() : null, null, null, noteAndRef);
    }

    private static CreateTransactionItem item(String type, LocalDateTime dt, java.time.LocalTime time, Transaction tx,
                                              String portfolioUuid, String toPortfolioUuid, String accountUuid,
                                              String fromAccountUuid, String toAccountUuid, String[] noteAndRef) {
        Double fees = tx.getUnitSum(Transaction.Unit.Type.FEE).isZero() ? null
            : PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.FEE));
        Double taxes = tx.getUnitSum(Transaction.Unit.Type.TAX).isZero() ? null
            : PpNumberUtil.money(tx.getUnitSum(Transaction.Unit.Type.TAX));
        Double fx = tx.getUnit(Transaction.Unit.Type.GROSS_VALUE).map(u -> u.getExchangeRate().doubleValue()).orElse(null);
        return new CreateTransactionItem(type, dt.toLocalDate(), time, money(tx), tx.getCurrencyCode(),
            tx.getShares() != 0 ? shares(tx) : null, fees, taxes, fx,
            tx.getSecurity() != null ? tx.getSecurity().getUUID() : null, portfolioUuid, toPortfolioUuid, accountUuid,
            fromAccountUuid, toAccountUuid, noteAndRef[1], noteAndRef[0],
            tx instanceof AccountTransaction at && at.getExDate() != null ? at.getExDate().toLocalDate() : null,
            storedSource(tx));
    }

    /** The stored source in create terms: "" for none, so that booking the item again does not fill one in. */
    private static String storedSource(Transaction tx) {
        return tx.getSource() == null ? "" : tx.getSource();
    }

    private static double money(Transaction tx) {
        return PpNumberUtil.money(tx.getMonetaryAmount());
    }

    private static double shares(Transaction tx) {
        return PpNumberUtil.shares(tx.getShares());
    }

    /**
     * Finds a transaction by uuid on any account or depot. {@code Client#getAllTransactions()} lists
     * only the depot side of a buy/sell, so the cash side is looked up on the accounts directly.
     */
    private static TransactionPair<?> findPair(Client client, String uuid) {
        for (Portfolio p : client.getPortfolios()) {
            for (PortfolioTransaction t : p.getTransactions()) {
                if (uuid.equals(t.getUUID())) return new TransactionPair<>(p, t);
            }
        }
        for (Account a : client.getAccounts()) {
            for (AccountTransaction t : a.getTransactions()) {
                if (uuid.equals(t.getUUID())) return new TransactionPair<>(a, t);
            }
        }
        throw new CoreNotFoundException(ErrorCode.TRANSACTION_NOT_FOUND, Map.of("uuid", uuid),
            "No transaction with uuid '" + uuid + "' found.");
    }

    public boolean deleteTransaction(Client client, String uuid) {
        TransactionPair<?> pair = findPair(client, uuid);
        boolean hadCross = pair.getTransaction().getCrossEntry() != null;
        pair.deleteTransaction(client);
        return hadCross;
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
            .orElseThrow(() -> new CoreNotFoundException(ErrorCode.INSTRUMENT_NOT_FOUND,
                Map.of("uuid", securityUuid), "No instrument with uuid '" + securityUuid + "' found."));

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
                throw new CoreNotFoundException(ErrorCode.TAXONOMY_NOT_FOUND,
                    Map.of("id", in.taxonomyId().trim()), "No taxonomy with id '" + in.taxonomyId().trim() + "' found.");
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

    public ReconcileResponse reconcile(String fileId, Client rawClient, ReconcileRequest req) {
        if (req == null) {
            throw new CoreValidationException("Reconcile request body is required.");
        }
        LocalDate asOf = req.asOf() != null ? req.asOf() : LocalDate.now();
        double shareTol = req.shareTolerance() != null && req.shareTolerance() >= 0 ? req.shareTolerance() : 0.0001;
        double cashTol = req.cashTolerance() != null && req.cashTolerance() >= 0 ? req.cashTolerance() : 0.01;

        Client holdingsClient = (req.portfolioUuid() != null && !req.portfolioUuid().isBlank())
            ? ClientViews.applyFilter(rawClient, req.portfolioUuid())
            : rawClient;
        CurrencyConverter converter = ClientViews.createConverter(rawClient, rawClient.getBaseCurrency());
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
            String isin = trimToNull(s.getIsin());
            String ticker = trimToNull(s.getTickerSymbol());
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
                String isin = trimToNull(bh.isin());
                String ticker = trimToNull(bh.ticker());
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

    private static double round6(double v) {
        return Math.round(v * 1_000_000.0) / 1_000_000.0;
    }
}
