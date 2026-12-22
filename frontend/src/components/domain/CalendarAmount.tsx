import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCalendarAmount, type CalendarAmountFormat } from '@/lib/calendarFormat';
import { formatCurrency } from '@/lib/format';

/** An amount of a payment calendar as short as its cell needs it; the exact one on hover and for screen readers. */
export function CalendarAmount({ value, currency, format, className }: {
  value: number;
  currency: string;
  format: CalendarAmountFormat;
  className?: string;
}) {
  const { locale } = usePortfolio();
  const exact = formatCurrency(value, currency, locale);
  const shown = formatCalendarAmount(value, format, locale);
  if (shown === exact) return <div className={className}>{exact}</div>;
  return (
    <div className={className} title={exact}>
      <span aria-hidden="true">{shown}</span>
      <span className="sr-only">{exact}</span>
    </div>
  );
}
