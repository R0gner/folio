import { useId, useMemo, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { CalculationItem, CalculationLine } from '@/api/types';
import { FigureInfo } from '@/components/domain/FigureInfo';
import { ShowMaxPerformance } from '@/components/domain/ShowMax';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailSheet, RowSheet } from '@/components/ui/DetailSheet';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { useOpenAccount, useOpenSecurity } from '@/hooks/useAppNavigation';
import { usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePerformanceCalculationQuery } from '@/hooks/useQueries';
import { useRowSheet } from '@/hooks/useRowSheet';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate } from '@/lib/format';

type LineType = CalculationLine['type'];
/** A value on a day, not a change: no sign, no colour. */
const VALUES: readonly LineType[] = ['INITIAL_VALUE', 'FINAL_VALUE'];
/** Changes the value without being a gain or a loss. */
const NEUTRAL: readonly LineType[] = ['TRANSFERS', 'DIFFERENCE'];
const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

const ROW = 'flex w-full items-center gap-2 px-3.5 md:px-5 text-left';
const PRESSABLE =
  'cursor-pointer hover:bg-surface-hover active:bg-surface-hover transition-colors focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent';

function tone(type: LineType, amount: number): string {
  if (VALUES.includes(type) || NEUTRAL.includes(type)) return 'text-fg';
  return amount > 0 ? 'text-positive' : amount < 0 ? 'text-negative' : 'text-fg-muted';
}

/**
 * From the initial to the final value of the selected period, like PP's "Performance calculation": every line
 * opens to the securities, accounts or bookings behind it.
 */
export function PerformanceCalculation() {
  const { t } = useTranslation();
  const { currency: selectedCurrency, locale } = usePortfolio();
  const query = usePerformanceCalculationQuery();
  // Kept while moving to a security and back.
  const [expanded, setExpanded] = usePersistentState<string[]>('folio.performance.expanded', [], { isValid: isStringList });
  const sheet = useRowSheet<CalculationItem>();
  const currency = query.data?.currency ?? selectedCurrency;

  const toggle = (type: string) =>
    setExpanded(expanded.includes(type) ? expanded.filter((x) => x !== type) : [...expanded, type]);

  return (
    <QueryState
      query={query}
      loading={<ListSkeleton rows={9} rowClassName="h-9" className="px-3.5 pb-3.5 md:px-5 md:pb-5" />}
      isEmpty={(d) => d.lines.every((line) => line.amount === 0 && line.items.length === 0)}
      emptyTitle={t('performance.empty')}
      emptyAction={<ShowMaxPerformance />}
      errorClassName="p-3.5 md:px-5 md:pb-5 md:pt-0"
    >
      {(data) => (
        <>
          <ul
            className={cn(
              'border-t border-border divide-y divide-border transition-opacity duration-150',
              query.isPlaceholderData && 'opacity-80',
            )}
          >
            {data.lines.map((line) => (
              <Line
                key={line.type}
                line={line}
                day={line.type === 'INITIAL_VALUE' ? data.from : line.type === 'FINAL_VALUE' ? data.to : undefined}
                currency={currency}
                open={expanded.includes(line.type)}
                onToggle={() => toggle(line.type)}
                onOpenBookings={sheet.open}
              >
                {/* The figure the overview shows; the lines above it add up to it. */}
                {line.type === 'CURRENCY_GAINS' && (
                  <li className={cn(ROW, 'min-h-11 py-2 bg-surface-subtle')}>
                    <span className="w-4 shrink-0" aria-hidden="true" />
                    <span className="flex flex-1 min-w-0 items-center gap-1.5 text-sm font-semibold text-fg">
                      {t('overview.totalGain')}
                      <FigureInfo figures={['absoluteGain']} />
                    </span>
                    <span className={cn('text-sm font-semibold tabular-nums whitespace-nowrap', tone(line.type, data.absoluteGain))}>
                      {formatCurrency(data.absoluteGain, currency, locale, { signed: true })}
                    </span>
                    <span className="w-4 shrink-0" aria-hidden="true" />
                  </li>
                )}
              </Line>
            ))}
          </ul>
          <RowSheet sheet={sheet}>
            {(item, open, close) => <BookingsSheet item={item} currency={currency} open={open} onClose={close} />}
          </RowSheet>
        </>
      )}
    </QueryState>
  );
}

/** A gap of a few cents comes from adding rounded amounts, not from exchange rates or missing shares. */
const ROUNDING = 0.1;

