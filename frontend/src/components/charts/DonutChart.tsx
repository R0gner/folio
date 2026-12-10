import { useCallback, useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCurrency, formatPercent } from '@/lib/format';
import { CHART_PALETTE, EChart, getChartThemeTokens } from './EChart';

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
  onSelectSlice?: (slice: DonutSliceInput) => void;
}

export function DonutChart({
  slices,
  currency,
  ariaLabel,
  className,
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
          radius: ['56%', '84%'],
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
  }, [slices, currency, theme, locale, onSelectSlice]);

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
    <EChart
      option={option}
      className={className}
      ariaLabel={ariaLabel}
      touchScrub={!onSelectSlice}
      onChartClick={onSelectSlice ? handleChartClick : undefined}
    />
  );
}
