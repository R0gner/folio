import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { HoldingItem } from '@/api/types';
import { Badge } from '@/components/ui/Badge';
import { useSecurityLinkProps } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatCurrency, formatPercent } from '@/lib/format';

/** Positions as compact rows (name, weight, value, gain); a row opens the security. */
export function HoldingRows({ holdings, currency }: { holdings: readonly HoldingItem[]; currency: string }) {
  const { locale } = usePortfolio();
  const securityLink = useSecurityLinkProps();
  return (
    <div className="divide-y divide-border">
      {holdings.map((h) => {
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
                  {formatCurrency(h.marketValue, currency, locale)}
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
  );
}
