import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import type { PricePoint } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { EChart } from './EChart';
import { getChartThemeTokens } from './chartTheme';
import { cn } from '@/lib/cn';

/** Shape of a price history at a glance: one line without axes, tooltip or scrubbing. State the figures next to it. */
export function Sparkline({ prices, label, className }: { prices: readonly PricePoint[]; label: string; className?: string }) {
  const { theme } = usePortfolio();
  const option = useMemo<EChartsCoreOption>(() => {
    const color = getChartThemeTokens(theme).accent;
    return {
      animation: false,
      grid: { left: 2, right: 2, top: 4, bottom: 4 },
      xAxis: { type: 'category', show: false, boundaryGap: false, data: prices.map((p) => p.date) },
      yAxis: { type: 'value', show: false, min: 'dataMin', max: 'dataMax' },
      series: [
        {
          type: 'line',
          silent: true,
          showSymbol: prices.length === 1,
          data: prices.map((p) => p.close),
          lineStyle: { color, width: 2 },
          itemStyle: { color },
        },
      ],
    };
  }, [prices, theme]);
  return <EChart option={option} ariaLabel={label} touchScrub={false} className={cn('min-h-0', className)} />;
}
