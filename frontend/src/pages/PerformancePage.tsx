import { useTranslation } from 'react-i18next';
import { PerformanceCalculation } from '@/components/domain/PerformanceCalculation';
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
    </Page>
  );
}
