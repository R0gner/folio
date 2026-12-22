import { useTranslation } from 'react-i18next';
import { EarningsByAccountSection } from '@/components/domain/EarningsByAccountSection';
import { EarningsBySecuritySection } from '@/components/domain/EarningsBySecuritySection';
import { EarningsCalendarSection } from '@/components/domain/EarningsCalendarSection';
import { EarningsChartSection } from '@/components/domain/EarningsChartSection';
import { EarningsKpis } from '@/components/domain/EarningsKpis';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Page } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { QueryError } from '@/components/ui/QueryState';
import { useEditActions } from '@/hooks/useEditActions';
import { usePageActions } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';

export function DividendsPage() {
  const { t } = useTranslation();
  const { dateRange } = usePortfolio();
  usePageActions(useEditActions({ kind: 'dividends' }));
  const dividendsQuery = useDividendsQuery(dateRange);

  return (
    <Page>
      <PageHeader title={t('dividends.title')} actions={<TimeframeBar className="w-full md:w-auto" />} />

      {dividendsQuery.isError ? (
        <QueryError query={dividendsQuery} />
      ) : (
        <>
          <EarningsKpis />
          <EarningsChartSection />
          <EarningsCalendarSection />
          <EarningsBySecuritySection />
          <EarningsByAccountSection />
        </>
      )}
    </Page>
  );
}
