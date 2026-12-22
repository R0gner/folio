import { useTranslation } from 'react-i18next';
import { DividendBarChart, type EarningsGroupMode } from '@/components/charts/DividendBarChart';
import { PageSection } from '@/components/layout/Page';
import { CardContent, CardTitle } from '@/components/ui/Card';
import { QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';

const GROUP_MODES: readonly EarningsGroupMode[] = ['monthly', 'quarterly', 'annual'] as const;

/** Earnings bar chart switching between monthly, quarterly and annual buckets. */
export function EarningsChartSection() {
  const { t } = useTranslation();
  const { currency, dateRange } = usePortfolio();
  const [groupMode, setGroupMode] = usePersistentState<EarningsGroupMode>('folio.dividends.group', 'monthly', {
    isValid: isOneOf(GROUP_MODES),
  });
  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;
  const hasInterest = (data?.totalInterest ?? 0) !== 0;

  return (
    <PageSection
      className="overflow-visible"
      title={
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle>{t('dividends.chartTitle')}</CardTitle>
          <div className="flex items-center gap-3 text-xs text-fg-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-positive" aria-hidden="true" />
              {t('dividends.dividendsLabel')}
            </span>
            {hasInterest && (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-accent" aria-hidden="true" />
                {t('dividends.interestLabel')}
              </span>
            )}
          </div>
        </div>
      }
      aside={
        <SegmentedControl
          value={groupMode}
          onValueChange={setGroupMode}
          ariaLabel={t('dividends.chartTitle')}
          options={[
            { value: 'monthly', label: t('dividends.monthly') },
            { value: 'quarterly', label: t('dividends.quarterly') },
            { value: 'annual', label: t('dividends.annual') },
          ]}
        />
      }
    >
      <CardContent
        className={`px-1 pb-2.5 md:px-4 md:pb-4 transition-opacity duration-150 ${
          dividendsQuery.isPlaceholderData ? 'opacity-80' : 'opacity-100'
        }`}
      >
        <QueryState
          query={dividendsQuery}
          loading={<Skeleton className="h-[260px] w-full mx-2 md:mx-0" />}
          isEmpty={(d) => d.byMonth.length === 0 && d.byYear.length === 0}
          emptyTitle={t('dividends.empty')}
        >
          {(d) => (
            <DividendBarChart
              mode={groupMode}
              byMonth={d.byMonth}
              byQuarter={d.byQuarter}
              byYear={d.byYear}
              currency={activeCurrency}
              className="h-[250px] sm:h-[300px]"
            />
          )}
        </QueryState>
      </CardContent>
    </PageSection>
  );
}