function Line({
  line,
  day,
  currency,
  open,
  onToggle,
  onOpenBookings,
  children,
}: {
  line: CalculationLine;
  day?: Parameters<typeof formatDate>[0];
  currency: string;
  open: boolean;
  onToggle: () => void;
  onOpenBookings: (item: CalculationItem) => void;
  /** Rows that follow the line. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const panelId = useId();
  const isValue = VALUES.includes(line.type);
  const expandable = line.items.some((item) => item.amount !== 0 || Boolean(item.currencyGain) || item.bookings.length > 0);
  const Chevron = open ? ChevronDown : ChevronRight;

  const content = (
    <>
      <span className="w-4 shrink-0 text-fg-subtle" aria-hidden="true">
        {expandable && <Chevron className="h-4 w-4" />}
      </span>
      <span className="flex-1 min-w-0">
        <span className={cn('block text-sm text-fg', isValue ? 'font-semibold' : 'font-medium')}>
          {t(`performance.line.${line.type}`)}
        </span>
        {day && <span className="block text-xs text-fg-muted tabular-nums">{formatDate(day, locale)}</span>}
        {line.type === 'DIFFERENCE' && (
          <span className="block text-xs text-fg-muted">
            {t(Math.abs(line.amount) < ROUNDING ? 'performance.roundingHint' : 'performance.differenceHint')}
          </span>
        )}
      </span>
      <span
        className={cn('text-sm tabular-nums whitespace-nowrap', isValue ? 'font-semibold' : 'font-medium', tone(line.type, line.amount))}
      >
        {formatCurrency(line.amount, currency, locale, { signed: !isValue })}
      </span>
      {/* The entries below open something and have an arrow here: all amounts end in one line. */}
      <span className="w-4 shrink-0" aria-hidden="true" />
    </>
  );

  return (
    <>
      <li>
        {expandable ? (
          <button type="button" aria-expanded={open} aria-controls={panelId} onClick={onToggle} className={cn(ROW, 'min-h-11 py-2', PRESSABLE)}>
            {content}
          </button>
        ) : (
          <div className={cn(ROW, 'min-h-11 py-2')}>{content}</div>
        )}
        {expandable && open && (
          <ul id={panelId} className="pb-1.5">
            {line.items.map((item) => (
              <Item key={item.uuid ?? item.name ?? item.kind} type={line.type} item={item} currency={currency} onOpenBookings={onOpenBookings} />
            ))}
          </ul>
        )}
      </li>
      {children}
    </>
  );
}

function Item({
  type,
  item,
  currency,
  onOpenBookings,
}: {
  type: LineType;
  item: CalculationItem;
  currency: string;
  onOpenBookings: (item: CalculationItem) => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const openAccount = useOpenAccount();
  const { uuid } = item;

  let onOpen: (() => void) | undefined;
  if (uuid && item.kind === 'SECURITY') onOpen = () => openSecurity(uuid);
  else if (uuid && item.kind === 'ACCOUNT') onOpen = () => openAccount(uuid);
  else if (item.bookings.length > 0) onOpen = () => onOpenBookings(item);

  const content = (
    <>
      <span className="flex-1 min-w-0 pl-6">
        <span className="block text-sm text-fg truncate">{item.name ?? t(`performance.item.${item.kind}`)}</span>
        {item.currencyGain !== null && (
          <span className="block text-xs text-fg-muted tabular-nums">
            {t('performance.ofWhichCurrency', { amount: formatCurrency(item.currencyGain, currency, locale, { signed: true }) })}
          </span>
        )}
      </span>
      <span className={cn('text-sm tabular-nums whitespace-nowrap', tone(type, item.amount))}>
        {formatCurrency(item.amount, currency, locale, { signed: !VALUES.includes(type) })}
      </span>
      <span className="w-4 shrink-0 text-fg-subtle" aria-hidden="true">
        {onOpen && <ChevronRight className="h-4 w-4" />}
      </span>
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button type="button" onClick={onOpen} className={cn(ROW, 'min-h-9 tap:min-h-11 py-1', PRESSABLE)}>
          {content}
        </button>
      ) : (
        <div className={cn(ROW, 'min-h-9 tap:min-h-11 py-1')}>{content}</div>
      )}
    </li>
  );
}

type CalculationBooking = CalculationItem['bookings'][number];

function BookingsSheet({
  item,
  currency,
  open,
  onClose,
}: {
  item: CalculationItem | null;
  currency: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const rows = useMemo(() => (item?.bookings ?? []).map((booking, i) => ({ booking, key: String(i) })), [item]);
  const columns = useMemo<DataTableColumn<{ booking: CalculationBooking; key: string }>[]>(
    () => [
      {
        id: 'booking',
        header: t('performance.booking'),
        fill: true,
        cell: ({ booking }) => (
          <div className="min-w-0">
            <div className="text-sm text-fg truncate">{booking.securityName ?? booking.accountName}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-xs text-fg-muted tabular-nums">
              {formatDate(booking.date, locale)}
              <TransactionBadge type={booking.type} compact />
            </div>
          </div>
        ),
      },
      {
        id: 'amount',
        header: t('performance.amount'),
        align: 'right',
        cellClassName: 'whitespace-nowrap tabular-nums font-medium text-fg',
        cell: ({ booking }) => formatCurrency(booking.amount, currency, locale, { signed: true }),
      },
    ],
    [t, locale, currency],
  );
  return (
    <DetailSheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={item ? t(`performance.item.${item.kind}`) : ''}
      subtitle={item ? formatCurrency(item.amount, currency, locale, { signed: true }) : undefined}
    >
      <PagedList rows={rows} columns={columns} getRowKey={(row) => row.key} rowType="display" compact />
    </DetailSheet>
  );
}
