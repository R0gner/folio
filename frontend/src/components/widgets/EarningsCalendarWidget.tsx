import { CalendarDays } from 'lucide-react';
import { EarningsCalendar } from '@/components/domain/EarningsCalendarSection';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useDividendsQuery } from '@/hooks/useQueries';
import type { WidgetContentProps, WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

function useReport() {
  return useDividendsQuery(usePortfolio().dateRange);
}

function EarningsCalendarContent({ title, aside }: WidgetContentProps) {
  return (
    <>
      <WidgetHeader title={title} aside={aside} />
      <EarningsCalendar />
    </>
  );
}

export const earningsCalendarWidget: WidgetDefinition = {
  icon: CalendarDays,
  group: 'earnings',
  widths: [12],
  defaultWidth: 12,
  options: [],
  placeholderClassName: 'min-h-[220px]',
  moreTo: '/dividends',
  wide: true,
  useReport,
  Content: EarningsCalendarContent,
};
