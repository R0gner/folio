import { useCallback, useMemo, useState } from 'react';
import { ChevronRight, List, PieChart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { HoldingItem, HoldingsResponse } from '@/api/types';
import { DonutChart, type DonutSliceInput } from '@/components/charts/DonutChart';
import { DonutLegend } from '@/components/charts/DonutLegend';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { CardContent } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { ListHeader } from '@/components/ui/ListHeader';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { isOneOf, isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useHoldingsQuery, usePrefetchSecurity } from '@/hooks/useQueries';
import { useScrollRestoration } from '@/hooks/useScrollRestoration';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { formatCurrency, formatPercent, formatShares } from '@/lib/format';

const MAX_DONUT_SLICES = 10;
const OTHER_SLICE_ID = '__other__';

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
  weight: byNumber((h) => h.weight),
  unrealizedGainPct: byNumber((h) => h.unrealizedGainPct, -Infinity),
  unrealizedGain: byNumber((h) => h.unrealizedGain),
  costBasis: byNumber((h) => h.costBasis),
  currentPrice: byNumber((h) => h.currentPrice),
  shares: byNumber((h) => h.shares),
  name: byText((h) => h.name),
};
const BY_VALUE_DESC: Comparator<HoldingItem> = (a, b) => b.marketValue - a.marketValue;

function gainTone(gain: number): 'positive' | 'negative' | 'default' {
  return gain > 0 ? 'positive' : gain < 0 ? 'negative' : 'default';
}
const GAIN_TEXT = { positive: 'text-positive', negative: 'text-negative', default: 'text-fg-muted' } as const;

