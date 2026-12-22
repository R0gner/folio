import { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import type { CostMethod, SecurityPerformanceItem } from '@/api/types';
import { PageSection } from '@/components/layout/Page';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailFields, DetailSheet, RowSheet, type DetailField } from '@/components/ui/DetailSheet';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { PagedList } from '@/components/ui/PagedList';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { isOneOf, isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePrefetchSecurity, useSecurityPerformanceQuery } from '@/hooks/useQueries';
import { useRowSheet } from '@/hooks/useRowSheet';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatIrr, formatPercent, formatPrice, formatShares } from '@/lib/format';

const COST_METHODS = ['fifo', 'moving_average'] as const;
const STATUS_FILTERS = ['all', 'open', 'closed'] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

const SORT_FIELDS = [
  'totalGain',
  'ttwror',
  'irr',
  'unrealizedGain',
  'realizedGain',
  'costBasis',
  'dividends',
  'dividendYieldOnCost',
  'dividendYieldOnMarketValue',
  'dividendPaymentsCount',
  'lastDividendDate',
  'fees',
  'taxes',
  'name',
] as const;
type SortField = (typeof SORT_FIELDS)[number];

const COMPARATORS: Record<SortField, Comparator<SecurityPerformanceItem>> = {
  totalGain: byNumber((s) => s.totalGain),
  ttwror: byNumber((s) => s.ttwror, -Infinity),
  irr: byNumber((s) => s.irr, -Infinity),
  unrealizedGain: byNumber((s) => s.unrealizedGain),
  realizedGain: byNumber((s) => s.realizedGain),
  costBasis: byNumber((s) => s.costBasis),
  dividends: byNumber((s) => s.dividends),
  dividendYieldOnCost: byNumber((s) => s.dividendYieldOnCost, -Infinity),
  dividendYieldOnMarketValue: byNumber((s) => s.dividendYieldOnMarketValue, -Infinity),
  dividendPaymentsCount: byNumber((s) => s.dividendPaymentsCount),
  lastDividendDate: byText((s) => s.lastDividendDate),
  fees: byNumber((s) => s.fees),
  taxes: byNumber((s) => s.taxes),
  name: byText((s) => s.name),
};
const BY_GAIN_DESC: Comparator<SecurityPerformanceItem> = (a, b) =>
  b.totalGain - a.totalGain || a.name.localeCompare(b.name);

function signedTone(value: number | null | undefined): string {
  if (value === null || value === undefined || value === 0) return 'text-fg-muted';
  return value > 0 ? 'text-positive' : 'text-negative';
}

/**
 * Per-security performance table (PP's Performance → Securities). Reads period, filter and currency from
 * `usePortfolio()`, so it works on the Performance page and as a dashboard tile.
 * Clicking any row opens a detail sheet with all figures and a button to open the security page.
 */
