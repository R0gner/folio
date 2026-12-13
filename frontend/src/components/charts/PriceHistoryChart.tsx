import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { InstrumentTransaction, PricePoint } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCompactAxis, formatCurrency, formatDate, formatShares } from '@/lib/format';
import { EChart } from './EChart';
import { getChartThemeTokens, topPinnedTooltipPosition } from './chartTheme';

export const BUY_MARKER_COLOR = '#38bdf8'; // sky-cyan (high contrast against green & red)
export const SELL_MARKER_COLOR = '#f59e0b'; // amber-orange (high contrast against green & red)

const BUY_TYPES = new Set(['BUY', 'DELIVERY_INBOUND']);
const SELL_TYPES = new Set(['SELL', 'DELIVERY_OUTBOUND']);

interface PriceHistoryChartProps {
  prices: PricePoint[];
  transactions?: InstrumentTransaction[];
  currency: string | null;
  securityName: string;
  className?: string;
}

interface MappedTrade {
  tx: InstrumentTransaction;
  kind: 'buy' | 'sell';
  priceIndex: number;
  priceDate: string;
  /** Marker height: the execution price, or the close where the booking has none (e.g. delivery at 0). */
  markerY: number;
  dayMs: number;
}

function parseIsoDayMs(iso: string): number {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(y || 1970, (m || 1) - 1, d || 1);
}

function findNearestPriceIndex(dayMsList: number[], targetMs: number): number {
  let lo = 0;
  let hi = dayMsList.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (dayMsList[mid] < targetMs) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  if (lo > 0 && Math.abs(dayMsList[lo - 1] - targetMs) < Math.abs(dayMsList[lo] - targetMs)) {
    return lo - 1;
  }
  return lo;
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

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const surfaceBg = theme === 'dark' ? '#12141a' : '#ffffff';
    const dates = prices.map((p) => p.date);
    const values = prices.map((p) => p.close);
    const baseline = values.length > 0 ? values[0] : 0;

    const dayMsList = dates.map(parseIsoDayMs);
    const firstMs = dayMsList.length > 0 ? dayMsList[0] : 0;
    const lastMs = dayMsList.length > 0 ? dayMsList[dayMsList.length - 1] : 0;
    const spanDays = Math.max(1, (lastMs - firstMs) / 86_400_000);
    // Snap tolerance for mobile scrubbing: ~1.5% of visible range, clamped to [1, 10] days
    const snapDays = Math.max(1, Math.min(10, Math.round(spanDays * 0.015)));
    const snapMs = snapDays * 86_400_000;

    const mappedTrades: MappedTrade[] = [];
    if (prices.length > 0) {
      for (const tx of transactions) {
        const isBuy = BUY_TYPES.has(tx.type);
        const isSell = SELL_TYPES.has(tx.type);
        if (!isBuy && !isSell) continue;
        const txMs = parseIsoDayMs(tx.date);
        if (txMs < firstMs - 3 * 86_400_000 || txMs > lastMs + 3 * 86_400_000) continue;
        const idx = findNearestPriceIndex(dayMsList, txMs);
        mappedTrades.push({
          tx,
          kind: isBuy ? 'buy' : 'sell',
          priceIndex: idx,
          priceDate: dates[idx],
          markerY: tx.grossPricePerShare ?? values[idx],
          dayMs: dayMsList[idx],
        });
      }
    }

    // Markers sit at the execution price (the value axis scales to include them). Same-day trades at
    // the same price collapse into one point so they stay crisp.
    const buyPointsMap = new Map<string, [string, number]>();
    const sellPointsMap = new Map<string, [string, number]>();
    for (const tr of mappedTrades) {
      const point: [string, number] = [tr.priceDate, tr.markerY];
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
        data: values,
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

    return {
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
          const pt = prices[idx];
          if (!pt) return '';
          const valColor = pt.close >= baseline ? tokens.positive : tokens.negative;

          // Find closest Buy/Sell trade(s) within snap tolerance for effortless mobile scrubbing
          let tradeHtml = '';
          if (mappedTrades.length > 0) {
            const hoveredMs = dayMsList[idx];
            let bestDiff = Infinity;
            let closestDate = '';
            for (const tr of mappedTrades) {
              const diff = Math.abs(tr.dayMs - hoveredMs);
              if (diff <= snapMs && diff < bestDiff) {
                bestDiff = diff;
                closestDate = tr.priceDate;
              }
            }
            if (closestDate) {
              const matched = mappedTrades
                .filter((tr) => tr.priceDate === closestDate)
                .slice(0, 2);
              const lines = matched
                .map((tr) => {
                  const isBuy = tr.kind === 'buy';
                  const icon = isBuy ? '▲' : '▼';
                  const color = isBuy ? BUY_MARKER_COLOR : SELL_MARKER_COLOR;
                  const label = isBuy ? t('instrument.buyMarker') : t('instrument.sellMarker');
                  const sharesPart =
                    tr.tx.shares && tr.tx.shares > 0
                      ? t('instrument.shareCount', { count: tr.tx.shares, shares: formatShares(tr.tx.shares, locale) })
                      : '';
                  const pricePart = tr.tx.grossPricePerShare
                    ? `@ ${formatCurrency(tr.tx.grossPricePerShare, currency, locale)}`
                    : tr.tx.price && tr.tx.price > 0
                      ? `@ ${formatCurrency(tr.tx.price, tr.tx.currency, locale)}`
                      : '';
                  const amtPart = `(${formatCurrency(tr.tx.amount, tr.tx.currency, locale)})`;
                  const detail = [sharesPart, pricePart, amtPart].filter(Boolean).join(' ');
                  return `<div style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">
                    <span style="color:${color};font-weight:700">${icon} ${label}</span>
                    <span style="color:${tokens.mutedColor}"> · ${detail}</span>
                  </div>`;
                })
                .join('');
              tradeHtml = `<div style="border-top:1px solid ${tokens.borderColor};margin-top:4px;padding-top:4px">${lines}</div>`;
            }
          }

          return `<div style="font-variant-numeric:tabular-nums;line-height:1.3">
            <div style="font-size:11px;color:${tokens.mutedColor}">${formatDate(pt.date, locale)}</div>
            <div style="font-size:15px;font-weight:700;color:${valColor}">${formatCurrency(pt.close, currency, locale)}</div>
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
          formatter: (val: string) => formatDate(val, locale, 'short'),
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
  }, [prices, transactions, currency, securityName, theme, locale, t]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={`${securityName} ${t('instrument.priceHistory')}`}
      touchScrub
    />
  );
}
