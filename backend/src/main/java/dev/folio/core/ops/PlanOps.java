package dev.folio.core.ops;

import static dev.folio.core.CoreStrings.trimToNull;

import dev.folio.core.ClientViews;
import dev.folio.core.CoreErrors.CoreDuplicateException;
import dev.folio.core.CoreErrors.CoreNotFoundException;
import dev.folio.core.CoreErrors.CoreValidationException;
import dev.folio.core.ErrorCode;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.Nullable;
import java.io.IOException;
import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import name.abuchen.portfolio.model.Account;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.Portfolio;
import name.abuchen.portfolio.model.Security;
import name.abuchen.portfolio.model.TransactionPair;
import name.abuchen.portfolio.money.Values;

/**
 * Savings plans (PP investment plans). PP plans have no id, so they are addressed by their unique name,
 * and a {@code ref} binds to the name.
 */
public final class PlanOps {

    private PlanOps() {}

    public record CreateInput(
        @Doc(value = "Name, unique among savings plans (case-insensitive).", required = true) String name,
        @Doc(value = "PURCHASE_OR_DELIVERY (buy a security; without account = delivery), DEPOSIT, REMOVAL or "
            + "INTEREST. Default: PURCHASE_OR_DELIVERY when securityUuid is given, else DEPOSIT.",
            allowed = {"PURCHASE_OR_DELIVERY", "DEPOSIT", "REMOVAL", "INTEREST"})
        String type,
        @Doc("Security UUID (security plans).") String securityUuid,
        @Doc("Depot UUID (security plans).") String portfolioUuid,
        @Doc("Cash account UUID: pays security purchases; required for DEPOSIT/REMOVAL/INTEREST.") String accountUuid,
        @Doc(value = "First execution date.", required = true) LocalDate start,
        @Doc("Every n months (1..12). Default 1 unless intervalWeeks is set.") Integer intervalMonths,
        @Doc("Every n weeks (1..52), instead of intervalMonths.") Integer intervalWeeks,
        @Doc(value = "Amount per execution in the plan's currency (account currency, or security currency for "
            + "deliveries).", required = true)
        Double amount,
        @Doc("Fees per execution, security plans only: PP books cash plans without fees.") Double fees,
        @Doc("Taxes per execution.") Double taxes,
        @Doc("Book due executions automatically: Folio does so hourly, PP when it opens the file. Default false.") Boolean autoGenerate,
        @Doc("Free-text note.") String note
    ) {}

    public record UpdateInput(
        @Doc(value = "Current name of the plan.", required = true) String name,
        @Doc("New name.") String newName,
        @Doc("Security UUID.") String securityUuid,
        @Doc("Depot UUID.") String portfolioUuid,
        @Doc("Cash account UUID; empty string removes it (security plan becomes a delivery plan).") String accountUuid,
        @Doc("First execution date.") LocalDate start,
        @Doc("Every n months (1..12).") Integer intervalMonths,
        @Doc("Every n weeks (1..52).") Integer intervalWeeks,
        @Doc("Amount per execution.") Double amount,
        @Doc("Fees per execution, security plans only: PP books cash plans without fees.") Double fees,
        @Doc("Taxes per execution.") Double taxes,
        @Doc("Automatic booking of due executions (Folio hourly, PP on open).") Boolean autoGenerate,
        @Doc("Note; empty string clears it.") String note
    ) {}

    public record DeleteInput(
        @Doc(value = "Name of the plan. Transactions it already booked stay.", required = true) String name
    ) {}

    public record ExecuteInput(
        @Doc(value = "Name of the plan. Books every execution that is due up to today, like PP's "
            + "'create transactions' action.", required = true)
        String name
    ) {}

    public record PlanState(
        String name, String type, @Nullable String securityUuid, @Nullable String securityName,
        @Nullable String portfolioUuid, @Nullable String accountUuid, @Nullable String currency, LocalDate start,
        Integer intervalMonths, Integer intervalWeeks, double amount, double fees, double taxes, boolean autoGenerate,
        @Nullable String note, @Nullable LocalDate lastExecution, @Nullable LocalDate nextExecution, int transactionCount
    ) {}