export function SecurityPerformanceTable({
  costMethod = 'fifo',
  limit,
}: {
  costMethod?: CostMethod;
  /** When set (dashboard tile), shows the top `limit` rows without search/filter/sort chrome. */
  limit?: number;
}) {
  const { t } = useTranslation();
  const { currency: selectedCurrency, locale } = usePortfolio();
  const prefetchSecurity = usePrefetchSecurity();
  const sheet = useRowSheet<SecurityPerformanceItem>();

  const [search, setSearch] = usePersistentState('folio.performance.securities.search', '', { isValid: isString });
  const [statusFilter, setStatusFilter] = usePersistentState<StatusFilter>('folio.performance.securities.status', 'all', {
    isValid: isOneOf(STATUS_FILTERS),
  });
  const sort = useSortState<SortField>({
    fields: SORT_FIELDS,
    initial: 'totalGain',
    ascending: ['name'],
    persistKey: 'folio.performance.securities.sort',
  });

  const query = useSecurityPerformanceQuery(costMethod);
  const data = query.data;
  const currency = data?.currency ?? selectedCurrency;
  const searchTerm = limit ? '' : search.trim().toLowerCase();
  const activeStatus = limit ? 'all' : statusFilter;

  const filtered = useMemo(() => {
    const items = data?.securities ?? [];
    return items.filter((item) => {
      if (activeStatus === 'open' && item.closed) return false;
      if (activeStatus === 'closed' && !item.closed) return false;
      if (!searchTerm) return true;
      return [item.name, item.ticker, item.isin].some((f) => f?.toLowerCase().includes(searchTerm));
    });
  }, [data, activeStatus, searchTerm]);

  const sorted = useSortedRows(filtered, sort, COMPARATORS, BY_GAIN_DESC);
  const rows = useMemo(
    () => (limit ? [...(data?.securities ?? [])].sort(BY_GAIN_DESC).slice(0, limit) : sorted),
    [limit, data, sorted],
  );
  const totalCount = data?.securities.length ?? 0;
  const isFiltered = Boolean(searchTerm) || activeStatus !== 'all';

  const columns = useMemo<DataTableColumn<SecurityPerformanceItem>[]>(
    () => [
      {
        id: 'name',
        header: t('holdings.security'),
        sortKey: 'name',
        headerClassName: 'min-w-[180px]',
        cellClassName: 'min-w-[180px] max-w-[260px] max-xl:w-full',
        cell: (s) => (
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate font-medium text-fg">{s.name}</span>
            {s.closed && <Badge className="shrink-0 text-[10px] px-1.5 py-0">{t('performance.sold')}</Badge>}
            {s.retired && <Badge className="shrink-0 text-[10px] px-1.5 py-0">{t('instrument.inactive')}</Badge>}
          </div>
        ),
      },
      {
        id: 'ttwror',
        header: t('performance.colTtwror'),
        align: 'right',
        sortKey: 'ttwror',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (s) => (
          <span className={cn('font-medium', signedTone(s.ttwror))}>
            {formatPercent(s.ttwror, locale, { isRatio: true, signed: true })}
          </span>
        ),
      },
      {
        id: 'irr',
        header: t('performance.colIrr'),
        align: 'right',
        sortKey: 'irr',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (s) => (
          <span
            className={signedTone(s.irr)}
            title={s.irr !== null ? formatPercent(s.irr, locale, { isRatio: true, signed: true }) : undefined}
          >
            {formatIrr(s.irr, locale)}
          </span>
        ),
      },
      {
        id: 'totalGain',
        header: t('performance.gain'),
        align: 'right',
        sortKey: 'totalGain',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (s) => (
          <span className={cn('font-semibold', signedTone(s.totalGain))}>
            {formatCurrency(s.totalGain, currency, locale, { signed: true })}
          </span>
        ),
      },
      {
        id: 'unrealizedGain',
        secondary: true,
        header: t('performance.colUnrealized'),
        align: 'right',
        sortKey: 'unrealizedGain',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (s) => (
          <span className={signedTone(s.unrealizedGain)}>
            {s.unrealizedGain !== 0 ? formatCurrency(s.unrealizedGain, currency, locale, { signed: true }) : '—'}
          </span>
        ),
      },
      {
        id: 'realizedGain',
        secondary: true,
        header: t('performance.colRealized'),
        align: 'right',
        sortKey: 'realizedGain',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (s) => (
          <span className={signedTone(s.realizedGain)}>
            {s.realizedGain !== 0 ? formatCurrency(s.realizedGain, currency, locale, { signed: true }) : '—'}
          </span>
        ),
      },
      {
        id: 'costBasis',
        secondary: true,
        header: t('performance.colCostBasis'),
        align: 'right',
        sortKey: 'costBasis',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (s) => (s.closed && s.costBasis === 0 ? '—' : formatCurrency(s.costBasis, currency, locale)),
      },
      {
        id: 'dividends',
        header: t('performance.colDividends'),
        align: 'right',
        sortKey: 'dividends',
        cellClassName: 'tabular-nums whitespace-nowrap',
        cell: (s) => (
          <span className={s.dividends > 0 ? 'text-positive font-medium' : 'text-fg-muted'}>
            {s.dividends !== 0 ? formatCurrency(s.dividends, currency, locale) : '—'}
          </span>
        ),
      },
      {
        id: 'dividendYieldOnCost',
        secondary: true,
        header: t('performance.colDivYieldCost'),
        align: 'right',
        sortKey: 'dividendYieldOnCost',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (s) =>
          s.dividendYieldOnCost !== null && s.dividendYieldOnCost !== 0
            ? formatPercent(s.dividendYieldOnCost, locale, { isRatio: true })
            : '—',
      },
      {
        id: 'dividendYieldOnMarketValue',
        secondary: true,
        header: t('performance.colDivYieldValue'),
        align: 'right',
        sortKey: 'dividendYieldOnMarketValue',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (s) =>
          s.dividendYieldOnMarketValue !== null && s.dividendYieldOnMarketValue !== 0
            ? formatPercent(s.dividendYieldOnMarketValue, locale, { isRatio: true })
            : '—',
      },
      {
        id: 'dividendPaymentsCount',
        secondary: true,
        header: t('performance.colDivPayments'),
        align: 'right',
        sortKey: 'dividendPaymentsCount',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (s) => (s.dividendPaymentsCount > 0 ? s.dividendPaymentsCount : '—'),
      },
      {
        id: 'lastDividendDate',
        secondary: true,
        header: t('performance.colLastDividend'),
        align: 'right',
        sortKey: 'lastDividendDate',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (s) => (s.lastDividendDate ? formatDate(s.lastDividendDate, locale, 'short') : '—'),
      },
      {
        id: 'fees',
        secondary: true,
        header: t('performance.colFees'),
        align: 'right',
        sortKey: 'fees',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (s) => (s.fees !== 0 ? formatCurrency(s.fees, currency, locale) : '—'),
      },
      {
        id: 'taxes',
        secondary: true,
        header: t('performance.colTaxes'),
        align: 'right',
        sortKey: 'taxes',
        cellClassName: 'tabular-nums text-fg-muted whitespace-nowrap',
        cell: (s) => (s.taxes !== 0 ? formatCurrency(s.taxes, currency, locale) : '—'),
      },
    ],
    [t, locale, currency],
  );

  const renderMobileRow = (s: SecurityPerformanceItem) => ({
    main: (
      <>
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-sm font-medium text-fg">{s.name}</span>
          {s.closed && <Badge className="shrink-0 text-[10px] px-1.5 py-0">{t('performance.sold')}</Badge>}
          {s.retired && <Badge className="shrink-0 text-[10px] px-1.5 py-0">{t('instrument.inactive')}</Badge>}
        </div>
        <div className="mt-0.5 truncate text-xs text-fg-muted tabular-nums">
          {[
            s.irr !== null ? `${t('performance.colIrr')} ${formatIrr(s.irr, locale)}` : null,
            s.dividends > 0 ? `${t('performance.colDividends')} ${formatCurrency(s.dividends, currency, locale)}` : null,
          ]
            .filter(Boolean)
            .join(' · ') || [s.ticker, s.isin].filter(Boolean).join(' · ')}
        </div>
      </>
    ),
    aside: (
      <>
        <div className={cn('text-sm font-semibold tabular-nums whitespace-nowrap', signedTone(s.totalGain))}>
          {formatCurrency(s.totalGain, currency, locale, { signed: true })}
        </div>
        <div className={cn('text-xs tabular-nums whitespace-nowrap', signedTone(s.ttwror))}>
          {formatPercent(s.ttwror, locale, { isRatio: true, signed: true })}
        </div>
      </>
    ),
  });

  const activeFilterCount = activeStatus === 'all' ? 0 : 1;

  return (
    <>
      {!limit && data && totalCount > 0 && (
        <ListHeader
          className="border-t border-border"
          sticky={false}
          summary={
            isFiltered
              ? t('list.ofTotal', { shown: rows.length, total: totalCount })
              : t('performance.securitiesCount', { count: totalCount })
          }
          search={{ value: search, onChange: setSearch, placeholder: t('holdings.searchPlaceholder') }}
          sort={{
            state: sort,
            options: [
              { value: 'totalGain', label: t('performance.gain') },
              { value: 'ttwror', label: t('performance.colTtwror') },
              { value: 'irr', label: t('performance.colIrr') },
              { value: 'unrealizedGain', label: t('performance.colUnrealized') },
              { value: 'realizedGain', label: t('performance.colRealized') },
              { value: 'dividends', label: t('performance.colDividends') },
              { value: 'dividendYieldOnCost', label: t('performance.colDivYieldCost') },
              { value: 'dividendYieldOnMarketValue', label: t('performance.colDivYieldValue') },
              { value: 'costBasis', label: t('performance.colCostBasis') },
              { value: 'fees', label: t('performance.colFees') },
              { value: 'taxes', label: t('performance.colTaxes') },
              { value: 'name', label: t('holdings.security') },
            ],
          }}
          filter={{
            activeCount: activeFilterCount,
            onReset: () => setStatusFilter('all'),
            children: (
              <FilterGroup
                label={t('performance.filterPositionStatus')}
                value={statusFilter}
                onChange={setStatusFilter}
                chips={[
                  { value: 'all', label: t('performance.statusAll') },
                  { value: 'open', label: t('performance.statusOpen') },
                  { value: 'closed', label: t('performance.statusClosed') },
                ]}
              />
            ),
          }}
        />
      )}

      <QueryState
        query={query}
        loading={<ListSkeleton rows={limit ?? 6} className="px-3.5 pb-3.5 md:px-5 md:pb-5" />}
        isEmpty={(d) => d.securities.length === 0}
        emptyTitle={t('performance.securitiesEmpty')}
        errorClassName="p-3.5 md:px-5 md:pb-5 md:pt-0"
      >
        {() => (
          <div className={cn('transition-opacity duration-150', query.isPlaceholderData && 'opacity-80')}>
            <PagedList
              rows={rows}
              columns={columns}
              getRowKey={(s) => s.securityUuid}
              renderMobileRow={renderMobileRow}
              sort={limit ? undefined : sort}
              rowType="event"
              onRowClick={(s) => sheet.open(s)}
              prefetchRow={(s) => prefetchSecurity(s.securityUuid)}
              getRowAriaLabel={(s) => s.name}
              emptyTitle={t('performance.securitiesFilterEmpty')}
              borderedTop={Boolean(limit)}
              compact
            />
          </div>
        )}
      </QueryState>

      <RowSheet sheet={sheet}>
        {(item, open, close) => (
          <SecurityPerformanceSheet
            item={item}
            currency={currency}
            costMethod={data?.costMethod ?? costMethod}
            open={open}
            onClose={close}
          />
        )}
      </RowSheet>
    </>
  );
}

