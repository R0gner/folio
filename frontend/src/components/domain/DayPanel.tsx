import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { LiveDay } from '@/api/types';
import { DayChart } from '@/components/charts/DayChart';
import type { PriceScrubStore } from '@/components/charts/priceScrub';
import { KpiCard } from '@/components/domain/KpiCard';
import { QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useDayCurveQuery, useSecurityDayQuery, type DayView } from '@/hooks/useDayView';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useContributorsQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { localDay } from '@/lib/dates';
import {
  areAmountsHidden,
  formatCompactAxis,
  formatCurrency,
  formatPercent,
  formatPercentAxis,
  formatPrice,
  formatPriceAxis,
  formatTime,
} from '@/lib/format';
import { hoursOfCourse } from '@/lib/liveQuotes';

const NAMES_SHOWN = 3;

function CurveSkeleton() {
  return (
    <div className="px-2.5 py-2 md:px-0">
      <Skeleton className="h-[240px] w-full" />
    </div>
  );
}

/** How the selection got to its change of the day, as value or return. */
export function PortfolioDayCurve({ view, mode, className }: { view: DayView; mode: 'percent' | 'value'; className: string }) {
  const { t } = useTranslation();
  const query = useDayCurveQuery(view.available);
  if (view.loading) return <CurveSkeleton />;
  return (
    <QueryState
      query={query}
      loading={<CurveSkeleton />}
      isEmpty={(d) => d.points.length === 0 || d.previousValue === null}
      emptyTitle={t('overview.noData')}
    >
      {(data) => <Curve data={data} mode={mode} className={cn(className, query.isPlaceholderData && 'opacity-80')} />}
    </QueryState>
  );
}

function Curve({ data, mode, className }: { data: LiveDay; mode: 'percent' | 'value'; className: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { points, currency, withoutCurve } = data;
  const percent = mode === 'percent';
  const chartPoints = useMemo(
    () => points.map((p) => ({ time: p.time, value: percent ? p.changePct : p.value })),
    [points, percent],
  );
  const formatAxis = useCallback(
    (value: number) => (percent ? formatPercentAxis(value, locale) : formatCompactAxis(value, currency, locale, true)),
    [percent, currency, locale],
  );
  const popup = useCallback(
    (index: number) => {
      const point = points[index];
      const pct = formatPercent(point.changePct, locale, { signed: true, isRatio: true });
      if (areAmountsHidden(locale)) return { value: pct };
      const change = formatCurrency(point.change, currency, locale, { signed: true });
      return percent
        ? { value: pct, detail: change }
        : { value: formatCurrency(point.value, currency, locale), detail: `${change} (${pct})` };
    },
    [points, percent, currency, locale],
  );
  const names = withoutCurve.slice(0, NAMES_SHOWN).map((s) => s.name);
  if (withoutCurve.length > NAMES_SHOWN) names.push(`+${withoutCurve.length - NAMES_SHOWN}`);
  return (
    <>
      <DayChart
        points={chartPoints}
        baseline={percent ? 0 : (data.previousValue ?? 0)}
        baselineLabel={t('day.previousClose')}
        formatAxis={formatAxis}
        popup={popup}
        ariaLabel={t('overview.performanceChart')}
        className={className}
      />
      {names.length > 0 && (
        <p className="px-2.5 pt-1 text-xs text-fg-muted md:px-0" title={withoutCurve.map((s) => s.name).join(', ')}>
          {t('day.withoutCurve', { names: names.join(', ') })}
        </p>
      )}
    </>
  );
}

/** The prices of a security through the day; the scrubbed one shows in the page's price headline. */
export function SecurityDayCurve({
  uuid,
  name,
  view,
  store,
  className,
}: {
  uuid: string | undefined;
  name: string;
  view: DayView;
  store: PriceScrubStore;
  className: string;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const query = useSecurityDayQuery(uuid, view.available);
  const bars = query.data?.bars;
  const currency = query.data?.quote?.currency;
  const points = useMemo(() => bars?.map((b) => ({ time: b.time, value: b.price })) ?? [], [bars]);
  const formatAxis = useCallback((value: number) => formatPriceAxis(value, currency, locale, true), [currency, locale]);
  const onScrub = useCallback(
    (index: number | null) => {
      const bar = index === null ? undefined : bars?.[index];
      store.set(bar && index !== null ? { index, date: localDay(bar.time), time: bar.time, close: bar.price, markers: [] } : null);
    },
    [bars, store],
  );
  if (view.loading) return <CurveSkeleton />;
  return (
    <QueryState query={query} loading={<CurveSkeleton />} isEmpty={(d) => d.bars.length === 0} emptyTitle={t('instrument.noPrices')}>
      {(d) => (
        <DayChart
          points={points}
          baseline={d.previousClose ?? d.bars[0].price}
          baselineLabel={d.previousClose === null ? '' : t('day.previousClose')}
          {...hoursOfCourse(d, d.bars[d.bars.length - 1].time)}
          formatAxis={formatAxis}
          onScrub={onScrub}
          ariaLabel={`${name} ${t('instrument.priceHistory')}`}
          className={className}
        />
      )}
    </QueryState>
  );
}

/** What a security contributed to the day, and between which prices it was traded. */
export function SecurityDayFigures({ uuid, view, held }: { uuid: string; view: DayView; held: boolean }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const data = useSecurityDayQuery(uuid, view.available).data;
  const contributors = useContributorsQuery(view.day, held && Boolean(view.day));
  const own = contributors.data?.contributors.find((c) => c.securityUuid === uuid);
  const currency = data?.quote?.currency;
  const hasRange = data && data.low !== null && data.high !== null;
  if (!held && !hasRange) return null;
  return (
    <section aria-label={t('timeframes.1D')} className="grid auto-cols-fr grid-flow-col gap-px bg-border border-b border-border md:bg-transparent md:border-none md:gap-4">
      {held && (
        <KpiCard
          label={t('day.contribution')}
          value={formatCurrency(own?.gain, contributors.data?.currency, locale, { signed: true })}
          subValue={own ? formatPercent(own.ttwror, locale, { signed: true, isRatio: true }) : undefined}
          trend={own && own.gain !== 0 ? (own.gain > 0 ? 'positive' : 'negative') : 'neutral'}
          loading={contributors.isPending}
        />
      )}
      {hasRange && (
        <KpiCard
          label={t('day.range')}
          value={`${formatPrice(data.low, currency, locale)} – ${formatPrice(data.high, currency, locale)}`}
          subValue={
            data.opensAt && data.closesAt
              ? t('day.hours', { from: formatTime(data.opensAt, locale), to: formatTime(data.closesAt, locale) })
              : undefined
          }
        />
      )}
    </section>
  );
}
