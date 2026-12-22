import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '@/components/ui/Badge';
import { useSecurityLinkProps } from '@/hooks/useAppNavigation';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatPercent } from '@/lib/format';
import type { SecurityTab } from '@/lib/routes';

export interface SecurityRow {
  uuid: string;
  /** Where a security can have several rows. */
  key?: string;
  name: string;
  /** Second line under the name. */
  detail: string;
  value: string;
  /** Badge under the value, as a ratio; null for none. */
  change: number | null;
}

/** Securities as compact rows for cards and tiles (name, value, change); a row opens the security, on `tab`. */
export function SecurityRows({ rows, tab }: { rows: readonly SecurityRow[]; tab?: SecurityTab }) {
  const securityLink = useSecurityLinkProps();
  return (
    <div className="divide-y divide-border">
      {rows.map(({ uuid, key, name, detail, value, change }) => {
        const link = securityLink(uuid, tab);
        return (
          <CompactRow key={key ?? uuid} to={link.to} state={link.state} onClick={link.onNavigate} name={name} detail={detail} value={value}>
            <ChangeBadge change={change} />
          </CompactRow>
        );
      })}
    </div>
  );
}

/** A return as a coloured badge; nothing for null. */
export function ChangeBadge({ change }: { change: number | null }) {
  const { locale } = usePortfolio();
  if (change === null) return null;
  return (
    <Badge variant={change > 0 ? 'positive' : change < 0 ? 'negative' : 'default'} className="tabular-nums">
      {formatPercent(change, locale, { signed: true, isRatio: true })}
    </Badge>
  );
}

/** One linked row of a card or tile: name and detail on the left, value and `children` under it on the right. Without `to` it is not a link. */
export function CompactRow({
  to,
  state,
  onClick,
  color,
  name,
  detail,
  value,
  children,
}: {
  to?: string;
  state?: unknown;
  onClick?: () => void;
  /** Dot before the name (a category). */
  color?: string;
  name: string;
  detail: string;
  value?: string;
  children?: ReactNode;
}) {
  const content = (
    <>
      {color && <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} aria-hidden="true" />}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-fg truncate">{name}</div>
        <div className="text-xs text-fg-muted truncate">{detail}</div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <div className="text-right">
          {value && <div className="text-sm font-semibold tabular-nums text-fg">{value}</div>}
          {children && <div className="mt-0.5">{children}</div>}
        </div>
        {to && <ChevronRight className="h-4 w-4 text-fg-subtle shrink-0" aria-hidden="true" />}
      </div>
    </>
  );
  const className = 'flex items-center justify-between gap-2.5 min-h-[52px] py-2.5 px-3.5 md:px-2 md:-mx-2';
  if (!to) return <div className={className}>{content}</div>;
  return (
    <Link
      to={to}
      state={state}
      onClick={onClick}
      className={cn(className, 'md:rounded-lg hover:bg-surface-hover active:bg-surface-hover transition-colors')}
    >
      {content}
    </Link>
  );
}
