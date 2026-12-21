import { ArrowRight, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState, ListSkeleton } from '@/components/ui/QueryState';
import { useSecurityLinkProps } from '@/hooks/useAppNavigation';
import { pastPeriodEnd, usePortfolio } from '@/hooks/usePortfolioContext';
import { useHoldingsQuery } from '@/hooks/useQueries';
import { formatCurrency, formatPercent } from '@/lib/format';

/** Card content: the largest positions; a row opens the security. */
export function TopHoldings() {
  const { t } = useTranslation();
  const { currency, locale, filter, dateRange } = usePortfolio();
  const securityLink = useSecurityLinkProps();
  // Valued at a past period's end, like the KPIs.
  const holdingsQuery = useHoldingsQuery(false, pastPeriodEnd(dateRange));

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
        ) : topHoldings.length === 0 ? (
          <EmptyState title={t(filter !== 'all' ? 'holdings.empty' : 'holdings.none')} />
        ) : (
          <div className="divide-y divide-border">
            {topHoldings.map((h) => {
              const link = securityLink(h.securityUuid);
              return (
                <Link
                  key={h.securityUuid}
                  to={link.to}
                  state={link.state}
                  onClick={link.onNavigate}
                  className="flex items-center justify-between gap-2.5 min-h-[52px] py-2.5 px-3.5 md:px-2 md:-mx-2 md:rounded-lg hover:bg-surface-hover active:bg-surface-hover transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-fg truncate">{h.name}</div>
                    <div className="text-xs text-fg-muted truncate">
                      {h.ticker || h.isin || h.securityCurrency} ·{' '}
                      {formatPercent(h.weight, locale, { isRatio: true, fractionDigits: 1 })}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <div className="text-sm font-semibold tabular-nums text-fg">
                        {formatCurrency(h.marketValue, activeCurrency, locale)}
                      </div>
                      <div className="mt-0.5">
                        <Badge
                          variant={
                            h.unrealizedGain > 0
                              ? 'positive'
                              : h.unrealizedGain < 0
                                ? 'negative'
                                : 'default'
                          }
                          className="tabular-nums"
                        >
                          {formatPercent(h.unrealizedGainPct, locale, {
                            signed: true,
                            isRatio: true,
                          })}
                        </Badge>
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </CardContent>
    </>
  );
}
