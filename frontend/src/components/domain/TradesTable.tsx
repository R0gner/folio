import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TradeItem, TradeSortField } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { SortSelect } from '@/components/ui/SortSelect';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import {
  formatCurrency,
  formatDate,
  formatDurationDays,
  formatIrr,
  formatPercent,
  formatShares,
} from '@/lib/format';

interface TradesTableProps {
  trades: TradeItem[];
  currency: string;
  showSecurity?: boolean;
  sortBy: TradeSortField;
  sortDir: 'asc' | 'desc';
  onSortChange: (field: TradeSortField, dir: 'asc' | 'desc') => void;
  fromTab?: string;
  onBeforeNavigate?: () => void;
  borderedTop?: boolean;
}

export function TradesTable({
  trades,
  currency,
  showSecurity = true,
  sortBy,
  sortDir,
  onSortChange,
  fromTab = '/trades',
  onBeforeNavigate,
  borderedTop = true,
}: TradesTableProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { locale } = usePortfolio();

  const handleSort = (key: string) => {
    const field = key as TradeSortField;
    if (sortBy === field) {
      onSortChange(field, sortDir === 'desc' ? 'asc' : 'desc');
    } else {
      onSortChange(field, field === 'security' ? 'asc' : 'desc');
    }
  };

  const openSecurity = (uuid: string) => {
    onBeforeNavigate?.();
    navigate(`/securities/${uuid}`, { state: { fromTab } });
  };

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
                  <Link
                    to={`/securities/${tr.securityUuid}`}
                    state={{ fromTab }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onBeforeNavigate?.();
                    }}
                    className="font-medium text-fg hover:text-accent hover:underline block truncate"
                  >
                    {tr.securityName}
                  </Link>
                  {tr.portfolioName && (
                    <div className="text-[11px] text-fg-subtle truncate">{tr.portfolioName}</div>
                  )}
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
        cell: (tr) => (
          <span title={formatDate(tr.entryDate, locale)}>
            {formatDate(tr.entryDate, locale, 'short')}
          </span>
        ),
      },
      {
        id: 'exitDate',
        header: t('trades.end'),
        sortKey: 'exitDate',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (tr) =>
          tr.exitDate ? (
            <span title={formatDate(tr.exitDate, locale)}>
              {formatDate(tr.exitDate, locale, 'short')}
            </span>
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
          const pnlVariant =
            tr.profitLoss > 0 ? 'positive' : tr.profitLoss < 0 ? 'negative' : 'default';
          return (
            <div className="flex flex-col items-end gap-0.5">
              <span
                className={`text-xs font-medium tabular-nums ${
                  tr.profitLoss > 0
                    ? 'text-positive'
                    : tr.profitLoss < 0
                      ? 'text-negative'
                      : 'text-fg-muted'
                }`}
              >
                {formatCurrency(tr.profitLoss, tr.currency || currency, locale, { signed: true })}
              </span>
              <Badge variant={pnlVariant} className="tabular-nums text-[11px]">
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
          const exactTitle = isExtreme
            ? formatPercent(tr.irr, locale, { signed: true, isRatio: true })
            : undefined;
          return <span title={exactTitle}>{formatIrr(tr.irr, locale)}</span>;
        },
      },
    ],
    [showSecurity, t, fromTab, onBeforeNavigate, locale, currency],
  );

  return (
    <>
      {/* Canonical Desktop DataTable (>= 768px) */}
      <div className="hidden md:block">
        <DataTable
          data={trades}
          columns={columns}
          getRowKey={(tr) => tr.id}
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={handleSort}
          compact
          borderedTop={borderedTop}
        />
      </div>

      {/* Mobile Compact SortSelect + Dense List (< 768px) */}
      <div className="md:hidden">
        <div className="px-3.5 py-2 border-y border-border bg-surface-subtle">
          <SortSelect
            sortBy={sortBy}
            sortDir={sortDir}
            onSortFieldChange={(next) => onSortChange(next, next === 'security' ? 'asc' : 'desc')}
            onToggleDir={() => onSortChange(sortBy, sortDir === 'desc' ? 'asc' : 'desc')}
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
        </div>

        <div className="divide-y divide-border bg-surface">
          {trades.map((tr) => {
            const isOpen = tr.status === 'OPEN';
            const pnlVariant =
              tr.profitLoss > 0 ? 'positive' : tr.profitLoss < 0 ? 'negative' : 'default';
            return (
              <div
                key={tr.id}
                role={showSecurity ? 'link' : undefined}
                tabIndex={showSecurity ? 0 : undefined}
                aria-label={showSecurity ? tr.securityName : undefined}
                onClick={showSecurity ? () => openSecurity(tr.securityUuid) : undefined}
                onKeyDown={
                  showSecurity
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openSecurity(tr.securityUuid);
                        }
                      }
                    : undefined
                }
                className={`flex items-center justify-between gap-2 min-h-[54px] px-3.5 py-2.5 ${
                  showSecurity ? 'active:bg-surface-hover cursor-pointer' : ''
                }`}
              >
                <div className="min-w-0 flex-1">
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
                  {showSecurity && (
                    <div className="mt-1 text-sm font-medium text-fg truncate">
                      {tr.securityName}
                    </div>
                  )}
                  <div className="text-[11px] text-fg-muted truncate mt-0.5 tabular-nums">
                    {formatShares(tr.shares, locale)} {t('instrument.shares')} ·{' '}
                    {formatCurrency(tr.entryValue, tr.currency || currency, locale)} →{' '}
                    {formatCurrency(tr.exitValue, tr.currency || currency, locale)}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="text-right">
                    <div
                      className={`text-sm font-semibold tabular-nums ${
                        tr.profitLoss > 0
                          ? 'text-positive'
                          : tr.profitLoss < 0
                            ? 'text-negative'
                            : 'text-fg'
                      }`}
                    >
                      {formatCurrency(tr.profitLoss, tr.currency || currency, locale, {
                        signed: true,
                      })}
                    </div>
                    <Badge variant={pnlVariant} className="tabular-nums text-[10px] px-1.5 py-0 mt-0.5">
                      {formatPercent(tr.returnPct, locale, { signed: true, isRatio: true })}
                    </Badge>
                  </div>
                  {showSecurity && (
                    <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </>
  );
}