export function HoldingsPage() {
  const { t } = useTranslation();
  const { currency, locale, filter } = usePortfolio();
  const openSecurity = useOpenSecurity();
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

  // Open positions only
  const holdingsQuery = useHoldingsQuery(false);
  const data = holdingsQuery.data;
  const activeCurrency = data?.currency ?? currency;
  useScrollRestoration(Boolean(data));

  const filtered = useMemo(() => {
    const items = data?.holdings ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((h) => [h.name, h.ticker, h.isin, h.wkn].some((field) => field?.toLowerCase().includes(q)));
  }, [data, search]);
  const rows = useSortedRows(filtered, sort, COMPARATORS, BY_VALUE_DESC);

  const columns = useMemo<DataTableColumn<HoldingItem>[]>(
    () => [
      {
        id: 'name',
        header: t('holdings.security'),
        sortKey: 'name',
        fill: true,
        cell: (item) => (
          <div className="min-w-0">
            <div className="font-medium text-fg truncate">{item.name}</div>
            <div className="text-xs text-fg-muted truncate">
              {[item.ticker, item.isin].filter(Boolean).join(' · ') || item.securityCurrency}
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
        cellClassName: 'tabular-nums text-fg-muted',
        cell: (item) => formatShares(item.shares, locale),
      },
      {
        id: 'currentPrice',
        secondary: true,
        header: t('holdings.price'),
        align: 'right',
        sortKey: 'currentPrice',
        cellClassName: 'tabular-nums text-fg-muted',
        cell: (item) => formatCurrency(item.currentPrice, item.securityCurrency, locale),
      },
      {
        id: 'marketValue',
        header: t('holdings.marketValue'),
        align: 'right',
        sortKey: 'marketValue',
        cellClassName: 'font-semibold tabular-nums text-fg',
        cell: (item) => formatCurrency(item.marketValue, activeCurrency, locale),
      },
      {
        id: 'costBasis',
        secondary: true,
        header: t('holdings.costBasis'),
        align: 'right',
        sortKey: 'costBasis',
        cellClassName: 'tabular-nums text-fg-muted',
        cell: (item) => formatCurrency(item.costBasis, activeCurrency, locale),
      },
      {
        id: 'unrealizedGain',
        header: t('holdings.gain'),
        align: 'right',
        sortKey: 'unrealizedGain',
        cell: (item) => {
          const tone = gainTone(item.unrealizedGain);
          return (
            <div className="flex flex-col items-end gap-0.5">
              <span className={`text-xs font-medium tabular-nums ${GAIN_TEXT[tone]}`}>
                {formatCurrency(item.unrealizedGain, activeCurrency, locale, { signed: true })}
              </span>
              <Badge variant={tone} className="tabular-nums text-[11px]">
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

  const renderMobileRow = (item: HoldingItem) => {
    const tone = gainTone(item.unrealizedGain);
    return {
      main: (
        <>
          <div className="text-sm font-medium text-fg truncate">{item.name}</div>
          <div className="text-[11px] text-fg-muted truncate mt-0.5 tabular-nums">
            {formatShares(item.shares, locale)} × {formatCurrency(item.currentPrice, item.securityCurrency, locale)} ·{' '}
            {formatPercent(item.weight, locale, { isRatio: true, fractionDigits: 1 })}
          </div>
        </>
      ),
      aside: (
        <>
          <div className="text-sm font-semibold tabular-nums text-fg">
            {formatCurrency(item.marketValue, activeCurrency, locale)}
          </div>
          <div className="mt-0.5 flex items-center justify-end gap-1.5">
            <span className={`text-[11px] tabular-nums ${GAIN_TEXT[tone]}`}>
              {formatCurrency(item.unrealizedGain, activeCurrency, locale, { signed: true })}
            </span>
            <Badge variant={tone} className="tabular-nums text-[10px] px-1.5 py-0">
              {formatPercent(item.unrealizedGainPct, locale, { signed: true, isRatio: true })}
            </Badge>
          </div>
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
    <Page>
      <PageHeader
        title={t('holdings.title')}
        figure={{
          label: t('holdings.depotValue'),
          value: data ? formatCurrency(data.securitiesValue, activeCurrency, locale) : '—',
        }}
      />

      <QueryState query={holdingsQuery} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
        {(holdings) => (
          <PageSection className={viewMode === 'donut' ? 'overflow-visible' : undefined}>
            {viewMode === 'donut' ? (
              <>
                <ListHeader summary={t('holdings.count', { count: holdings.holdings.length })} views={viewSwitch} />
                <HoldingsDonut
                  data={holdings}
                  currency={activeCurrency}
                  onOpen={openSecurity}
                  emptyTitle={t(filter !== 'all' ? 'holdings.empty' : 'holdings.none')}
                />
              </>
            ) : (
              <>
                <ListHeader
                  summary={
                    rows.length === holdings.holdings.length
                      ? t('holdings.count', { count: rows.length })
                      : t('list.ofTotal', { shown: rows.length, total: holdings.holdings.length })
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
                  views={viewSwitch}
                />
                <PagedList
                  rows={rows}
                  columns={columns}
                  getRowKey={(row) => row.securityUuid}
                  renderMobileRow={renderMobileRow}
                  sort={sort}
                  rowType="object"
                  onRowClick={(row) => openSecurity(row.securityUuid)}
                  prefetchRow={(row) => prefetchSecurity(row.securityUuid)}
                  getRowAriaLabel={(row) => row.name}
                  emptyTitle={t(search.trim() || filter !== 'all' ? 'holdings.empty' : 'holdings.none')}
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
        weight: tail.reduce((acc, h) => acc + h.weight, 0),
        color: '#64748b',
      });
    }
    return top;
  }, [data, t]);

  const select = useCallback(
    (slice: DonutSliceInput) => {
      if (slice.id && slice.id !== OTHER_SLICE_ID) onOpen(slice.id);
    },
    [onOpen],
  );

  const [activeId, setActiveId] = useState<string | null>(null);
  const legendItems = useMemo(() => slices.map((s) => ({ ...s, clickable: s.id !== OTHER_SLICE_ID })), [slices]);

  if (slices.length === 0) {
    return <EmptyState title={emptyTitle} />;
  }

  return (
    <CardContent className="pt-4">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-6">
          <DonutChart
            slices={slices}
            currency={currency}
            ariaLabel={t('holdings.allocationChart')}
            className="h-[260px] sm:h-[320px] lg:h-[400px]"
            radius={['58%', '88%']}
            onSelectSlice={select}
            activeId={activeId}
            onActiveChange={setActiveId}
          />
        </div>
        <div className="lg:col-span-6">
          <DonutLegend
            items={legendItems}
            currency={currency}
            activeId={activeId}
            onActiveChange={setActiveId}
            onSelect={select}
          />
        </div>
      </div>
    </CardContent>
  );
}
