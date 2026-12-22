import { useContext } from 'react';
import { CalendarClock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DayMoverLists } from '@/components/domain/DayMovers';
import { EmptyState } from '@/components/ui/QueryState';
import { LiveContext } from '@/hooks/useLive';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useOverviewQuery } from '@/hooks/useQueries';
import { dayBefore } from '@/lib/dates';
import { pastDayName } from '@/lib/dayChange';
import { DAY_PERIOD, withParams } from '@/lib/tileLink';
import type { WidgetContentProps, WidgetDefinition } from './widget';
import { WidgetHeader } from './WidgetHeader';

/** The last day with prices, live quotes included; also without a course of the day. */
function DayMoversContent({ title, named, aside }: WidgetContentProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const { data } = useOverviewQuery();
  const day = data?.kpis.dayChangeDate;
  return (
    <>
      <WidgetHeader title={named || !day ? title : `${title} · ${pastDayName(day, locale) ?? t('day.today')}`} aside={aside} />
      {data && !day ? (
        <EmptyState title={t('holdings.none')} />
      ) : (
        <DayMoverLists day={day ? { from: dayBefore(day), to: day } : undefined} merged />
      )}
    </>
  );
}

export const dayMoversWidget: WidgetDefinition = {
  icon: CalendarClock,
  group: 'performance',
  widths: [4, 6, 8, 12],
  defaultWidth: 6,
  options: [],
  figures: () => ['dayContribution'],
  placeholderClassName: 'min-h-[340px]',
  // The overview shows them in its day view, which needs a course of the day.
  useMoreTo: () => (useContext(LiveContext).report?.hasCurve ? withParams('/', { period: DAY_PERIOD }) : null),
  unscoped: 'period',
  useReport: () => useOverviewQuery(),
  Content: DayMoversContent,
};
