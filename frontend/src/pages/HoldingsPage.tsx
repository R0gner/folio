import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, List, PieChart, TriangleAlert, Wallet } from 'lucide-react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import type { HoldingItem, HoldingsResponse, IsoDate, SecurityPriceFigures } from '@/api/types';
import { DonutChart, type DonutSliceInput } from '@/components/charts/DonutChart';
import { DonutLegend } from '@/components/charts/DonutLegend';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { AS_OF_STICKY_TOP, AsOfNotice, AsOfPicker } from '@/components/domain/AsOfPicker';
import { FigureInfo } from '@/components/domain/FigureInfo';
import { GroupByPicker } from '@/components/domain/GroupByPicker';
import { OverAssignedNotice } from '@/components/domain/OverAssignedNotice';
import { holdingsShareModel } from '@/components/share/holdingsShareModel';
import { ringShareModel } from '@/components/share/ringShareModel';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { CardContent } from '@/components/ui/Card';
import { ColumnsEditor } from '@/components/ui/ColumnsEditor';
import type { ColumnDef } from '@/components/ui/ConfigurableList';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { useOpenAccount, useOpenSecurity } from '@/hooks/useAppNavigation';
import { useCategoryOptions } from '@/hooks/useCategoryOptions';
import { useColumnChoice } from '@/components/ui/useColumnChoice';
import { useLinkParams } from '@/hooks/useLinkParams';
import { isOneOf, isString, usePersistentState } from '@/hooks/usePersistentState';
import { usePageActions, useShareImage } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { usePriceColumns } from '@/components/domain/usePriceColumns';
import { useHoldingsQuery, usePrefetchSecurity, useSecurityPricesQuery } from '@/hooks/useQueries';
import { sortByValue, useSortState } from '@/hooks/useSort';
import { accountPath, securityPath } from '@/lib/routes';
import { cn } from '@/lib/cn';
import { isIsoDate, todayIsoDate } from '@/lib/dates';
import type { FigureId } from '@/lib/figures';
import { formatCurrency, formatIrr, formatPercent, formatPrice, formatShares } from '@/lib/format';
import { groupedRows, holdingRowKey, positionRows, type HoldingsRow } from '@/lib/holdingRows';
import { SECURITY_RISK_METRICS, securityRiskFigure } from '@/lib/riskMetrics';
import { isPriceColumn } from '@/lib/priceRange';
import { shareSubtitle } from '@/lib/shareImage/subtitle';

const MAX_DONUT_SLICES = 10;
const OTHER_SLICE_ID = '__other__';
const CASH_SLICE_ID = '__cash__';
const CASH_COLOR = '#94a3b8';

const VIEW_MODES = ['list', 'donut'] as const;
type HoldingsViewMode = (typeof VIEW_MODES)[number];

/** Shown until the user chooses; from 1024 to 1280 px without the ones marked `secondary`. */
const DEFAULT_COLUMNS = ['shares', 'currentPrice', 'marketValue', 'costBasis', 'unrealizedGain', 'weight'] as const;
type HoldingColumn = ColumnDef<HoldingsRow> & { secondary?: boolean };

const BY_VALUE_DESC = (a: HoldingItem, b: HoldingItem) => b.marketValue - a.marketValue;
const asRow = (item: HoldingItem): HoldingsRow => ({ kind: 'security', item });
/** Reads a figure of a security; categories and cash have none of their own. */
const ofSecurity = <V,>(get: (h: HoldingItem) => V) => (row: HoldingsRow): V | null => (row.kind === 'security' ? get(row.item) : null);

function gainTone(gain: number): 'positive' | 'negative' | 'default' {
  return gain > 0 ? 'positive' : gain < 0 ? 'negative' : 'default';
}
const GAIN_TEXT = { positive: 'text-positive', negative: 'text-negative', default: 'text-fg-muted' } as const;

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

/** Positions of a category line up with its name, behind the fold arrow. */
const MEMBER_INDENT = 'pl-6';

