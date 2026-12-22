package dev.folio.core.report;

import dev.folio.core.ClientViews;
import dev.folio.core.PpNumberUtil;
import dev.folio.core.model.CoreModels.PlanMonthlyTotal;
import dev.folio.core.model.CoreModels.PlanOverviewItem;
import dev.folio.core.model.CoreModels.PlansOverview;
import dev.folio.core.ops.PlanOps;
import dev.folio.core.ops.PlanOps.PlanState;
import java.math.BigDecimal;
import java.math.MathContext;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.function.Predicate;
import name.abuchen.portfolio.model.Client;
import name.abuchen.portfolio.model.InvestmentPlan;
import name.abuchen.portfolio.model.Transaction;
import name.abuchen.portfolio.money.CurrencyConverter;
import name.abuchen.portfolio.money.Money;
import name.abuchen.portfolio.money.MutableMoney;

/** What the savings plans amount to per month, when each books next and what it has booked so far. */
public final class PlanReports {

    /** Booked on time so far: the next execution is still ahead. */
    static final String UPCOMING = "UPCOMING";
    /** The next execution is today or up to one interval ago. */
    static final String DUE = "DUE";
    /** More than one interval overdue. PP cannot pause or end a plan, so this is what an abandoned one looks like. */
    static final String DORMANT = "DORMANT";

    private static final BigDecimal WEEKS_PER_MONTH =
        new BigDecimal("365.25").divide(BigDecimal.valueOf(7 * 12), MathContext.DECIMAL64);

    private PlanReports() {}

    public static PlansOverview overview(String fileId, Client client, String filter, String requestedCurrency,
                                         LocalDate today) {
        String normalized = ClientViews.normalizeFilter(filter);
        String currency = ClientViews.resolveCurrency(client, requestedCurrency);
        CurrencyConverter converter = ClientViews.createConverter(client, currency);
        Predicate<InvestmentPlan> selected = ClientViews.planFilter(client, normalized);

        List<PlanOverviewItem> items = new ArrayList<>();
        List<PlanMonthlyTotal> totals = new ArrayList<>();
        for (InvestmentPlan.Type type : InvestmentPlan.Type.values()) {
            MutableMoney sum = MutableMoney.of(currency);
            int active = 0;
            for (InvestmentPlan plan : client.getPlans()) {
                if (plan.getPlanType() != type || !selected.test(plan)) continue;
                PlanState state = PlanOps.state(plan);
                String status = status(plan, state.nextExecution(), today);
                Money monthly = state.currency() == null ? null
                    : converter.convert(today, Money.of(state.currency(), monthlyAmount(plan.getAmount(), plan.getInterval())));
                if (monthly != null && !DORMANT.equals(status)) {
                    sum.add(monthly);
                    active++;
                }
                items.add(item(client, plan, state, status, monthly, converter));
            }
            if (active > 0) totals.add(new PlanMonthlyTotal(type.name(), PpNumberUtil.money(sum.toMoney()), active));
        }
        items.sort(Comparator.comparing((PlanOverviewItem i) -> DORMANT.equals(i.status()))
            .thenComparing(i -> i.plan().nextExecution(), Comparator.nullsLast(Comparator.naturalOrder()))
            .thenComparing(i -> i.plan().name(), Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER)));
        return new PlansOverview(fileId, normalized, currency, totals, items);
    }

    private static PlanOverviewItem item(Client client, InvestmentPlan plan, PlanState state, String status,
                                         Money monthly, CurrencyConverter converter) {
        return new PlanOverviewItem(state,
            plan.getPortfolio() != null ? plan.getPortfolio().getName() : null,
            plan.getAccount() != null ? plan.getAccount().getName() : null,
            status,
            monthly != null ? PpNumberUtil.money(monthly) : null,
            state.currency() == null ? null
                : PpNumberUtil.money(booked(plan, ClientViews.createConverter(client, state.currency()))),
            PpNumberUtil.money(booked(plan, converter)));
    }

    /** All bookings of the plan, each converted at the rate of its day. */
    private static Money booked(InvestmentPlan plan, CurrencyConverter converter) {
        MutableMoney sum = MutableMoney.of(converter.getTermCurrency());
        for (Transaction tx : plan.getTransactions()) {
            sum.add(converter.convert(tx.getDateTime().toLocalDate(), tx.getMonetaryAmount()));
        }
        return sum.toMoney();
    }

    /** Not abandoned, see {@link #DORMANT}. */
    public static boolean isActive(InvestmentPlan plan, LocalDate today) {
        return !DORMANT.equals(status(plan, PlanOps.state(plan).nextExecution(), today));
    }

    static String status(InvestmentPlan plan, LocalDate next, LocalDate today) {
        if (next == null) return DORMANT;
        if (next.isAfter(today)) return UPCOMING;
        int interval = plan.getInterval();
        LocalDate following = interval < InvestmentPlan.WEEKS_THRESHOLD ? next.plusMonths(interval)
            : next.plusWeeks(interval - InvestmentPlan.WEEKS_THRESHOLD);
        return following.isBefore(today) ? DORMANT : DUE;
    }

    /** {@code amount} per execution spread over an average month. PP has no such figure. */
    static long monthlyAmount(long amount, int interval) {
        BigDecimal perExecution = BigDecimal.valueOf(amount);
        BigDecimal monthly = interval < InvestmentPlan.WEEKS_THRESHOLD
            ? perExecution.divide(BigDecimal.valueOf(Math.max(1, interval)), MathContext.DECIMAL64)
            : perExecution.multiply(WEEKS_PER_MONTH)
                .divide(BigDecimal.valueOf(Math.max(1, interval - InvestmentPlan.WEEKS_THRESHOLD)), MathContext.DECIMAL64);
        return monthly.setScale(0, RoundingMode.HALF_UP).longValue();
    }
}
