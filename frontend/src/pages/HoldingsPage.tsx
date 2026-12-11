import { useCallback, useMemo } from 'react';
import { ChevronRight, List, PieChart } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { HoldingItem, HoldingsResponse } from '@/api/types';
import { DonutChart, type DonutSliceInput } from '@/components/charts/DonutChart';
import { CHART_PALETTE } from '@/components/charts/EChart';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { ListHeader } from '@/components/ui/ListHeader';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { isOneOf, isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useHoldingsQuery } from '@/hooks/useQueries';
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
  const { currency, locale } = usePortfolio();
  const openSecurity = useOpenSecurity();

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
        cellClassName: 'tabular-nums text-fg-muted',
        cell: (item) => formatShares(item.shares, locale),
      },
      {
        id: 'currentPrice',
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

  return (
    <Page>
      <PageHeader
        title={t('holdings.title')}
        tabs={
          <PageTabs
            value={viewMode}
            onValueChange={setViewMode}
            ariaLabel={t('holdings.title')}
            tabs={[
              { value: 'list', label: t('holdings.viewList'), icon: List },
              { value: 'donut', label: t('holdings.viewDonut'), icon: PieChart },
            ]}
          />
        }
      />

      <QueryState query={holdingsQuery} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
        {(holdings) => (
          <TabPanel index={viewMode === 'donut' ? 1 : 0}>
            {viewMode === 'donut' ? (
              <HoldingsDonut data={holdings} currency={activeCurrency} onOpen={openSecurity} />
            ) : (
              <PageSection>
                <ListHeader
                  summary={
                    <>
                      <span className="font-semibold text-fg">
                        {formatCurrency(holdings.securitiesValue, activeCurrency, locale)}
                      </span>
                      {' · '}
                      {rows.length === holdings.holdings.length
                        ? t('holdings.count', { count: rows.length })
                        : t('list.ofTotal', { shown: rows.length, total: holdings.holdings.length })}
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
                />
                <PagedList
                  rows={rows}
                  columns={columns}
                  getRowKey={(row) => row.securityUuid}
                  renderMobileRow={renderMobileRow}
                  sort={sort}
                  rowType="object"
                  onRowClick={(row) => openSecurity(row.securityUuid)}
                  getRowAriaLabel={(row) => row.name}
                  emptyTitle={t('holdings.empty')}
                />
              </PageSection>
            )}
          </TabPanel>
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
}: {
  data: HoldingsResponse;
  currency: string;
  onOpen: (uuid: string) => void;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();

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

  if (slices.length === 0) {
    return (
      <PageSection>
        <EmptyState title={t('holdings.empty')} />
      </PageSection>
    );
  }

  return (
    <PageSection className="overflow-visible">
      <CardHeader>
        <CardTitle>{t('holdings.allocationChart')}</CardTitle>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-6">
            <DonutChart
              slices={slices}
              currency={currency}
              ariaLabel={t('holdings.allocationChart')}
              className="h-[260px] sm:h-[320px] lg:h-[400px]"
              radius={['58%', '88%']}
              centerValue={formatCurrency(data.securitiesValue, currency, locale)}
              centerLabel={t('common.total')}
              centerNote={t('holdings.count', { count: data.holdings.filter((h) => h.marketValue > 0).length })}
              onSelectSlice={select}
            />
          </div>
          <div className="lg:col-span-6">
            <ul className="divide-y divide-border/60">
              {slices.map((slice) => {
                const clickable = slice.id !== OTHER_SLICE_ID;
                return (
                  <li key={slice.id}>
                    <button
                      type="button"
                      disabled={!clickable}
                      onClick={() => select(slice)}
                      className={`w-full flex items-center justify-between gap-2 min-h-[44px] py-2 px-1.5 rounded-lg text-left text-xs transition-colors ${
                        clickable ? 'hover:bg-surface-hover active:bg-surface-hover cursor-pointer' : 'cursor-default'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: slice.color || CHART_PALETTE[0] }}
                        />
                        <span className="truncate text-fg font-medium text-sm">{slice.name}</span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="tabular-nums text-fg-muted">
                          {formatCurrency(slice.value, currency, locale)}
                        </span>
                        <span className="tabular-nums text-fg font-semibold w-12 text-right">
                          {formatPercent(slice.weight, locale, { isRatio: true, fractionDigits: 1 })}
                        </span>
                        {clickable ? (
                          <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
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
    </PageSection>
  );
}
