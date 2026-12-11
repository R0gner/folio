import { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TradeItem, TradeSortField } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailFields, DetailSheet, RowSheet } from '@/components/ui/DetailSheet';
import { useRowSheet } from '@/hooks/useRowSheet';
import { PagedList } from '@/components/ui/PagedList';
import { SortSelect } from '@/components/ui/SortSelect';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import type { SortState } from '@/hooks/useSort';
import { formatCurrency, formatDate, formatDurationDays, formatIrr, formatPercent, formatShares } from '@/lib/format';

interface TradesTableProps {
  trades: TradeItem[];
  currency: string;
  /** Security column and the sheet's "Zum Wertpapier" (off on the security's own page). */
  showSecurity?: boolean;
  /** Server-side sort (`useTradesQuery`); create with `useSortState({ fields: TRADE_SORT_FIELDS, ... })` from `@/api/types`. */
  sort: SortState<TradeSortField>;
  emptyTitle?: string;
  borderedTop?: boolean;
}

function pnlTone(value: number): 'positive' | 'negative' | 'default' {
  return value > 0 ? 'positive' : value < 0 ? 'negative' : 'default';
}

export function TradesTable({
  trades,
  currency,
  showSecurity = true,
  sort,
  emptyTitle,
  borderedTop = true,
}: TradesTableProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const sheet = useRowSheet<TradeItem>();

  const columns = useMemo<DataTableColumn<TradeItem>[]>(
    () => [
      ...(showSecurity
        ? [
            {
              id: 'security',
              header: t('trades.security'),
              sortKey: 'security',
              cellClassName: 'max-w-[170px] xl:max-w-[230px]',
              cell: (tr: TradeItem) => (
                <>
                  <div className="font-medium text-fg truncate">{tr.securityName}</div>
                  {tr.portfolioName && <div className="text-[11px] text-fg-subtle truncate">{tr.portfolioName}</div>}
                </>
              ),
            },
          ]
        : []),
      {
        id: 'status',
        header: t('trades.status'),
        cellClassName: 'whitespace-nowrap',
        cell: (tr) => (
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
        cell: (tr) => <span title={formatDate(tr.entryDate, locale)}>{formatDate(tr.entryDate, locale, 'short')}</span>,
      },
      {
        id: 'exitDate',
        header: t('trades.end'),
        sortKey: 'exitDate',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tr) =>
          tr.exitDate ? (
            <span title={formatDate(tr.exitDate, locale)}>{formatDate(tr.exitDate, locale, 'short')}</span>
          ) : (
            '—'
          ),
      },
      {
        id: 'holdingPeriodDays',
        header: t('trades.duration'),
        align: 'right',
        sortKey: 'holdingPeriodDays',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tr) => formatDurationDays(tr.holdingPeriodDays, locale),
      },
      {
        id: 'shares',
        header: t('trades.shares'),
        align: 'right',
        sortKey: 'shares',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tr) => formatShares(tr.shares, locale),
      },
      {
        id: 'entryValue',
        header: t('trades.entryValue'),
        align: 'right',
        sortKey: 'entryValue',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tr) => formatCurrency(tr.entryValue, tr.currency || currency, locale),
      },
      {
        id: 'exitValue',
        header: t('trades.exitValue'),
        align: 'right',
        sortKey: 'exitValue',
        cellClassName: 'tabular-nums text-fg whitespace-nowrap',
        cell: (tr) => formatCurrency(tr.exitValue, tr.currency || currency, locale),
      },
      {
        id: 'profitLoss',
        header: t('trades.pnl'),
        align: 'right',
        sortKey: 'profitLoss',
        cellClassName: 'whitespace-nowrap',
        cell: (tr) => {
          const tone = pnlTone(tr.profitLoss);
          return (
            <div className="flex flex-col items-end gap-0.5">
              <span
                className={`text-xs font-medium tabular-nums ${
                  tone === 'positive' ? 'text-positive' : tone === 'negative' ? 'text-negative' : 'text-fg-muted'
                }`}
              >
                {formatCurrency(tr.profitLoss, tr.currency || currency, locale, { signed: true })}
              </span>
              <Badge variant={tone} className="tabular-nums text-[11px]">
                {formatPercent(tr.returnPct, locale, { signed: true, isRatio: true })}
              </Badge>
            </div>
          );
        },
      },
      {
        id: 'irr',
        header: t('trades.irr'),
        align: 'right',
        sortKey: 'irr',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tr) => {
          const isExtreme =
            tr.irr !== null && tr.irr !== undefined && Number.isFinite(tr.irr) && Math.abs(tr.irr) >= 100;
          const exactTitle = isExtreme ? formatPercent(tr.irr, locale, { signed: true, isRatio: true }) : undefined;
          return <span title={exactTitle}>{formatIrr(tr.irr, locale)}</span>;
        },
      },
    ],
    [showSecurity, t, locale, currency],
  );

  const renderMobileRow = (tr: TradeItem) => {
    const isOpen = tr.status === 'OPEN';
    const tone = pnlTone(tr.profitLoss);
    return {
      main: (
        <>
          <div className="flex items-center gap-1.5">
            <Badge variant={isOpen ? 'accent' : 'default'} className="text-[10px] px-1.5 py-0">
              {isOpen ? t('trades.statusOpen') : t('trades.statusClosed')}
            </Badge>
            <span className="text-[11px] text-fg-muted tabular-nums">
              {formatDate(tr.entryDate, locale, 'short')}
              {tr.exitDate ? ` → ${formatDate(tr.exitDate, locale, 'short')}` : ''} ·{' '}
              {formatDurationDays(tr.holdingPeriodDays, locale)}
            </span>
          </div>
          {showSecurity && <div className="mt-1 text-sm font-medium text-fg truncate">{tr.securityName}</div>}
          <div className="text-[11px] text-fg-muted truncate mt-0.5 tabular-nums">
            {formatShares(tr.shares, locale)} {t('instrument.shares')} ·{' '}
            {formatCurrency(tr.entryValue, tr.currency || currency, locale)} →{' '}
            {formatCurrency(tr.exitValue, tr.currency || currency, locale)}
          </div>
        </>
      ),
      aside: (
        <>
          <div
            className={`text-sm font-semibold tabular-nums ${
              tone === 'positive' ? 'text-positive' : tone === 'negative' ? 'text-negative' : 'text-fg'
            }`}
          >
            {formatCurrency(tr.profitLoss, tr.currency || currency, locale, { signed: true })}
          </div>
          <Badge variant={tone} className="tabular-nums text-[10px] px-1.5 py-0 mt-0.5">
            {formatPercent(tr.returnPct, locale, { signed: true, isRatio: true })}
          </Badge>
        </>
      ),
    };
  };

  return (
    <>
      <PagedList
        rows={trades}
        columns={columns}
        getRowKey={(tr) => tr.id}
        renderMobileRow={renderMobileRow}
        sort={sort}
        rowType="event"
        onRowClick={sheet.open}
        getRowAriaLabel={(tr) => `${tr.securityName} ${formatDate(tr.entryDate, locale)}`}
        emptyTitle={emptyTitle}
        compact
        borderedTop={borderedTop}
        mobileToolbar={
          <SortSelect
            sort={sort}
            options={[
              { value: 'entryDate', label: t('trades.start') },
              { value: 'exitDate', label: t('trades.end') },
              { value: 'profitLoss', label: t('trades.pnl') },
              { value: 'returnPct', label: t('trades.returnPct') },
              { value: 'irr', label: t('trades.irr') },
              { value: 'holdingPeriodDays', label: t('trades.duration') },
              ...(showSecurity ? [{ value: 'security' as const, label: t('trades.security') }] : []),
            ]}
          />
        }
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
            { label: t('trades.pnl'), value: formatCurrency(tr.profitLoss, cur, locale, { signed: true }) },
            {
              label: t('trades.returnPct'),
              value: formatPercent(tr.returnPct, locale, { signed: true, isRatio: true }),
            },
            { label: t('trades.irr'), value: formatIrr(tr.irr, locale) },
            { label: t('trades.start'), value: formatDate(tr.entryDate, locale) },
            { label: t('trades.end'), value: tr.exitDate ? formatDate(tr.exitDate, locale) : null },
            { label: t('trades.duration'), value: formatDurationDays(tr.holdingPeriodDays, locale) },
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
