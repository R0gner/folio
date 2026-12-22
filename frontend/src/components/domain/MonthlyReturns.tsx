import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MonthlyReturnsResponse } from '@/api/types';
import { PERCENT_TEXT } from '@/components/domain/PriceChange';
import { ShowMaxPerformance } from '@/components/domain/ShowMax';
import { Button } from '@/components/ui/Button';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useMonthlyReturnsQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { formatPercent, formatShortMonth, percentSign } from '@/lib/format';
import { formatCellPercent, monthTint } from '@/lib/monthlyReturns';

type YearReturns = MonthlyReturnsResponse['years'][number];
const MONTHS = Array.from({ length: 12 }, (_, i) => i);
/** Years shown before "Show all"; one more is shown rather than hidden behind a button. */
const YEARS = 6;

function tintColor(value: number | null): string | undefined {
  const tint = monthTint(value);
  return tint ? `color-mix(in srgb, var(--folio-${tint.tone}) ${Math.round(tint.strength * 100)}%, transparent)` : undefined;
}

/**
 * Heatmap of the monthly returns with the return of each year, newest year first. One table for every width: in a
 * narrow container a year becomes a block of two lines with six months, so the numbers stay readable without
 * scrolling sideways. The explicit roles keep it a table for screen readers although the rows are then a grid.
 */
export function MonthlyReturns() {
  const { t } = useTranslation();
  const query = useMonthlyReturnsQuery();
  return (
    <QueryState
      query={query}
      loading={<ListSkeleton rows={4} rowClassName="h-9" className="px-3.5 pb-3.5 md:px-5 md:pb-5" />}
      isEmpty={(d) => d.years.every((year) => year.total === null && year.months.every((month) => month === null))}
      emptyTitle={t('performance.monthlyEmpty')}
      emptyAction={<ShowMaxPerformance />}
      errorClassName="p-3.5 md:px-5 md:pb-5 md:pt-0"
    >
      {(data) => <Heatmap years={data.years} stale={query.isPlaceholderData} />}
    </QueryState>
  );
}

function Heatmap({ years, stale }: { years: YearReturns[]; stale: boolean }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const [all, setAll] = useState(false);
  const newestFirst = [...years].reverse();
  const cut = !all && years.length > YEARS + 1;
  const shown = cut ? newestFirst.slice(0, YEARS) : newestFirst;
  const wideCell = '@[41rem]:table-cell @[41rem]:text-center';

  return (
    <div className={cn('@container px-3.5 pb-3.5 md:px-5 md:pb-5 transition-opacity duration-150', stale && 'opacity-80')}>
      {/* folio-allow raw-table: a matrix of months and years, not a list of rows */}
      <table role="table" className="block w-full table-fixed border-separate border-spacing-0.5 tabular-nums @[41rem]:table">
        <caption className="sr-only">{t('performance.monthly')}</caption>
        <thead role="rowgroup" className="sr-only @[41rem]:not-sr-only @[41rem]:table-header-group">
          <tr role="row">
            <th role="columnheader" scope="col" className="w-12 pb-1 text-left text-xs font-medium text-fg-muted">
              {t('performance.year')}
            </th>
            {MONTHS.map((month) => (
              <th key={month} role="columnheader" scope="col" className="pb-1 text-center text-xs font-medium text-fg-muted">
                {formatShortMonth(month + 1, locale)}
              </th>
            ))}
            <th role="columnheader" scope="col" className="w-18 pb-1 text-right text-xs font-medium text-fg-muted">
              {t('performance.yearTotal')}
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="block space-y-4 @[41rem]:table-row-group">
          {shown.map(({ year, months, total }) => (
            <tr key={year} role="row" className="grid grid-cols-6 gap-0.5 @[41rem]:table-row">
              <th
                role="rowheader"
                scope="row"
                className="col-span-3 self-center pb-1 text-left text-sm font-semibold text-fg @[41rem]:pb-0"
              >
                {year}
              </th>
              {months.map((value, month) => (
                <td
                  key={month}
                  role="cell"
                  style={{ backgroundColor: tintColor(value) }}
                  title={value === null ? undefined : formatPercent(value, locale, { isRatio: true, signed: true })}
                  className={cn(
                    'rounded-sm py-1.5 text-center text-xs whitespace-nowrap @[41rem]:h-9 @[41rem]:py-0',
                    wideCell,
                    value === null ? 'text-fg-subtle' : 'text-fg',
                    value !== null && percentSign(value, 1) === 0 && 'bg-surface-subtle',
                  )}
                >
                  <span className="block text-[11px] text-fg/80 @[41rem]:hidden" aria-hidden="true">
                    {formatShortMonth(month + 1, locale)}
                  </span>
                  {value === null ? '—' : formatCellPercent(value, locale)}
                </td>
              ))}
              {/* Last in the row for the wide table and screen readers, beside the year in the narrow one. */}
              <td
                role="cell"
                title={total === null ? undefined : formatPercent(total, locale, { isRatio: true, signed: true })}
                className={cn(
                  'order-first col-start-4 col-span-3 row-start-1 self-center pb-1 text-right text-sm font-semibold whitespace-nowrap @[41rem]:pb-0',
                  PERCENT_TEXT[percentSign(total, 1)],
                )}
              >
                {total === null
                  ? '—'
                  : formatCellPercent(total, locale, true)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {years.length > YEARS + 1 && (
        <Button variant="ghost" size="sm" className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>
          {t(all ? 'performance.showFewer' : 'performance.showAllYears')}
        </Button>
      )}
    </div>
  );
}
