import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ContributorList } from '@/components/domain/Contributors';
import { FigureInfo } from '@/components/domain/FigureInfo';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { ListSkeleton, QueryState } from '@/components/ui/QueryState';
import type { DayView } from '@/hooks/useDayView';
import { useQuoteTexts } from '@/hooks/useLive';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useContributorsQuery, type DayPeriod } from '@/hooks/useQueries';
import { FROM_TABLET } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import { pastDayName } from '@/lib/dayChange';

/** Card content of the day view: what moved the portfolio on this day, by amount. */
export function DayMovers({ view }: { view: DayView }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  return (
    <>
      <CardHeader className="flex-nowrap justify-start gap-1.5">
        <CardTitle>
          {t('day.movers')}
          {view.day && <span className="font-normal text-fg-muted"> · {pastDayName(view.day.to, locale) ?? t('day.today')}</span>}
        </CardTitle>
        <FigureInfo figures={['dayContribution']} />
      </CardHeader>
      <CardContent className="px-0 pb-1">
        <DayMoverLists day={view.day} />
      </CardContent>
    </>
  );
}

/** One list on phones or with `merged`, else winners and losers. A skeleton until the day is known. */
export function DayMoverLists({ day, merged = false }: { day: DayPeriod | undefined; merged?: boolean }) {
  const { t } = useTranslation();
  const { currency } = usePortfolio();
  const query = useContributorsQuery(day, Boolean(day));
  const quoteText = useQuoteTexts();
  const twoLists = useMediaQuery(FROM_TABLET) && !merged;
  // The report is sorted best first.
  const winners = useMemo(() => (query.data?.contributors ?? []).filter((c) => c.gain > 0), [query.data]);
  const losers = useMemo(() => (query.data?.contributors ?? []).filter((c) => c.gain < 0).reverse(), [query.data]);
  const all = useMemo(() => [...winners, ...losers].sort((a, b) => Math.abs(b.gain) - Math.abs(a.gain)), [winners, losers]);
  const shared = { currency: query.data?.currency ?? currency, detail: quoteText };

  if (!day) return <ListSkeleton className="px-3.5 md:px-5" />;
  return (
    <QueryState
      query={query}
      loading={<ListSkeleton className="px-3.5 md:px-5" />}
      isEmpty={() => all.length === 0}
      emptyTitle={t('day.noMovers')}
    >
      {() =>
        twoLists ? (
          <div className={cn('@container transition-opacity duration-150', query.isPlaceholderData && 'opacity-80')}>
            <div className="grid border-t border-border @[36rem]:grid-cols-2 @[36rem]:divide-x @[36rem]:divide-border">
              <ContributorList title={t('performance.winners')} rows={winners} empty={t('performance.noWinners')} {...shared} />
              <ContributorList
                title={t('performance.losers')}
                rows={losers}
                empty={t('performance.noLosers')}
                className="border-t border-border @[36rem]:border-t-0"
                {...shared}
              />
            </div>
          </div>
        ) : (
          <ContributorList title={t('trades.security')} rows={all} empty="" className="border-t border-border" {...shared} />
        )
      }
    </QueryState>
  );
}
