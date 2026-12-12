import { useCallback, useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPercent } from '@/lib/format';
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
          avoidLabelOverlap: true,
          cursor: onSelectSlice ? 'pointer' : 'default',
          label: { show: false },
          emphasis: {
            scale: true,
            scaleSize: 4,
          },
          data,
        },
      ],
    };
  }, [slices, currency, theme, locale, radius, onSelectSlice]);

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
            <span className="text-[11px] font-medium text-fg-muted truncate max-w-[130px] leading-tight">
              {centerLabel}
            </span>
          )}
          <span className="mt-0.5 text-sm sm:text-base font-bold tracking-tight tabular-nums text-fg leading-tight">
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
