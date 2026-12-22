import type { ComponentType, ReactNode } from 'react';
import type { TFunction } from 'i18next';
import type { LucideIcon } from 'lucide-react';
import type { DashboardWidget } from '@/api/types';
import type { QueryLike } from '@/components/ui/QueryState';
import type { WidgetWidth } from '@/lib/dashboards';

/** One setting of a tile; its value is stored as text under `key`. */
export type WidgetOption =
  /** One of a few fixed values. */
  | { kind: 'select'; key: string; labelKey: string; choices: readonly { value: string; labelKey: string; count?: number }[]; fallback: string }
  /** A taxonomy of the file; unset = the one chosen in the app. */
  | { kind: 'taxonomy'; key: string; labelKey: string };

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

export interface WidgetDefinition {
  icon: LucideIcon;
  /** Widths it stays readable at. */
  widths: readonly WidgetWidth[];
  defaultWidth: WidgetWidth;
  options: readonly WidgetOption[];
  /** Placeholder height until the tile is near the screen, close to the real one so that nothing jumps. */
  placeholderClassName: string;
  /** Title while the user has not set one; default: the name of the type. */
  defaultTitle?: (options: WidgetOptions, t: TFunction) => string;
  /** Page that shows more of the same. */
  moreTo?: string;
  /** The report the tile shows; the frame shows its error so that no tile has to. */
  useReport: () => QueryLike<unknown>;
  /** Fills the card: header (`WidgetHeader`) and body. */
  Content: ComponentType<WidgetContentProps>;
}

/** What a tile is called: the user's title, else what it shows. */
export function widgetTitle(widget: DashboardWidget, definition: WidgetDefinition | undefined, t: TFunction): string {
  if (widget.title) return widget.title;
  return definition ? (definition.defaultTitle?.(widget.options, t) ?? t(`dashboards.widgets.${widget.type}.name`)) : widget.type;
}

/** Value of a `select` setting; an unknown stored value (another Folio version) falls back. */
export function selectValue(definition: Pick<WidgetDefinition, 'options'>, options: WidgetOptions, key: string): string {
  const option = definition.options.find((o) => o.key === key);
  if (option?.kind !== 'select') return '';
  return option.choices.some((c) => c.value === options[key]) ? options[key] : option.fallback;
}