    public record Executed(PlanState plan, List<String> createdUuids) {}

    public record PlansReport(String fileId, List<PlanState> plans) {}

    static List<Operation<?>> all() {
        return List.of(
            Operation.of("plan.create", "Create a savings plan (PP investment plan).", CreateInput.class,
                "PLAN_CREATED",
                (client, in, ctx) -> {
                    String name = Inputs.required(in.name(), "name");
                    requireUnique(client, name, null);
                    InvestmentPlan plan = new InvestmentPlan(name);
                    InvestmentPlan.Type type = in.type() != null ? type(in.type())
                        : trimToNull(in.securityUuid()) != null ? InvestmentPlan.Type.PURCHASE_OR_DELIVERY
                        : InvestmentPlan.Type.DEPOSIT;
                    plan.setType(type);
                    if (trimToNull(in.securityUuid()) != null) plan.setSecurity(InstrumentOps.require(client, in.securityUuid().trim()));
                    if (trimToNull(in.portfolioUuid()) != null) plan.setPortfolio(AccountOps.requireDepot(client, in.portfolioUuid().trim()));
                    if (trimToNull(in.accountUuid()) != null) plan.setAccount(AccountOps.requireAccount(client, in.accountUuid().trim()));
                    if (in.start() == null) throw new CoreValidationException("start is required.");
                    plan.setStart(in.start());
                    plan.setInterval(interval(in.intervalMonths(), in.intervalWeeks(), 1));
                    if (in.amount() == null) throw new CoreValidationException("amount is required.");
                    plan.setAmount(money(in.amount(), "amount", true));
                    if (in.fees() != null) setFees(plan, in.fees());
                    plan.setTaxes(in.taxes() != null ? money(in.taxes(), "taxes", false) : 0);
                    plan.setAutoGenerate(Boolean.TRUE.equals(in.autoGenerate()));
                    plan.setNote(trimToNull(in.note()));
                    validate(plan);
                    client.addPlan(plan);
                    PlanState s = state(plan);
                    return OpOutcome.changed(name, s, "Created savings plan '" + name + "'").on(name);
                }),
            Operation.of("plan.update", "Change a savings plan. Omitted fields stay unchanged.", UpdateInput.class,
                "PLAN_UPDATED",
                (client, in, ctx) -> {
                    InvestmentPlan plan = require(client, in.name());
                    java.util.Map<String, Object> before = described(plan);
                    if (in.newName() != null) {
                        String name = Inputs.required(in.newName(), "newName");
                        requireUnique(client, name, plan);
                        plan.setName(name);
                    }
                    if (in.securityUuid() != null) plan.setSecurity(InstrumentOps.require(client, in.securityUuid().trim()));
                    if (in.portfolioUuid() != null) plan.setPortfolio(AccountOps.requireDepot(client, in.portfolioUuid().trim()));
                    if (in.accountUuid() != null) {
                        plan.setAccount(trimToNull(in.accountUuid()) == null ? null
                            : AccountOps.requireAccount(client, in.accountUuid().trim()));
                    }
                    if (in.start() != null) plan.setStart(in.start());
                    if (in.intervalMonths() != null || in.intervalWeeks() != null) {
                        plan.setInterval(interval(in.intervalMonths(), in.intervalWeeks(), plan.getInterval()));
                    }
                    if (in.amount() != null) plan.setAmount(money(in.amount(), "amount", true));
                    if (in.fees() != null) setFees(plan, in.fees());
                    if (in.taxes() != null) plan.setTaxes(money(in.taxes(), "taxes", false));
                    if (in.autoGenerate() != null) plan.setAutoGenerate(in.autoGenerate());
                    if (in.note() != null) plan.setNote(trimToNull(in.note()));
                    validate(plan);
                    PlanState s = state(plan);
                    return OpOutcome.changed(plan.getName(), s, "Updated savings plan '" + plan.getName() + "'").on(plan.getName())
                        .withValues(FieldChange.between(before, described(plan)));
                }),
            Operation.of("plan.delete", "Delete a savings plan; transactions it booked stay.", DeleteInput.class,
                "PLAN_DELETED",
                (client, in, ctx) -> {
                    InvestmentPlan plan = require(client, in.name());
                    client.removePlan(plan);
                    return OpOutcome.changed(plan.getName(), state(plan), "Deleted savings plan '" + plan.getName() + "'").on(plan.getName());
                }),
            Operation.of("plan.execute", "Book all executions of a savings plan that are due up to today. Security "
                    + "plans need a price on (or before) each execution date.",
                ExecuteInput.class, "PLAN_EXECUTED",
                (client, in, ctx) -> {
                    InvestmentPlan plan = require(client, in.name());
                    List<TransactionPair<?>> created;
                    try {
                        created = plan.generateTransactions(ClientViews.createConverter(client, client.getBaseCurrency()));
                    } catch (IOException | RuntimeException e) {
                        throw new CoreValidationException("Cannot execute savings plan '" + plan.getName() + "': "
                            + e.getMessage());
                    }
                    List<String> uuids = created.stream().map(p -> p.getTransaction().getUUID()).toList();
                    Executed result = new Executed(state(plan), uuids);
                    String summary = "Executed savings plan '" + plan.getName() + "' (" + uuids.size() + " transaction(s))";
                    OpOutcome out = uuids.isEmpty() ? OpOutcome.unchanged(plan.getName(), result, summary)
                        : OpOutcome.changed(plan.getName(), result, summary);
                    return out.withAffected(uuids).on(plan.getName()).withCount(uuids.size());
                })
        );
    }

