import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';

/**
 * Unified semantic badge for all Portfolio Performance transaction types.
 * Single source of truth used across TransactionsPage, InstrumentDetailPage, and /dev/components.
 */
function styleForTransactionType(type: string): string {
  switch (type) {
    case 'BUY':
    case 'DELIVERY_INBOUND':
    case 'DEPOSIT':
      // Green / Emerald
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25';
    case 'SELL':
    case 'DELIVERY_OUTBOUND':
    case 'REMOVAL':
      // Red / Rose
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25';
    case 'DIVIDENDS':
      // Blue / Indigo
      return 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25';
    case 'INTEREST':
    case 'INTEREST_CHARGE':
      // Amber / Yellow
      return 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25';
    case 'TAXES':
    case 'TAX_REFUND':
      // Orange / Slate
      return 'bg-orange-500/15 text-orange-800 dark:text-orange-300 border border-orange-500/25';
    case 'FEES':
    case 'FEES_REFUND':
    case 'FEE_REFUND':
      // Neutral Zinc
      return 'bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border border-zinc-500/25';
    case 'TRANSFER_IN':
    case 'TRANSFER_OUT':
      // Purple / Violet
      return 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/25';
    default:
      return 'bg-surface-hover text-fg-muted border border-border';
  }
}

export interface TransactionBadgeProps {
  type: string;
  compact?: boolean;
  className?: string;
}

export function TransactionBadge({ type, compact = false, className }: TransactionBadgeProps) {
  const { t } = useTranslation();
  const label = t(`transactions.types.${type}`, { defaultValue: type });

  return (
    <span
      className={cn(
        'inline-flex items-center rounded-md font-medium whitespace-nowrap',
        compact ? 'px-1.5 py-0 text-[10px] leading-4' : 'px-2 py-0.5 text-xs',
        styleForTransactionType(type),
        className,
      )}
    >
      {label}
    </span>
  );
}
