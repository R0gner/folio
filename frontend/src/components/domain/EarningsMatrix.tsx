import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarAmount } from '@/components/domain/CalendarAmount';
import { ShowMaxEarnings } from '@/components/domain/ShowMax';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { ListHeader } from '@/components/ui/ListHeader';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton } from '@/components/ui/QueryState';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery, usePrefetchSecurity } from '@/hooks/useQueries';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { FROM_TABLET, FROM_WIDE } from '@/lib/breakpoints';
import { calendarAmountFormats } from '@/lib/calendarFormat';
import { securityPath } from '@/lib/routes';
import { cn } from '@/lib/cn';
import { earningsMatrix, type MatrixPeriod, type MatrixRow } from '@/lib/earningsMatrix';
import { formatCurrency, formatShortMonth } from '@/lib/format';

const FIELDS = ['name', 'total'] as const;
type MatrixSortField = (typeof FIELDS)[number];
const COMPARATORS: Record<MatrixSortField, Comparator<MatrixRow>> = {
  name: byText((r) => r.name),
  total: byNumber((r) => r.total),
};
const BY_TOTAL_DESC: Comparator<MatrixRow> = (a, b) => b.total - a.total;
/** Columns that fit beside the name: from the tablet width, and on a wide screen. */
const TABLET_COLUMNS = 6;
const WIDE_COLUMNS = 12;

const tone = (value: number) => (value < 0 ? 'text-negative' : 'text-positive');

/**
 * Gross earnings per security and year, or per month of one year, with interest and the total below. A table where
 * its columns fit; otherwise each security lists only the periods in which it paid, so nothing scrolls sideways.
 */
export function EarningsMatrix({ period }: { period: MatrixPeriod }) {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const fromTablet = useMediaQuery(FROM_TABLET);
  const wide = useMediaQuery(FROM_WIDE);
  const openSecurity = useOpenSecurity();
  const prefetchSecurity = usePrefetchSecurity();
  const { data } = useDividendsQuery(dateRange);
  const activeCurrency = data?.currency ?? currency;
  const matrix = useMemo(() => (data ? earningsMatrix(data, period) : null), [data, period]);

  const sort = useSortState<MatrixSortField>({
    fields: FIELDS,
    initial: 'total',
    ascending: ['name'],
    persistKey: 'folio.dividends.matrixSort',
  });
  const securities = useSortedRows(matrix?.securities, sort, COMPARATORS, BY_TOTAL_DESC);
  const rows = useMemo(() => [...securities, ...(matrix?.summary ?? [])], [securities, matrix]);

  const formats = useMemo(
    () => calendarAmountFormats(rows.flatMap((r) => r.cells.filter((v) => v !== null)), rows.map((r) => r.total), activeCurrency, locale),
    [rows, activeCurrency, locale],
  );
  const labels = useMemo(
    () => (matrix?.columns ?? []).map((c) => (period === 'years' ? String(c) : formatShortMonth(c, locale))),
    [matrix, period, locale],
  );
  const nameOf = (row: MatrixRow) =>
    row.name ?? t(row.kind === 'interest' ? 'dividends.interestLabel' : 'dividends.total');

  if (!data) return <ListSkeleton className="px-3.5 pb-3.5 md:px-5 md:pb-5" />;

  const table = labels.length <= (wide ? WIDE_COLUMNS : fromTablet ? TABLET_COLUMNS : 0);
  const columns: DataTableColumn<MatrixRow>[] = [
    {
      id: 'name',
      header: t('dividends.security'),
      sortKey: 'name',
      headerClassName: labels.length > TABLET_COLUMNS ? 'w-44' : 'w-[30%]',
      cell: (row) => <div className={cn('truncate text-fg', row.kind === 'total' ? 'font-semibold' : 'font-medium')}>{nameOf(row)}</div>,
    },
    ...labels.map((label, i): DataTableColumn<MatrixRow> => ({
      id: label,
      header: label,
      align: 'right',
      cellClassName: 'whitespace-nowrap tabular-nums text-[11px]',
      cell: ({ cells, kind }) => {
        const value = cells[i];
        return value === null ? (
          <span className="text-fg-subtle">—</span>
        ) : (
          <CalendarAmount
            value={value}
            currency={activeCurrency}
            format={formats.month}
            className={cn(tone(value), kind === 'total' && 'font-semibold')}
          />
        );
      },
    })),
    {
      id: 'total',
      header: t('dividends.total'),
      align: 'right',
      sortKey: 'total',
      headerClassName: 'w-28',
      cellClassName: 'whitespace-nowrap tabular-nums font-semibold',
      cell: (row) => <CalendarAmount value={row.total} currency={activeCurrency} format={formats.total} className={tone(row.total)} />,
    },
  ];

  return (
    <>
      {!fromTablet && (
        <ListHeader
          className="border-t border-b-0 border-border"
          sticky={false}
          summary={t('list.sort')}
          sort={{
            state: sort,
            options: [
              { value: 'total', label: t('dividends.total') },
              { value: 'name', label: t('dividends.security') },
            ],
          }}
        />
      )}
      <PagedList
        rows={rows}
        columns={columns}
        layout={table ? 'table' : 'cards'}
        getRowKey={(row) => row.id}
        getRowClassName={(row) => (row.kind === 'total' ? 'bg-surface-subtle' : undefined)}
        renderMobileRow={(row) => ({
          main: (
            // Rows without a target keep the room of the chevron, so the amounts line up.
            <div className={row.kind === 'security' ? undefined : 'pr-[1.375rem]'}>
              <div className="flex items-baseline justify-between gap-3">
                <span className={cn('min-w-0 truncate text-sm text-fg', row.kind === 'total' ? 'font-semibold' : 'font-medium')}>
                  {nameOf(row)}
                </span>
                <span className={cn('text-sm font-semibold tabular-nums whitespace-nowrap', tone(row.total))}>
                  {formatCurrency(row.total, activeCurrency, locale)}
                </span>
              </div>
              <ul className="mt-1 grid grid-cols-3 gap-x-4 gap-y-0.5 sm:grid-cols-6">
                {row.cells.map(
                  (value, i) =>
                    value !== null && (
                      <li key={labels[i]} className="flex items-baseline justify-between gap-1.5 text-xs tabular-nums whitespace-nowrap">
                        <span className="text-fg-muted">{labels[i]}</span>
                        <CalendarAmount value={value} currency={activeCurrency} format={formats.month} className="text-fg" />
                      </li>
                    ),
                )}
              </ul>
            </div>
          ),
        })}
        sort={sort}
        rowType="aggregate"
        isRowClickable={(row) => row.kind === 'security'}
        getRowHref={(row) => securityPath(row.id, 'dividends')}
        onRowClick={(row) => openSecurity(row.id, 'dividends')}
        prefetchRow={(row) => prefetchSecurity(row.id)}
        getRowAriaLabel={nameOf}
        emptyTitle={t('dividends.empty')}
        emptyAction={<ShowMaxEarnings has={(d) => d.calendar.years.length > 0} />}
        borderedTop
        compact
        fixedLayout
      />
    </>
  );
}
