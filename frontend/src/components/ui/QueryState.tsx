import type { ReactNode } from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Skeleton } from '@/components/ui/Skeleton';
import { cn } from '@/lib/cn';
import { errorMessage, isPermanentError, isVersionConflict } from '@/lib/errors';

export function ErrorBanner({
  title,
  message,
  onRetry,
  retryLabel,
}: {
  /** Names the case; without it the banner says that something went wrong. */
  title?: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  const { t } = useTranslation();
  return (
    <Card
      role="alert"
      className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-negative/40 bg-negative-bg p-4"
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <AlertCircle className="h-4 w-4 text-negative shrink-0 mt-0.5" />
        {/* Long unbroken words (file names, class names) wrap inside the card instead of overflowing it. */}
        <div className="text-sm min-w-0 break-words">
          <p className="font-medium text-fg">{title ?? t('common.error')}</p>
          {message && <p className="text-xs text-fg-muted mt-0.5">{message}</p>}
        </div>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          {retryLabel ?? t('common.retry')}
        </Button>
      )}
    </Card>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  /** The way on from here (a button). */
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-4 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-surface-hover text-fg-subtle mb-3">
        <Inbox className="h-5 w-5" />
      </div>
      {/* The title may repeat what was searched for, of any length and without a space. */}
      <p className="max-w-full text-sm font-medium text-fg wrap-anywhere">{title}</p>
      {description && <p className="text-xs text-fg-muted mt-1 max-w-sm wrap-anywhere">{description}</p>}
      {action && <div className="mt-4 empty:hidden">{action}</div>}
    </div>
  );
}

/** Loading placeholder for lists: a stack of row-shaped skeletons. */
export function ListSkeleton({
  rows = 3,
  rowClassName = 'h-12',
  className,
}: {
  rows?: number;
  rowClassName?: string;
  className?: string;
}) {
  return (
    <div className={cn('space-y-2', className)}>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={cn('w-full', rowClassName)} />
      ))}
    </div>
  );
}

/** The slice of a TanStack query result `QueryState` needs (works for infinite queries too). */
export interface QueryLike<T> {
  data: T | undefined;
  error: unknown;
  isError: boolean;
  /** Infinite queries: only a later page failed; the loaded pages stay and the list end shows the error. */
  isFetchNextPageError?: boolean;
  refetch: () => unknown;
}

/**
 * Error banner for a failed query, with retry unless the server rejected the request itself (e.g. 404).
 * Prefer `QueryState`; use this for pages that render progressively.
 */
export function QueryError({
  query,
  className = 'p-3.5 md:p-0',
}: {
  query: Pick<QueryLike<unknown>, 'error' | 'refetch'>;
  className?: string;
}) {
  return (
    <div className={className}>
      <ErrorBanner
        message={errorMessage(query.error)}
        onRetry={isPermanentError(query.error) ? undefined : () => void query.refetch()}
      />
    </div>
  );
}

/**
 * Inline error of a failed mutation (save, restore, …); renders nothing otherwise. With `onReload`, a version
 * conflict (e.g. `rules-changed`: changed elsewhere since the form loaded) offers a reload of the current data.
 */
export function MutationError({
  mutation,
  title,
  onReload,
}: {
  mutation: { isError: boolean; error: unknown };
  title?: string;
  onReload?: () => void;
}) {
  const { t } = useTranslation();
  if (!mutation.isError) return null;
  const reload = onReload && isVersionConflict(mutation.error) ? onReload : undefined;
  return <ErrorBanner title={title} message={errorMessage(mutation.error)} onRetry={reload} retryLabel={reload && t('common.reload')} />;
}

export interface QueryStateProps<T> {
  query: QueryLike<T>;
  /** Shown until the first data arrives; shape it like the final layout. */
  loading?: ReactNode;
  /** Decides when `emptyTitle` replaces the content. */
  isEmpty?: (data: T) => boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  /** The way on from the empty state (a button). */
  emptyAction?: ReactNode;
  errorClassName?: string;
  children: (data: T) => ReactNode;
}

/**
 * The one loading / error / empty switch for query-backed content. Never hand-roll
 * `isPending ? <Skeleton/> : isError ? <ErrorBanner/> : …` in a page.
 */
export function QueryState<T>({
  query,
  loading = <ListSkeleton className="p-3.5 md:p-0" />,
  isEmpty,
  emptyTitle,
  emptyDescription,
  emptyAction,
  errorClassName,
  children,
}: QueryStateProps<T>) {
  if (query.isError && !(query.isFetchNextPageError && query.data !== undefined)) {
    return <QueryError query={query} className={errorClassName} />;
  }
  if (query.data === undefined) return <div aria-busy="true">{loading}</div>;
  if (emptyTitle && isEmpty?.(query.data)) {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />;
  }
  return <>{children(query.data)}</>;
}
