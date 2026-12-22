import type { Dashboard, DashboardInput, DashboardWidget, IsoDate, ReportingPeriod, TimeframeKey, Timeframe } from '@/api/types';
import { timeframeStart, todayIsoDate } from '@/lib/dates';

/** Widths a tile can have, in columns of twelve: ¼, ⅓, ½, ⅔ and the full row. */
export type WidgetWidth = 3 | 4 | 6 | 8 | 12;

export const WIDTH_LABELS: Record<WidgetWidth, string> = { 3: '¼', 4: '⅓', 6: '½', 8: '⅔', 12: '1/1' };

export const TIMEFRAME_KEYS: readonly TimeframeKey[] = ['1M', '3M', 'YTD', '1Y', '3Y', '5Y', 'MAX'];

export interface TilePlacement {
  /** Phones: columns of two. Only ¼ tiles stand side by side. */
  phone: 1 | 2;
  /** Phones: the tile is the right one of two. */
  phoneRight: boolean;
  /** Phones: the tile continues the block of ¼ tiles above it, without a gap. */
  phoneJoined: boolean;
  /** Tablets: columns of two. */
  tablet: 1 | 2;
  /** Desktop: columns of twelve. */
  desktop: number;
}

/** Columns (1 or 2) of tiles in a two-column grid; the last tile of a half-empty row fills it. */
function twoColumns(narrow: boolean[]): (1 | 2)[] {
  const spans: (1 | 2)[] = narrow.map((n) => (n ? 1 : 2));
  let open = false;
  spans.forEach((span, i) => {
    if (span === 2 && open) spans[i - 1] = 2;
    open = span === 1 && !open;
  });
  if (open) spans[spans.length - 1] = 2;
  return spans;
}

/** Where each tile goes on phones, tablets and desktops. The order is the same everywhere. */
export function placeTiles(widths: readonly number[]): TilePlacement[] {
  const phone = twoColumns(widths.map((w) => w === 3));
  const tablet = twoColumns(widths.map((w) => w <= 6));
  let right = false;
  return widths.map((desktop, i) => {
    const phoneRight = phone[i] === 1 && right;
    right = phone[i] === 1 && !right;
    return { phone: phone[i], phoneRight, phoneJoined: i > 0 && desktop === 3 && widths[i - 1] === 3, tablet: tablet[i], desktop };
  });
}

export interface ResolvedPeriod {
  timeframe: Timeframe;
  dateRange: { from?: IsoDate; to: IsoDate };
}

/** A stored period with its dates; null for a code nobody knows (any more). `periods`: PP codes with their dates. */
export function resolvePeriod(code: string, periods: readonly ReportingPeriod[]): ResolvedPeriod | null {
  const preset = TIMEFRAME_KEYS.find((k) => k === code);
  if (preset) return { timeframe: preset, dateRange: { from: timeframeStart(preset), to: todayIsoDate() } };
  const period = periods.find((p) => p.code === code);
  if (!period) return null;
  const { from, to } = period;
  return { timeframe: { code, from, to }, dateRange: { from, to } };
}

/** The parts of a filter value: accounts, depots and groups (else `all`) and categories (`<taxonomyId>:<categoryId>`). */
export function parseFilter(filter: string): { depot: string; categories: string[] } {
  const parts = filter.split(',').filter((p) => p && p !== 'all');
  return { depot: parts.filter((p) => !p.includes(':')).join(',') || 'all', categories: parts.filter((p) => p.includes(':')) };
}

/** The filter value of accounts, depots and groups (or `all`) and categories; the reverse of `parseFilter`. */
export function filterValue(depot: string, categories: readonly string[]): string {
  return [...(depot === 'all' ? [] : [depot]), ...categories].join(',') || 'all';
}

export const DASHBOARD_TEMPLATES = ['overview', 'keyFigures', 'earnings', 'empty'] as const;
export type DashboardTemplate = (typeof DASHBOARD_TEMPLATES)[number];

type Tile = [type: string, width: WidgetWidth, options?: Record<string, string>];
const kpi = (metric: string): Tile => ['kpi', 3, { metric }];

const TEMPLATE_TILES: Record<DashboardTemplate, Tile[]> = {
  overview: [
    ...['totalValue', 'absoluteGain', 'ttwror', 'irr'].map(kpi),
    ['performance', 12],
    ['allocation', 6],
    ['holdings', 6],
  ],
  keyFigures: [
    'totalValue', 'dayChange', 'investedCapital', 'cashValue',
    'absoluteGain', 'ttwror', 'ttwrorAnnualized', 'irr',
    'maxDrawdown', 'volatility', 'fees', 'taxes',
  ].map(kpi),
  earnings: [
    ...['dividends', 'interest', 'realizedGain', 'unrealizedGain'].map(kpi),
    ['earningsChart', 6],
    ['earningsChart', 6, { per: 'compare' }],
    ['earningsCalendar', 12],
    ['earningsList', 12, { count: '10' }],
  ],
  empty: [],
};

function newWidgetId(): string {
  // randomUUID needs a secure context, which a Folio reached over plain http in a home network is not
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** A new tile that follows the dashboard in everything. */
export function newWidget(type: string, width: WidgetWidth, options: Readonly<Record<string, string>> = {}): DashboardWidget {
  return { id: newWidgetId(), type, width, title: null, period: null, filter: null, options };
}

/** Tiles of a new dashboard made from a template. */
export function templateWidgets(template: DashboardTemplate): DashboardWidget[] {
  return TEMPLATE_TILES[template].map((tile) => newWidget(...tile));
}

/** The shape the API takes back: what follows the app or its type is left out instead of being null. */
export function toDashboardInput(d: Omit<Dashboard, 'id'> & { id?: string }): DashboardInput {
  return {
    id: d.id,
    name: d.name,
    period: d.period ?? undefined,
    filter: d.filter ?? undefined,
    widgets: d.widgets.map((w) => ({
      ...w,
      title: w.title ?? undefined,
      period: w.period ?? undefined,
      filter: w.filter ?? undefined,
    })),
  };
}

export const MAX_DASHBOARD_NAME = 60;
export const MAX_WIDGET_TITLE = 60;
export const MAX_WIDGETS = 60;
/** Longest value of a tile's option. */
export const MAX_OPTION = 2000;

/** `name`, or with a number behind it when a dashboard has that name already. */
export function freeName(name: string, taken: readonly string[], maxLength = MAX_DASHBOARD_NAME): string {
  const used = new Set(taken.map((n) => n.toLowerCase()));
  for (let i = 1; ; i++) {
    const suffix = i === 1 ? '' : ` ${i}`;
    // Never half an emoji at the cut, nor a space before the number.
    const candidate = name.slice(0, maxLength - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + suffix;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}
