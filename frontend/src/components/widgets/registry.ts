import type en from '@/i18n/en.json';
import { allocationWidget } from './AllocationWidget';
import { allocationHistoryWidget } from './AllocationHistoryWidget';
import { calculationWidget } from './CalculationWidget';
import { contributorsWidget } from './ContributorsWidget';
import { costsChartWidget } from './CostsChartWidget';
import { dayMoversWidget } from './DayMoversWidget';
import { drawdownWidget } from './DrawdownWidget';
import { earningsCalendarWidget } from './EarningsCalendarWidget';
import { earningsChartWidget } from './EarningsChartWidget';
import { earningsListWidget } from './EarningsListWidget';
import { headingWidget } from './HeadingWidget';
import { holdingGroupsWidget } from './HoldingGroupsWidget';
import { holdingsWidget } from './HoldingsWidget';
import { kpiWidget } from './KpiWidget';
import { monthlyWidget } from './MonthlyWidget';
import { noteWidget } from './NoteWidget';
import { performanceWidget } from './PerformanceWidget';
import { quoteStatusWidget } from './QuoteStatusWidget';
import { rebalancingWidget } from './RebalancingWidget';
import { securityPerformanceWidget } from './SecurityPerformanceWidget';
import { tradesWidget } from './TradesWidget';
import { watchlistWidget } from './WatchlistWidget';
import { plansWidget } from './PlansWidget';
import type { WidgetDefinition } from './widget';

/**
 * Every tile a dashboard can have, in the order they are offered. A new tile is one file with its
 * definition, one line here and its texts (`dashboards.widgets.<type>`); the key is stored, never rename it.
 */
const WIDGETS = {
  kpi: kpiWidget,
  performance: performanceWidget,
  allocation: allocationWidget,
  allocationHistory: allocationHistoryWidget,
  monthly: monthlyWidget,
  drawdown: drawdownWidget,
  earningsChart: earningsChartWidget,
  costsChart: costsChartWidget,
  holdings: holdingsWidget,
  holdingGroups: holdingGroupsWidget,
  rebalancing: rebalancingWidget,
  contributors: contributorsWidget,
  dayMovers: dayMoversWidget,
  trades: tradesWidget,
  securityPerformance: securityPerformanceWidget,
  calculation: calculationWidget,
  watchlist: watchlistWidget,
  earningsList: earningsListWidget,
  earningsCalendar: earningsCalendarWidget,
  plans: plansWidget,
  quoteStatus: quoteStatusWidget,
  heading: headingWidget,
  note: noteWidget,
} satisfies Record<keyof typeof en.dashboards.widgets, WidgetDefinition>;

/** The types in the order they are offered. */
export const WIDGET_TYPES: readonly string[] = Object.keys(WIDGETS);

/** Undefined for a type this Folio does not know (stored by a newer version). */
export function widgetDefinition(type: string): WidgetDefinition | undefined {
  return Object.hasOwn(WIDGETS, type) ? WIDGETS[type as keyof typeof WIDGETS] : undefined;
}
