import { Fragment, useId, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FigureInfo } from '@/components/domain/FigureInfo';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import type { FigureId } from '@/lib/figures';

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
  /** Route that explains the figure; a press anywhere on the card but the info button opens it. */
  to?: string;
  /** Figures of the card an info button beside the label explains. */
  explains?: readonly FigureId[];
  /** The figures belong to one security (`FigureInfo`). */
  ofSecurity?: boolean;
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
  explains,
  ofSecurity,
}: KpiCardProps) {
  const id = useId();
  return (
    <div
      className={cn(
        'bg-surface text-fg px-3.5 py-3 md:p-4 md:rounded-xl md:border md:border-border transition-colors min-w-0',
        to && 'relative has-[a:hover]:bg-surface-hover has-[a:active]:bg-surface-hover',
        className,
      )}
    >
      <div className="flex items-center justify-between gap-1.5">
        <span className="flex min-w-0 items-center gap-1">
          <span className="text-[11px] md:text-xs font-medium text-fg-muted truncate">
            {to ? (
              // Its area covers the card, so the info button can lie above it instead of inside a link.
              <Link
                to={to}
                id={`${id}label`}
                aria-labelledby={`${id}label ${id}value`}
                className="after:absolute after:inset-0 after:content-[''] focus:outline-none focus-visible:after:outline-solid focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
              >
                {label}
              </Link>
            ) : (
              label
            )}
          </span>
          {explains && <FigureInfo figures={explains} ofSecurity={ofSecurity} className="z-[1]" />}
        </span>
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
        <div id={`${id}value`} className="mt-1.5">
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
              {/* A line that does not fit breaks between its parts, not inside a date. */}
              {subValue.split(' · ').map((part, i) => (
                <Fragment key={i}>
                  {i > 0 && ' · '}
                  <span className="inline-block">{part}</span>
                </Fragment>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
