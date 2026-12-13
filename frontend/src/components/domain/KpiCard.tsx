import type { ReactNode } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';

export interface KpiCardProps {
  label: string;
  value: string;
  subValue?: string;
  trend?: 'positive' | 'negative' | 'neutral';
  icon?: ReactNode;
  loading?: boolean;
  className?: string;
}

export function KpiCard({
  label,
  value,
  subValue,
  trend = 'neutral',
  icon,
  loading = false,
  className,
}: KpiCardProps) {
  return (
    <div
      className={cn(
        'bg-surface text-fg px-3.5 py-3 md:p-4 md:rounded-xl md:border md:border-border transition-colors min-w-0',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="text-[11px] md:text-xs font-medium text-fg-muted truncate">{label}</span>
        {icon && <span className="text-fg-subtle shrink-0 hidden sm:inline-flex">{icon}</span>}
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
}
