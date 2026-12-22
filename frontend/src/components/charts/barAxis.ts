import type { TFunction } from 'i18next';
import type { IsoDate } from '@/api/types';
import { monthStart } from '@/lib/dates';
import { formatDate, type DisplayLocale } from '@/lib/format';
import type { ChartThemeTokens } from './chartTheme';
import { timeAxisLabels } from './timeAxis';

/** A month, quarter or year of a report. */
export interface Period {
  year: number;
  yearMonth?: string;
  quarter?: number;
}

/** Room the full name of a period needs (px). */
const LABEL_PX = 60;

function periodName(p: Period, t: TFunction, locale: DisplayLocale): string {
  if (p.yearMonth) return formatDate(monthStart(p.yearMonth), locale, 'monthYear');
  return p.quarter ? t('dividends.quarterLabel', { quarter: p.quarter, year: p.year }) : String(p.year);
}

function periodStart(p: Period): IsoDate {
  return monthStart(p.yearMonth ?? `${p.year}-${String(((p.quarter ?? 1) - 1) * 3 + 1).padStart(2, '0')}`);
}

/**
 * Shared x-axis for bars per month, quarter or year. Few bars are all named; more get the calendar steps of the
 * line charts, so no label is cut off at the edges. The categories stay the full names, for the tooltip.
 */
export function periodBarXAxis(
  periods: readonly Period[],
  { widthPx, tokens, t, locale }: { widthPx: number; tokens: ChartThemeTokens; t: TFunction; locale: DisplayLocale },
): Record<string, unknown> {
  const starts = periods.map(periodStart);
  const steps = periods.length * LABEL_PX > widthPx ? timeAxisLabels(starts, locale, widthPx) : null;
  return {
    type: 'category',
    data: periods.map((p) => periodName(p, t, locale)),
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: {
      color: tokens.mutedColor,
      fontSize: 10,
      hideOverlap: true,
      interval: steps ? steps.interval : 0,
      formatter: (name: string, i: number) => (!steps || (periods[i].quarter && steps.unit !== 'year') ? name : steps.formatter(starts[i])),
    },
  };
}
