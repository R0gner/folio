import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowDownWideNarrow,
  ArrowUp,
  ArrowUpDown,
  ArrowUpNarrowWide,
  ChevronRight,
  Search,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { HoldingItem } from '@/api/types';
import { DonutChart, type DonutSliceInput } from '@/components/charts/DonutChart';
import { CHART_PALETTE } from '@/components/charts/EChart';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/Select';
import { Skeleton } from '@/components/ui/Skeleton';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useHoldingsQuery } from '@/hooks/useQueries';
import { saveRouteScroll, useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatPercent, formatShares } from '@/lib/format';

const columnHelper = createColumnHelper<HoldingItem>();
const MAX_DONUT_SLICES = 10;
const HOLDINGS_STATE_KEY = 'folio.holdingsState.v2';

type HoldingsViewMode = 'list' | 'donut';
type SortField = 'marketValue' | 'weight' | 'unrealizedGainPct' | 'unrealizedGain' | 'name';

interface PersistedHoldingsState {
  viewMode: HoldingsViewMode;
  search: string;
  sorting: SortingState;
}

function loadHoldingsState(): PersistedHoldingsState {
  try {
    const raw = sessionStorage.getItem(HOLDINGS_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedHoldingsState>;
      return {
        viewMode: parsed.viewMode === 'donut' ? 'donut' : 'list',
        search: typeof parsed.search === 'string' ? parsed.search : '',
        sorting:
          Array.isArray(parsed.sorting) && parsed.sorting.length > 0
            ? parsed.sorting
            : [{ id: 'marketValue', desc: true }],
      };
    }
  } catch {
    // ignore storage errors
  }
  return { viewMode: 'list', search: '', sorting: [{ id: 'marketValue', desc: true }] };
}

