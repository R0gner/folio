import { useMemo } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import type { DividendByMonth, DividendByQuarter, DividendByYear } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { monthStart } from '@/lib/dates';
import { formatCompactAxis, formatCurrency, formatDate } from '@/lib/format';
import { EChart } from './EChart';
import { getChartThemeTokens, topPinnedTooltipPosition } from './chartTheme';

export type EarningsGroupMode = 'monthly' | 'quarterly' | 'annual';

interface DividendBarChartProps {
  mode: EarningsGroupMode;
  byMonth: DividendByMonth[];
  byQuarter: DividendByQuarter[];
  byYear: DividendByYear[];
  currency: string;
  className?: string;
}

export function DividendBarChart({
  mode,
  byMonth,
  byQuarter,
  byYear,
  currency,
  className,
}: DividendBarChartProps) {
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

    const dividendSeries = rows.map((r) => r.dividends);
    const interestSeries = rows.map((r) => r.interest);

    // Negative interest (INTEREST_CHARGE) is a row of its own too, so a negative net total is explained.
    const hasInterest = interestSeries.some((v) => v !== 0);

    const series: Record<string, unknown>[] = [
      {
        name: t('dividends.dividendsLabel'),
        type: 'bar',
        stack: 'earnings',
        data: dividendSeries,
        itemStyle: {
          color: tokens.positive,
          borderRadius: hasInterest ? [0, 0, 0, 0] : [4, 4, 0, 0],
        },
        barMaxWidth: 32,
      },
    ];

    if (hasInterest) {
      series.push({
        name: t('dividends.interestLabel'),
        type: 'bar',
        stack: 'earnings',
        data: interestSeries,
        itemStyle: {
          color: tokens.accent,
          borderRadius: [4, 4, 0, 0],
        },
        barMaxWidth: 32,
      });
    }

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
          const taxesDisplay =
            row.taxes > 0
              ? `-${formatCurrency(row.taxes, currency, locale)}`
              : formatCurrency(0, currency, locale);
          return `<div style="font-variant-numeric:tabular-nums;line-height:1.35">
            <div style="font-size:11px;color:${tokens.mutedColor};margin-bottom:2px">${first.axisValue ?? ''} · ${t('dividends.paymentsSummary', { count: row.paymentsCount })}</div>
            <div>${t('dividends.dividendsLabel')}: <strong style="color:${tokens.positive}">${formatCurrency(row.dividends, currency, locale)}</strong></div>
            ${row.interest !== 0 ? `<div>${t('dividends.interestLabel')}: <strong style="color:${tokens.accent}">${formatCurrency(row.interest, currency, locale)}</strong></div>` : ''}
            <div style="font-size:11px;color:${tokens.mutedColor}">${t('dividends.taxes')}: ${taxesDisplay}</div>
            <div style="border-top:1px solid ${tokens.borderColor};margin-top:3px;padding-top:3px">${t('dividends.netTotal')}: <strong>${formatCurrency(row.net, currency, locale)}</strong></div>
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
      series,
    };
  }, [mode, byMonth, byQuarter, byYear, currency, theme, locale, t]);

  return (
    <EChart
      option={option}
      className={className}
      ariaLabel={t('dividends.chartTitle')}
      touchScrub
    />
  );
}
