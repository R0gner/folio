import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { EarningsCalendarCell } from '@/api/types';
import { PageSection } from '@/components/layout/Page';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';
import { formatCurrency, formatShortMonth } from '@/lib/format';

interface CalendarTableRow {
  id: string;
  label: string;
  isTotal: boolean;
  months: EarningsCalendarCell[];
  gross: number;
  paymentsCount: number;
}

const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;

function amountTone(value: number): string {
  if (value > 0) return 'text-positive';
  if (value < 0) return 'text-negative';
  return 'text-fg';
}

/** Year x Month payment calendar with per-year, per-month and grand totals computed by the backend. */
export function EarningsCalendarSection() {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;

  const rows = useMemo<CalendarTableRow[]>(() => {
    const calendar = data?.calendar;
    if (!calendar || calendar.years.length === 0) return [];
    const list: CalendarTableRow[] = calendar.years.map((row) => ({
      id: String(row.year),
      label: String(row.year),
      isTotal: false,
      months: row.months,
      gross: row.gross,
      paymentsCount: row.paymentsCount,
    }));
    if (calendar.years.length > 1) {
      list.push({
        id: 'total',
        label: t('dividends.total'),
        isTotal: true,
        months: calendar.monthTotals,
        gross: calendar.grandGross,
        paymentsCount: calendar.grandCount,
      });
    }
    return list;
  }, [data?.calendar, t]);

  const columns = useMemo<DataTableColumn<CalendarTableRow>[]>(() => {
    const monthCols: DataTableColumn<CalendarTableRow>[] = MONTHS.map((m, idx) => ({
      id: `m-${m}`,
      header: formatShortMonth(m, locale),
      align: 'right',
      cellClassName: 'whitespace-nowrap tabular-nums',
      cell: (row) => {
        const cell = row.months[idx];
        if (!cell || cell.paymentsCount === 0) {
          return <span className="text-fg-subtle">—</span>;
        }
        return (
          <div>
            <div className={cn(row.isTotal ? 'font-semibold' : 'font-medium', amountTone(cell.gross))}>
              {formatCurrency(cell.gross, activeCurrency, locale)}
            </div>
            <div className="text-[11px] text-fg-muted">
              {t('dividends.countShort', { count: cell.paymentsCount })}
            </div>
          </div>
        );
      },
    }));

    return [
      {
        id: 'year',
        header: t('dividends.year'),
        headerClassName: 'sticky left-0 z-10 bg-surface-subtle',
        cellClassName: 'sticky left-0 z-10 bg-surface group-[.is-total]/row:bg-surface-subtle font-semibold tabular-nums whitespace-nowrap',
        cell: (row) => row.label,
      },
      ...monthCols,
      {
        id: 'total',
        header: t('dividends.total'),
        align: 'right',
        headerClassName: 'bg-surface-subtle',
        cellClassName: 'whitespace-nowrap tabular-nums font-semibold',
        cell: (row) => (
          <div>
            <div className={amountTone(row.gross)}>{formatCurrency(row.gross, activeCurrency, locale)}</div>
            <div className="text-[11px] font-normal text-fg-muted">
              {t('dividends.countShort', { count: row.paymentsCount })}
            </div>
          </div>
        ),
      },
    ];
  }, [activeCurrency, locale, t]);

  const renderMobileRow = (row: CalendarTableRow) => ({
    main: (
      <div className="space-y-2 py-0.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm font-semibold text-fg tabular-nums">{row.label}</span>
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-xs text-fg-muted">
              {t('dividends.countShort', { count: row.paymentsCount })}
            </span>
            <span className={cn('text-sm font-semibold', amountTone(row.gross))}>
              {formatCurrency(row.gross, activeCurrency, locale)}
            </span>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-x-2 gap-y-1.5">
          {MONTHS.map((m, idx) => {
            const cell = row.months[idx];
            const hasPayments = cell && cell.paymentsCount > 0;
            return (
              <div
                key={m}
                className={cn(
                  'rounded-md px-2 py-1 tabular-nums',
                  row.isTotal ? 'bg-surface/70' : 'bg-surface-subtle/60',
                )}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] text-fg-muted">
                  <span>{formatShortMonth(m, locale)}</span>
                  {hasPayments && <span>{t('dividends.countShort', { count: cell.paymentsCount })}</span>}
                </div>
                <div className={cn('text-xs truncate', hasPayments ? cn('font-medium', amountTone(cell.gross)) : 'text-fg-subtle')}>
                  {hasPayments ? formatCurrency(cell.gross, activeCurrency, locale) : '—'}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    ),
  });

  const aside = data && data.calendar.grandCount > 0
    ? t('dividends.paymentsSummary', { count: data.calendar.grandCount })
    : undefined;

  return (
    <PageSection title={t('dividends.calendarTitle')} aside={aside}>
      {data ? (
        <PagedList
          rows={rows}
          columns={columns}
          getRowKey={(row) => row.id}
          getRowClassName={(row) => (row.isTotal ? 'is-total bg-surface-subtle' : undefined)}
          renderMobileRow={renderMobileRow}
          rowType="display"
          emptyTitle={t('dividends.empty')}
          borderedTop
          compact
        />
      ) : (
        <ListSkeleton className="px-3.5 pb-3.5 md:px-5 md:pb-5" />
      )}
    </PageSection>
  );
}
