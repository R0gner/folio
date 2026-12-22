import { useCallback, useMemo, useState } from 'react';
import { ChevronRight, List, PieChart, TriangleAlert, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import type { CashHoldingItem, HoldingItem, HoldingsResponse, IsoDate } from '@/api/types';
import { DonutChart, type DonutSliceInput } from '@/components/charts/DonutChart';
import { DonutLegend } from '@/components/charts/DonutLegend';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { AS_OF_STICKY_TOP, AsOfNotice, AsOfPicker } from '@/components/domain/AsOfPicker';
import { holdingsShareModel } from '@/components/share/holdingsShareModel';
import { ringShareModel } from '@/components/share/ringShareModel';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { CardContent } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { useOpenAccount, useOpenSecurity } from '@/hooks/useAppNavigation';
import { isOneOf, isString, usePersistentState } from '@/hooks/usePersistentState';
import { useShareImage } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useHoldingsQuery, usePrefetchSecurity } from '@/hooks/useQueries';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { cn } from '@/lib/cn';
import { isIsoDate, todayIsoDate } from '@/lib/dates';
import { formatCurrency, formatPercent, formatPrice, formatShares } from '@/lib/format';
import { shareSubtitle } from '@/lib/shareImage/subtitle';

const MAX_DONUT_SLICES = 10;
const OTHER_SLICE_ID = '__other__';
const CASH_SLICE_ID = '__cash__';
const CASH_COLOR = '#94a3b8';

const VIEW_MODES = ['list', 'donut'] as const;
type HoldingsViewMode = (typeof VIEW_MODES)[number];

const SORT_FIELDS = [
  'marketValue',
  'weight',
  'unrealizedGainPct',
  'unrealizedGain',
  'costBasis',
  'currentPrice',
  'shares',
  'name',
] as const;
type SortField = (typeof SORT_FIELDS)[number];

const COMPARATORS: Record<SortField, Comparator<HoldingItem>> = {
  marketValue: byNumber((h) => h.marketValue),
  weight: byNumber((h) => h.weight, -Infinity),
  unrealizedGainPct: byNumber((h) => h.unrealizedGainPct, -Infinity),
  unrealizedGain: byNumber((h) => h.unrealizedGain),
  costBasis: byNumber((h) => h.costBasis),
  currentPrice: byNumber((h) => h.currentPrice, -Infinity),
  shares: byNumber((h) => h.shares),
  name: byText((h) => h.name),
};
const BY_VALUE_DESC: Comparator<HoldingItem> = (a, b) => b.marketValue - a.marketValue;

function gainTone(gain: number): 'positive' | 'negative' | 'default' {
  return gain > 0 ? 'positive' : gain < 0 ? 'negative' : 'default';
}
const GAIN_TEXT = { positive: 'text-positive', negative: 'text-negative', default: 'text-fg-muted' } as const;

/** Like PP's statement of assets: securities, then the cash accounts, all as shares of the total value. */
type HoldingsRow = { kind: 'security'; item: HoldingItem } | { kind: 'cash'; item: CashHoldingItem };

function rowKey(row: HoldingsRow): string {
  return row.kind === 'security' ? row.item.securityUuid : `cash:${row.item.accountUuid}`;
}

/** A closed position, or one PP reports as a problem: a depot holds negative shares, or there is no quote. */
function PositionMarkers({ item }: { item: HoldingItem }) {
  const { t } = useTranslation();
  if (!item.closed && !item.retired && !item.negativeShares && item.currentPrice !== null) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {item.retired && <Badge className="text-[10px] px-1.5 py-0">{t('instrument.inactive')}</Badge>}
      {item.closed && <Badge className="text-[10px] px-1.5 py-0">{t('holdings.closedBadge')}</Badge>}
      {item.negativeShares && (
        <Badge variant="negative" className="text-[10px] px-1.5 py-0">
          <TriangleAlert className="h-3 w-3" aria-hidden="true" />
          {t('holdings.negativeShares')}
        </Badge>
      )}
      {item.currentPrice === null && (
        <Badge variant="warning" className="text-[10px] px-1.5 py-0">
          {t('holdings.noQuote')}
        </Badge>
      )}
    </span>
  );
}

