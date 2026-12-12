import { useCallback, useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPercent } from '@/lib/format';
import type { SupportedLocale } from '@/lib/format';
import { EChart } from './EChart';
import { CHART_PALETTE, getChartThemeTokens } from './chartTheme';

export interface DonutSliceInput {
  id: string;
  name: string;
  value: number;
  weight: number;
  color?: string | null;
}

interface DonutChartProps {
  slices: DonutSliceInput[];
  currency: string;
  ariaLabel: string;
  className?: string;
  radius?: [string, string];
  centerValue?: string;
  centerLabel?: string;
  /** Small line under the center value, e.g. the number of positions on this level. */
  centerNote?: string;
  onSelectSlice?: (slice: DonutSliceInput) => void;
  /** Persistent name + percent labels outside the ring (desktop); slices too thin for one stay hover-only. */
  labels?: boolean;
}

export function DonutChart({
  slices,
  currency,
  ariaLabel,
  className,
  radius = ['58%', '86%'],
  centerValue,
  centerLabel,
  centerNote,
  onSelectSlice,
  labels = false,
}: DonutChartProps) {
  const { theme, locale } = usePortfolio();

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const data = slices.map((slice, idx) => ({
      id: slice.id,
      name: slice.name,
      value: slice.value,
      weight: slice.weight,
      itemStyle: {
        color: slice.color || CHART_PALETTE[idx % CHART_PALETTE.length],
        borderColor: theme === 'dark' ? '#12141a' : '#ffffff',
        borderWidth: 2,
      },
    }));

    return {
      animationDuration: 250,
      tooltip: {
        trigger: 'item',
        triggerOn: 'mousemove',
        confine: true,
        extraCssText:
          'z-index: 10; pointer-events: none; padding: 6px 10px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.22);',
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: tokens.textColor, fontSize: 12 },
        formatter: (param: unknown) => {
          const item = param as { data?: { name: string; value: number; weight: number } };
          if (!item.data) return '';
          return `<div style="font-variant-numeric:tabular-nums">
            <div style="font-weight:600;margin-bottom:2px">${item.data.name}</div>
            <div>${formatCurrency(item.data.value, currency, locale)} (${formatPercent(item.data.weight, locale, { isRatio: true })})</div>
          </div>`;
        },
      },
      series: [
        {
          type: 'pie',
          radius,
          center: ['50%', '50%'],
          startAngle: labels ? labelFriendlyStartAngle(slices) : 90,
          avoidLabelOverlap: true,
          cursor: onSelectSlice ? 'pointer' : 'default',
          ...(labels ? outsideLabels(tokens, locale) : { label: { show: false } }),
          emphasis: {
            scale: true,
            scaleSize: 4,
          },
          data,
        },
      ],
    };
  }, [slices, currency, theme, locale, radius, onSelectSlice, labels]);

  const handleChartClick = useCallback(
    (params: unknown) => {
      if (!onSelectSlice) return;
      const p = params as { dataIndex?: number };
      if (typeof p.dataIndex === 'number' && slices[p.dataIndex]) {
        onSelectSlice(slices[p.dataIndex]);
      }
    },
    [onSelectSlice, slices],
  );

  return (
    <div className={cn('relative w-full', className)}>
      <EChart
        option={option}
        className="w-full h-full min-h-0"
        ariaLabel={ariaLabel}
        touchScrub={!onSelectSlice}
        onChartClick={onSelectSlice ? handleChartClick : undefined}
      />
      {centerValue && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6"
        >
          {centerLabel && (
            <span className={cn('font-medium text-fg-muted truncate max-w-[130px] leading-tight', labels ? 'text-xs' : 'text-[11px]')}>
              {centerLabel}
            </span>
          )}
          <span
            className={cn(
              'mt-0.5 font-bold tracking-tight tabular-nums text-fg leading-tight',
              labels ? 'text-xl' : 'text-sm sm:text-base',
            )}
          >
            {centerValue}
          </span>
          {centerNote && (
            <span className="mt-0.5 text-[11px] text-fg-muted tabular-nums leading-tight">{centerNote}</span>
          )}
        </div>
      )}
    </div>
  );
}

function outsideLabels(tokens: ReturnType<typeof getChartThemeTokens>, locale: SupportedLocale) {
  return {
    // Thinner slices and labels that would still collide after ECharts shifts them keep the tooltip only.
    minShowLabelAngle: 4,
    labelLayout: { hideOverlap: true },
    label: {
      show: true,
      position: 'outside' as const,
      formatter: (p: { name: string; data: { weight: number } }) =>
        `{name|${shorten(p.name)}}\n{pct|${formatPercent(p.data.weight, locale, { isRatio: true, fractionDigits: 1 })}}`,
      rich: {
        name: { fontSize: 12, color: tokens.mutedColor, lineHeight: 16 },
        pct: { fontSize: 14, fontWeight: 600 as const, color: tokens.textColor, lineHeight: 18 },
      },
      bleedMargin: 8,
      minMargin: 6,
    },
    labelLine: { show: true, length: 14, length2: 18, lineStyle: { color: tokens.mutedColor, opacity: 0.6 } },
  };
}

const shorten = (name: string) => (name.length > 30 ? `${name.slice(0, 28).trimEnd()}…` : name);

/**
 * Rotates the ring so the longest run of thin slices sits at 9 o'clock, where their outside labels can
 * stack vertically instead of piling up near the top.
 */
function labelFriendlyStartAngle(slices: DonutSliceInput[]): number {
  const total = slices.reduce((sum, s) => sum + Math.max(s.value, 0), 0);
  if (total <= 0 || slices.length < 4) return 90;
  const fractions = slices.map((s) => Math.max(s.value, 0) / total);
  const thin = fractions.map((f) => f < 0.05);
  let best = { start: -1, length: 0 };
  for (let start = 0; start < slices.length; start++) {
    if (!thin[start] || thin[(start - 1 + slices.length) % slices.length]) continue;
    let length = 0;
    while (length < slices.length && thin[(start + length) % slices.length]) length++;
    if (length > best.length) best = { start, length };
  }
  if (best.length < 3) return 90;
  let before = 0;
  for (let i = 0; i < best.start; i++) before += fractions[i];
  let run = 0;
  for (let i = 0; i < best.length; i++) run += fractions[(best.start + i) % slices.length];
  // ECharts angles run counter-clockwise from 3 o'clock while slices are laid out clockwise.
  return 180 + 360 * (before + run / 2);
}
