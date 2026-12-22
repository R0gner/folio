import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { MonthlyCost, QuarterlyCost, YearlyCost } from '@/api/types';
import type { EarningsGroupMode } from '@/components/charts/DividendBarChart';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { monthStart } from '@/lib/dates';
import { formatCompactAxis, formatCurrency, formatDate } from '@/lib/format';
import { EChart } from './EChart';
import { getChartThemeTokens, topPinnedTooltipPosition } from './chartTheme';

interface CostBarChartProps {
  kind: 'fees' | 'taxes';
  mode: EarningsGroupMode;
  byMonth: MonthlyCost[];
  byQuarter: QuarterlyCost[];
  byYear: YearlyCost[];
  currency: string;
  className?: string;
}

export function CostBarChart({
  kind,
  mode,
  byMonth,
  byQuarter,
  byYear,
  currency,
  className,
}: CostBarChartProps) {
  const { theme, locale } = usePortfolio();
  const { t } = useTranslation();

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);

    const rows = mode === 'monthly' ? byMonth : mode === 'quarterly' ? byQuarter : byYear;

    const labels =
      mode === 'monthly'
        ? byMonth.map((m) => formatDate(monthStart(m.yearMonth), locale, 'monthYear'))
        : mode === 'quarterly'
          ? byQuarter.map((q) => t('dividends.quarterLabel', { quarter: q.quarter, year: q.year }))
          : byYear.map((y) => String(y.year));

    const data = rows.map((r) => ({
      value: r.net,
      itemStyle: {
        color: r.net < 0 ? tokens.positive : tokens.negative,
        borderRadius: r.net < 0 ? [0, 0, 4, 4] : [4, 4, 0, 0],
      },
    }));

    return {
      animationDuration: 250,
      grid: { top: 10, right: 8, bottom: 20, left: 4, containLabel: true },
      tooltip: {
        trigger: 'axis',
        triggerOn: 'mousemove',
        confine: true,
        position: topPinnedTooltipPosition,
        extraCssText:
          'z-index: 10; pointer-events: none; padding: 6px 10px; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,0.22);',
        axisPointer: { type: 'shadow' },
        backgroundColor: tokens.tooltipBg,
        borderColor: tokens.tooltipBorder,
        borderWidth: 1,
        textStyle: { color: tokens.textColor, fontSize: 12 },
        formatter: (params: unknown) => {
          const items = Array.isArray(params) ? params : [];
          if (items.length === 0) return '';
          const first = items[0] as { dataIndex?: number; axisValue?: string };
          const idx = first.dataIndex ?? 0;
          const row = rows[idx];
          if (!row) return '';
          const netColor = row.net < 0 ? tokens.positive : row.net > 0 ? tokens.negative : tokens.textColor;
          return `<div style="font-variant-numeric:tabular-nums;line-height:1.35">
            <div style="font-size:11px;color:${tokens.mutedColor};margin-bottom:2px">${first.axisValue ?? ''} · ${t('costs.entriesSummary', { count: row.count })}</div>
            <div>${t('costs.paid')}: <strong>${formatCurrency(row.paid, currency, locale)}</strong></div>
            ${row.refunds !== 0 ? `<div>${t('costs.refunds')}: <strong style="color:${tokens.positive}">-${formatCurrency(row.refunds, currency, locale)}</strong></div>` : ''}
            <div style="border-top:1px solid ${tokens.borderColor};margin-top:3px;padding-top:3px">${t('costs.net')}: <strong style="color:${netColor}">${formatCurrency(row.net, currency, locale)}</strong></div>
          </div>`;
        },
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          hideOverlap: true,
          alignMinLabel: 'left',
          alignMaxLabel: 'right',
        },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: tokens.borderColor, type: 'dashed' } },
        axisLabel: {
          color: tokens.mutedColor,
          fontSize: 10,
          formatter: (val: number) => formatCompactAxis(val, currency, locale),
        },
      },
      series: [
        {
          name: t(kind === 'fees' ? 'costs.feesNet' : 'costs.taxesNet'),
          type: 'bar',
          data,
          barMaxWidth: 32,
        },
      ],
    };
  }, [kind, mode, byMonth, byQuarter, byYear, currency, theme, locale, t]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={t(kind === 'fees' ? 'costs.feesChartTitle' : 'costs.taxesChartTitle')}
      touchScrub
    />
  );
}
