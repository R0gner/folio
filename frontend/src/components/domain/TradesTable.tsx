import { useMemo } from 'react';
import { ArrowRight, ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TradeGroup, TradeItem, TradeSortField } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailFields, DetailSheet, RowSheet } from '@/components/ui/DetailSheet';
import { useRowSheet } from '@/hooks/useRowSheet';
import { PagedList } from '@/components/ui/PagedList';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import type { SortState } from '@/hooks/useSort';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatDurationDays, formatIrr, formatPercent, formatShares } from '@/lib/format';
import { shareCountText } from '@/lib/shareCount';
import { formatTradeDuration, isAverageDuration } from '@/lib/tradeDuration';
import { UNASSIGNED_ID } from '@/lib/unassigned';

interface TradesTableProps {
  trades: TradeItem[];
  /** Shows the trades below the sums of their groups; every group opens and closes on its own. */
  groups?: readonly TradeGroup[] | null;
  currency: string;
  /** Security column and the sheet's "Zum Wertpapier" (off on the security's own page). */
  showSecurity?: boolean;
  /** Server-side sort (`useTradesQuery`); create with `useSortState({ fields: TRADE_SORT_FIELDS, ... })` from `@/api/types`. */
  sort: SortState<TradeSortField>;
  emptyTitle?: string;
  borderedTop?: boolean;
}

/** A group with its sums, or a trade; `weight` is the share of it that counts in the group it is listed in. */
type Row = { group: TradeGroup; trade?: undefined } | { group?: TradeGroup; trade: TradeItem; weight: number };

const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

function pnlTone(value: number): 'positive' | 'negative' | 'default' {
  return value > 0 ? 'positive' : value < 0 ? 'negative' : 'default';
}

/** The figures of a trade that a group has as well. */
/** A gain or loss in its colour. */
function Signed({ value, children }: { value: number | null; children: string }) {
  const tone = pnlTone(value ?? 0);
  return <span className={cn(tone === 'positive' && 'text-positive', tone === 'negative' && 'text-negative')}>{children}</span>;
}

function ProfitLoss({ of, currency }: { of: Pick<TradeItem, 'profitLoss' | 'returnPct'>; currency: string }) {
  const { locale } = usePortfolio();
  const tone = pnlTone(of.profitLoss);
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span
        className={cn(
          'text-sm md:text-xs font-semibold md:font-medium tabular-nums',
          tone === 'positive' ? 'text-positive' : tone === 'negative' ? 'text-negative' : 'text-fg md:text-fg-muted',
        )}
      >
        {formatCurrency(of.profitLoss, currency, locale, { signed: true })}
      </span>
      <Badge variant={tone} className="tabular-nums text-[10px] md:text-[11px] max-md:px-1.5 max-md:py-0">
        {formatPercent(of.returnPct, locale, { signed: true, isRatio: true })}
      </Badge>
    </div>
  );
}

function Irr({ value }: { value: number | null }) {
  const { locale } = usePortfolio();
  const isExtreme = value !== null && Number.isFinite(value) && Math.abs(value) >= 100;
  const exactTitle = isExtreme ? formatPercent(value, locale, { signed: true, isRatio: true }) : undefined;
  return <span title={exactTitle}>{formatIrr(value, locale)}</span>;
}

/** Depot, and how much of the trade counts in this group when its security belongs to several categories. */
function TradePlace({ trade, weight }: { trade: TradeItem; weight: number }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const share = weight !== 1 && t('holdings.partInCategory', { percent: formatPercent(weight, locale, { isRatio: true, fractionDigits: 0 }) });
  const parts = [trade.portfolioName, share].filter(Boolean);
  return parts.length > 0 && <div className="text-[11px] text-fg-muted truncate">{parts.join(' · ')}</div>;
}

function GroupName({ group, open }: { group: TradeGroup; open: boolean }) {
  const { t } = useTranslation();
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <div className="flex min-w-0 items-start gap-2">
      <Arrow className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
      <div className="min-w-0">
      <div className="text-sm font-semibold text-fg truncate">
        {group.id === UNASSIGNED_ID ? t('taxonomies.unassigned') : group.name}
      </div>
      <div className="text-[11px] text-fg-muted truncate">
        {[t('trades.count', { count: group.trades.length }), group.path.join(' › ')].filter(Boolean).join(' · ')}
      </div>
      </div>
    </div>
  );
}

