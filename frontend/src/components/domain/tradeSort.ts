import type { TFunction } from 'i18next';
import type { TradeSortField, TradeStatusFilter } from '@/api/types';
import type { FilterChip, SortOption } from '@/components/ui/ListHeader';

/** Sort fields of a trades list for the `ListHeader` sort sheet (security only where it is a column). */
export function tradeSortOptions(t: TFunction, withSecurity = true): SortOption<TradeSortField>[] {
  return [
    { value: 'entryDate', label: t('trades.start') },
    { value: 'exitDate', label: t('trades.end') },
    { value: 'profitLoss', label: t('trades.pnl') },
    { value: 'returnPct', label: t('trades.returnPct') },
    { value: 'irr', label: t('trades.irr') },
    { value: 'holdingPeriodDays', label: t('trades.duration') },
    ...(withSecurity ? [{ value: 'security' as const, label: t('trades.security') }] : []),
  ];
}

/** Status filter as multi-select chips: none or both = all (the API takes one status). */
export function tradeStatusFilter(
  t: TFunction,
  status: TradeStatusFilter,
  setStatus: (status: TradeStatusFilter) => void,
): {
  chips: FilterChip<'open' | 'closed'>[];
  value: ('open' | 'closed')[];
  onChange: (values: ('open' | 'closed')[]) => void;
} {
  return {
    chips: [
      { value: 'open', label: t('trades.statusOpen') },
      { value: 'closed', label: t('trades.statusClosed') },
    ],
    value: status === 'all' ? [] : [status],
    onChange: (values) => setStatus(values.length === 1 ? values[0] : 'all'),
  };
}
