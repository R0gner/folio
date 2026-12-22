import { useTranslation } from 'react-i18next';
import { Contributors } from '@/components/domain/Contributors';
import { MonthlyReturns } from '@/components/domain/MonthlyReturns';
import { PerformanceCalculation } from '@/components/domain/PerformanceCalculation';
import { SecurityPerformanceSection } from '@/components/domain/SecurityPerformance';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';

/** How the result of a period came about. Each section stands on its own (period and filter from `usePortfolio`). */
export function PerformancePage() {
  const { t } = useTranslation();
  return (
    <Page>
      <PageHeader title={t('performance.title')} actions={<TimeframeBar className="w-full md:w-auto" />} />
      <PageSection title={t('performance.calculation')}>
        <PerformanceCalculation />
      </PageSection>
      <PageSection title={t('performance.monthly')} aside={t('performance.monthlyHint')} detached>
        <MonthlyReturns />
      </PageSection>
      <PageSection title={t('performance.contributors')} aside={t('performance.contributorsHint')} detached>
        <Contributors />
      </PageSection>
      <SecurityPerformanceSection />
    </Page>
  );
}
