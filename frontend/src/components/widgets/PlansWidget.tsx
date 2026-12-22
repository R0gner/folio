import { CalendarSync } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PlanStatusBadge } from '@/components/domain/PlanStatusBadge';
import { CompactRow } from '@/components/domain/SecurityRows';
import { EmptyState, ListSkeleton } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePlansOverviewQuery } from '@/hooks/useQueries';
import { formatCurrency, formatDate } from '@/lib/format';
import { planInterval } from '@/lib/plans';
import { planPath } from '@/lib/routes';
import { selectValue, type WidgetContentProps, type WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

const OPTIONS: WidgetDefinition['options'] = [
  {
    kind: 'select',
    key: 'count',
    labelKey: 'dashboards.options.count',
    choices: [3, 5, 10].map((count) => ({ value: String(count), labelKey: 'dashboards.options.plans', count })),
    fallback: '5',
  },
];

function PlansContent({ options, title, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { locale, filter } = usePortfolio();
  const { data } = usePlansOverviewQuery();
  const count = Number(selectValue({ options: OPTIONS }, options, 'count'));
  const plans = data?.plans.filter((p) => p.status !== 'DORMANT');
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      {!data || !plans ? (
        <ListSkeleton rows={count} className="px-3.5 pb-3.5 md:px-5" />
      ) : plans.length === 0 ? (
        <EmptyState title={t(data.plans.length > 0 ? 'plans.noneActive' : filter === 'all' ? 'data.plans.none' : 'plans.empty')} />
      ) : (
        <div className="pb-1 md:px-5 md:pb-3">
          <dl className="px-3.5 pb-2 md:px-0 space-y-0.5 text-xs text-fg-muted">
            {data.totals.map((total) => (
              <div key={total.type} className="flex justify-between gap-3">
                <dt className="truncate">{t(`plans.perMonth.${total.type}`)}</dt>
                <dd className="font-medium tabular-nums text-fg">{formatCurrency(total.monthlyAmount, data.currency, locale)}</dd>
              </div>
            ))}
          </dl>
          <div className="divide-y divide-border">
            {plans.slice(0, count).map(({ plan, status }) => (
              <CompactRow
                key={plan.name}
                to={planPath(plan.name)}
                name={plan.name}
                detail={[plan.nextExecution && formatDate(plan.nextExecution, locale), planInterval(plan, t)].filter(Boolean).join(' · ')}
                value={formatCurrency(plan.amount, plan.currency, locale)}
              >
                {status === 'DUE' && <PlanStatusBadge status={status} />}
              </CompactRow>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export const plansWidget: WidgetDefinition = {
  icon: CalendarSync,
  group: 'prices',
  widths: [4, 6, 8, 12],
  defaultWidth: 6,
  options: OPTIONS,
  placeholderClassName: 'min-h-[340px]',
  moreTo: '/plans',
  useReport: () => usePlansOverviewQuery(),
  Content: PlansContent,
};