export function HoldingsPage() {
  const { t } = useTranslation();
  const { currency, locale, filter } = usePortfolio();
  const openSecurity = useOpenSecurity();
  const openAccount = useOpenAccount();
  const prefetchSecurity = usePrefetchSecurity();

  const [viewMode, setViewMode] = usePersistentState<HoldingsViewMode>('folio.holdings.view', 'list', {
    isValid: isOneOf(VIEW_MODES),
  });
  const [search, setSearch] = usePersistentState('folio.holdings.search', '', { isValid: isString });
  const sort = useSortState<SortField>({
    fields: SORT_FIELDS,
    initial: 'marketValue',
    ascending: ['name'],
    persistKey: 'folio.holdings.sort',
  });

  const [closedFilter, setClosedFilter] = usePersistentState<'closed'[]>('folio.holdings.closed', [], {
    isValid: (v) => Array.isArray(v) && v.every((x) => x === 'closed'),
  });
  // Kept while moving to a security and back, but a reload starts at today again.
  const [asOf, setAsOf] = usePersistentState<IsoDate | null>('folio.holdings.asOf', null, {
    storage: 'memory',
    isValid: (v) => v === null || isIsoDate(v),
  });

  // The ring only has open positions.
  const holdingsQuery = useHoldingsQuery(viewMode === 'list' && closedFilter.length > 0, asOf ?? undefined);
  // While another day loads, the previous figures stay up (dimmed) together with the day they belong to.
  const loading = holdingsQuery.isPlaceholderData;
  const staleClass = cn('transition-opacity', loading && 'opacity-50');
  const loadedDay = holdingsQuery.data?.asOf ?? null;
  const shownDay = loading ? (loadedDay === todayIsoDate() ? null : loadedDay) : asOf;
  const noneTitle = t(shownDay ? 'holdings.noneAtDate' : 'holdings.none');
  const data = holdingsQuery.data;
  const activeCurrency = data?.currency ?? currency;

  const query = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    const items = data?.holdings ?? [];
    if (!query) return items;
    return items.filter((h) => [h.name, h.ticker, h.isin, h.wkn].some((field) => field?.toLowerCase().includes(query)));
  }, [data, query]);
  const sortedHoldings = useSortedRows(filtered, sort, COMPARATORS, BY_VALUE_DESC);
  const allShown = sortedHoldings.length === data?.holdings.length;
  const rows = useMemo<HoldingsRow[]>(() => {
    const cash = (data?.cashAccounts ?? []).filter((a) => !query || a.name.toLowerCase().includes(query));
    return [
      ...sortedHoldings.map((item) => ({ kind: 'security' as const, item })),
      ...cash.map((item) => ({ kind: 'cash' as const, item })),
    ];
  }, [sortedHoldings, data, query]);

  const shareModel = useMemo(
    () =>
      viewMode === 'list' && data && sortedHoldings.length > 0
        ? holdingsShareModel(
            {
              holdings: sortedHoldings,
              cash: !query && data.cashAccounts.length > 0 ? { value: data.cashValue, weight: data.cashWeight } : null,
              totalValue: query ? null : data.totalValue,
              currency: activeCurrency,
              subtitle: shareSubtitle({ to: data.asOf, filter: query ? 'search' : filter }, t, locale),
            },
            t,
          )
        : null,
    [viewMode, data, sortedHoldings, activeCurrency, query, filter, t, locale],
  );
  useShareImage(shareModel);

  const columns = useMemo<DataTableColumn<HoldingsRow>[]>(
    () => [
      {
        id: 'name',
        header: t('holdings.security'),
        sortKey: 'name',
        fill: true,
        cell: (row) =>
          row.kind === 'cash' ? (
            <div className="min-w-0 max-w-[280px] flex items-center gap-2">
              <Wallet className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
              <div className="min-w-0">
                <div className="font-medium text-fg truncate">{row.item.name}</div>
                <div className="text-xs text-fg-muted truncate">
                  {t('holdings.cash')} · {row.item.accountCurrency}
                </div>
              </div>
            </div>
          ) : (
            <div className="min-w-0 max-w-[320px]">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-medium text-fg truncate">{row.item.name}</span>
                <PositionMarkers item={row.item} />
              </div>
              <div className="text-xs text-fg-muted truncate">
                {[row.item.ticker, row.item.isin].filter(Boolean).join(' · ') || row.item.securityCurrency}
              </div>
            </div>
          ),
      },
      {
        id: 'shares',
        secondary: true,
        header: t('holdings.shares'),
        align: 'right',
        sortKey: 'shares',
        cell: (row) =>
          row.kind === 'cash' ? null : (
            <span className={cn('tabular-nums', row.item.shares < 0 ? 'text-negative font-medium' : 'text-fg-muted')}>
              {formatShares(row.item.shares, locale)}
            </span>
          ),
      },
      {
        id: 'currentPrice',
        secondary: true,
        header: t('holdings.price'),
        align: 'right',
        sortKey: 'currentPrice',
        cellClassName: 'tabular-nums text-fg-muted',
        cell: (row) =>
          row.kind === 'cash' ? null : formatPrice(row.item.currentPrice, row.item.securityCurrency, locale),
      },
      {
        id: 'marketValue',
        header: t('holdings.marketValue'),
        align: 'right',
        sortKey: 'marketValue',
        cell: (row) => {
          const value = row.kind === 'cash' ? row.item.valueInReportingCurrency : row.item.marketValue;
          return (
            <span className={cn('font-semibold tabular-nums', value < 0 ? 'text-negative' : 'text-fg')}>
              {formatCurrency(value, activeCurrency, locale)}
            </span>
          );
        },
      },
      {
        id: 'costBasis',
        secondary: true,
        header: t('holdings.costBasis'),
        align: 'right',
        sortKey: 'costBasis',
        cellClassName: 'tabular-nums text-fg-muted',
        cell: (row) => (row.kind === 'cash' ? null : formatCurrency(row.item.costBasis, activeCurrency, locale)),
      },
      {
        id: 'unrealizedGain',
        header: t('holdings.gain'),
        align: 'right',
        sortKey: 'unrealizedGain',
        cell: (row) => {
          if (row.kind === 'cash') return null;
          // Nothing left to gain or lose; the realized result is on the security page.
          if (row.item.closed) return <span className="text-fg-muted">—</span>;
          const tone = gainTone(row.item.unrealizedGain);
          return (
            <div className="flex flex-col items-end gap-0.5">
              <span className={`text-xs font-medium tabular-nums ${GAIN_TEXT[tone]}`}>
                {formatCurrency(row.item.unrealizedGain, activeCurrency, locale, { signed: true })}
              </span>
              {row.item.unrealizedGainPct !== null && (
                <Badge variant={tone} className="tabular-nums text-[11px]">
                  {formatPercent(row.item.unrealizedGainPct, locale, { signed: true, isRatio: true })}
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        id: 'weight',
        header: t('holdings.weight'),
        align: 'right',
        sortKey: 'weight',
        cell: (row) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <span className="tabular-nums text-fg-muted">
              {formatPercent(row.item.weight, locale, { isRatio: true, fractionDigits: 1 })}
            </span>
            <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
          </div>
        ),
      },
    ],
    [t, locale, activeCurrency],
  );

  const renderMobileRow = (row: HoldingsRow) => {
    if (row.kind === 'cash') {
      const a = row.item;
      return {
        main: (
          <>
            <div className="flex items-center gap-1.5 min-w-0">
              <Wallet className="h-3.5 w-3.5 shrink-0 text-fg-muted" aria-hidden="true" />
              <span className="text-sm font-medium text-fg truncate">{a.name}</span>
            </div>
            <div className="text-[11px] text-fg-muted truncate mt-0.5 tabular-nums">
              {t('holdings.cash')} ·{' '}
              {a.accountCurrency !== activeCurrency
                ? `${formatCurrency(a.balance, a.accountCurrency, locale)} · `
                : ''}
              {formatPercent(a.weight, locale, { isRatio: true, fractionDigits: 1 })}
            </div>
          </>
        ),
        aside: (
          <div
            className={cn(
              'text-sm font-semibold tabular-nums',
              a.valueInReportingCurrency < 0 ? 'text-negative' : 'text-fg',
            )}
          >
            {formatCurrency(a.valueInReportingCurrency, activeCurrency, locale)}
          </div>
        ),
      };
    }
    const item = row.item;
    const tone = gainTone(item.unrealizedGain);
    return {
      main: (
        <>
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-sm font-medium text-fg truncate">{item.name}</span>
            <PositionMarkers item={item} />
          </div>
          <div className="text-[11px] text-fg-muted truncate mt-0.5 tabular-nums">
            {item.closed ? (
              [item.ticker, item.isin].filter(Boolean).join(' · ') || item.securityCurrency
            ) : (
              <>
                <span className={item.shares < 0 ? 'text-negative font-medium' : undefined}>
                  {formatShares(item.shares, locale)}
                </span>{' '}
                × {formatPrice(item.currentPrice, item.securityCurrency, locale)} ·{' '}
                {formatPercent(item.weight, locale, { isRatio: true, fractionDigits: 1 })}
              </>
            )}
          </div>
        </>
      ),
      aside: (
        <>
          <div className={cn('text-sm font-semibold tabular-nums', item.marketValue < 0 ? 'text-negative' : 'text-fg')}>
            {formatCurrency(item.marketValue, activeCurrency, locale)}
          </div>
          {!item.closed && (
            <div className="mt-0.5 flex items-center justify-end gap-1.5">
              <span className={`text-[11px] tabular-nums ${GAIN_TEXT[tone]}`}>
                {formatCurrency(item.unrealizedGain, activeCurrency, locale, { signed: true })}
              </span>
              {item.unrealizedGainPct !== null && (
                <Badge variant={tone} className="tabular-nums text-[10px] px-1.5 py-0">
                  {formatPercent(item.unrealizedGainPct, locale, { signed: true, isRatio: true })}
                </Badge>
              )}
            </div>
          )}
        </>
      ),
    };
  };

  const viewSwitch = {
    value: viewMode,
    onChange: (v: string) => setViewMode(v as HoldingsViewMode),
    options: [
      { value: 'list', label: t('holdings.viewList'), icon: List },
      { value: 'donut', label: t('holdings.viewDonut'), icon: PieChart },
    ],
  };

  return (
    <Page className={shownDay ? AS_OF_STICKY_TOP : undefined}>
      <PageHeader
        title={t('holdings.title')}
        figure={{
          label: t('holdings.totalValue'),
          value: (
            <span className={staleClass}>{data ? formatCurrency(data.totalValue, activeCurrency, locale) : '—'}</span>
          ),
        }}
        // The demo only has the exported day.
        actions={IS_DEMO_MODE ? undefined : <AsOfPicker value={shownDay} onChange={setAsOf} />}
      />
      {shownDay && <AsOfNotice value={shownDay} onChange={setAsOf} />}

      <QueryState query={holdingsQuery} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
        {(holdings) => (
          <PageSection className={cn(staleClass, viewMode === 'donut' && 'overflow-visible')}>
            {viewMode === 'donut' ? (
              <>
                <ListHeader summary={t('holdings.count', { count: holdings.holdings.length })} views={viewSwitch} />
                <HoldingsDonut
                  data={holdings}
                  currency={activeCurrency}
                  onOpen={openSecurity}
                  emptyTitle={filter !== 'all' ? t('holdings.empty') : noneTitle}
                />
              </>
            ) : (
              <>
                <ListHeader
                  summary={
                    <>
                      {/* Phones: five controls share the row, so the count goes without its noun. */}
                      <span className="md:hidden" aria-hidden="true">
                        {allShown ? sortedHoldings.length : `${sortedHoldings.length}/${holdings.holdings.length}`}
                      </span>
                      <span className="max-md:sr-only">
                        {allShown
                          ? t('holdings.count', { count: sortedHoldings.length })
                          : t('list.ofTotal', { shown: sortedHoldings.length, total: holdings.holdings.length })}
                      </span>
                    </>
                  }
                  search={{ value: search, onChange: setSearch, placeholder: t('holdings.searchPlaceholder') }}
                  sort={{
                    state: sort,
                    options: [
                      { value: 'marketValue', label: t('holdings.marketValue') },
                      { value: 'weight', label: t('holdings.weight') },
                      { value: 'unrealizedGainPct', label: t('holdings.returnPct') },
                      { value: 'unrealizedGain', label: t('holdings.gain') },
                      { value: 'name', label: t('holdings.security') },
                    ],
                  }}
                  filter={
                    IS_DEMO_MODE
                      ? undefined
                      : {
                          activeCount: closedFilter.length,
                          onReset: () => setClosedFilter([]),
                          children: (
                            <FilterGroup
                              label={t('holdings.filterPositions')}
                              multiple
                              value={closedFilter}
                              onChange={setClosedFilter}
                              chips={[{ value: 'closed', label: t('holdings.includeZero') }]}
                            />
                          ),
                        }
                  }
                  views={viewSwitch}
                />
                <PagedList
                  rows={rows}
                  columns={columns}
                  getRowKey={rowKey}
                  renderMobileRow={renderMobileRow}
                  sort={sort}
                  rowType="object"
                  onRowClick={(row) =>
                    row.kind === 'cash' ? openAccount(row.item.accountUuid) : openSecurity(row.item.securityUuid)
                  }
                  prefetchRow={(row) => {
                    if (row.kind === 'security') prefetchSecurity(row.item.securityUuid);
                  }}
                  getRowAriaLabel={(row) => row.item.name}
                  emptyTitle={search.trim() || filter !== 'all' ? t('holdings.empty') : noneTitle}
                />
              </>
            )}
          </PageSection>
        )}
      </QueryState>
    </Page>
  );
}

/** Parqet-style positions donut: top 10 open holdings plus an "Other" bucket, with a tappable legend. */
function HoldingsDonut({
  data,
  currency,
  onOpen,
  emptyTitle,
}: {
  data: HoldingsResponse;
  currency: string;
  onOpen: (uuid: string) => void;
  emptyTitle: string;
}) {
  const { t } = useTranslation();
  const { locale, filter } = usePortfolio();

  const slices: DonutSliceInput[] = useMemo(() => {
    const open = data.holdings.filter((h) => h.marketValue > 0).sort(BY_VALUE_DESC);
    const top: DonutSliceInput[] = open.slice(0, MAX_DONUT_SLICES).map((h, idx) => ({
      id: h.securityUuid,
      name: h.name,
      value: h.marketValue,
      weight: h.weight,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    }));
    const tail = open.slice(MAX_DONUT_SLICES);
    if (tail.length > 0) {
      top.push({
        id: OTHER_SLICE_ID,
        name: t('holdings.other'),
        value: tail.reduce((acc, h) => acc + h.marketValue, 0),
        weight: data.totalValue > 0 ? tail.reduce((acc, h) => acc + (h.weight ?? 0), 0) : null,
        color: '#64748b',
      });
    }
    // Cash is part of the total like in PP's statement of assets, so the ring and the weights both add up.
    if (data.cashValue > 0) {
      top.push({
        id: CASH_SLICE_ID,
        name: t('holdings.cash'),
        value: data.cashValue,
        weight: data.cashWeight,
        color: CASH_COLOR,
      });
    }
    return top;
  }, [data, t]);

  const select = useCallback(
    (slice: DonutSliceInput) => {
      if (slice.id && slice.id !== OTHER_SLICE_ID && slice.id !== CASH_SLICE_ID) onOpen(slice.id);
    },
    [onOpen],
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const hasNegative = data.holdings.some((h) => h.marketValue < 0) || data.cashValue < 0;
  const legendItems = useMemo(() => slices.map((s) => ({ ...s, clickable: s.id !== OTHER_SLICE_ID && s.id !== CASH_SLICE_ID })), [slices]);

  const shareModel = useMemo(
    () =>
      slices.length > 0
        ? ringShareModel(
            {
              title: t('holdings.title'),
              subtitle: shareSubtitle({ to: data.asOf, filter }, t, locale),
              entries: slices,
              total: { label: t('common.total'), value: data.totalValue, currency },
              note: [t('holdings.count', { count: data.holdings.length })],
              hasNegative,
            },
            t,
          )
        : null,
    [slices, data, currency, hasNegative, filter, locale, t],
  );
  useShareImage(shareModel);

  if (slices.length === 0) {
    return <EmptyState title={emptyTitle} />;
  }

  return (
    <CardContent className="pt-4 space-y-3">
      <DonutChart
        slices={slices}
        currency={currency}
        ariaLabel={t('holdings.allocationChart')}
        className="h-[260px] sm:h-[320px] lg:h-[520px]"
        radius={['58%', '88%']}
        centerValue={formatCurrency(data.totalValue, currency, locale)}
        centerLabel={t('common.total')}
        onSelectSlice={select}
        activeId={activeId}
        onActiveChange={setActiveId}
      />
      {hasNegative && (
        <p className="flex items-center justify-center gap-1 text-[11px] text-warning">
          <TriangleAlert className="h-3 w-3" aria-hidden="true" />
          {t('donut.negativeNotInChart')}
        </p>
      )}
      <DonutLegend
        items={legendItems}
        currency={currency}
        activeId={activeId}
        onActiveChange={setActiveId}
        onSelect={select}
        columns={2}
      />
    </CardContent>
  );
}
