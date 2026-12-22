import type { ComponentType, ReactNode } from 'react';
import type { TFunction } from 'i18next';
import type { LucideIcon } from 'lucide-react';
import type { DashboardWidget } from '@/api/types';
import type { QueryLike } from '@/components/ui/QueryState';
import type { WidgetWidth } from '@/lib/dashboards';
import type { FigureId } from '@/lib/figures';

/** One setting of a tile; its value is stored as text under `key`. */
export type WidgetOption =
  /** One of a few fixed values. */
  | { kind: 'select'; key: string; labelKey: string; choices: readonly { value: string; labelKey: string; count?: number }[]; fallback: string }
  /** A taxonomy of the file; unset = the one chosen in the app. */
  | { kind: 'taxonomy'; key: string; labelKey: string }
  /** A watchlist of the file; unset = the first. */
  | { kind: 'watchlist'; key: string; labelKey: string }
  /** Free text of several lines. */
  | { kind: 'text'; key: string; labelKey: string };

/** Subject a type is offered under. */
export const WIDGET_GROUPS = ['figures', 'performance', 'holdings', 'earnings', 'prices', 'text'] as const;

export interface WidgetContentProps {
  /** Id of the tile, unique within its dashboard. */
  id: string;
  options: WidgetOptions;
  title: string;
  /** Whether the user gave the tile this title. */
  named: boolean;
  /** Right side of the header: what the tile fixes, or the way to the page with more. */
  aside: ReactNode;
}

/** Stored settings of a tile; read them with `optionValue`. */
export type WidgetOptions = Readonly<Record<string, string>>;

type Unscoped = 'period' | 'day' | 'all';

export interface WidgetDefinition {
  icon: LucideIcon;
  group: (typeof WIDGET_GROUPS)[number];
  /** Widths it stays readable at. */
  widths: readonly WidgetWidth[];
  defaultWidth: WidgetWidth;
  options: readonly WidgetOption[];
  /** Placeholder height until the tile is near the screen, close to the real one so that nothing jumps. */
  placeholderClassName: string;
  /** Title while the user has not set one; default: the name of the type. */
  defaultTitle?: (options: WidgetOptions, t: TFunction) => string;
  /** Figures the info button of the tile explains. */
  figures?: (options: WidgetOptions) => readonly FigureId[];
  /** They belong to single securities (`FigureInfo`). */
  ofSecurity?: true;
  /** Page that shows more of the same. The tile's period and filter are added to the link. */
  moreTo?: string;
  /** Instead of `moreTo` where the page has to open on what the tile is set to; null = no page shows it now. */
  useMoreTo?: (options: WidgetOptions) => string | null;
  /**
   * What the tile does not offer. `period`: it shows the same for every period; `day`: it shows the last day of the
   * period, so only the one of its dashboard counts; `all`: neither period nor filter change it.
   */
  unscoped?: Unscoped | ((options: WidgetOptions) => Unscoped | undefined);
  /** Text on the page instead of a card. */
  bare?: true;
  /** Content laid out for a full row: the preview beside the arrangement shows it smaller. */
  wide?: true;
  /** The report the tile shows; the frame shows its error so that no tile has to. */
  useReport: (options: WidgetOptions) => QueryLike<unknown>;
  /** Fills the card: header (`WidgetHeader`) and body. */
  Content: ComponentType<WidgetContentProps>;
}

/** `useReport` of tiles without one. */
export const useNoReport = (): QueryLike<unknown> => NO_REPORT;
const NO_REPORT = { data: null, isError: false, error: null, refetch: () => undefined };

/** What a tile is called: the user's title, else what it shows. */
export function widgetTitle(widget: DashboardWidget, definition: WidgetDefinition | undefined, t: TFunction): string {
  if (widget.title) return widget.title;
  return definition ? (definition.defaultTitle?.(widget.options, t) ?? t(`dashboards.widgets.${widget.type}.name`)) : widget.type;
}

export function unscopedBy({ unscoped }: Pick<WidgetDefinition, 'unscoped'>, options: WidgetOptions): Unscoped | undefined {
  return typeof unscoped === 'function' ? unscoped(options) : unscoped;
}

/** Value of a `select` setting; an unknown stored value (another Folio version) falls back. */
export function selectValue(definition: Pick<WidgetDefinition, 'options'>, options: WidgetOptions, key: string): string {
  const option = definition.options.find((o) => o.key === key);
  if (option?.kind !== 'select') return '';
  return option.choices.some((c) => c.value === options[key]) ? options[key] : option.fallback;
}