export function HoldingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { currency, locale } = usePortfolio();

  const initial = useMemo(() => loadHoldingsState(), []);
  const [viewMode, setViewMode] = useState<HoldingsViewMode>(initial.viewMode);
  const [search, setSearch] = useState(initial.search);
  const [sorting, setSorting] = useState<SortingState>(initial.sorting);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        HOLDINGS_STATE_KEY,
        JSON.stringify({ viewMode, search, sorting }),
      );
    } catch {
      // ignore
    }
  }, [viewMode, search, sorting]);

  // Open positions only in v0.1 Holdings view
  const holdingsQuery = useHoldingsQuery(false);
  const activeCurrency = holdingsQuery.data?.currency ?? currency;

  useScrollRestoration(Boolean(holdingsQuery.data));

  const openSecurity = useCallback(
    (uuid: string) => {
      saveRouteScroll('/holdings');
      navigate(`/securities/${uuid}`, { state: { fromTab: '/holdings' } });
    },
    [navigate],
  );

  const filteredHoldings = useMemo(() => {
    const items = holdingsQuery.data?.holdings ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        (h.ticker?.toLowerCase().includes(q) ?? false) ||
        (h.isin?.toLowerCase().includes(q) ?? false) ||
        (h.wkn?.toLowerCase().includes(q) ?? false),
    );
  }, [holdingsQuery.data, search]);

  const activeSort = sorting[0] ?? { id: 'marketValue', desc: true };
  const activeSortField: SortField = (
    ['marketValue', 'weight', 'unrealizedGainPct', 'unrealizedGain', 'name'].includes(activeSort.id)
      ? activeSort.id
      : 'marketValue'
  ) as SortField;
  const isDesc = activeSort.desc;

  const handleSortFieldChange = (field: string) => {
    const nextField = field as SortField;
    // Default Name to ascending, numeric metrics to descending
    const defaultDesc = nextField !== 'name';
    setSorting([{ id: nextField, desc: defaultDesc }]);
  };

  const toggleSortDirection = () => {
    setSorting([{ id: activeSortField, desc: !isDesc }]);
  };

  // Parqet-style Portfolio Positions Donut Chart (top 10 open holdings + "Other" bucket)
  const positionDonutSlices: DonutSliceInput[] = useMemo(() => {
    const open = (holdingsQuery.data?.holdings ?? [])
      .filter((h) => h.marketValue > 0)
      .slice()
      .sort((a, b) => b.marketValue - a.marketValue);

    if (open.length === 0) return [];

    const top = open.slice(0, MAX_DONUT_SLICES).map((h, idx) => ({
      id: h.securityUuid,
      name: h.name,
      value: h.marketValue,
      weight: h.weight,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    }));

    if (open.length > MAX_DONUT_SLICES) {
      const tail = open.slice(MAX_DONUT_SLICES);
      const otherValue = tail.reduce((acc, h) => acc + h.marketValue, 0);
      const otherWeight = tail.reduce((acc, h) => acc + h.weight, 0);
      top.push({
        id: '__other__',
        name: t('holdings.other'),
        value: otherValue,
        weight: otherWeight,
        color: '#64748b',
      });
    }
    return top;
  }, [holdingsQuery.data, t]);

  const handleSelectDonutSlice = useCallback(
    (slice: DonutSliceInput) => {
      if (slice.id && slice.id !== '__other__') {
        openSecurity(slice.id);
      }
    },
    [openSecurity],
  );

  const columns = useMemo(
    () => [
      columnHelper.accessor('name', {
        header: t('holdings.security'),
        cell: (info) => {
          const item = info.row.original;
          return (
            <div className="min-w-0 max-w-[280px]">
              <div className="font-medium text-fg truncate">{item.name}</div>
              <div className="text-xs text-fg-muted truncate">
                {[item.ticker, item.isin].filter(Boolean).join(' · ') || item.securityCurrency}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor('shares', {
        header: t('holdings.shares'),
        cell: (info) => (
          <span className="tabular-nums text-fg-muted">{formatShares(info.getValue(), locale)}</span>
        ),
      }),
      columnHelper.accessor('currentPrice', {
        header: t('holdings.price'),
        cell: (info) => (
          <span className="tabular-nums text-fg-muted">
            {formatCurrency(info.getValue(), info.row.original.securityCurrency, locale)}
          </span>
        ),
      }),
      columnHelper.accessor('marketValue', {
        header: t('holdings.marketValue'),
        cell: (info) => (
          <span className="font-semibold tabular-nums text-fg">
            {formatCurrency(info.getValue(), activeCurrency, locale)}
          </span>
        ),
      }),
      columnHelper.accessor('costBasis', {
        header: t('holdings.costBasis'),
        cell: (info) => (
          <span className="tabular-nums text-fg-muted">
            {formatCurrency(info.getValue(), activeCurrency, locale)}
          </span>
        ),
      }),
      columnHelper.accessor('unrealizedGain', {
        header: t('holdings.gain'),
        cell: (info) => {
          const item = info.row.original;
          const variant =
            item.unrealizedGain > 0
              ? 'positive'
              : item.unrealizedGain < 0
                ? 'negative'
                : 'default';
          return (
            <div className="flex flex-col items-end gap-0.5">
              <span
                className={`text-xs font-medium tabular-nums ${
                  item.unrealizedGain > 0
                    ? 'text-positive'
                    : item.unrealizedGain < 0
                      ? 'text-negative'
                      : 'text-fg-muted'
                }`}
              >
                {formatCurrency(item.unrealizedGain, activeCurrency, locale, { signed: true })}
              </span>
              <Badge variant={variant} className="tabular-nums text-[11px]">
                {formatPercent(item.unrealizedGainPct, locale, { signed: true, isRatio: true })}
              </Badge>
            </div>
          );
        },
      }),
      columnHelper.accessor('unrealizedGainPct', {
        header: t('holdings.returnPct'),
        cell: (info) => (
          <span className="tabular-nums text-fg-muted">
            {formatPercent(info.getValue(), locale, { signed: true, isRatio: true })}
          </span>
        ),
      }),
      columnHelper.accessor('weight', {
        header: t('holdings.weight'),
        cell: (info) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <span className="tabular-nums text-fg-muted">
              {formatPercent(info.getValue(), locale, { isRatio: true, fractionDigits: 1 })}
            </span>
            <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
          </div>
        ),
      }),
    ],
    [t, locale, activeCurrency],
  );

  const table = useReactTable({
    data: filteredHoldings,
    columns,
    state: { sorting, columnVisibility: { unrealizedGainPct: false } },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  if (holdingsQuery.isError) {
    return (
      <div className="p-3.5 md:p-0">
        <ErrorBanner
          message={holdingsQuery.error instanceof Error ? holdingsQuery.error.message : undefined}
          onRetry={() => void holdingsQuery.refetch()}
        />
      </div>
    );
  }

  const isInitialLoading = !holdingsQuery.data && holdingsQuery.isPending;

  return (
    <div className="space-y-0 md:space-y-5">
      {/* Top Bar: Summary + List|Donut Toggle */}
      <div className="flex flex-col gap-2.5 px-3.5 py-3 md:p-0 border-b border-border md:border-none bg-surface md:bg-transparent">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="hidden md:block text-xl font-semibold tracking-tight text-fg">
              {t('holdings.title')}
            </h1>
            {holdingsQuery.data && (
              <p className="text-xs text-fg-muted md:mt-0.5 tabular-nums">
                {t('holdings.count', { count: filteredHoldings.length })} ·{' '}
                {formatCurrency(holdingsQuery.data.securitiesValue, activeCurrency, locale)}
              </p>
            )}
          </div>

          {/* Clean List | Donut Segmented Toggle */}
          <div
            role="group"
            aria-label={t('holdings.title')}
            className="inline-flex rounded-lg border border-border bg-bg p-0.5 shrink-0"
          >
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-pressed={viewMode === 'list'}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-surface text-fg shadow-xs'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              {t('holdings.viewList')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('donut')}
              aria-pressed={viewMode === 'donut'}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                viewMode === 'donut'
                  ? 'bg-surface text-fg shadow-xs'
                  : 'text-fg-muted hover:text-fg'
              }`}
            >
              {t('holdings.viewDonut')}
            </button>
          </div>
        </div>

        {/* List Mode Controls: Search + Sort Field + Sort Direction (Mobile & Desktop) */}
        {viewMode === 'list' && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="h-4 w-4 text-fg-subtle absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('holdings.searchPlaceholder')}
                aria-label={t('holdings.searchPlaceholder')}
                className="pl-9 h-10 md:h-9"
              />
            </div>

            <div className="flex md:hidden items-center gap-1.5">
              <Select value={activeSortField} onValueChange={handleSortFieldChange}>
                <SelectTrigger
                  aria-label={t('holdings.sortBy')}
                  className="flex-1 sm:w-40 h-10 md:h-9"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="marketValue">{t('holdings.marketValue')}</SelectItem>
                  <SelectItem value="weight">{t('holdings.weight')}</SelectItem>
                  <SelectItem value="unrealizedGainPct">{t('holdings.returnPct')}</SelectItem>
                  <SelectItem value="unrealizedGain">{t('holdings.gain')}</SelectItem>
                  <SelectItem value="name">{t('holdings.security')}</SelectItem>
                </SelectContent>
              </Select>

              <Button
                variant="secondary"
                size="icon"
                onClick={toggleSortDirection}
                aria-label={t('holdings.sortDirection')}
                title={t('holdings.sortDirection')}
                className="h-10 w-10 md:h-9 md:w-9 shrink-0"
              >
                {isDesc ? (
                  <ArrowDownWideNarrow className="h-4 w-4" />
                ) : (
                  <ArrowUpNarrowWide className="h-4 w-4" />
                )}
              </Button>
            </div>
          </div>
        )}
      </div>

      {isInitialLoading ? (
        <div className="space-y-2 p-3.5 md:p-0">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : viewMode === 'donut' ? (
        positionDonutSlices.length === 0 ? (
          <Card bleed className="border-t-0 md:border-t">
            <EmptyState title={t('holdings.empty')} />
          </Card>
        ) : (
          <Card bleed className="border-t-0 md:border-t">
            <CardHeader>
              <CardTitle>{t('holdings.allocationChart')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-6">
                  <DonutChart
                    slices={positionDonutSlices}
                    currency={activeCurrency}
                    ariaLabel={t('holdings.allocationChart')}
                    className="h-[260px] sm:h-[320px] lg:h-[400px]"
                    radius={['58%', '88%']}
                    centerValue={formatCurrency(
                      holdingsQuery.data?.securitiesValue,
                      activeCurrency,
                      locale,
                    )}
                    centerLabel={t('common.total')}
                    onSelectSlice={handleSelectDonutSlice}
                  />
                </div>
                <div className="lg:col-span-6">
                  <ul className="divide-y divide-border/60">
                    {positionDonutSlices.map((slice) => {
                      const clickable = slice.id !== '__other__';
                      return (
                        <li key={slice.id}>
                          <button
                            type="button"
                            disabled={!clickable}
                            onClick={() => handleSelectDonutSlice(slice)}
                            className={`w-full flex items-center justify-between gap-2 min-h-[44px] py-2 px-1.5 rounded-lg text-left text-xs transition-colors ${
                              clickable
                                ? 'hover:bg-surface-hover active:bg-surface-hover cursor-pointer'
                                : 'cursor-default'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0 flex-1">
                              <span
                                className="h-2.5 w-2.5 rounded-full shrink-0"
                                style={{ backgroundColor: slice.color || CHART_PALETTE[0] }}
                              />
                              <span className="truncate text-fg font-medium text-sm">
                                {slice.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <span className="tabular-nums text-fg-muted">
                                {formatCurrency(slice.value, activeCurrency, locale)}
                              </span>
                              <span className="tabular-nums text-fg font-semibold w-12 text-right">
                                {formatPercent(slice.weight, locale, {
                                  isRatio: true,
                                  fractionDigits: 1,
                                })}
                              </span>
                              {clickable ? (
                                <ChevronRight
                                  className="h-4 w-4 text-fg-subtle shrink-0"
                                  aria-hidden="true"
                                />
                              ) : (
                                <span className="w-4 shrink-0" aria-hidden="true" />
                              )}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>
            </CardContent>
          </Card>
        )
      ) : filteredHoldings.length === 0 ? (
        <Card bleed className="border-t-0 md:border-t">
          <EmptyState title={t('holdings.empty')} />
        </Card>
      ) : (
        <>
          {/* Desktop Table (>= 768px) */}
          <Card className="hidden md:block overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  {table.getHeaderGroups().map((hg) => (
                    <tr key={hg.id} className="border-b border-border bg-surface-subtle">
                      {hg.headers.map((header, idx) => {
                        const sortDir = header.column.getIsSorted();
                        return (
                          <th
                            key={header.id}
                            scope="col"
                            className={`px-4 py-3 text-xs font-medium whitespace-nowrap ${
                              sortDir ? 'text-fg' : 'text-fg-muted'
                            } ${idx === 0 ? 'text-left' : 'text-right'}`}
                          >
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className={`inline-flex items-center gap-1 hover:text-fg transition-colors cursor-pointer ${
                                idx === 0 ? '' : 'flex-row-reverse'
                              }`}
                            >
                              {flexRender(header.column.columnDef.header, header.getContext())}
                              {sortDir === 'asc' ? (
                                <ArrowUp className="h-3.5 w-3.5 text-accent" />
                              ) : sortDir === 'desc' ? (
                                <ArrowDown className="h-3.5 w-3.5 text-accent" />
                              ) : (
                                <ArrowUpDown className="h-3 w-3 opacity-50" />
                              )}
                            </button>
                          </th>
                        );
                      })}
                    </tr>
                  ))}
                </thead>
                <tbody className="divide-y divide-border">
                  {table.getRowModel().rows.map((row) => (
                    <tr
                      key={row.id}
                      onClick={() => openSecurity(row.original.securityUuid)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          openSecurity(row.original.securityUuid);
                        }
                      }}
                      tabIndex={0}
                      role="link"
                      aria-label={row.original.name}
                      className="hover:bg-surface-hover transition-colors cursor-pointer focus-visible:outline-none focus-visible:bg-surface-hover"
                    >
                      {row.getVisibleCells().map((cell, idx) => (
                        <td
                          key={cell.id}
                          className={`px-4 py-3 ${idx === 0 ? 'text-left' : 'text-right'}`}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Mobile Dense Full-Width List (< 768px) */}
          <div className="md:hidden bg-surface divide-y divide-border border-b border-border">
            {table.getRowModel().rows.map((row) => {
              const item = row.original;
              const variant =
                item.unrealizedGain > 0
                  ? 'positive'
                  : item.unrealizedGain < 0
                    ? 'negative'
                    : 'default';
              return (
                <div
                  key={item.securityUuid}
                  role="link"
                  tabIndex={0}
                  aria-label={item.name}
                  onClick={() => openSecurity(item.securityUuid)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openSecurity(item.securityUuid);
                    }
                  }}
                  className="flex items-center justify-between gap-2 min-h-[54px] px-3.5 py-2.5 active:bg-surface-hover cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-fg truncate">{item.name}</div>
                    <div className="text-[11px] text-fg-muted truncate mt-0.5 tabular-nums">
                      {formatShares(item.shares, locale)} ×{' '}
                      {formatCurrency(item.currentPrice, item.securityCurrency, locale)} ·{' '}
                      {formatPercent(item.weight, locale, { isRatio: true, fractionDigits: 1 })}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-semibold tabular-nums text-fg">
                        {formatCurrency(item.marketValue, activeCurrency, locale)}
                      </div>
                      <div className="mt-0.5 flex items-center justify-end gap-1.5">
                        <span
                          className={`text-[11px] tabular-nums ${
                            item.unrealizedGain > 0
                              ? 'text-positive'
                              : item.unrealizedGain < 0
                                ? 'text-negative'
                                : 'text-fg-muted'
                          }`}
                        >
                          {formatCurrency(item.unrealizedGain, activeCurrency, locale, {
                            signed: true,
                          })}
                        </span>
                        <Badge variant={variant} className="tabular-nums text-[10px] px-1.5 py-0">
                          {formatPercent(item.unrealizedGainPct, locale, {
                            signed: true,
                            isRatio: true,
                          })}
                        </Badge>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
