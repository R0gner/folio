import { useMemo, useRef } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { InstrumentTransaction, IsoDate, PricePoint } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCompactAxis, formatDate, formatPrice, formatShares } from '@/lib/format';
import { EChart } from './EChart';
import type { ECharts } from './echartsCore';
import { getChartThemeTokens, topPinnedTooltipPosition } from './chartTheme';
import { createEventSnap } from './eventSnap';
import { buildPriceAxis } from './priceAxis';

export const BUY_MARKER_COLOR = '#38bdf8'; // sky-cyan (high contrast against green & red)
export const SELL_MARKER_COLOR = '#f59e0b'; // amber-orange (high contrast against green & red)


interface PriceHistoryChartProps {
  prices: PricePoint[];
  transactions?: InstrumentTransaction[];
  currency: string | null;
  securityName: string;
  className?: string;
}

function buildBaselineGradient(
  values: number[],
  baseline: number,
  positiveColor: string,
  negativeColor: string,
  areaOpacity?: number,
): string | Record<string, unknown> {
  if (values.length === 0) return positiveColor;
  let min = values[0];
  let max = values[0];
  for (const v of values) {
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const hasAbove = max >= baseline;
  const hasBelow = min < baseline;
  const pos =
    areaOpacity !== undefined
      ? `${positiveColor}${Math.round(areaOpacity * 255).toString(16).padStart(2, '0')}`
      : positiveColor;
  const neg =
    areaOpacity !== undefined
      ? `${negativeColor}${Math.round(areaOpacity * 255).toString(16).padStart(2, '0')}`
      : negativeColor;

  if (!hasBelow) return pos;
  if (!hasAbove) return neg;

  const span = max - min;
  if (span <= 0) return pos;
  const stop = Math.max(0.001, Math.min(0.999, (max - baseline) / span));

  return {
    type: 'linear',
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: pos },
      { offset: stop, color: pos },
      { offset: stop, color: neg },
      { offset: 1, color: neg },
    ],
  };
}

export function PriceHistoryChart({
  prices,
  transactions = [],
  currency,
  securityName,
  className,
}: PriceHistoryChartProps) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();
  const chartRef = useRef<ECharts | null>(null);

  const { option, snapX } = useMemo(() => {
    const tokens = getChartThemeTokens(theme);
    const surfaceBg = theme === 'dark' ? '#12141a' : '#ffffff';
    const { dates, closes, trades: mappedTrades } = buildPriceAxis(prices, transactions);
    const values = prices.map((p) => p.close);
    const baseline = values.length > 0 ? values[0] : 0;

    // Trade days closer than a pixel are one spot; the pointer snaps onto spots near it.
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

    const lineColor = buildBaselineGradient(values, baseline, tokens.positive, tokens.negative);
    const areaColor = buildBaselineGradient(
      values,
      baseline,
      tokens.positive,
      tokens.negative,
      0.14,
    );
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
        lineStyle: { width: 2, color: lineColor },
        itemStyle: { color: dotColor },
        areaStyle: { origin: baseline, color: areaColor },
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

    const option: EChartsCoreOption = {
      animationDuration: 250,
      grid: { top: 10, right: 24, bottom: 24, left: 10, containLabel: true },
      tooltip: {
        trigger: 'axis',
        triggerOn: 'mousemove',
        confine: true,
        position: topPinnedTooltipPosition,
        extraCssText:
          'z-index: 10; pointer-events: none; padding: 6px 10px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.22); max-width: 280px;',
        axisPointer: {
          type: 'line',
          lineStyle: { type: 'dashed', color: tokens.mutedColor, width: 1 },
        },
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: tokens.textColor, fontSize: 12 },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (items.length === 0) return '';
          const first = items[0] as { dataIndex?: number };
          const idx = first.dataIndex ?? 0;
          const date = dates[idx];
          if (!date) return '';
          const close = closes[idx];

          // A buy line and a sell line, kept empty without trades, so the tooltip keeps its size while scrubbing.
          let tradeHtml = '';
          if (mappedTrades.length > 0) {
            const spot = snap.clusterAt(idx);
            const spotTrades: typeof mappedTrades = [];
            if (spot) for (let i = spot.from; i <= spot.to; i++) spotTrades.push(...(tradesAt.get(i) ?? []));
            const row = (kind: 'buy' | 'sell') => {
              const list = spotTrades.filter((tr) => tr.kind === kind);
              if (list.length === 0) return '<div>&nbsp;</div>';
              let detail: string;
              if (list.length === 1) {
                const tx = list[0].tx;
                const price = tx.grossPricePerShare
                  ? formatPrice(tx.grossPricePerShare, currency, locale)
                  : tx.price && tx.price > 0
                    ? formatPrice(tx.price, tx.currency, locale)
                    : '';
                const shares = tx.shares && tx.shares > 0 ? formatShares(tx.shares, locale) : '';
                detail = shares && price ? `${shares} × ${price}` : shares || price;
              } else {
                const total = list.reduce((sum, tr) => sum + (tr.tx.shares ?? 0), 0);
                detail = total > 0 ? t('instrument.shareCount', { count: total, shares: formatShares(total, locale) }) : '';
              }
              const isBuy = kind === 'buy';
              return `<div style="display:flex;justify-content:space-between;gap:12px;white-space:nowrap">
                <span style="color:${isBuy ? BUY_MARKER_COLOR : SELL_MARKER_COLOR};font-weight:700">${isBuy ? '▲' : '▼'} ${t(isBuy ? 'instrument.buyCount' : 'instrument.sellCount', { count: list.length })}</span>
                <span style="color:${tokens.mutedColor}">${detail}</span>
              </div>`;
            };
            const onlySells = spotTrades.length > 0 && spotTrades.every((tr) => tr.kind === 'sell');
            const rows = onlySells ? row('sell') + row('buy') : row('buy') + row('sell');
            tradeHtml = `<div style="border-top:1px solid ${tokens.borderColor};margin-top:4px;padding-top:4px;font-size:11px;visibility:${spotTrades.length > 0 ? 'visible' : 'hidden'}">${rows}</div>`;
          }

          // Past the quotes the day has only its trades.
          const closeHtml =
            close === null
              ? ''
              : `<div style="font-size:15px;font-weight:700;color:${close >= baseline ? tokens.positive : tokens.negative}">${formatPrice(close, currency, locale)}</div>`;
          return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
            <div style="font-size:11px;color:${tokens.mutedColor}">${formatDate(date, locale)}</div>
            ${closeHtml}
            ${tradeHtml}
          </div>`;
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
          alignMinLabel: 'left',
          alignMaxLabel: 'right',
          formatter: (val: IsoDate) => formatDate(val, locale, 'short'),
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
    return { option, snapX: tradesAt.size > 0 ? snap.snapX : undefined };
  }, [prices, transactions, currency, securityName, theme, locale, t]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={`${securityName} ${t('instrument.priceHistory')}`}
      touchScrub
      chartRef={chartRef}
      snapX={snapX}
    />
  );
}
