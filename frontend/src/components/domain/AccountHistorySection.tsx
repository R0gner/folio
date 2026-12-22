import { useTranslation } from 'react-i18next';
import { IS_DEMO_MODE } from '@/api/client';
import { AccountHistoryChart } from '@/components/charts/AccountHistoryChart';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { PageSection } from '@/components/layout/Page';
import { CardContent, CardTitle } from '@/components/ui/Card';
import { QueryState } from '@/components/ui/QueryState';
import { Skeleton } from '@/components/ui/Skeleton';
import { useAccountPerformanceQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';

interface AccountHistorySectionProps {
  uuid: string;
  kind: 'ACCOUNT' | 'PORTFOLIO';
  /** Cash account currency so the balance history stays in the account's own currency. */
  accountCurrency?: string;
}

/** Balance (cash account) or market value vs. invested capital (depot) over the active period. */
export function AccountHistorySection({ uuid, kind, accountCurrency }: AccountHistorySectionProps) {
  const { t } = useTranslation();
  const isAccount = kind === 'ACCOUNT';
  const query = useAccountPerformanceQuery(uuid, isAccount ? accountCurrency : undefined);

  if (IS_DEMO_MODE) return null;

  const title = t(isAccount ? 'accounts.balanceHistory' : 'accounts.valueHistory');
  const series = query.data?.series;
  const last = series && series.length > 0 ? series[series.length - 1] : undefined;
  const valueDotColor = last && last.totalValue < last.investedCapital ? 'bg-negative' : 'bg-positive';

  return (
    <PageSection
      detached
      className="overflow-visible"
      title={
        isAccount ? (
          title
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <CardTitle>{title}</CardTitle>
            <div className="flex items-center gap-3 text-xs text-fg-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className={cn('h-2.5 w-2.5 rounded-full', valueDotColor)} aria-hidden="true" />
                {t('accounts.marketValue')}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-3 border-t-2 border-dashed border-fg-muted" aria-hidden="true" />
                {t('overview.invested')}
              </span>
            </div>
          </div>
        )
      }
    >
      <CardContent
        className={cn(
          'px-1 pb-2 md:px-4 md:pb-3 transition-opacity duration-150',
          query.isPlaceholderData ? 'opacity-80' : 'opacity-100',
        )}
      >
        <QueryState
          query={query}
          loading={<Skeleton className="h-[200px] sm:h-[230px] w-full mx-2 md:mx-0" />}
          isEmpty={(d) => d.series.length === 0}
          emptyTitle={t('accounts.noHistory')}
        >
          {(d) => (
            <AccountHistoryChart
              kind={kind}
              series={d.series}
              currency={d.currency}
              className="h-[200px] sm:h-[230px]"
            />
          )}
        </QueryState>
        <div className="mt-1 px-2.5 md:px-1 flex justify-center md:justify-start">
          <TimeframeBar className="w-full md:w-auto" />
        </div>
      </CardContent>
    </PageSection>
  );
}
