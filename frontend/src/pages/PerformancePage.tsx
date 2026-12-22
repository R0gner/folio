import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Contributors } from '@/components/domain/Contributors';
import { FigureInfo } from '@/components/domain/FigureInfo';
import { MonthlyReturns } from '@/components/domain/MonthlyReturns';
import { PerformanceCalculation } from '@/components/domain/PerformanceCalculation';
import { Risk } from '@/components/domain/Risk';
import { SecurityPerformanceSection } from '@/components/domain/SecurityPerformance';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Wealth } from '@/components/domain/Wealth';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { monthlyShareModel } from '@/components/share/monthlyShareModel';
import { useShareImage } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useMonthlyReturnsQuery } from '@/hooks/useQueries';
import { shareSubtitle } from '@/lib/shareImage/subtitle';

/** How the result of a period came about. Each section stands on its own (period and filter from `usePortfolio`). */
export function PerformancePage() {
  const { t } = useTranslation();
  const { filter, locale } = usePortfolio();
  const { data } = useMonthlyReturnsQuery();
  const shareModel = useMemo(
    () =>
      data?.years.some((year) => year.total !== null)
        ? monthlyShareModel(data, shareSubtitle({ from: data.from, to: data.to, filter }, t, locale), t)
        : null,
    [data, filter, t, locale],
  );
  useShareImage(shareModel);
  return (
    <Page>
      <PageHeader title={t('performance.title')} actions={<TimeframeBar className="w-full md:w-auto" />} />
      <PageSection title={t('performance.calculation')}>
        <PerformanceCalculation />
      </PageSection>
      <PageSection title={t('performance.wealth.title')} detached>
        <Wealth />
      </PageSection>
      <PageSection title={t('performance.monthly')} info={<FigureInfo figures={['ttwror']} />} aside={t('performance.monthlyHint')} detached>
        <MonthlyReturns />
      </PageSection>
      <PageSection title={t('performance.risk')} aside={t('performance.riskHint')} detached>
        <Risk />
      </PageSection>
      <PageSection
        title={t('performance.contributors')}
        info={<FigureInfo figures={['securityGain', 'ttwror']} ofSecurity />}
        aside={t('performance.contributorsHint')}
        detached
      >
        <Contributors />
      </PageSection>
      <SecurityPerformanceSection />
    </Page>
  );
}