export function TradesTable({
  trades,
  groups,
  currency,
  showSecurity = true,
  sort,
  emptyTitle,
  borderedTop = true,
}: TradesTableProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const sheet = useRowSheet<TradeItem>();
  // Kept while moving to a security and back.
  const [expanded, setExpanded] = usePersistentState<string[]>('folio.trades.expanded', [], { isValid: isStringList });

  const rows = useMemo<Row[]>(() => {
    if (!groups) return trades.map((trade) => ({ trade, weight: 1 }));
    const byId = new Map(trades.map((trade) => [trade.id, trade]));
    return groups.flatMap((group): Row[] => [
      { group },
      ...(expanded.includes(group.id) ? group.trades : []).flatMap(({ tradeId, weight }) => {
        const trade = byId.get(tradeId);
        return trade ? [{ group, trade, weight }] : [];
      }),
    ]);
  }, [trades, groups, expanded]);

  const toggle = (id: string) => setExpanded(expanded.includes(id) ? expanded.filter((x) => x !== id) : [...expanded, id]);

  const columns = useMemo<DataTableColumn<Row>[]>(
    () => [
      ...(showSecurity
        ? [
            {
              id: 'security',
              header: t('trades.security'),
              sortKey: 'security',
              fill: true,
              cell: (row: Row) =>
                row.trade ? (
                  <div className={cn(row.group && 'pl-6')}>
                    <div className="font-medium text-fg truncate">{row.trade.securityName}</div>
                    <TradePlace trade={row.trade} weight={row.weight} />
                  </div>
                ) : (
                  <GroupName group={row.group} open={expanded.includes(row.group.id)} />
                ),
            },
          ]
        : []),
      {
        id: 'status',
        header: t('trades.status'),
        cellClassName: 'whitespace-nowrap',
        cell: ({ trade: tr }) =>
          tr && (
            <Badge variant={tr.status === 'OPEN' ? 'accent' : 'default'}>
              {tr.status === 'OPEN' ? t('trades.statusOpen') : t('trades.statusClosed')}
            </Badge>
          ),
      },
      {
        id: 'entryDate',
        header: t('trades.start'),
        sortKey: 'entryDate',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: ({ trade: tr }) =>
          tr && <span title={formatDate(tr.entryDate, locale)}>{formatDate(tr.entryDate, locale, 'short')}</span>,
      },
      {
        id: 'exitDate',
        secondary: true,
        header: t('trades.end'),
        sortKey: 'exitDate',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: ({ trade: tr }) =>
          tr?.exitDate ? (
            <span title={formatDate(tr.exitDate, locale)}>{formatDate(tr.exitDate, locale, 'short')}</span>
          ) : (
            tr && '—'
          ),
      },
      {
        id: 'holdingPeriodDays',
        secondary: true,
        header: t('trades.duration'),
        align: 'right',
        sortKey: 'holdingPeriodDays',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: ({ trade, group }) =>
          trade ? formatTradeDuration(trade, locale) : formatDurationDays(group.averageHoldingPeriodDays, locale),
      },
      {
        id: 'shares',
        secondary: true,
        header: t('trades.shares'),
        align: 'right',
        sortKey: 'shares',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: ({ trade }) => trade && formatShares(trade.shares, locale),
      },
      {
        id: 'entryValue',
        secondary: true,
        header: t('trades.entryValue'),
        align: 'right',
        sortKey: 'entryValue',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: ({ trade, group }) => formatCurrency((trade ?? group).entryValue, trade?.currency || currency, locale),
      },
      {
        id: 'exitValue',
        header: t('trades.exitValue'),
        align: 'right',
        sortKey: 'exitValue',
        cellClassName: 'tabular-nums text-fg whitespace-nowrap',
        cell: ({ trade, group }) => formatCurrency((trade ?? group).exitValue, trade?.currency || currency, locale),
      },
      {
        id: 'profitLoss',
        header: t('trades.pnl'),
        align: 'right',
        sortKey: 'profitLoss',
        cellClassName: 'whitespace-nowrap',
        cell: ({ trade, group }) => <ProfitLoss of={trade ?? group} currency={trade?.currency || currency} />,
      },
      {
        id: 'irr',
        header: t('trades.irr'),
        align: 'right',
        sortKey: 'irr',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: ({ trade, group }) => <Irr value={(trade ?? group).irr} />,
      },
    ],
    [showSecurity, t, locale, currency, expanded],
  );

  const renderMobileRow = (row: Row) => {
    if (!row.trade) {
      return {
        main: <GroupName group={row.group} open={expanded.includes(row.group.id)} />,
        aside: <ProfitLoss of={row.group} currency={currency} /> };
    }
    const tr = row.trade;
    const isOpen = tr.status === 'OPEN';
    return {
      main: (
        <div className={cn(row.group && 'pl-6')}>
          <div className="flex items-center gap-1.5">
            <Badge variant={isOpen ? 'accent' : 'default'} className="text-[10px] px-1.5 py-0">
              {isOpen ? t('trades.statusOpen') : t('trades.statusClosed')}
            </Badge>
            <span className="text-[11px] text-fg-muted tabular-nums">
              {formatDate(tr.entryDate, locale, 'short')}
              {tr.exitDate ? ` → ${formatDate(tr.exitDate, locale, 'short')}` : ''} ·{' '}
              {formatTradeDuration(tr, locale)}
            </span>
          </div>
          {showSecurity && <div className="mt-1 text-sm font-medium text-fg truncate">{tr.securityName}</div>}
          <div className="text-[11px] text-fg-muted truncate mt-0.5 tabular-nums">
            {shareCountText(tr.shares, t, locale)} ·{' '}
            {formatCurrency(tr.entryValue, tr.currency || currency, locale)} →{' '}
            {formatCurrency(tr.exitValue, tr.currency || currency, locale)}
          </div>
          {row.weight !== 1 && <TradePlace trade={tr} weight={row.weight} />}
        </div>
      ),
      aside: <ProfitLoss of={tr} currency={tr.currency || currency} />,
    };
  };

  return (
    <>
      <PagedList
        rows={rows}
        columns={columns}
        getRowKey={(row) => (row.trade ? `${row.group?.id ?? ''}:${row.trade.id}` : row.group.id)}
        renderMobileRow={renderMobileRow}
        sort={sort}
        rowType="event"
        onRowClick={(row) => row.trade && sheet.open(row.trade)}
        groups={{
          isOpen: (row) => (row.trade ? undefined : expanded.includes(row.group.id)),
          onToggle: ({ group }) => group && toggle(group.id),
        }}
        getRowAriaLabel={({ trade, group }) =>
          trade
            ? `${trade.securityName} ${formatDate(trade.entryDate, locale)}`
            : group.id === UNASSIGNED_ID
              ? t('taxonomies.unassigned')
              : group.name
        }
        emptyTitle={emptyTitle}
        compact
        borderedTop={borderedTop}
      />
      <RowSheet sheet={sheet}>
        {(trade, open, close) => (
          <TradeSheet trade={trade} open={open} currency={currency} showSecurity={showSecurity} onClose={close} />
        )}
      </RowSheet>
    </>
  );
}

