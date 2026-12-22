import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MonthlyReturnsResponse } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useMonthlyReturnsQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { formatMonthName, formatPercent, type SupportedLocale } from '@/lib/format';

type YearReturns = MonthlyReturnsResponse['years'][number];
const MONTHS = Array.from({ length: 12 }, (_, i) => i);
/** Years shown before "Show all"; one more is shown rather than hidden behind a button. */
const YEARS = 6;
/** A month of ±7 % gets the full tint. Fixed, so the same colour means the same return in every period and filter. */
const FULL_TINT = 0.07;

function tint(value: number | null): string | undefined {
  if (value === null || value === 0) return undefined;
  const strength = 6 + Math.min(Math.abs(value) / FULL_TINT, 1) * 34;
  return `color-mix(in srgb, var(--folio-${value > 0 ? 'positive' : 'negative'}) ${Math.round(strength)}%, transparent)`;
}

const cellPercent = (value: number, locale: SupportedLocale) =>
  formatPercent(value, locale, { isRatio: true, fractionDigits: Math.abs(value) >= 1 ? 0 : 1 });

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
                {formatMonthName(month, locale)}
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
                  style={{ backgroundColor: tint(value) }}
                  title={value === null ? undefined : formatPercent(value, locale, { isRatio: true, signed: true })}
                  className={cn(
                    'rounded-sm py-1.5 text-center text-xs font-medium whitespace-nowrap @[41rem]:font-normal @[41rem]:h-9 @[41rem]:py-0',
                    wideCell,
                    value === null ? 'text-fg-muted' : 'text-fg',
                    value === 0 && 'bg-surface-subtle',
                  )}
                >
                  <span className="block text-[11px] font-normal text-fg @[41rem]:hidden" aria-hidden="true">
                    {formatMonthName(month, locale)}
                  </span>
                  {value === null ? '—' : cellPercent(value, locale)}
                </td>
              ))}
              {/* Last in the row for the wide table and screen readers, beside the year in the narrow one. */}
              <td
                role="cell"
                title={total === null ? undefined : formatPercent(total, locale, { isRatio: true, signed: true })}
                className={cn(
                  'order-first col-start-4 col-span-3 row-start-1 self-center pb-1 text-right text-sm font-semibold whitespace-nowrap @[41rem]:pb-0',
                  total === null || total === 0 ? 'text-fg-muted' : total > 0 ? 'text-positive' : 'text-negative',
                )}
              >
                {total === null
                  ? '—'
                  : formatPercent(total, locale, { isRatio: true, signed: true, fractionDigits: Math.abs(total) >= 1 ? 0 : 1 })}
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
