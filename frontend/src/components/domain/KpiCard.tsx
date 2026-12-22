import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';

export interface KpiCardProps {
  label: string;
  value: string;
  subValue?: string;
  trend?: 'positive' | 'negative' | 'neutral';
  icon?: ReactNode;
  /** Right of the label instead of the icon, on phones too (e.g. a badge). */
  aside?: ReactNode;
  loading?: boolean;
  className?: string;
  /** Route that explains the figure; the whole card becomes the link. */
  to?: string;
}

export function KpiCard({
  label,
  value,
  subValue,
  trend = 'neutral',
  icon,
  aside,
  loading = false,
  className,
  to,
}: KpiCardProps) {
  const card = (
    <div
      className={cn(
        'bg-surface text-fg px-3.5 py-3 md:p-4 md:rounded-xl md:border md:border-border transition-colors min-w-0',
        to && 'h-full group-hover:bg-surface-hover group-active:bg-surface-hover',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] md:text-xs font-medium text-fg-muted truncate">{label}</span>
        {aside}
        {to ? (
          <ChevronRight className="h-3.5 w-3.5 text-fg-subtle shrink-0" aria-hidden="true" />
        ) : (
          icon && !aside && <span className="text-fg-subtle shrink-0 hidden sm:inline-flex">{icon}</span>
        )}
      </div>
      {loading ? (
        <div className="mt-2 space-y-1.5">
          <Skeleton className="h-6 w-24" />
          <Skeleton className="h-3.5 w-16" />
        </div>
      ) : (
        <div className="mt-1.5">
          {/* A figure that does not fit wraps rather than hiding digits behind an ellipsis. */}
          <div
            className={cn(
              'text-lg sm:text-xl md:text-2xl font-semibold tracking-tight tabular-nums leading-tight wrap-anywhere',
              trend === 'positive' && 'text-positive',
              trend === 'negative' && 'text-negative',
              trend === 'neutral' && 'text-fg',
            )}
          >
            {value}
          </div>
          {subValue && (
            <div className="mt-1 text-[11px] md:text-xs text-fg-muted tabular-nums leading-snug break-words">
              {subValue}
            </div>
          )}
        </div>
      )}
    </div>
  );
  if (!to) return card;
  return (
    <Link
      to={to}
      className="group block min-w-0 focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      {card}
    </Link>
  );
}
