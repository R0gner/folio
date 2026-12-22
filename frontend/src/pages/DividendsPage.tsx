import { Coins, CreditCard, Receipt } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { CostByAccountSection } from '@/components/domain/CostByAccountSection';
import { CostBySecuritySection } from '@/components/domain/CostBySecuritySection';
import { CostCalendarSection } from '@/components/domain/CostCalendarSection';
import { CostChartSection } from '@/components/domain/CostChartSection';
import { CostKpis } from '@/components/domain/CostKpis';
import { EarningsByAccountSection } from '@/components/domain/EarningsByAccountSection';
import { EarningsBySecuritySection } from '@/components/domain/EarningsBySecuritySection';
import { EarningsCalendarSection } from '@/components/domain/EarningsCalendarSection';
import { EarningsChartSection } from '@/components/domain/EarningsChartSection';
import { EarningsKpis } from '@/components/domain/EarningsKpis';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { QueryError } from '@/components/ui/QueryState';
import { useEditActions } from '@/hooks/useEditActions';
import { usePageActions } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCostsQuery, useDividendsQuery } from '@/hooks/useQueries';

const TABS = ['earnings', 'fees', 'taxes'] as const;
type DividendsTab = (typeof TABS)[number];

function resolveTab(raw: string | null): DividendsTab {
  return raw === 'fees' || raw === 'taxes' ? raw : 'earnings';
}

export function DividendsPage() {
  const { t } = useTranslation();
  const { dateRange } = usePortfolio();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = resolveTab(searchParams.get('tab'));
  const tabIndex = TABS.indexOf(activeTab);

  usePageActions(useEditActions({ kind: 'dividends' }));

  const dividendsQuery = useDividendsQuery(dateRange);
  const feesQuery = useCostsQuery('fees', dateRange, activeTab === 'fees');
  const taxesQuery = useCostsQuery('taxes', dateRange, activeTab === 'taxes');

  const setTab = (next: DividendsTab) => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === 'earnings') params.delete('tab');
        else params.set('tab', next);
        return params;
      },
      { replace: true },
    );
  };

  return (
    <Page>
      <PageHeader
        title={t('dividends.title')}
        actions={<TimeframeBar className="w-full md:w-auto" />}
        tabs={
          <PageTabs
            value={activeTab}
            onValueChange={setTab}
            ariaLabel={t('dividends.tabsLabel')}
            tabs={[
              { value: 'earnings', label: t('dividends.tabEarnings'), icon: Coins },
              { value: 'fees', label: t('dividends.tabFees'), icon: CreditCard },
              { value: 'taxes', label: t('dividends.tabTaxes'), icon: Receipt },
            ]}
          />
        }
      />

      <TabPanel index={tabIndex}>
        {activeTab === 'earnings' && (
          dividendsQuery.isError ? (
            <QueryError query={dividendsQuery} />
          ) : (
            <>
              <EarningsKpis />
              <EarningsChartSection />
              <EarningsCalendarSection />
              <EarningsBySecuritySection />
              <EarningsByAccountSection />
            </>
          )
        )}

        {activeTab === 'fees' && (
          feesQuery.isError ? (
            <QueryError query={feesQuery} />
          ) : (
            <>
              <CostKpis kind="fees" />
              <CostChartSection kind="fees" />
              <CostCalendarSection kind="fees" />
              <CostBySecuritySection kind="fees" />
              <CostByAccountSection kind="fees" />
            </>
          )
        )}

        {activeTab === 'taxes' && (
          taxesQuery.isError ? (
            <QueryError query={taxesQuery} />
          ) : (
            <>
              <CostKpis kind="taxes" />
              <CostChartSection kind="taxes" />
              <CostCalendarSection kind="taxes" />
              <CostBySecuritySection kind="taxes" />
              <CostByAccountSection kind="taxes" />
            </>
          )
        )}
      </TabPanel>
    </Page>
  );
}
