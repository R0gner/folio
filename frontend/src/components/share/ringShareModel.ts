import type { TFunction } from 'i18next';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import type { DonutSliceInput } from '@/components/charts/DonutChart';
import { formatCurrency, formatPercent } from '@/lib/format';
import type { ShareModel } from '@/lib/shareImage/model';

const RING_SIZE = 236;

interface RingShareInput {
  title: string;
  subtitle: string;
  /** Everything of the legend; what is not positive has no slice. */
  entries: readonly DonutSliceInput[];
  total: { label: string; value: number; currency: string };
  /** Inside the ring while amounts are left out, e.g. "9 categories". */
  note: readonly string[];
  hasNegative: boolean;
}

/** A donut and its complete legend as a shared image. */
export function ringShareModel({ title, subtitle, entries, total, note, hasNegative }: RingShareInput, t: TFunction): ShareModel {
  const colored = entries.map((e, i) => ({ ...e, color: e.color || CHART_PALETTE[i % CHART_PALETTE.length] }));
  const slices = colored.filter((e) => e.value > 0);
  return {
    title,
    subtitle,
    chart: {
      width: RING_SIZE,
      height: RING_SIZE,
      option: (theme) => ({
        series: [
          {
            type: 'pie',
            radius: ['62%', '98%'],
            label: { show: false },
            data: slices.map((s) => ({
              value: s.value,
              itemStyle: { color: s.color, borderColor: theme === 'dark' ? '#12141a' : '#ffffff', borderWidth: slices.length > 1 ? 2 : 0 },
            })),
          },
        ],
      }),
      center: { label: total.label, amount: (locale) => formatCurrency(total.value, total.currency, locale), note },
    },
    rows: colored.map((e) => ({
      id: e.id,
      name: e.name,
      color: e.color,
      cells: [
        { amount: true, tone: 'muted', text: (locale) => formatCurrency(e.value, total.currency, locale) },
        { tone: (e.weight ?? 0) < 0 ? 'negative' : 'strong', text: (locale) => formatPercent(e.weight, locale, { isRatio: true, fractionDigits: 1 }) },
      ],
    })),
    moreLabel: (count) => t('share.more', { count }),
    hint: hasNegative ? t('donut.negativeNotInChart') : undefined,
  };
}
