import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { HoldingItem } from '@/api/types';
import { DonutChart, type DonutSliceInput } from '@/components/charts/DonutChart';
import { CHART_PALETTE } from '@/components/charts/EChart';
import { EmptyState, ErrorBanner } from '@/components/domain/StateFeedback';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Skeleton } from '@/components/ui/Skeleton';
import { SortSelect } from '@/components/ui/SortSelect';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useHoldingsQuery } from '@/hooks/useQueries';
import { saveRouteScroll, useScrollRestoration } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatPercent, formatShares } from '@/lib/format';

const MAX_DONUT_SLICES = 10;
const HOLDINGS_STATE_KEY = 'folio.holdingsState.v3';

type HoldingsViewMode = 'list' | 'donut';
type SortField =
  | 'marketValue'
  | 'weight'
  | 'unrealizedGainPct'
  | 'unrealizedGain'
  | 'costBasis'
  | 'currentPrice'
  | 'shares'
  | 'name';

interface PersistedHoldingsState {
  viewMode: HoldingsViewMode;
  search: string;
  sortBy: SortField;
  sortDir: 'asc' | 'desc';
}

const VALID_SORT_FIELDS = new Set<string>([
  'marketValue',
  'weight',
  'unrealizedGainPct',
  'unrealizedGain',
  'costBasis',
  'currentPrice',
  'shares',
  'name',
]);

function loadHoldingsState(): PersistedHoldingsState {
  try {
    const raw = sessionStorage.getItem(HOLDINGS_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedHoldingsState>;
      return {
        viewMode: parsed.viewMode === 'donut' ? 'donut' : 'list',
        search: typeof parsed.search === 'string' ? parsed.search : '',
        sortBy:
          typeof parsed.sortBy === 'string' && VALID_SORT_FIELDS.has(parsed.sortBy)
            ? (parsed.sortBy as SortField)
            : 'marketValue',
        sortDir: parsed.sortDir === 'asc' ? 'asc' : 'desc',
      };
    }
  } catch {
    // ignore storage errors
  }
  return { viewMode: 'list', search: '', sortBy: 'marketValue', sortDir: 'desc' };
}

