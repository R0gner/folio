import type { IsoDate } from '@/api/types';
import type { PriceMarker } from './priceAxis';
import type { PriceChartOptions } from './priceChartOptions';

type MarkerKind = PriceMarker['kind'];

/** Look of each marker, the same in the chart, in the lines above it and in the options. */
export const MARKER_STYLES: Record<MarkerKind, { color: string; glyph: string; symbol: string; rotate?: number; option: keyof PriceChartOptions }> = {
  buy: { color: '#38bdf8', glyph: '▲', symbol: 'triangle', option: 'trades' }, // sky-cyan (high contrast against green & red)
  sell: { color: '#f59e0b', glyph: '▼', symbol: 'triangle', rotate: 180, option: 'trades' }, // amber-orange (high contrast against green & red)
  dividend: { color: '#a855f7', glyph: '◆', symbol: 'diamond', option: 'dividends' },
  event: { color: '#7c8494', glyph: '●', symbol: 'circle', option: 'events' },
};

export const PURCHASE_LINE_COLOR = '#6366f1';

/** One scatter series per kind. Markers at the same spot collapse into one point so they stay crisp. */
export function markerSeries(markers: PriceMarker[], surface: string): Record<string, unknown>[] {
  const points = new Map<MarkerKind, Map<string, [IsoDate, number]>>();
  for (const { kind, priceDate, markerY } of markers) {
    const ofKind = points.get(kind) ?? new Map<string, [IsoDate, number]>();
    points.set(kind, ofKind.set(`${priceDate}|${markerY}`, [priceDate, markerY]));
  }
  return [...points].map(([kind, spots]) => ({
    type: 'scatter',
    data: [...spots.values()],
    symbol: MARKER_STYLES[kind].symbol,
    symbolRotate: MARKER_STYLES[kind].rotate,
    symbolSize: 9,
    itemStyle: { color: MARKER_STYLES[kind].color, borderColor: surface, borderWidth: 2 },
    silent: true,
    // Traders: thousands of markers are drawn as one batch instead of one element each.
    large: true,
    largeThreshold: 300,
    z: 5,
  }));
}

/** Dashed line at the average purchase price, as a series so the value axis includes it. */
export function purchaseLineSeries(dates: IsoDate[], price: number, label: string, surface: string): Record<string, unknown> {
  return {
    type: 'line',
    data: [
      [dates[0], price],
      [dates[dates.length - 1], price],
    ],
    symbol: 'none',
    silent: true,
    lineStyle: { type: 'dashed', width: 1.5, color: PURCHASE_LINE_COLOR },
    endLabel: {
      show: true,
      formatter: label,
      align: 'right',
      verticalAlign: 'bottom',
      offset: [-8, -4],
      color: PURCHASE_LINE_COLOR,
      backgroundColor: surface,
      padding: [2, 4],
      borderRadius: 4,
      fontSize: 10,
      fontWeight: 600,
    },
    z: 3,
  };
}
