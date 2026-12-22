import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CostsResponse, DividendsResponse, InstrumentDetailResponse } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/QueryState';
import { pastPeriodEnd, timeframeToDateRange, usePortfolio } from '@/hooks/usePortfolioContext';
import {
  useCostsQuery,
  useDividendsQuery,
  useHoldingsQuery,
  useInstrumentAtMaxQuery,
  useTransactionsTotalQuery,
} from '@/hooks/useQueries';

/**
 * The way on from a period without data, for `emptyAction` and `EmptyState action`: "Show Max" when the whole
 * time has some. Rendered only where something is empty, so only then the whole time is asked for.
 */
function ShowMax({ children }: { children: (button: ReactNode) => ReactNode }) {
  const { t } = useTranslation();
  const { timeframe, setTimeframe, ownPeriod } = usePortfolio();
  // A tile with a period of its own does not follow the period of the app.
  if (timeframe === 'MAX' || ownPeriod) return null;
  return children(
    <Button variant="secondary" size="sm" onClick={() => setTimeframe('MAX')}>
      {t('timeframes.showMax')}
    </Button>,
  );
}

function WhenEarnings({ has, children }: { has: (data: DividendsResponse) => boolean; children: ReactNode }) {
  const { data } = useDividendsQuery(timeframeToDateRange('MAX'));
  return data && has(data) ? children : null;
}

export function ShowMaxEarnings({ has }: { has: (data: DividendsResponse) => boolean }) {
  return <ShowMax>{(button) => <WhenEarnings has={has}>{button}</WhenEarnings>}</ShowMax>;
}

function WhenCosts({ kind, has, children }: { kind: 'fees' | 'taxes'; has: (data: CostsResponse) => boolean; children: ReactNode }) {
  const { data } = useCostsQuery(kind, timeframeToDateRange('MAX'));
  return data && has(data) ? children : null;
}

export function ShowMaxCosts({ kind, has }: { kind: 'fees' | 'taxes'; has: (data: CostsResponse) => boolean }) {
  return <ShowMax>{(button) => <WhenCosts kind={kind} has={has}>{button}</WhenCosts>}</ShowMax>;
}

function WhenSecurity({ uuid, has, children }: { uuid: string | undefined; has: (data: InstrumentDetailResponse) => boolean; children: ReactNode }) {
  const { data } = useInstrumentAtMaxQuery(uuid);
  return data && has(data) ? children : null;
}

export function ShowMaxOfSecurity({ uuid, has }: { uuid: string | undefined; has: (data: InstrumentDetailResponse) => boolean }) {
  return <ShowMax>{(button) => <WhenSecurity uuid={uuid} has={has}>{button}</WhenSecurity>}</ShowMax>;
}

function WhenBooked({ children }: { children: ReactNode }) {
  return useTransactionsTotalQuery(true).data ? children : null;
}

/** For reports on the whole selection (performance, risk): it has bookings at some time. */
export function ShowMaxPerformance() {
  return <ShowMax>{(button) => <WhenBooked>{button}</WhenBooked>}</ShowMax>;
}

/** A chart of the selection without anything to draw. */
export function NoPerformance() {
  const { t } = useTranslation();
  const { timeframe } = usePortfolio();
  return <EmptyState title={t(timeframe === 'MAX' ? 'overview.noData' : 'performance.monthlyEmpty')} action={<ShowMaxPerformance />} />;
}

function WhenHeld({ children }: { children: ReactNode }) {
  return useHoldingsQuery().data?.holdings.length ? children : null;
}

/** No positions; for a period that ends in the past those of its last day are meant. */
export function NoHoldings() {
  const { t } = useTranslation();
  const { filter, dateRange } = usePortfolio();
  if (pastPeriodEnd(dateRange)) {
    return <EmptyState title={t('holdings.noneAtPeriodEnd')} action={<ShowMax>{(button) => <WhenHeld>{button}</WhenHeld>}</ShowMax>} />;
  }
  return <EmptyState title={t(filter !== 'all' ? 'holdings.empty' : 'holdings.none')} />;
}
