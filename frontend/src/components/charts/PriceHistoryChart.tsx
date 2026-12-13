import { useEffect, useMemo, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { InstrumentTransaction, IsoDate, PricePoint } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCompactAxis } from '@/lib/format';
import { EChart } from './EChart';
import type { ECharts } from './echartsCore';
import { estimatedAxisWidth, timeAxisLabels } from './timeAxis';
import { baselineVisualMap, getChartThemeTokens } from './chartTheme';
import { createEventSnap } from './eventSnap';
import { buildPriceAxis } from './priceAxis';
import type { PriceScrubStore } from './priceScrub';

export const BUY_MARKER_COLOR = '#38bdf8'; // sky-cyan (high contrast against green & red)
export const SELL_MARKER_COLOR = '#f59e0b'; // amber-orange (high contrast against green & red)


interface PriceHistoryChartProps {
  prices: PricePoint[];
  transactions?: InstrumentTransaction[];
  currency: string | null;
  securityName: string;
  className?: string;
  /** Receives the day under the pointer while scrubbing/hovering (shown outside the chart, no tooltip). */
  scrubStore?: PriceScrubStore;
}


export function PriceHistoryChart({
  prices,
  transactions = [],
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
    const { dates, closes, trades: mappedTrades } = buildPriceAxis(prices, transactions);
    const values = prices.map((p) => p.close);
    const baseline = values.length > 0 ? values[0] : 0;

    // Trade days closer than a pixel are one spot (the tooltip lists the whole spot).
    const tradesAt = new Map<number, typeof mappedTrades>();
    for (const tr of mappedTrades) {
      const list = tradesAt.get(tr.priceIndex);
      if (list) list.push(tr);
      else tradesAt.set(tr.priceIndex, [tr]);
    }
    const snap = createEventSnap(chartRef, dates.length, [...tradesAt.keys()].sort((x, y) => x - y));

    // Markers sit at the execution price (the value axis scales to include them). Same-day trades at
    // the same price collapse into one point so they stay crisp.
    const buyPointsMap = new Map<string, [IsoDate, number]>();
    const sellPointsMap = new Map<string, [IsoDate, number]>();
    for (const tr of mappedTrades) {
      const point: [IsoDate, number] = [tr.priceDate, tr.markerY];
      (tr.kind === 'buy' ? buyPointsMap : sellPointsMap).set(`${tr.priceDate}|${tr.markerY}`, point);
    }

    const lastVal = values.length > 0 ? values[values.length - 1] : baseline;
    const dotColor = lastVal >= baseline ? tokens.positive : tokens.negative;

    const chartSeries: Record<string, unknown>[] = [
      {
        name: securityName,
        type: 'line',
        data: closes,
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

    if (buyPointsMap.size > 0) {
      chartSeries.push({
        name: t('instrument.buyMarker'),
        type: 'scatter',
        data: Array.from(buyPointsMap.values()),
        symbol: 'triangle',
        symbolSize: 9,
        itemStyle: {
          color: BUY_MARKER_COLOR,
          borderColor: surfaceBg,
          borderWidth: 2,
        },
        silent: true,
        // Traders: thousands of markers are drawn as one batch instead of one element each.
        large: true,
        largeThreshold: 300,
        z: 5,
      });
    }

    if (sellPointsMap.size > 0) {
      chartSeries.push({
        name: t('instrument.sellMarker'),
        type: 'scatter',
        data: Array.from(sellPointsMap.values()),
        symbol: 'triangle',
        symbolRotate: 180,
        symbolSize: 9,
        itemStyle: {
          color: SELL_MARKER_COLOR,
          borderColor: surfaceBg,
          borderWidth: 2,
        },
        silent: true,
        // Traders: thousands of markers are drawn as one batch instead of one element each.
        large: true,
        largeThreshold: 300,
        z: 5,
      });
    }

    const axisLabels = timeAxisLabels(dates, locale, estimatedAxisWidth());

    const option: EChartsCoreOption = {
      animationDuration: 250,
      visualMap: baselineVisualMap(baseline, tokens.positive, tokens.negative),
      // No point morphing on a new period (it criss-crossed); EChart's rangeTransition zooms instead.
      animationDurationUpdate: 0,
      grid: { top: 10, right: 8, bottom: 6, left: 10, containLabel: true },
      // Crosshair only: the day's price and trades are shown above the chart (scrubStore).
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
        type: 'value',
        scale: true,
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          formatter: (val: number) => formatCompactAxis(val, currency, locale),
        },
      },
      series: chartSeries,
    };
    const scrubAt = (idx: number) => {
      const date = dates[idx];
      if (!date) return null;
      const spot = tradesAt.size > 0 ? snap.clusterAt(idx) : null;
      const trades: typeof mappedTrades = [];
      if (spot) for (let i = spot.from; i <= spot.to; i++) trades.push(...(tradesAt.get(i) ?? []));
      return { index: idx, date, close: closes[idx] ?? null, trades };
    };
    return { option, scrubAt };
  }, [prices, transactions, currency, securityName, theme, locale, t]);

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
      rangeTransition
    />
  );
}
