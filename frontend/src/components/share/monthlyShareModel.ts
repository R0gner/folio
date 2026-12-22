import type { TFunction } from 'i18next';
import type { MonthlyReturnsResponse } from '@/api/types';
import { formatShortMonth, percentSign } from '@/lib/format';
import { formatCellPercent, monthTint } from '@/lib/monthlyReturns';
import type { ShareModel } from '@/lib/shareImage/model';

/** The return of every month and year, newest year first; percentages only. */
export function monthlyShareModel({ years }: MonthlyReturnsResponse, subtitle: string, t: TFunction): ShareModel {
  return {
    title: t('performance.monthly'),
    subtitle,
    blocks: [...years].reverse().map(({ year, months, total }) => ({
      id: String(year),
      title: String(year),
      value: {
        tone: ({ [-1]: 'negative', 0: 'muted', 1: 'positive' } as const)[percentSign(total, 1)],
        text: (locale) => (total === null ? '—' : formatCellPercent(total, locale, true)),
      },
      tiles: months.map((value, month) => ({
        label: (locale) => formatShortMonth(month + 1, locale),
        text: (locale) => (value === null ? '—' : formatCellPercent(value, locale)),
        tint: monthTint(value),
      })),
    })),
    moreLabel: (count) => t('share.moreYears', { count }),
  };
}
