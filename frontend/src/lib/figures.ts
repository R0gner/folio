/**
 * The figures Folio explains, with the key of their name. The texts are `figures.<id>.what` (what it means),
 * `.how` (how it is worked out) and `.example`; `what` is also the sentence under the figures of the Risk card.
 * Ids are those of the figures of a KPI tile where there is one.
 */
const FIGURES = {
  ttwror: 'dashboards.kpis.ttwror',
  ttwrorAnnualized: 'dashboards.kpis.ttwrorAnnualized',
  irr: 'dashboards.kpis.irr',
  absoluteGain: 'dashboards.kpis.absoluteGain',
  securityGain: 'performance.gain',
  dayChange: 'dashboards.kpis.dayChange',
  dayContribution: 'day.contribution',
  investedCapital: 'dashboards.kpis.investedCapital',
  costFifo: 'figures.costFifo.name',
  costMovingAverage: 'figures.costMovingAverage.name',
  dividendYield: 'figures.dividendYield.name',
  maxDrawdown: 'dashboards.kpis.maxDrawdown',
  currentDrawdown: 'dashboards.kpis.currentDrawdown',
  longestDrawdown: 'dashboards.kpis.longestDrawdown',
  longestRecovery: 'dashboards.kpis.longestRecovery',
  volatility: 'dashboards.kpis.volatility',
  semiVolatility: 'dashboards.kpis.semiVolatility',
  sharpeRatio: 'dashboards.kpis.sharpeRatio',
  highestValue: 'dashboards.kpis.highestValue',
  belowHighestValue: 'dashboards.kpis.belowHighestValue',
  turnoverRate: 'dashboards.kpis.turnoverRate',
  averageHoldingPeriod: 'figures.averageHoldingPeriod.name',
  averageTradeReturn: 'figures.averageTradeReturn.name',
} as const;

export type FigureId = keyof typeof FIGURES;

export const FIGURE_IDS = Object.keys(FIGURES) as FigureId[];

export const figureNameKey = (id: FigureId): string => FIGURES[id];

/** What an info button beside a key figure explains: the figure and the one in the line below it. */
export function explainedBy(metric: string): readonly FigureId[] {
  if (metric === 'totalValue') return ['dayChange'];
  if (metric === 'ttwror') return ['ttwror', 'ttwrorAnnualized'];
  if (metric === 'irr') return ['irr', 'maxDrawdown'];
  return isFigureId(metric) ? [metric] : [];
}

export const isFigureId = (id: string): id is FigureId => Object.hasOwn(FIGURES, id);