/** Cost and gain of a security or of the securities in a category; null for cash, which has neither. */
function gainFigures(row: HoldingsRow) {
  if (row.kind === 'cash' || (row.kind === 'group' && row.group.holdings.length === 0)) return null;
  return row.kind === 'group' ? row.group : row.item;
}

/** "6 positions · 5 cash accounts": the accounts are rows of the list too. */
function positionsText(t: TFunction, securities: number, cashAccounts: number): string {
  return [t('holdings.count', { count: securities }), cashAccounts > 0 && t('holdings.cashCount', { count: cashAccounts })]
    .filter(Boolean)
    .join(' · ');
}

/** Name of a category with its number of positions; on phones the line also has its share (`weight`). */
function GroupName({ row, foldable, weight = false }: { row: Extract<HoldingsRow, { kind: 'group' }>; foldable: boolean; weight?: boolean }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { group, open, shown, total } = row;
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <div className="flex min-w-0 items-start gap-2">
      {foldable && <Arrow className="mt-0.5 h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />}
      <div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: group.color }} aria-hidden="true" />
          <span className="truncate text-sm font-semibold text-fg">{group.name}</span>
        </div>
        <div className="mt-0.5 truncate text-[11px] tabular-nums text-fg-muted md:mt-0 md:text-xs">
          {weight && `${formatPercent(group.weight, locale, { isRatio: true, fractionDigits: 1 })} · `}
          {shown === total ? t('holdings.count', { count: total }) : t('list.ofTotal', { shown, total })}
        </div>
      </div>
    </div>
  );
}

/** Says that only a part of the position counts in this category. */
function CategoryPart({ part, ownLine = false }: { part: number | undefined; ownLine?: boolean }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  if (part === undefined) return null;
  const text = t('holdings.partInCategory', { percent: formatPercent(part, locale, { isRatio: true, fractionDigits: 0 }) });
  return ownLine ? <div className="mt-0.5 truncate text-[11px] tabular-nums text-fg-muted">{text}</div> : <> · {text}</>;
}

/** The chosen extra figure of a position on its own line; nothing when the position has none. */
function PhoneFigure({ label, children }: { label: string; children: ReactNode }) {
  if (children === null || children === undefined) return null;
  return (
    <div className="mt-0.5 flex min-w-0 items-baseline gap-1 text-[11px] tabular-nums text-fg-muted">
      <span className="truncate">{label}</span>
      <span className="shrink-0 text-fg">{children}</span>
    </div>
  );
}

function MobileGain({
  figures,
  currency,
}: {
  figures: { unrealizedGain: number; unrealizedGainPct: number | null };
  currency: string;
}) {
  const { locale } = usePortfolio();
  const tone = gainTone(figures.unrealizedGain);
  return (
    <div className="mt-0.5 flex items-center justify-end gap-1.5">
      <span className={`text-[11px] tabular-nums ${GAIN_TEXT[tone]}`}>
        {formatCurrency(figures.unrealizedGain, currency, locale, { signed: true })}
      </span>
      {figures.unrealizedGainPct !== null && (
        <Badge variant={tone} className="tabular-nums text-[10px] px-1.5 py-0">
          {formatPercent(figures.unrealizedGainPct, locale, { signed: true, isRatio: true })}
        </Badge>
      )}
    </div>
  );
}

