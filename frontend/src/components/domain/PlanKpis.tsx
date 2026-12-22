import { useTranslation } from 'react-i18next';
import { KpiCard } from '@/components/domain/KpiCard';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePlansOverviewQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { formatCurrency } from '@/lib/format';

/** What the active savings plans book per month, one figure per kind of plan. */
export function PlanKpis() {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { data, isError } = usePlansOverviewQuery();
  // The list below says what went wrong.
  if (data ? data.totals.length === 0 : isError) return null;
  const totals = data?.totals ?? [];
  return (
    <section
      aria-label={t('plans.title')}
      className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
    >
      {!data && <KpiCard label={t('plans.perMonth.PURCHASE_OR_DELIVERY')} value="" loading className="max-md:col-span-2" />}
      {totals.map((total, i) => (
        <KpiCard
          key={total.type}
          label={t(`plans.perMonth.${total.type}`)}
          value={formatCurrency(total.monthlyAmount, data?.currency, locale)}
          subValue={t('plans.count', { count: total.planCount })}
          // An odd number of cards leaves no hole on phones.
          className={cn(i === 0 && totals.length % 2 === 1 && 'max-md:col-span-2')}
        />
      ))}
    </section>
  );
}
