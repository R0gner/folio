import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { HoldingRows } from '@/components/domain/HoldingRows';
import { NoHoldings } from '@/components/domain/ShowMax';
import { Button } from '@/components/ui/Button';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { ListSkeleton, QueryError } from '@/components/ui/QueryState';
import { pastPeriodEnd, usePortfolio } from '@/hooks/usePortfolioContext';
import { useHoldingsQuery } from '@/hooks/useQueries';

/** Card content: the largest positions; a row opens the security. */
export function TopHoldings() {
  const { t } = useTranslation();
  const { currency, dateRange } = usePortfolio();
  // Valued at a past period's end, like the KPIs.
  const holdingsQuery = useHoldingsQuery({ to: pastPeriodEnd(dateRange) });

  const holdingsInitialLoading = !holdingsQuery.data && holdingsQuery.isPending;
  const activeCurrency = holdingsQuery.data?.currency ?? currency;
  const topHoldings = (holdingsQuery.data?.holdings ?? []).slice(0, 6);

  return (
    <>
      <CardHeader>
        <CardTitle>{t('overview.topHoldings')}</CardTitle>
        <Button variant="ghost" size="sm" asChild>
          <Link to="/holdings">
            {t('overview.viewAllHoldings')}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent className="px-0 pb-1 md:px-5 md:pb-5">
        {holdingsInitialLoading ? (
          <ListSkeleton className="px-3.5 md:px-0" />
        ) : !holdingsQuery.data && holdingsQuery.isError ? (
          <QueryError query={holdingsQuery} />
        ) : topHoldings.length === 0 ? (
          <NoHoldings />
        ) : (
          <HoldingRows holdings={topHoldings} currency={activeCurrency} />
        )}
      </CardContent>
    </>
  );
}
