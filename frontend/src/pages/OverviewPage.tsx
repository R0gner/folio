import { useTranslation } from 'react-i18next';
import { AllocationPanel } from '@/components/domain/AllocationPanel';
import { OverviewKpis } from '@/components/domain/OverviewKpis';
import { PerformancePanel } from '@/components/domain/PerformancePanel';
import { TopHoldings } from '@/components/domain/TopHoldings';
import { YahooOfferNotice } from '@/components/domain/YahooOffer';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card } from '@/components/ui/Card';
import { QueryError } from '@/components/ui/QueryState';
import { useEditActions } from '@/hooks/useEditActions';
import { usePageActions } from '@/hooks/usePageActions';
import { useOverviewQuery } from '@/hooks/useQueries';

export function OverviewPage() {
  const { t } = useTranslation();
  const overviewQuery = useOverviewQuery();
  usePageActions(useEditActions({ kind: 'overview' }));

  if (overviewQuery.isError) {
    return (
      <Page>
        <PageHeader title={t('overview.title')} />
        <QueryError query={overviewQuery} />
      </Page>
    );
  }

  return (
    <Page className="space-y-3">
      <PageHeader title={t('overview.title')} />

      <YahooOfferNotice />

      {/* Total value, key figures and chart form one card. */}
      <section
        aria-label={t('overview.performanceChart')}
        className="bg-surface border-b border-border md:rounded-xl md:border overflow-hidden"
      >
        <OverviewKpis />
        <PerformancePanel />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-3 md:gap-5">
        <Card bleed className="lg:col-span-2">
          <AllocationPanel />
        </Card>
        <Card bleed className="lg:col-span-3">
          <TopHoldings />
        </Card>
      </div>
    </Page>
  );
}
