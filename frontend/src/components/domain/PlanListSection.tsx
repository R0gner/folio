import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { PlanOverviewItem } from '@/api/types';
import { PlanStatusBadge } from '@/components/domain/PlanStatusBadge';
import { PageSection } from '@/components/layout/Page';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePlansOverviewQuery } from '@/hooks/useQueries';
import { formatCurrency, formatDate } from '@/lib/format';
import { planInterval, planSubject } from '@/lib/plans';
import { planPath } from '@/lib/routes';

/** Savings plans by next booking; dormant ones in a block of their own below. A row opens the plan. */
export function PlanListSection() {
  const { t } = useTranslation();
  const { filter } = usePortfolio();
  const query = usePlansOverviewQuery();
  return (
    <QueryState
      query={query}
      loading={
        <PageSection>
          <ListSkeleton rows={4} className="p-3.5" />
        </PageSection>
      }
    >
      {({ plans }) => {
        const dormant = plans.filter((p) => p.status === 'DORMANT');
        const active = plans.filter((p) => p.status !== 'DORMANT');
        return (
          <>
            {(active.length > 0 || dormant.length === 0) && (
              <PageSection>
                <PlanList plans={active} emptyTitle={t(filter === 'all' ? 'data.plans.none' : 'plans.empty')} />
              </PageSection>
            )}
            {dormant.length > 0 && (
              <PageSection detached title={t('plans.dormantTitle')} aside={t('plans.count', { count: dormant.length })}>
                <p className="px-3.5 pb-3 md:px-5 text-xs text-fg-muted">{t('plans.dormantHint')}</p>
                <PlanList plans={dormant} />
              </PageSection>
            )}
          </>
        );
      }}
    </QueryState>
  );
}

function PlanList({ plans, emptyTitle }: { plans: readonly PlanOverviewItem[]; emptyTitle?: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const navigate = useNavigate();
  const columns = useMemo<DataTableColumn<PlanOverviewItem>[]>(
    () => [
      {
        id: 'name',
        header: t('data.plans.name'),
        fill: true,
        cell: ({ plan }) => (
          <>
            <div className="font-medium text-fg truncate">{plan.name}</div>
            <div className="text-xs text-fg-muted truncate">{planSubject(plan, t)}</div>
          </>
        ),
      },
      {
        id: 'account',
        secondary: true,
        header: t('plans.account'),
        cellClassName: 'text-xs text-fg-muted max-w-[200px] truncate',
        cell: (item) => [item.portfolioName, item.accountName].filter(Boolean).join(' · '),
      },
      { id: 'interval', header: t('plans.interval'), cellClassName: 'text-fg-muted whitespace-nowrap', cell: ({ plan }) => planInterval(plan, t) },
      {
        id: 'last',
        secondary: true,
        header: t('plans.last'),
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: ({ plan }) => formatDate(plan.lastExecution, locale),
      },
      {
        id: 'next',
        header: t('plans.next'),
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: ({ plan, status }) => (
          <span className="inline-flex items-center gap-2">
            {formatDate(plan.nextExecution, locale)}
            {status === 'DUE' && <PlanStatusBadge status={status} />}
          </span>
        ),
      },
      {
        id: 'amount',
        header: t('data.plans.amount'),
        align: 'right',
        cellClassName: 'tabular-nums font-medium whitespace-nowrap',
        cell: ({ plan }) => formatCurrency(plan.amount, plan.currency, locale),
      },
      {
        id: 'booked',
        header: t('plans.booked'),
        align: 'right',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: ({ plan, bookedTotal }) => formatCurrency(bookedTotal, plan.currency, locale),
      },
    ],
    [t, locale],
  );
  return (
    <PagedList
      rows={plans}
      columns={columns}
      rowType="object"
      getRowKey={({ plan }) => plan.name}
      getRowHref={({ plan }) => planPath(plan.name)}
      onRowClick={({ plan }) => navigate(planPath(plan.name))}
      getRowAriaLabel={({ plan }) =>
        [plan.name, planInterval(plan, t), formatCurrency(plan.amount, plan.currency, locale)].join(' ')
      }
      emptyTitle={emptyTitle}
      renderMobileRow={({ plan, status, bookedTotal }) => ({
        main: (
          <>
            <div className="text-sm font-medium text-fg truncate">{plan.name}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-fg-muted tabular-nums">
              {status === 'DUE' && <PlanStatusBadge status={status} className="text-[10px] px-1.5 py-0" />}
              <span className="truncate">
                {[plan.nextExecution && formatDate(plan.nextExecution, locale), planInterval(plan, t)].filter(Boolean).join(' · ')}
              </span>
            </div>
          </>
        ),
        aside: (
          <>
            <div className="text-sm font-semibold tabular-nums text-fg">{formatCurrency(plan.amount, plan.currency, locale)}</div>
            <div className="text-[11px] text-fg-muted tabular-nums">
              {t('plans.bookedShort', { amount: formatCurrency(bookedTotal, plan.currency, locale) })}
            </div>
          </>
        ),
      })}
    />
  );
}
