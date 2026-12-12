import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import type { TaxonomyCategory } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCurrency, formatPercent } from '@/lib/format';
import { EChart } from './EChart';
import { CHART_PALETTE, getChartThemeTokens } from './chartTheme';

interface TreemapNode {
  name: string;
  value: number;
  weight: number;
  itemStyle?: { color?: string };
  children?: TreemapNode[];
}

function toTreemapNodes(categories: TaxonomyCategory[], depth = 0): TreemapNode[] {
  return categories
    .filter((c) => c.actualValue > 0)
    .map((cat, idx) => {
      const childNodes = toTreemapNodes(cat.children, depth + 1);
      const itemNodes: TreemapNode[] = cat.items
        .filter((item) => item.value > 0)
        .map((item) => ({
          name: item.name,
          value: item.value,
          weight: item.weight,
        }));
      const children = [...childNodes, ...itemNodes];
      return {
        name: cat.name,
        value: cat.actualValue,
        weight: cat.actualWeight,
        itemStyle:
          depth === 0
            ? { color: cat.color || CHART_PALETTE[idx % CHART_PALETTE.length] }
            : cat.color
              ? { color: cat.color }
              : undefined,
        ...(children.length > 0 ? { children } : {}),
      };
    });
}

interface TreemapChartProps {
  categories: TaxonomyCategory[];
  currency: string;
  ariaLabel: string;
  className?: string;
}

export function TreemapChart({ categories, currency, ariaLabel, className }: TreemapChartProps) {
  const { theme, locale } = usePortfolio();

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const data = toTreemapNodes(categories);

    return {
      animationDuration: 250,
      tooltip: {
        triggerOn: 'mousemove',
        confine: true,
        extraCssText: 'z-index: 10; pointer-events: none; padding: 6px 10px; border-radius: 8px;',
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: tokens.textColor, fontSize: 12 },
        formatter: (param: unknown) => {
          const item = param as { data?: TreemapNode; name?: string; value?: number };
          const name = item.data?.name ?? item.name ?? '';
          const value = item.data?.value ?? item.value ?? 0;
          const weight = item.data?.weight;
          const weightPart =
            weight !== undefined
              ? ` (${formatPercent(weight, locale, { isRatio: true })})`
              : '';
          return `<div style="font-variant-numeric:tabular-nums">
            <div style="font-weight:600;margin-bottom:2px">${name}</div>
            <div>${formatCurrency(value, currency, locale)}${weightPart}</div>
          </div>`;
        },
      },
      series: [
        {
          type: 'treemap',
          // Explicit edges: echarts 6 positions a percentage-sized treemap differently than 5.
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          roam: false,
          nodeClick: false,
          breadcrumb: { show: false },
          label: {
            show: true,
            formatter: '{b}',
            color: '#ffffff',
            fontSize: 12,
            fontWeight: 500,
          },
          upperLabel: {
            show: true,
            height: 22,
            color: '#ffffff',
            fontSize: 11,
            fontWeight: 600,
          },
          itemStyle: {
            borderColor: theme === 'dark' ? '#0b0c0f' : '#ffffff',
            borderWidth: 2,
            gapWidth: 2,
          },
          data,
        },
      ],
    };
  }, [categories, currency, theme, locale]);

  return <EChart option={option} className={className} ariaLabel={ariaLabel} touchScrub />;
}
