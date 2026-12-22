import { useId, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { EarningsCalendarCell } from '@/api/types';
import { CalendarAmount } from '@/components/domain/CalendarAmount';
import { ShowMaxEarnings } from '@/components/domain/ShowMax';
import { PageSection } from '@/components/layout/Page';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import { calendarAmountFormats } from '@/lib/calendarFormat';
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
export function EarningsCalendar() {
  const { t } = useTranslation();
  const { currency, locale, dateRange } = usePortfolio();
  const idPrefix = useId();
  const dividendsQuery = useDividendsQuery(dateRange);
  const data = dividendsQuery.data;
  const activeCurrency = data?.currency ?? currency;

  // Phone: only the newest year starts expanded; older years and Total stay collapsed until tapped.
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const newestYearId = data?.calendar.years[0] ? String(data.calendar.years[0].year) : null;

  const isRowOpen = (id: string) => (id in toggled ? toggled[id] : id === newestYearId);
  const toggleRow = (id: string) => setToggled((prev) => ({ ...prev, [id]: !isRowOpen(id) }));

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

  const calendar = data?.calendar;
  const formats = useMemo(() => {
    const years = calendar?.years ?? [];
    const months = [...(calendar?.monthTotals ?? []), ...years.flatMap((y) => y.months)].map((c) => c.gross);
    return calendarAmountFormats(months, [calendar?.grandGross ?? 0, ...years.map((y) => y.gross)], activeCurrency, locale);
  }, [calendar, activeCurrency, locale]);

  const columns = useMemo<DataTableColumn<CalendarTableRow>[]>(() => {
    const monthCols: DataTableColumn<CalendarTableRow>[] = MONTHS.map((m, idx) => ({
      id: `m-${m}`,
      header: formatShortMonth(m, locale),
      align: 'right',
      headerClassName: 'text-[11px] xl:text-xs',
      cellClassName: 'whitespace-nowrap tabular-nums text-[11px] xl:text-xs tracking-tight xl:tracking-normal',
      cell: (row) => {
        const cell = row.months[idx];
        if (!cell || cell.paymentsCount === 0) {
          return <span className="text-fg-subtle">—</span>;
        }
        return (
          <div>
            <CalendarAmount
              value={cell.gross}
              currency={activeCurrency}
              format={formats.month}
              className={cn(row.isTotal ? 'font-semibold' : 'font-medium', amountTone(cell.gross))}
            />
            <div className="text-[10px] xl:text-[11px] text-fg-muted">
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
        headerClassName: 'w-12 xl:w-16 text-[11px] xl:text-xs',
        cellClassName: 'font-semibold tabular-nums whitespace-nowrap text-[11px] xl:text-xs',
        cell: (row) => row.label,
      },
      ...monthCols,
      {
        id: 'total',
        header: t('dividends.total'),
        align: 'right',
        headerClassName: 'w-[4.5rem] xl:w-24 text-[11px] xl:text-xs',
        cellClassName: 'whitespace-nowrap tabular-nums font-semibold text-[11px] xl:text-xs tracking-tight xl:tracking-normal',
        cell: (row) => (
          <div>
            <CalendarAmount value={row.gross} currency={activeCurrency} format={formats.total} className={amountTone(row.gross)} />
            <div className="text-[10px] xl:text-[11px] font-normal text-fg-muted">
              {t('dividends.countShort', { count: row.paymentsCount })}
            </div>
          </div>
        ),
      },
    ];
  }, [activeCurrency, locale, t, formats]);

  const renderMobileRow = (row: CalendarTableRow) => {
    const open = isRowOpen(row.id);
    const panelId = `${idPrefix}-${row.id}`;
    return {
      main: (
        <div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => toggleRow(row.id)}
            className="w-full min-h-11 -my-2.5 py-2.5 flex items-center justify-between gap-2 text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 rounded-md"
          >
            <span className="text-sm font-semibold text-fg tabular-nums">{row.label}</span>
            <span className="inline-flex items-center gap-2 tabular-nums">
              <span className="text-xs text-fg-muted">
                {t('dividends.countShort', { count: row.paymentsCount })}
              </span>
              <span className={cn('text-sm font-semibold', amountTone(row.gross))}>
                {formatCurrency(row.gross, activeCurrency, locale)}
              </span>
              <ChevronDown
                className={cn('h-4 w-4 text-fg-subtle shrink-0 transition-transform duration-150', open && 'rotate-180')}
                aria-hidden="true"
              />
            </span>
          </button>
          {open && (
            <div id={panelId} className="grid grid-cols-3 gap-x-2 gap-y-1.5 pt-2.5 pb-0.5">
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
                    {hasPayments ? (
                      <CalendarAmount
                        value={cell.gross}
                        currency={activeCurrency}
                        format={formats.phone}
                        className={cn('text-xs truncate font-medium', amountTone(cell.gross))}
                      />
                    ) : (
                      <div className="text-xs text-fg-subtle">—</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ),
    };
  };

  if (!data) return <ListSkeleton className="px-3.5 pb-3.5 md:px-5 md:pb-5" />;
  return (
    <PagedList
      rows={rows}
      columns={columns}
      getRowKey={(row) => row.id}
      getRowClassName={(row) => (row.isTotal ? 'bg-surface-subtle' : undefined)}
      renderMobileRow={renderMobileRow}
      rowType="display"
      emptyTitle={t('dividends.empty')}
      emptyAction={<ShowMaxEarnings has={(d) => d.calendar.years.length > 0} />}
      borderedTop
      compact
      fixedLayout
    />
  );
}

/** The calendar on the earnings page, with the number of payments. */
export function EarningsCalendarSection() {
  const { t } = useTranslation();
  const count = useDividendsQuery(usePortfolio().dateRange).data?.calendar.grandCount ?? 0;
  return (
    <PageSection title={t('dividends.calendarTitle')} aside={count > 0 ? t('dividends.paymentsSummary', { count }) : undefined}>
      <EarningsCalendar />
    </PageSection>
  );
}
