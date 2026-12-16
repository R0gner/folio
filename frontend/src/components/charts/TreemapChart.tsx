import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { escapeHtml, formatCurrency, formatPercent } from '@/lib/format';
import { EChart } from './EChart';
import { CHART_PALETTE, getChartThemeTokens } from './chartTheme';

interface TreemapNode {
  name: string;
  /** Tile size; a group leaves it out so ECharts sizes it by its drawn (positive) tiles. */
  value?: number;
  /** The real (net) value for the tooltip; for a group it can differ from the drawn tiles. */
  net: number;
  weight: number | null;
  itemStyle?: { color?: string };
  children?: TreemapNode[];
}

// A treemap can't draw negative areas: negative entries are left out, but the positive tiles of a category
// whose net value is negative still show (sized by their own values), with the real net in the tooltip.
function toTreemapNodes(categories: TaxonomyCategory[], depth = 0): TreemapNode[] {
  return categories.flatMap((cat, idx) => {
    const childNodes = toTreemapNodes(cat.children, depth + 1);
    const itemNodes: TreemapNode[] = cat.items
      .filter((item) => item.value > 0)
      .map((item) => ({ name: item.name, value: item.value, net: item.value, weight: item.weight }));
    const children = [...childNodes, ...itemNodes];
    if (children.length === 0 && cat.actualValue <= 0) return [];
    const itemStyle =
      depth === 0
        ? { color: cat.color || CHART_PALETTE[idx % CHART_PALETTE.length] }
        : cat.color
          ? { color: cat.color }
          : undefined;
    return [
      {
        name: cat.name,
        ...(children.length > 0 ? { children } : { value: cat.actualValue }),
        net: cat.actualValue,
        weight: cat.actualWeight,
        itemStyle,
      },
    ];
  });
}

function hasNegativeEntries(categories: TaxonomyCategory[]): boolean {
  return categories.some(
    (c) => c.actualValue < 0 || c.items.some((item) => item.value < 0) || hasNegativeEntries(c.children),
  );
}

interface TreemapChartProps {
  categories: TaxonomyCategory[];
  currency: string;
  ariaLabel: string;
  className?: string;
  /** Desktop: grow to fill the window (see `EChart` `fillViewport`). */
  fillViewport?: boolean;
}

export function TreemapChart({ categories, currency, ariaLabel, className, fillViewport }: TreemapChartProps) {
  const { t } = useTranslation();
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
          const value = item.data?.net ?? item.value ?? 0;
          const weight = item.data?.weight;
          const weightPart =
            weight !== undefined && weight !== null
              ? ` (${formatPercent(weight, locale, { isRatio: true })})`
              : '';
          return `<div style="font-variant-numeric:tabular-nums">
            <div style="font-weight:600;margin-bottom:2px">${escapeHtml(name)}</div>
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
            color: tokens.textColor,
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

  const hasNegative = useMemo(() => hasNegativeEntries(categories), [categories]);

  return (
    <>
      <EChart option={option} className={className} ariaLabel={ariaLabel} touchScrub fillViewport={fillViewport} />
      {hasNegative && (
        <p className="flex items-center justify-center gap-1 pt-2 text-[11px] text-warning">
          <TriangleAlert className="h-3 w-3" aria-hidden="true" />
          {t('treemap.negativeNotInChart')}
        </p>
      )}
    </>
  );
}