export function HoldingsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { currency, locale } = usePortfolio();

  const initial = useMemo(() => loadHoldingsState(), []);
  const [viewMode, setViewMode] = useState<HoldingsViewMode>(initial.viewMode);
  const [search, setSearch] = useState(initial.search);
  const [sortBy, setSortBy] = useState<SortField>(initial.sortBy);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>(initial.sortDir);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        HOLDINGS_STATE_KEY,
        JSON.stringify({ viewMode, search, sortBy, sortDir }),
      );
    } catch {
      // ignore
    }
  }, [viewMode, search, sortBy, sortDir]);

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

  const sortedHoldings = useMemo(() => {
    const items = holdingsQuery.data?.holdings ?? [];
    const q = search.trim().toLowerCase();
    const filtered = q
      ? items.filter(
          (h) =>
            h.name.toLowerCase().includes(q) ||
            (h.ticker?.toLowerCase().includes(q) ?? false) ||
            (h.isin?.toLowerCase().includes(q) ?? false) ||
            (h.wkn?.toLowerCase().includes(q) ?? false),
        )
      : items.slice();

    const dir = sortDir === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      let cmp = 0;
      switch (sortBy) {
        case 'name':
          cmp = a.name.localeCompare(b.name);
          break;
        case 'shares':
          cmp = a.shares - b.shares;
          break;
        case 'currentPrice':
          cmp = (a.currentPrice ?? 0) - (b.currentPrice ?? 0);
          break;
        case 'costBasis':
          cmp = a.costBasis - b.costBasis;
          break;
        case 'unrealizedGain':
          cmp = a.unrealizedGain - b.unrealizedGain;
          break;
        case 'unrealizedGainPct':
          cmp = (a.unrealizedGainPct ?? -Infinity) - (b.unrealizedGainPct ?? -Infinity);
          break;
        case 'weight':
          cmp = a.weight - b.weight;
          break;
        case 'marketValue':
        default:
          cmp = a.marketValue - b.marketValue;
          break;
      }
      if (cmp !== 0) return cmp * dir;
      return b.marketValue - a.marketValue;
    });
    return filtered;
  }, [holdingsQuery.data, search, sortBy, sortDir]);

  const handleSort = useCallback(
    (key: string) => {
      const next = key as SortField;
      if (sortBy === next) {
        setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
      } else {
        setSortBy(next);
        setSortDir(next === 'name' ? 'asc' : 'desc');
      }
    },
    [sortBy],
  );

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

  const columns = useMemo<DataTableColumn<HoldingItem>[]>(
    () => [
      {
        id: 'name',
        header: t('holdings.security'),
        sortKey: 'name',
        cell: (item) => (
          <div className="min-w-0 max-w-[280px]">
            <div className="font-medium text-fg truncate">{item.name}</div>
            <div className="text-xs text-fg-muted truncate">
              {[item.ticker, item.isin].filter(Boolean).join(' · ') || item.securityCurrency}
            </div>
          </div>
        ),
      },
      {
        id: 'shares',
        header: t('holdings.shares'),
        align: 'right',
        sortKey: 'shares',
        cell: (item) => (
          <span className="tabular-nums text-fg-muted">{formatShares(item.shares, locale)}</span>
        ),
      },
      {
        id: 'currentPrice',
        header: t('holdings.price'),
        align: 'right',
        sortKey: 'currentPrice',
        cell: (item) => (
          <span className="tabular-nums text-fg-muted">
            {formatCurrency(item.currentPrice, item.securityCurrency, locale)}
          </span>
        ),
      },
      {
        id: 'marketValue',
        header: t('holdings.marketValue'),
        align: 'right',
        sortKey: 'marketValue',
        cell: (item) => (
          <span className="font-semibold tabular-nums text-fg">
            {formatCurrency(item.marketValue, activeCurrency, locale)}
          </span>
        ),
      },
      {
        id: 'costBasis',
        header: t('holdings.costBasis'),
        align: 'right',
        sortKey: 'costBasis',
        cell: (item) => (
          <span className="tabular-nums text-fg-muted">
            {formatCurrency(item.costBasis, activeCurrency, locale)}
          </span>
        ),
      },
      {
        id: 'unrealizedGain',
        header: t('holdings.gain'),
        align: 'right',
        sortKey: 'unrealizedGain',
        cell: (item) => {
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
      },
      {
        id: 'weight',
        header: t('holdings.weight'),
        align: 'right',
        sortKey: 'weight',
        cell: (item) => (
          <div className="inline-flex items-center justify-end gap-1.5">
            <span className="tabular-nums text-fg-muted">
              {formatPercent(item.weight, locale, { isRatio: true, fractionDigits: 1 })}
            </span>
            <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
          </div>
        ),
      },
    ],
    [t, locale, activeCurrency],
  );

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
                {t('holdings.count', { count: sortedHoldings.length })} ·{' '}
                {formatCurrency(holdingsQuery.data.securitiesValue, activeCurrency, locale)}
              </p>
            )}
          </div>

          <SegmentedControl
            value={viewMode}
            onValueChange={setViewMode}
            ariaLabel={t('holdings.title')}
            options={[
              { value: 'list', label: t('holdings.viewList') },
              { value: 'donut', label: t('holdings.viewDonut') },
            ]}
          />
        </div>

        {/* List Mode Controls: Search + Mobile-Only SortSelect */}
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

            <SortSelect
              sortBy={sortBy}
              sortDir={sortDir}
              onSortFieldChange={(field) => {
                setSortBy(field);
                setSortDir(field === 'name' ? 'asc' : 'desc');
              }}
              onToggleDir={() => setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              options={[
                { value: 'marketValue', label: t('holdings.marketValue') },
                { value: 'weight', label: t('holdings.weight') },
                { value: 'unrealizedGainPct', label: t('holdings.returnPct') },
                { value: 'unrealizedGain', label: t('holdings.gain') },
                { value: 'name', label: t('holdings.security') },
              ]}
            />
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
      ) : sortedHoldings.length === 0 ? (
        <Card bleed className="border-t-0 md:border-t">
          <EmptyState title={t('holdings.empty')} />
        </Card>
      ) : (
        <>
          {/* Canonical Desktop DataTable (>= 768px) — zero border flicker on sort */}
          <Card className="hidden md:block overflow-hidden">
            <DataTable
              data={sortedHoldings}
              columns={columns}
              getRowKey={(row) => row.securityUuid}
              sortBy={sortBy}
              sortDir={sortDir}
              onSort={handleSort}
              onRowClick={(row) => openSecurity(row.securityUuid)}
              getRowAriaLabel={(row) => row.name}
            />
          </Card>

          {/* Mobile Dense Full-Width List (< 768px) */}
          <div className="md:hidden bg-surface divide-y divide-border border-b border-border">
            {sortedHoldings.map((item) => {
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