/** Every field of one trade, plus "Zum Wertpapier" when the list is not on that security's page. */
function TradeSheet({
  trade,
  open,
  currency,
  showSecurity,
  onClose,
}: {
  trade: TradeItem | null;
  open: boolean;
  currency: string;
  showSecurity: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const tr = trade;
  const cur = tr?.currency || currency;
  return (
    <DetailSheet
      open={open && Boolean(tr)}
      onOpenChange={(open) => !open && onClose()}
      title={tr?.securityName ?? ''}
      subtitle={
        tr && (
          <span className="inline-flex items-center gap-2">
            <Badge variant={tr.status === 'OPEN' ? 'accent' : 'default'}>
              {tr.status === 'OPEN' ? t('trades.statusOpen') : t('trades.statusClosed')}
            </Badge>
            {tr.ticker && <span>{tr.ticker}</span>}
          </span>
        )
      }
      actions={
        tr &&
        showSecurity && (
          <Button
            variant="secondary"
            onClick={() => {
              onClose();
              openSecurity(tr.securityUuid);
            }}
          >
            {t('sheet.toSecurity')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        )
      }
    >
      {tr && (
        <DetailFields
          fields={[
            { label: t('trades.pnl'), value: <Signed value={tr.profitLoss}>{formatCurrency(tr.profitLoss, cur, locale, { signed: true })}</Signed> },
            {
              label: t('trades.returnPct'),
              value: <Signed value={tr.returnPct}>{formatPercent(tr.returnPct, locale, { signed: true, isRatio: true })}</Signed>,
            },
            { label: t('trades.irr'), value: formatIrr(tr.irr, locale) },
            { label: t('trades.start'), value: formatDate(tr.entryDate, locale) },
            { label: t('trades.end'), value: tr.exitDate ? formatDate(tr.exitDate, locale) : null },
            { label: t(isAverageDuration(tr) ? 'trades.averageDuration' : 'trades.duration'), value: formatTradeDuration(tr, locale) },
            { label: t('trades.shares'), value: formatShares(tr.shares, locale) },
            { label: t('trades.entryValue'), value: formatCurrency(tr.entryValue, cur, locale) },
            { label: t('trades.exitValue'), value: formatCurrency(tr.exitValue, cur, locale) },
            { label: t('transactions.portfolio'), value: tr.portfolioName },
          ]}
        />
      )}
    </DetailSheet>
  );
}
