import type { TFunction } from 'i18next';
import type { CostsResponse, DividendsResponse } from '@/api/types';
import { getChartThemeTokens } from '@/components/charts/chartTheme';
import type { EarningsGroupMode } from '@/components/charts/DividendBarChart';
import { monthStart } from '@/lib/dates';
import { formatCurrency, formatDate, type DisplayLocale } from '@/lib/format';
import type { ShareFigure, ShareLegendItem, ShareModel, ShareRow, ShareTheme } from '@/lib/shareImage/model';
import { shareBarOption, WIDE_CHART } from './shareCharts';

const MODE_LABEL = { monthly: 'dividends.monthly', quarterly: 'dividends.quarterly', annual: 'dividends.annual' } as const;

const positive = (theme: ShareTheme) => getChartThemeTokens(theme).positive;
const negative = (theme: ShareTheme) => getChartThemeTokens(theme).negative;
const accent = (theme: ShareTheme) => getChartThemeTokens(theme).accent;

function bars<M, Q, Y>(mode: EarningsGroupMode, report: { byMonth: M[]; byQuarter: Q[]; byYear: Y[] }): (M | Q | Y)[] {
  return mode === 'monthly' ? report.byMonth : mode === 'quarterly' ? report.byQuarter : report.byYear;
}

function barLabel(bar: { year: number; yearMonth?: string; quarter?: number }, t: TFunction, locale: DisplayLocale): string {
  if (bar.yearMonth) return formatDate(monthStart(bar.yearMonth), locale, 'monthYear');
  return bar.quarter ? t('dividends.quarterLabel', { quarter: bar.quarter, year: bar.year }) : String(bar.year);
}

interface ShareInput {
  mode: EarningsGroupMode;
  subtitle: (lead: string) => string;
}

function amount(label: string, value: number, currency: string, trend?: ShareFigure['trend']): ShareFigure {
  return { label, amount: true, trend, text: (locale) => formatCurrency(value, currency, locale) };
}

/** Bookings and amount per security; without amounts the bookings remain. */
function securityRow(id: string, name: string, bookings: string, value: number, currency: string): ShareRow {
  return {
    id,
    name,
    cells: [
      { tone: 'muted', text: () => bookings },
      { amount: true, tone: 'strong', text: (locale) => formatCurrency(value, currency, locale) },
    ],
  };
}

/** Dividends and interest as bars, with the period's sums and the securities that paid. */
export function earningsShareModel(report: DividendsResponse, { mode, subtitle }: ShareInput, t: TFunction): ShareModel {
  const { currency } = report;
  const rows = bars(mode, report);
  const hasInterest = rows.some((r) => r.interest !== 0);
  const legend: ShareLegendItem[] = [
    { label: t('dividends.dividendsLabel'), color: positive, shape: 'dot' },
    { label: t('dividends.interestLabel'), color: accent, shape: 'dot' },
  ];
  return {
    title: t(hasInterest ? 'share.earnings' : 'dividends.dividendsLabel'),
    subtitle: subtitle(t(MODE_LABEL[mode])),
    figures: [
      amount(t('dividends.totalDividends'), report.totalDividends, currency),
      { label: t('dividends.payments'), text: () => String(report.calendar.grandCount) },
      ...(hasInterest ? [amount(t('dividends.interestLabel'), report.totalInterest, currency)] : []),
      amount(t('dividends.totalTaxes'), report.totalTaxes, currency),
      amount(t('dividends.netDividends'), report.netEarnings, currency),
    ],
    chart: {
      ...WIDE_CHART,
      option: (theme, locale) =>
        shareBarOption(
          {
            labels: rows.map((r) => barLabel(r, t, locale)),
            series: [
              { color: positive, values: rows.map((r) => r.dividends) },
              ...(hasInterest ? [{ color: accent, values: rows.map((r) => r.interest) }] : []),
            ],
            currency,
          },
          theme,
          locale,
        ),
    },
    legend: hasInterest ? legend : undefined,
    rows: [...report.bySecurity]
      .sort((a, b) => b.totalAmount - a.totalAmount)
      .map((s) => securityRow(s.securityUuid, s.name, t('dividends.countShort', { count: s.paymentsCount }), s.totalAmount, currency)),
    moreLabel: (count) => t('share.more', { count }),
  };
}

/** Net fees or taxes as bars, with the period's sums and the securities they belong to. */
export function costsShareModel(report: CostsResponse, { mode, subtitle }: ShareInput, t: TFunction): ShareModel {
  const { currency } = report;
  const fees = report.kind === 'FEES';
  const rows = bars(mode, report);
  return {
    title: t(fees ? 'dividends.tabFees' : 'dividends.tabTaxes'),
    subtitle: subtitle(t(MODE_LABEL[mode])),
    figures: [
      amount(t(fees ? 'costs.feesNet' : 'costs.taxesNet'), report.netTotal, currency),
      { label: t('costs.entries'), text: () => String(report.calendar.grandCount) },
      ...(report.totalRefunds !== 0
        ? [amount(t(fees ? 'costs.feesPaid' : 'costs.taxesPaid'), report.totalPaid, currency), amount(t('costs.refunds'), report.totalRefunds, currency, 'positive')]
        : []),
    ],
    chart: {
      ...WIDE_CHART,
      option: (theme, locale) => shareBarOption({ labels: rows.map((r) => barLabel(r, t, locale)), series: [{ color: negative, values: rows.map((r) => r.net) }], currency }, theme, locale),
    },
    rows: [...report.bySecurity]
      .sort((a, b) => b.net - a.net)
      .map((s) => securityRow(s.securityUuid, s.name, t('dividends.countShort', { count: s.count }), s.net, currency)),
    moreLabel: (count) => t('share.more', { count }),
  };
}
