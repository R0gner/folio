import { allocationWidget } from './AllocationWidget';
import { holdingsWidget } from './HoldingsWidget';
import { kpiWidget } from './KpiWidget';
import { performanceWidget } from './PerformanceWidget';
import type { WidgetDefinition } from './widget';

/**
 * Every tile a dashboard can have, in the order they are offered. A new tile is one file with its
 * definition, one line here and its texts (`dashboards.widgets.<type>`); the key is stored, never rename it.
 */
const WIDGETS = {
  kpi: kpiWidget,
  performance: performanceWidget,
  allocation: allocationWidget,
  holdings: holdingsWidget,
} satisfies Record<string, WidgetDefinition>;

/** The types in the order they are offered. */
export const WIDGET_TYPES: readonly string[] = Object.keys(WIDGETS);

/** Undefined for a type this Folio does not know (stored by a newer version). */
export function widgetDefinition(type: string): WidgetDefinition | undefined {
  return Object.hasOwn(WIDGETS, type) ? WIDGETS[type as keyof typeof WIDGETS] : undefined;
}
