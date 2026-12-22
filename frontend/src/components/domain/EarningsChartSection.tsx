import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DividendBarChart, type EarningsGroupMode } from '@/components/charts/DividendBarChart';
import { PageSection } from '@/components/layout/Page';
import { earningsShareModel } from '@/components/share/earningsShareModel';
import { CardContent, CardTitle } from '@/components/ui/Card';
import { QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { useShareImage } from '@/hooks/usePageActions';
import { isOneOf, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { shareSubtitle } from '@/lib/shareImage/subtitle';

const GROUP_MODES: readonly EarningsGroupMode[] = ['monthly', 'quarterly', 'annual'] as const;

/** What the bars stand for; interest only where the period has any. */
export function EarningsLegend() {
  const { t } = useTranslation();
  const { data } = useDividendsQuery(usePortfolio().dateRange);
  const hasInterest = (data?.totalInterest ?? 0) !== 0;
  return (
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
  );
}

/** Earnings of the period as bars per month, quarter or year. */
export function EarningsChart({ mode }: { mode: EarningsGroupMode }) {
  const { t } = useTranslation();
  const { dateRange } = usePortfolio();
  const query = useDividendsQuery(dateRange);
  return (
    <CardContent
      className={`px-1 pb-2.5 md:px-4 md:pb-4 transition-opacity duration-150 ${query.isPlaceholderData ? 'opacity-80' : 'opacity-100'}`}
    >
      <QueryState
        query={query}
        loading={<Skeleton className="h-[260px] w-full mx-2 md:mx-0" />}
        isEmpty={(d) => d.byMonth.length === 0 && d.byYear.length === 0}
        emptyTitle={t('dividends.empty')}
      >
        {(d) => (
          <DividendBarChart
            mode={mode}
            byMonth={d.byMonth}
            byQuarter={d.byQuarter}
            byYear={d.byYear}
            currency={d.currency}
            className="h-[250px] sm:h-[300px]"
          />
        )}
      </QueryState>
    </CardContent>
  );
}

/** The chart on the earnings page, with a switch between monthly, quarterly and annual bars. */
export function EarningsChartSection() {
  const { t } = useTranslation();
  const [groupMode, setGroupMode] = usePersistentState<EarningsGroupMode>('folio.dividends.group', 'monthly', {
    isValid: isOneOf(GROUP_MODES),
  });
  const { dateRange, filter, locale } = usePortfolio();
  const { data } = useDividendsQuery(dateRange);
  const shareModel = useMemo(
    () =>
      data && data.byYear.length > 0
        ? earningsShareModel(data, { mode: groupMode, subtitle: (lead) => shareSubtitle({ lead, from: data.from, to: data.to, filter }, t, locale) }, t)
        : null,
    [data, groupMode, filter, t, locale],
  );
  useShareImage(shareModel);
  return (
    <PageSection
      className="overflow-visible"
      title={
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle>{t('dividends.chartTitle')}</CardTitle>
          <EarningsLegend />
        </div>
      }
      aside={
        <SegmentedControl
          value={groupMode}
          onValueChange={setGroupMode}
          ariaLabel={t('dividends.chartTitle')}
          options={GROUP_MODES.map((value) => ({ value, label: t(`dividends.${value}`) }))}
        />
      }
    >
      <EarningsChart mode={groupMode} />
    </PageSection>
  );
}
