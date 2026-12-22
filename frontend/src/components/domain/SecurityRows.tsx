import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { useSecurityLinkProps } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { formatPercent } from '@/lib/format';

export interface SecurityRow {
  uuid: string;
  name: string;
  /** Second line under the name. */
  detail: string;
  value: string;
  /** Badge under the value, as a ratio; null for none. */
  change: number | null;
}

/** Securities as compact rows for cards and tiles (name, value, change); a row opens the security. */
export function SecurityRows({ rows }: { rows: readonly SecurityRow[] }) {
  const { locale } = usePortfolio();
  const securityLink = useSecurityLinkProps();
  return (
    <div className="divide-y divide-border">
      {rows.map(({ uuid, name, detail, value, change }) => {
        const link = securityLink(uuid);
        return (
          <Link
            key={uuid}
            to={link.to}
            state={link.state}
            onClick={link.onNavigate}
            className="flex items-center justify-between gap-2.5 min-h-[52px] py-2.5 px-3.5 md:px-2 md:-mx-2 md:rounded-lg hover:bg-surface-hover active:bg-surface-hover transition-colors"
          >
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-fg truncate">{name}</div>
              <div className="text-xs text-fg-muted truncate">{detail}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div className="text-right">
                <div className="text-sm font-semibold tabular-nums text-fg">{value}</div>
                {change !== null && (
                  <div className="mt-0.5">
                    <Badge variant={change > 0 ? 'positive' : change < 0 ? 'negative' : 'default'} className="tabular-nums">
                      {formatPercent(change, locale, { signed: true, isRatio: true })}
                    </Badge>
                  </div>
                )}
              </div>
              <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />
            </div>
          </Link>
        );
      })}
    </div>
  );
}
