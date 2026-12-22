import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { todayIsoDate } from '@/lib/dates';

/** Bars per month, quarter or year, or the years compared. */
export type EarningsView = 'monthly' | 'quarterly' | 'annual' | 'compare';
export const EARNINGS_VIEWS: readonly EarningsView[] = ['monthly', 'quarterly', 'annual', 'compare'];
/** Years in the comparison: more lines cannot be told apart on a phone. */
const COMPARED_YEARS = 5;

/** Earnings of the period, or for the comparison of whole years up to its end: half a year would not compare. */
export function useEarningsOf(view: EarningsView) {
  const { dateRange } = usePortfolio();
  const year = Number((dateRange.to ?? todayIsoDate()).slice(0, 4));
  return useDividendsQuery(view === 'compare' ? { from: `${year - COMPARED_YEARS}-12-31`, to: dateRange.to } : dateRange);
}