    public static PlansReport report(String fileId, Client client) {
        return new PlansReport(fileId, client.getPlans().stream().map(PlanOps::state).toList());
    }

    public static InvestmentPlan require(Client client, String name) {
        String n = Inputs.required(name, "name");
        for (InvestmentPlan p : client.getPlans()) {
            if (p.getName() != null && p.getName().trim().equalsIgnoreCase(n)) return p;
        }
        throw new CoreNotFoundException("No savings plan named '" + n + "' found.");
    }

    private static void requireUnique(Client client, String name, InvestmentPlan self) {
        for (InvestmentPlan p : client.getPlans()) {
            if (p != self && p.getName() != null && p.getName().trim().equalsIgnoreCase(name.trim())) {
                throw new CoreDuplicateException("A savings plan named '" + p.getName() + "' already exists.");
            }
        }
    }

    private static InvestmentPlan.Type type(String raw) {
        try {
            return InvestmentPlan.Type.valueOf(raw.trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw new CoreValidationException("Unknown plan type '" + raw + "'.");
        }
    }

    private static int interval(Integer months, Integer weeks, int fallback) {
        if (months != null && weeks != null) {
            throw new CoreValidationException("Give either intervalMonths or intervalWeeks, not both.");
        }
        if (months != null) {
            if (months < 1 || months > 12) throw new CoreValidationException("intervalMonths must be 1..12.");
            return months;
        }
        if (weeks != null) {
            if (weeks < 1 || weeks > 52) throw new CoreValidationException("intervalWeeks must be 1..52.");
            return InvestmentPlan.WEEKS_THRESHOLD + weeks;
        }
        return fallback;
    }

    private static long money(double value, String field, boolean positive) {
        if (positive ? value <= 0 : value < 0) {
            throw new CoreValidationException(field + " must be " + (positive ? "> 0" : ">= 0") + ".");
        }
        long amount = Values.Amount.factorize(value);
        // 0.004 rounds to 0.00: a plan that books zero amounts (#510).
        if (positive && amount <= 0) throw new CoreValidationException(field + " must be at least 0.01.");
        return amount;
    }

    /**
     * PP core books a cash plan's taxes but drops its fees ({@code InvestmentPlan.createAccountTx}), so they are refused.
     * Only when given: a plan that carries some already stays editable, and 0 removes them.
     */
    private static void setFees(InvestmentPlan plan, double value) {
        long fees = money(value, "fees", false);
        if (fees != 0 && plan.getPlanType() != InvestmentPlan.Type.PURCHASE_OR_DELIVERY) {
            throw new CoreValidationException(ErrorCode.PLAN_FEES_UNSUPPORTED, Map.of("name", plan.getName()),
                plan.getPlanType() + " plans are booked without fees; leave fees out or set them to 0.");
        }
        plan.setFees(fees);
    }

    private static void validate(InvestmentPlan plan) {
        InvestmentPlan.Type type = plan.getPlanType();
        if (type == InvestmentPlan.Type.PURCHASE_OR_DELIVERY) {
            if (plan.getSecurity() == null || plan.getPortfolio() == null) {
                throw new CoreValidationException("A security plan needs securityUuid and portfolioUuid.");
            }
        } else {
            if (plan.getAccount() == null) throw new CoreValidationException(type + " plans need accountUuid.");
            if (plan.getSecurity() != null || plan.getPortfolio() != null) {
                throw new CoreValidationException(type + " plans book cash only; leave securityUuid/portfolioUuid out.");
            }
        }
    }

    /** The fields {@code plan.update} can change, readable, for "old → new" in the audit log. */
    private static java.util.Map<String, Object> described(InvestmentPlan p) {
        java.util.Map<String, Object> m = new java.util.LinkedHashMap<>();
        m.put("name", p.getName());
        m.put("security", p.getSecurity() != null ? p.getSecurity().getName() : null);
        m.put("depot", p.getPortfolio() != null ? p.getPortfolio().getName() : null);
        m.put("account", p.getAccount() != null ? p.getAccount().getName() : null);
        m.put("start", p.getStart());
        int interval = p.getInterval();
        m.put("interval", interval > InvestmentPlan.WEEKS_THRESHOLD
            ? (interval - InvestmentPlan.WEEKS_THRESHOLD) + " w" : interval + " m");
        m.put("amount", PpNumberUtil.amount(p.getAmount()));
        m.put("fees", PpNumberUtil.amount(p.getFees()));
        m.put("taxes", PpNumberUtil.amount(p.getTaxes()));
        m.put("autoGenerate", p.isAutoGenerate());
        m.put("note", p.getNote());
        return m;
    }

    public static PlanState state(InvestmentPlan p) {
        Security sec = p.getSecurity();
        Portfolio portfolio = p.getPortfolio();
        Account account = p.getAccount();
        int interval = p.getInterval();
        LocalDate next;
        try {
            next = p.getDateOfNextTransactionToBeGenerated();
        } catch (RuntimeException e) {
            next = null;
        }
        return new PlanState(p.getName(), p.getPlanType().name(), sec != null ? sec.getUUID() : null,
            sec != null ? sec.getName() : null, portfolio != null ? portfolio.getUUID() : null,
            account != null ? account.getUUID() : null, currencyOf(p), p.getStart(),
            interval < InvestmentPlan.WEEKS_THRESHOLD ? interval : null,
            interval > InvestmentPlan.WEEKS_THRESHOLD ? interval - InvestmentPlan.WEEKS_THRESHOLD : null,
            PpNumberUtil.amount(p.getAmount()), PpNumberUtil.amount(p.getFees()), PpNumberUtil.amount(p.getTaxes()),
            p.isAutoGenerate(), p.getNote(), p.getLastDate().orElse(null), next, p.getTransactions().size());
    }

    private static String currencyOf(InvestmentPlan p) {
        try {
            return p.getCurrencyCode();
        } catch (RuntimeException e) {
            return null;
        }
    }
}