function SecurityPerformanceSheet({
  item,
  currency,
  costMethod,
  open,
  onClose,
}: {
  item: SecurityPerformanceItem | null;
  currency: string;
  costMethod: string;
  open: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const openSecurity = useOpenSecurity();

  const subtitle = item
    ? [
        item.ticker,
        item.isin,
        item.closed ? t('performance.sold') : null,
        costMethod === 'moving_average' ? t('performance.costMethodMovingAvg') : t('performance.costMethodFifo'),
      ]
        .filter(Boolean)
        .join(' · ')
    : undefined;

  const fields: DetailField[] = item
    ? [
        {
          label: t('performance.colTtwror'),
          value: (
            <span className={cn('font-medium', signedTone(item.ttwror))}>
              {formatPercent(item.ttwror, locale, { isRatio: true, signed: true })}
            </span>
          ),
        },
        {
          label: t('performance.ttwrorAnnualized'),
          value:
            item.ttwrorAnnualized !== null ? (
              <span className={signedTone(item.ttwrorAnnualized)}>{formatIrr(item.ttwrorAnnualized, locale)}</span>
            ) : null,
        },
        {
          label: t('performance.colIrr'),
          value:
            item.irr !== null ? (
              <span className={signedTone(item.irr)}>{formatIrr(item.irr, locale)}</span>
            ) : (
              '—'
            ),
        },
        {
          label: t('performance.gain'),
          value: (
            <span className={cn('font-semibold', signedTone(item.totalGain))}>
              {formatCurrency(item.totalGain, currency, locale, { signed: true })}
              {item.totalGainPct !== null
                ? ` (${formatPercent(item.totalGainPct, locale, { isRatio: true, signed: true })})`
                : ''}
            </span>
          ),
        },
        {
          label: t('performance.line.CAPITAL_GAINS'),
          value: (
            <span className={signedTone(item.unrealizedGain)}>
              {formatCurrency(item.unrealizedGain, currency, locale, { signed: true })}
            </span>
          ),
        },
        {
          label: t('performance.line.REALIZED_CAPITAL_GAINS'),
          value: (
            <span className={signedTone(item.realizedGain)}>
              {formatCurrency(item.realizedGain, currency, locale, { signed: true })}
            </span>
          ),
        },
        {
          label: t('performance.holdingsGain'),
          value: !item.closed ? (
            <span className={signedTone(item.holdingsGain)}>
              {formatCurrency(item.holdingsGain, currency, locale, { signed: true })}
              {item.holdingsGainPct !== null
                ? ` (${formatPercent(item.holdingsGainPct, locale, { isRatio: true, signed: true })})`
                : ''}
            </span>
          ) : null,
        },
        {
          label: t('holdings.shares'),
          value: !item.closed ? formatShares(item.shares, locale) : null,
        },
        {
          label: t('instrument.currentPrice'),
          value:
            item.currentPrice !== null
              ? `${formatPrice(item.currentPrice, item.securityCurrency, locale)}${
                  item.currentPriceDate ? ` · ${formatDate(item.currentPriceDate, locale, 'short')}` : ''
                }`
              : null,
        },
        {
          label: t('holdings.marketValue'),
          value: !item.closed ? formatCurrency(item.marketValue, currency, locale) : null,
        },
        {
          label: t('performance.colCostBasis'),
          value: !item.closed || item.costBasis !== 0 ? formatCurrency(item.costBasis, currency, locale) : null,
        },
        {
          label: t('instrument.averagePrice'),
          value:
            item.averagePurchasePrice !== null ? formatPrice(item.averagePurchasePrice, currency, locale) : null,
        },
        {
          label: t('performance.colDividends'),
          value: (
            <span className={item.dividends > 0 ? 'text-positive font-medium' : 'text-fg-muted'}>
              {formatCurrency(item.dividends, currency, locale)}
            </span>
          ),
        },
        {
          label: t('performance.divYieldCost'),
          value:
            item.dividendYieldOnCost !== null
              ? formatPercent(item.dividendYieldOnCost, locale, { isRatio: true })
              : null,
        },
        {
          label: t('performance.divYieldValue'),
          value:
            item.dividendYieldOnMarketValue !== null
              ? formatPercent(item.dividendYieldOnMarketValue, locale, { isRatio: true })
              : null,
        },
        {
          label: t('performance.divYieldYear'),
          value:
            item.dividendYieldPerYear !== null
              ? formatPercent(item.dividendYieldPerYear, locale, { isRatio: true })
              : null,
        },
        {
          label: t('performance.divPaymentsCount'),
          value: item.dividendPaymentsCount > 0 ? item.dividendPaymentsCount : null,
        },
        {
          label: t('performance.lastDividend'),
          value: item.lastDividendDate ? formatDate(item.lastDividendDate, locale) : null,
        },
        {
          label: t('performance.divPeriodicity'),
          value:
            item.dividendPeriodicity !== 'NONE' && item.dividendPeriodicity !== 'UNKNOWN'
              ? t(`performance.periodicity.${item.dividendPeriodicity}`, { defaultValue: item.dividendPeriodicity })
              : null,
        },
        {
          label: t('performance.colFees'),
          value: formatCurrency(item.fees, currency, locale),
        },
        {
          label: t('performance.colTaxes'),
          value: formatCurrency(item.taxes, currency, locale),
        },
      ]
    : [];

  return (
    <DetailSheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={item?.name ?? ''}
      subtitle={subtitle}
      actions={
        item && (
          <Button
            variant="secondary"
            onClick={() => {
              onClose();
              openSecurity(item.securityUuid);
            }}
          >
            {t('sheet.toSecurity')}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        )
      }
    >
      <DetailFields fields={fields} />
    </DetailSheet>
  );
}

/** Per-device cost method choice (FIFO default as in PP, or moving average). */
export function SecurityPerformanceSection() {
  const { t } = useTranslation();
  const [costMethod, setCostMethod] = usePersistentState<CostMethod>('folio.performance.costMethod', 'fifo', {
    storage: 'local',
    isValid: isOneOf(COST_METHODS),
  });

  const methodControl = IS_DEMO_MODE ? undefined : (
    <SegmentedControl
      size="sm"
      value={costMethod}
      onValueChange={setCostMethod}
      ariaLabel={t('performance.costMethod')}
      options={[
        { value: 'fifo', label: t('performance.costMethodFifo') },
        { value: 'moving_average', label: t('performance.costMethodMovingAvg') },
      ]}
    />
  );

  return (
    <PageSection title={t('performance.securities')} aside={methodControl} detached>
      <SecurityPerformanceTable costMethod={IS_DEMO_MODE ? 'fifo' : costMethod} />
    </PageSection>
  );
}
