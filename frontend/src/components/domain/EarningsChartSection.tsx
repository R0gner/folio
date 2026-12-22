import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { DividendBarChart, type EarningsGroupMode } from '@/components/charts/DividendBarChart';
import { comparedYearColor } from '@/components/charts/chartTheme';
import { EarningsComparisonChart } from '@/components/charts/EarningsComparisonChart';
import { ShowMaxEarnings } from '@/components/domain/ShowMax';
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
import { EARNINGS_VIEWS, useEarningsOf, type EarningsView } from '@/hooks/useEarningsOf';
import { shareSubtitle } from '@/lib/shareImage/subtitle';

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
        emptyAction={<ShowMaxEarnings has={(d) => d.byYear.length > 0} />}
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

/** The years of the comparison with the colour of their lines. */
export function EarningsComparisonLegend() {
  const { data } = useEarningsOf('compare');
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-muted tabular-nums">
      {data?.calendar.years.map(({ year }, i) => (
        <span key={year} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: comparedYearColor(i) }} aria-hidden="true" />
          {year}
        </span>
      ))}
    </div>
  );
}

/** Running earnings of up to five years, each from January on. */
export function EarningsComparison() {
  const { t } = useTranslation();
  const query = useEarningsOf('compare');
  return (
    <CardContent
      className={`px-1 pb-2.5 md:px-4 md:pb-4 transition-opacity duration-150 ${query.isPlaceholderData ? 'opacity-80' : 'opacity-100'}`}
    >
      <QueryState
        query={query}
        loading={<Skeleton className="h-[260px] w-full mx-2 md:mx-0" />}
        isEmpty={(d) => d.calendar.years.length === 0}
        emptyTitle={t('dividends.empty')}
      >
        {(d) => <EarningsComparisonChart years={d.calendar.years} currency={d.currency} className="h-[250px] sm:h-[300px]" />}
      </QueryState>
    </CardContent>
  );
}

/** The chart on the earnings page: monthly, quarterly and annual bars, or the years compared. */
export function EarningsChartSection() {
  const { t } = useTranslation();
  const [view, setView] = usePersistentState<EarningsView>('folio.dividends.group', 'monthly', {
    isValid: isOneOf(EARNINGS_VIEWS),
  });
  // The shared image has bars only; the annual ones are the nearest to the comparison.
  const groupMode = view === 'compare' ? 'annual' : view;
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
          {view === 'compare' ? <EarningsComparisonLegend /> : <EarningsLegend />}
        </div>
      }
      aside={
        <SegmentedControl
          value={view}
          onValueChange={setView}
          ariaLabel={t('dividends.chartTitle')}
          options={EARNINGS_VIEWS.map((value) => ({ value, label: t(`dividends.${value}`) }))}
        />
      }
    >
      {view === 'compare' ? <EarningsComparison /> : <EarningsChart mode={groupMode} />}
    </PageSection>
  );
}
