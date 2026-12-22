import { useEffect, useMemo, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { InstrumentTransaction, IsoDate, PricePoint, SecurityEventInfo } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { areAmountsHidden, formatPrice, formatPriceAxis } from '@/lib/format';
import { EChart } from './EChart';
import type { ECharts } from './echartsCore';
import { estimatedAxisWidth, timeAxisLabels } from './timeAxis';
import { baselineVisualMap, getChartThemeTokens } from './chartTheme';
import { createEventSnap } from './eventSnap';
import { logAxis } from './logAxis';
import { buildPriceAxis, type PriceMarker } from './priceAxis';
import { DEFAULT_PRICE_CHART_OPTIONS, type PriceChartOptions } from './priceChartOptions';
import { MARKER_STYLES, markerSeries, purchaseLineSeries } from './priceMarkers';
import type { PriceScrubStore } from './priceScrub';

interface PriceHistoryChartProps {
  prices: PricePoint[];
  transactions?: InstrumentTransaction[];
  events?: SecurityEventInfo[];
  /** Average purchase price per share in `currency`; null without a position. */
  purchasePrice?: number | null;
  options?: PriceChartOptions;
  currency: string | null;
  securityName: string;
  className?: string;
  /** Receives the day under the pointer while scrubbing/hovering (shown outside the chart, no tooltip). */
  scrubStore?: PriceScrubStore;
}


export function PriceHistoryChart({
  prices,
  transactions = [],
  events = [],
  purchasePrice = null,
  options = DEFAULT_PRICE_CHART_OPTIONS,
  currency,
  securityName,
  className,
  scrubStore,
}: PriceHistoryChartProps) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();
  const chartRef = useRef<ECharts | null>(null);

  const { option, scrubAt } = useMemo(() => {
    const tokens = getChartThemeTokens(theme);
    const surfaceBg = theme === 'dark' ? '#12141a' : '#ffffff';
    const { dates, closes, markers: allMarkers } = buildPriceAxis(prices, transactions, events);
    const markers = allMarkers.filter((m) => options[MARKER_STYLES[m.kind].option]);
    // What the user paid is personal, unlike the price itself.
    const purchase = options.purchasePrice && !areAmountsHidden(locale) ? purchasePrice : null;
    const values = prices.map((p) => p.close);
    const log = options.logScale ? logAxis([...closes, ...markers.map((m) => m.markerY), purchase]) : null;
    const firstValue = values.length > 0 ? values[0] : 0;
    const baseline = log ? Math.max(firstValue, log.min) : firstValue;

    // Days with markers closer than a pixel are one spot (the lines above the chart list the whole spot).
    const markersAt = new Map<number, PriceMarker[]>();
    for (const m of markers) {
      const list = markersAt.get(m.priceIndex);
      if (list) list.push(m);
      else markersAt.set(m.priceIndex, [m]);
    }
    const snap = createEventSnap(chartRef, dates.length, [...markersAt.keys()].sort((x, y) => x - y));

    const lastVal = values.length > 0 ? values[values.length - 1] : baseline;
    const dotColor = lastVal >= baseline ? tokens.positive : tokens.negative;

    const chartSeries: Record<string, unknown>[] = [
      {
        name: securityName,
        type: 'line',
        // Zero and below have no place on a logarithmic axis: a gap.
        data: log ? closes.map((v) => (v !== null && v > 0 ? v : null)) : closes,
        // A lone quote has no line to draw; show it as a dot.
        showSymbol: values.length === 1,
        smooth: 0.15,
        // Years of daily closes are several points per pixel; draw a shape-preserving subset.
        sampling: 'lttb',
        lineStyle: { width: 2 },
        itemStyle: { color: dotColor },
        areaStyle: { origin: baseline, opacity: 0.14 },
        z: 2,
      },
    ];

    if (purchase !== null && dates.length > 0) {
      chartSeries.push(purchaseLineSeries(dates, purchase, `Ø ${formatPrice(purchase, currency, locale, 2)}`, surfaceBg));
    }
    // The value axis scales to include the markers.
    chartSeries.push(...markerSeries(log ? markers.filter((m) => m.markerY > 0) : markers, surfaceBg));

    const axisLabels = timeAxisLabels(dates, locale, estimatedAxisWidth());

    const option: EChartsCoreOption = {
      animationDuration: 250,
      visualMap: baselineVisualMap(baseline, tokens.positive, tokens.negative, log ? log.min / 2 : undefined),
      // No point morphing on a new period (it criss-crosses); EChart fades the new chart in instead.
      animationDurationUpdate: 0,
      grid: { top: 10, right: 8, bottom: 6, left: 10, containLabel: true },
      // Crosshair only: the day's price and markers are shown above the chart (scrubStore).
      tooltip: {
        trigger: 'axis',
        triggerOn: 'mousemove',
        showContent: false,
        axisPointer: {
          type: 'line',
          lineStyle: { type: 'dashed', color: tokens.mutedColor, width: 1 },
        },
      },
      xAxis: {
        type: 'category',
        data: dates,
        boundaryGap: false,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          margin: 10,
          hideOverlap: true,
          // Calendar-aligned labels (weeks, months or years by range), none at the very edges.
          interval: (index: number) => axisLabels.interval(index),
          formatter: (val: IsoDate) => axisLabels.formatter(val),
        },
      },
      yAxis: {
        ...(log
          ? { type: 'log', min: log.min, max: log.max, axisTick: { customValues: log.ticks } }
          : { type: 'value', scale: true }),
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          ...(log && { customValues: log.ticks }),
          formatter: (val: number) => formatPriceAxis(val, currency, locale),
        },
      },
      series: chartSeries,
    };
    const scrubAt = (idx: number) => {
      const date = dates[idx];
      if (!date) return null;
      const spot = markersAt.size > 0 ? snap.clusterAt(idx) : null;
      const spotMarkers: PriceMarker[] = [];
      if (spot) for (let i = spot.from; i <= spot.to; i++) spotMarkers.push(...(markersAt.get(i) ?? []));
      return { index: idx, date, close: closes[idx] ?? null, markers: spotMarkers };
    };
    return { option, scrubAt };
  }, [prices, transactions, events, purchasePrice, options, currency, securityName, theme, locale]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!scrubStore || !chart || chart.isDisposed()) return;
    const onAxisPointer = (e: unknown) => {
      const info = (e as { axesInfo?: { axisDim?: string; value?: number }[] }).axesInfo?.find((a) => a.axisDim === 'x');
      scrubStore.set(typeof info?.value === 'number' ? scrubAt(info.value) : null);
    };
    chart.on('updateAxisPointer', onAxisPointer);
    return () => {
      if (!chart.isDisposed()) chart.off('updateAxisPointer', onAxisPointer);
      scrubStore.set(null);
    };
  }, [scrubStore, scrubAt]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={`${securityName} ${t('instrument.priceHistory')}`}
      touchScrub
      chartRef={chartRef}
      fadeOnChange
    />
  );
}
