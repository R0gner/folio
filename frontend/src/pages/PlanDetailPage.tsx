import { useEffect } from 'react';
import { ArrowRight } from 'lucide-react';
import { Navigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { KpiCard } from '@/components/domain/KpiCard';
import { PlanBookingsSection } from '@/components/domain/PlanBookingsSection';
import { PlanStatusBadge } from '@/components/domain/PlanStatusBadge';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { CardContent } from '@/components/ui/Card';
import { DetailFields } from '@/components/ui/DetailSheet';
import { EmptyState, ListSkeleton, QueryError } from '@/components/ui/QueryState';
import { useOpenSection, useOpenSecurity } from '@/hooks/useAppNavigation';
import { useEditActions } from '@/hooks/useEditActions';
import { useMovedPlans } from '@/hooks/useMovedPlans';
import { usePageActions } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePlansOverviewQuery } from '@/hooks/useQueries';
import { formatCurrency, formatDate } from '@/lib/format';
import { planInterval, planSubject } from '@/lib/plans';
import { planPath } from '@/lib/routes';

/** One savings plan: when it books, what it has booked so far and every booking. */
export function PlanDetailPage() {
  const { t } = useTranslation();
  const { name = '' } = useParams<{ name: string }>();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const query = usePlansOverviewQuery('all');
  const data = query.data;
  const item = data?.plans.find((p) => p.plan.name === name);
  // Back from the mask: the address still has the name the plan had before it was renamed or deleted there.
  const movedPlans = useMovedPlans();
  const moved = data && !item ? movedPlans.find(name, data.plans.map((p) => p.plan)) : undefined;
  const openSection = useOpenSection();
  const deleted = moved === null;
  useEffect(() => {
    if (deleted) openSection('/plans');
  }, [deleted, openSection]);
  usePageActions(useEditActions(item ? { kind: 'plans', selected: name } : { kind: 'plans' }));

  if (query.isError) {
    return (
      <Page>
        <PageHeader variant="detail" title="" />
        <QueryError query={query} />
      </Page>
    );
  }
  if (moved) return <Navigate to={planPath(moved)} replace />;
  if (!item) {
    const missing = data && !deleted;
    return (
      <Page>
        <PageHeader variant="detail" title={missing ? name : ''} loading={!missing} />
        <PageSection>{missing ? <EmptyState title={t('data.plans.notFound')} /> : <ListSkeleton className="p-3.5" />}</PageSection>
      </Page>
    );
  }

  const { plan } = item;
  const money = (value: number | null | undefined) => formatCurrency(value, plan.currency, locale);
  const { securityUuid } = plan;
  return (
    <Page>
      <PageHeader
        variant="detail"
        title={plan.name}
        actionsLayout="stack"
        adornment={<PlanStatusBadge status={item.status} />}
        subtitle={<p className="text-xs text-fg-muted mt-0.5">{[planSubject(plan, t), planInterval(plan, t)].join(' · ')}</p>}
        actions={
          securityUuid ? (
            <Button variant="secondary" size="sm" onClick={() => openSecurity(securityUuid)}>
              {t('sheet.toSecurity')}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          ) : undefined
        }
      />
      <section
        aria-label={plan.name}
        className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4"
      >
        <KpiCard
          label={t('data.plans.amount')}
          value={money(plan.amount)}
          subValue={t('plans.monthly', { amount: formatCurrency(item.monthlyAmount, data?.currency, locale) })}
        />
        <KpiCard label={t('plans.booked')} value={money(item.bookedTotal)} subValue={t('data.plans.bookings', { count: plan.transactionCount })} />
        <KpiCard label={t('plans.next')} value={formatDate(plan.nextExecution, locale)} subValue={planInterval(plan, t)} />
        <KpiCard label={t('plans.last')} value={formatDate(plan.lastExecution, locale)} />
      </section>
      <PlanBookingsSection plan={plan.name} />
      <PageSection detached title={t('plans.details')}>
        <CardContent className="pt-0 pb-2 md:pb-3">
          <DetailFields
            fields={[
              { label: t('data.plans.type'), value: t(`data.plans.types.${plan.type}`, { defaultValue: plan.type }) },
              { label: t('transactions.security'), value: plan.securityName },
              { label: t('transactions.portfolio'), value: item.portfolioName },
              { label: t('transactions.cashAccount'), value: item.accountName },
              { label: t('data.plans.start'), value: formatDate(plan.start, locale) },
              { label: t('transactions.fees'), value: plan.fees ? money(plan.fees) : null },
              { label: t('transactions.taxes'), value: plan.taxes ? money(plan.taxes) : null },
              { label: t('plans.booking'), value: t(plan.autoGenerate ? 'plans.auto' : 'plans.manual') },
              { label: t('sheet.note'), value: plan.note },
            ]}
          />
        </CardContent>
      </PageSection>
    </Page>
  );
}