/** What the list of holdings can show besides the name. Amounts are in `currency`, prices in that of the security. */
function useHoldingColumns(currency: string, pricesOf: (row: HoldingsRow) => SecurityPriceFigures | undefined): HoldingColumn[] {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const priceColumns = usePriceColumns(pricesOf);
  return useMemo(() => {
    const position = t('holdings.position');
    const result = t('holdings.result');
    const money = (value: number, signed = false) => formatCurrency(value, currency, locale, { signed });
    const amount = (id: string, label: string, get: (h: HoldingItem) => number): HoldingColumn => ({
      id,
      label,
      header: label,
      group: result,
      sortValue: ofSecurity(get),
      cell: ofSecurity((h) => <span className={GAIN_TEXT[gainTone(get(h))]}>{money(get(h), true)}</span>),
      compact: ofSecurity((h) => money(get(h), true)),
    });
    const rate = (id: string, label: string, get: (h: HoldingItem) => number | null, format: typeof formatIrr): HoldingColumn => ({
      id,
      label,
      header: label,
      group: result,
      sortValue: ofSecurity(get),
      cell: ofSecurity((h) => <span className={GAIN_TEXT[gainTone(get(h) ?? 0)]}>{format(get(h), locale)}</span>),
      compact: ofSecurity((h) => format(get(h), locale)),
    });
    const averagePrice = ofSecurity((h) => (h.averagePurchasePrice > 0 ? formatPrice(h.averagePurchasePrice, currency, locale) : null));
    return [
      {
        id: 'shares',
        secondary: true,
        header: t('holdings.shares'),
        label: t('holdings.shares'),
        group: position,
        sortValue: ofSecurity((h) => h.shares),
        compact: ofSecurity((h) => formatShares(h.shares, locale)),
        cell: (row) =>
          row.kind !== 'security' ? null : (
            <span className={cn('tabular-nums', row.item.shares < 0 ? 'text-negative font-medium' : 'text-fg-muted')}>
              {formatShares(row.item.shares, locale)}
            </span>
          ),
      },
      {
        id: 'currentPrice',
        secondary: true,
        header: t('holdings.price'),
        label: t('holdings.price'),
        group: position,
        sortValue: ofSecurity((h) => h.currentPrice),
        compact: ofSecurity((h) => formatPrice(h.currentPrice, h.securityCurrency, locale)),
        cell: (row) =>
          row.kind !== 'security' ? null : (
            <span className="text-fg-muted">{formatPrice(row.item.currentPrice, row.item.securityCurrency, locale)}</span>
          ),
      },
      {
        id: 'marketValue',
        header: t('holdings.marketValue'),
        label: t('holdings.marketValue'),
        group: position,
        sortValue: ofSecurity((h) => h.marketValue),
        compact: ofSecurity((h) => money(h.marketValue)),
        cell: (row) => {
          const value =
            row.kind === 'group'
              ? row.group.value
              : row.kind === 'cash'
                ? row.item.valueInReportingCurrency
                : row.item.marketValue;
          return (
            <span className={cn('font-semibold tabular-nums', value < 0 ? 'text-negative' : 'text-fg')}>
              {money(value)}
            </span>
          );
        },
      },
      {
        id: 'costBasis',
        secondary: true,
        header: t('holdings.costBasis'),
        label: t('holdings.costBasis'),
        group: position,
        sortValue: ofSecurity((h) => h.costBasis),
        compact: ofSecurity((h) => money(h.costBasis)),
        cell: (row) => {
          const figures = gainFigures(row);
          return figures && <span className="text-fg-muted">{money(figures.costBasis)}</span>;
        },
      },
      {
        id: 'unrealizedGain',
        header: t('holdings.gain'),
        label: t('holdings.gain'),
        group: result,
        sortValue: ofSecurity((h) => h.unrealizedGain),
        compact: ofSecurity((h) => money(h.unrealizedGain, true)),
        cell: (row) => {
          const figures = gainFigures(row);
          if (!figures) return null;
          // Nothing left to gain or lose; the realized result is on the security page.
          if (row.kind === 'security' && row.item.closed) return <span className="text-fg-muted">—</span>;
          const tone = gainTone(figures.unrealizedGain);
          return (
            <div className="flex flex-col items-end gap-0.5">
              <span className={`text-xs font-medium tabular-nums ${GAIN_TEXT[tone]}`}>
                {formatCurrency(figures.unrealizedGain, currency, locale, { signed: true })}
              </span>
              {figures.unrealizedGainPct !== null && (
                <Badge variant={tone} className="tabular-nums text-[11px]">
                  {formatPercent(figures.unrealizedGainPct, locale, { signed: true, isRatio: true })}
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        id: 'weight',
        header: t('holdings.weight'),
        label: t('holdings.weight'),
        group: position,
        sortValue: ofSecurity((h) => h.weight),
        compact: ofSecurity((h) => formatPercent(h.weight, locale, { isRatio: true, fractionDigits: 1 })),
        cell: (row) => (
          <span className={cn('tabular-nums', row.kind === 'group' ? 'font-semibold text-fg' : 'text-fg-muted')}>
            {formatPercent((row.kind === 'group' ? row.group : row.item).weight, locale, { isRatio: true, fractionDigits: 1 })}
          </span>
        ),
      },
      {
        id: 'averagePurchasePrice',
        label: t('holdings.averagePrice'),
        header: t('holdings.averagePrice'),
        group: position,
        sortValue: ofSecurity((h) => (h.averagePurchasePrice > 0 ? h.averagePurchasePrice : null)),
        cell: averagePrice,
        compact: averagePrice,
      },
      {
        id: 'wkn',
        label: t('instrument.wkn'),
        header: t('instrument.wkn'),
        group: position,
        sortValue: ofSecurity((h) => h.wkn),
        cell: ofSecurity((h) => h.wkn),
        compact: ofSecurity((h) => h.wkn),
      },
      amount('totalGain', t('holdings.totalGain'), (h) => h.totalGain),
      amount('realizedGain', t('holdings.realizedGain'), (h) => h.realizedGain),
      amount('dividendsTotal', t('holdings.dividends'), (h) => h.dividendsTotal),
      rate('ttwror', t('performance.colTtwror'), (h) => h.ttwror, (v, l) => formatPercent(v, l, { isRatio: true, signed: true })),
      rate('irr', t('performance.colIrr'), (h) => h.irr, formatIrr),
      ...SECURITY_RISK_METRICS.map((metric): HoldingColumn => {
        const text = ofSecurity((h) => (h.risk ? securityRiskFigure(metric, { figures: h.risk, locale, t }).value : null));
        return {
          id: metric,
          label: t(`dashboards.kpis.${metric}`),
          header: t(`dashboards.kpis.${metric}`),
          group: t('performance.risk'),
          sortValue: ofSecurity((h) => (metric === 'longestDrawdown' ? h.risk?.longestDrawdown?.days : h.risk?.[metric]) ?? null),
          cell: text,
          compact: text,
        };
      }),
      // The price itself is `currentPrice`, which the holdings bring along.
      ...(IS_DEMO_MODE ? [] : priceColumns.filter((d) => d.id !== 'price')),
    ];
  }, [t, locale, currency, priceColumns]);
}

const noPrices = () => undefined;

/** Columns whose figure is explained; one button above the list explains those shown. */
const EXPLAINED: Partial<Record<string, FigureId>> = {
  costBasis: 'costFifo',
  averagePurchasePrice: 'costFifo',
  totalGain: 'securityGain',
  ttwror: 'ttwror',
  irr: 'irr',
  ...Object.fromEntries(SECURITY_RISK_METRICS.map((metric) => [metric, metric])),
};

/** What a link here hands over: the classification to group by. */
const LINK_PARAMS = ['taxonomy'];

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

  const [closedFilter, setClosedFilter] = usePersistentState<'closed'[]>('folio.holdings.closed', [], {
    isValid: (v) => Array.isArray(v) && v.every((x) => x === 'closed'),
  });
  // Kept while moving to a security and back, but a reload starts at today again.
  const [asOf, setAsOf] = usePersistentState<IsoDate | null>('folio.holdings.asOf', null, {
    storage: 'memory',
    isValid: (v) => v === null || isIsoDate(v),
  });

  // The editor needs only the names of the columns, so it does not wait for any figures.
  const columnOptions = useHoldingColumns(currency, noPrices);
  const columnChoice = useColumnChoice('folio.holdings.columns', columnOptions, DEFAULT_COLUMNS);
  const pricesWanted = columnChoice.ids.some(isPriceColumn);

  // A lasting choice; another file without this classification shows the plain list.
  const [groupBy, setGroupBy] = usePersistentState<string | null>('folio.holdings.groupBy', null, {
    storage: 'local',
    isValid: (v) => v === null || isString(v),
  });
  const applyLink = useCallback((params: URLSearchParams) => setGroupBy(params.get('taxonomy')), [setGroupBy]);
  useLinkParams(LINK_PARAMS, applyLink);
  const [folded, setFolded] = usePersistentState<string[]>('folio.holdings.folded', [], {
    storage: 'local',
    isValid: (v) => Array.isArray(v) && v.every(isString),
  });
  const { tree, isPending: taxonomiesPending } = useCategoryOptions();
  const taxonomies = useMemo(() => tree.map((node) => ({ id: node.key, name: node.name })), [tree]);

  // The ring only has open positions, ungrouped.
  const isList = viewMode === 'list';
  const columnsAction = columnChoice.action;
  usePageActions(useMemo(() => (isList ? [columnsAction] : []), [isList, columnsAction]));
  const holdingsQuery = useHoldingsQuery({
    includeZero: isList && closedFilter.length > 0,
    to: asOf ?? undefined,
    groupBy: isList && taxonomies.some((tax) => tax.id === groupBy) ? (groupBy ?? undefined) : undefined,
    ready: !isList || groupBy === null || !taxonomiesPending,
  });
  // While another day loads, the previous figures stay up (dimmed) together with the day they belong to.
  const loading = holdingsQuery.isPlaceholderData;
  const staleClass = cn('transition-opacity', loading && 'opacity-50');
  const loadedDay = holdingsQuery.data?.asOf ?? null;
  const shownDay = loading ? (loadedDay === todayIsoDate() ? null : loadedDay) : asOf;
  const noneTitle = t(shownDay ? 'holdings.noneAtDate' : 'holdings.none');
  const data = holdingsQuery.data;
  const activeCurrency = data?.currency ?? currency;

  const query = search.trim().toLowerCase();
  const prices = useSecurityPricesQuery({ to: asOf ?? undefined, enabled: isList && pricesWanted }).data;
  const pricesOf = useMemo(() => {
    const byUuid = new Map(prices?.securities.map((p) => [p.uuid, p]));
    return (row: HoldingsRow) => (row.kind === 'security' ? byUuid.get(row.item.securityUuid) : undefined);
  }, [prices]);
  const defs = useHoldingColumns(activeCurrency, pricesOf);
  const shownColumns = useMemo(
    () => columnChoice.ids.map((id) => defs.find((d) => d.id === id)).filter((d): d is HoldingColumn => Boolean(d)),
    [columnChoice.ids, defs],
  );
  const explained = useMemo(() => [...new Set(columnChoice.ids.flatMap((id) => EXPLAINED[id] ?? []))], [columnChoice.ids]);
  const phoneExtra = columnChoice.isDefault ? undefined : shownColumns.find((d) => !DEFAULT_COLUMNS.some((id) => id === d.id));

  const phoneSort: { value: string; label: string }[] = [
    { value: 'marketValue', label: t('holdings.marketValue') },
    { value: 'weight', label: t('holdings.weight') },
    { value: 'unrealizedGainPct', label: t('holdings.returnPct') },
    { value: 'unrealizedGain', label: t('holdings.gain') },
    { value: 'name', label: t('holdings.security') },
    ...(phoneExtra ? [{ value: phoneExtra.id, label: phoneExtra.label }] : []),
  ];
  const sort = useSortState<string>({
    fields: [...phoneSort.map((o) => o.value), ...shownColumns.map((d) => d.id)],
    initial: 'marketValue',
    ascending: ['name', 'wkn'],
    persistKey: 'folio.holdings.sort',
  });
  const { sortBy, sortDir } = sort;
  const sortValue = defs.find((d) => d.id === sortBy)?.sortValue;
  const rowOptions = useMemo(() => {
    const get = (h: HoldingItem) =>
      sortBy === 'name' ? h.name : sortBy === 'unrealizedGainPct' ? h.unrealizedGainPct : (sortValue?.(asRow(h)) ?? null);
    return { query, sort: (items: readonly HoldingItem[]) => sortByValue([...items].sort(BY_VALUE_DESC), get, sortDir) };
  }, [query, sortBy, sortDir, sortValue]);
  const positions = useMemo(() => (data ? positionRows(data, rowOptions) : []), [data, rowOptions]);
  const sortedHoldings = useMemo(() => positions.flatMap((row) => (row.kind === 'security' ? [row.item] : [])), [positions]);
  const allShown = sortedHoldings.length === data?.holdings.length;
  const cashShown = positions.length - sortedHoldings.length;
  const groups = data?.grouping?.groups;
  const rows = useMemo<HoldingsRow[]>(
    () => (groups ? groupedRows(groups, folded, rowOptions) : positions),
    [groups, folded, rowOptions, positions],
  );
  const rowGroups = useMemo(
    () => ({
      isOpen: (row: HoldingsRow) => (row.kind === 'group' ? row.open : undefined),
      onToggle: query
        ? undefined
        : (row: HoldingsRow) => {
            if (row.kind !== 'group') return;
            const { id } = row.group;
            setFolded((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));
          },
    }),
    [query, setFolded],
  );

  const shareModel = useMemo(
    () =>
      viewMode === 'list' && data && (sortedHoldings.length > 0 || (groups && rows.length > 0))
        ? holdingsShareModel(
            {
              holdings: sortedHoldings,
              groups: groups && rows,
              cash: !query && data.cashAccounts.length > 0 ? { value: data.cashValue, weight: data.cashWeight } : null,
              totalValue: query ? null : data.totalValue,
              currency: activeCurrency,
              subtitle: shareSubtitle({ to: data.asOf, filter: query ? 'search' : filter }, t, locale),
            },
            t,
          )
        : null,
    [viewMode, data, sortedHoldings, groups, rows, activeCurrency, query, filter, t, locale],
  );
  useShareImage(shareModel);

  const columns = useMemo<DataTableColumn<HoldingsRow>[]>(
    () => [
      {
        id: 'name',
        header: t('holdings.security'),
        sortKey: 'name',
        fill: true,
        cellClassName: 'min-w-36 lg:min-w-52',
        cell: (row) =>
          row.kind === 'group' ? (
            <GroupName row={row} foldable={!query} />
          ) : row.kind === 'cash' ? (
            <div className={cn('min-w-0 flex items-center gap-2', row.category && MEMBER_INDENT)}>
              <Wallet className="h-4 w-4 shrink-0 text-fg-muted" aria-hidden="true" />
              <div className="min-w-0">
                <div className="font-medium text-fg truncate">{row.item.name}</div>
                <div className="text-xs text-fg-muted truncate">
                  {t('holdings.cash')} · {row.item.accountCurrency}
                  <CategoryPart part={row.part} />
                </div>
              </div>
            </div>
          ) : (
            <div className={cn('min-w-0', row.category && MEMBER_INDENT)}>
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="font-medium text-fg truncate">{row.item.name}</span>
                <PositionMarkers item={row.item} />
              </div>
              <div className="text-xs text-fg-muted truncate">
                {[row.item.ticker, row.item.isin].filter(Boolean).join(' · ') || row.item.securityCurrency}
                <CategoryPart part={row.part} />
              </div>
            </div>
          ),
      },
      ...shownColumns.map(
        (d): DataTableColumn<HoldingsRow> => ({
          id: d.id,
          header: d.header,
          align: 'right',
          sortKey: d.id,
          secondary: columnChoice.isDefault && d.secondary,
          cellClassName: 'tabular-nums whitespace-nowrap',
          cell: d.cell,
        }),
      ),
    ],
    [t, query, shownColumns, columnChoice.isDefault],
  );

  const renderMobileRow = (row: HoldingsRow) => {
    if (row.kind === 'group') {
      const { group } = row;
      const figures = gainFigures(row);
      return {
        main: <GroupName row={row} foldable={!query} weight />,
        aside: (
          <>
            <div className={cn('text-sm font-semibold tabular-nums', group.value < 0 ? 'text-negative' : 'text-fg')}>
              {formatCurrency(group.value, activeCurrency, locale)}
            </div>
            {figures && <MobileGain figures={figures} currency={activeCurrency} />}
          </>
        ),
      };
    }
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
            <CategoryPart part={row.part} ownLine />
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
          <CategoryPart part={row.part} ownLine />
          {phoneExtra && <PhoneFigure label={phoneExtra.label}>{phoneExtra.compact(row)}</PhoneFigure>}
        </>
      ),
      aside: (
        <>
          <div className={cn('text-sm font-semibold tabular-nums', item.marketValue < 0 ? 'text-negative' : 'text-fg')}>
            {formatCurrency(item.marketValue, activeCurrency, locale)}
          </div>
          {!item.closed && <MobileGain figures={item} currency={activeCurrency} />}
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
        actions={
          <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2 empty:hidden">
            {isList && taxonomies.length > 0 && <GroupByPicker value={groupBy} onChange={setGroupBy} options={taxonomies} />}
            {/* The demo only has the exported day. */}
            {!IS_DEMO_MODE && <AsOfPicker value={shownDay} onChange={setAsOf} />}
            {/* Phones: the row of the count is full. */}
            {isList && <FigureInfo figures={explained} ofSecurity className="ml-1.5 md:hidden" />}
          </div>
        }
      />
      {shownDay && <AsOfNotice value={shownDay} onChange={setAsOf} />}

      <QueryState query={holdingsQuery} loading={<ListSkeleton rows={4} className="p-3.5 md:p-0" />}>
        {(holdings) => (
          <PageSection className={cn(staleClass, viewMode === 'donut' && 'overflow-visible')}>
            {viewMode === 'donut' ? (
              <>
                <ListHeader summary={positionsText(t, holdings.holdings.length, holdings.cashAccounts.length)} views={viewSwitch} />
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
                        {allShown ? positions.length : `${sortedHoldings.length}/${holdings.holdings.length}`}
                      </span>
                      <span className="max-md:sr-only">
                        {allShown
                          ? positionsText(t, sortedHoldings.length, cashShown)
                          : t('list.ofTotal', { shown: sortedHoldings.length, total: holdings.holdings.length })}
                      </span>
                    </>
                  }
                  search={{ value: search, onChange: setSearch, placeholder: t('holdings.searchPlaceholder') }}
                  sort={{
                    state: sort,
                    options: phoneSort,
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
                  info={<FigureInfo figures={explained} ofSecurity className="max-md:hidden" />}
                  views={viewSwitch}
                />
                <OverAssignedNotice names={data?.grouping?.overAssigned ?? []} className="m-3.5 md:mx-4" />
                <PagedList
                  rows={rows}
                  columns={columns}
                  getRowKey={holdingRowKey}
                  groups={rowGroups}
                  renderMobileRow={renderMobileRow}
                  sort={sort}
                  rowType="object"
                  getRowHref={(row) =>
                    row.kind === 'cash'
                      ? accountPath(row.item.accountUuid)
                      : row.kind === 'security'
                        ? securityPath(row.item.securityUuid)
                        : undefined
                  }
                  onRowClick={(row) => {
                    if (row.kind === 'cash') openAccount(row.item.accountUuid);
                    else if (row.kind === 'security') openSecurity(row.item.securityUuid);
                  }}
                  prefetchRow={(row) => {
                    if (row.kind === 'security') prefetchSecurity(row.item.securityUuid);
                  }}
                  getRowAriaLabel={(row) => (row.kind === 'group' ? row.group.name : row.item.name)}
                  emptyTitle={search.trim() || filter !== 'all' ? t('holdings.empty') : noneTitle}
                />
              </>
            )}
          </PageSection>
        )}
      </QueryState>
      <ColumnsEditor {...columnChoice.editor} phoneHint={t('holdings.phoneColumnsHint')} />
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
              note: [positionsText(t, data.holdings.length, data.cashAccounts.length)],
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
