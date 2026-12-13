import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ErrorBanner } from '@/components/ui/QueryState';
import type { Pagination } from '@/hooks/usePagedRows';
import { errorMessage, isPermanentError } from '@/lib/errors';

export type InfiniteScrollSentinelProps = Pagination;

/**
 * Canonical auto-loading list footer: fetches the next page in the background once the user
 * scrolls within 600px of the end, so lists never need a paging button. A failed page shows its
 * error here with a retry; the rows above stay.
 */
export function InfiniteScrollSentinel({
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  isFetchNextPageError,
  error,
}: InfiniteScrollSentinelProps) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !hasNextPage || isFetchingNextPage || isFetchNextPageError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void fetchNextPage();
      },
      { rootMargin: '600px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  if (!hasNextPage) return null;

  if (isFetchNextPageError && !isFetchingNextPage) {
    return (
      <div className="p-3.5 md:p-4">
        <ErrorBanner
          message={errorMessage(error)}
          onRetry={isPermanentError(error) ? undefined : () => void fetchNextPage()}
        />
      </div>
    );
  }

  return (
    <div
      ref={ref}
      aria-live="polite"
      className="py-4 flex items-center justify-center gap-2 text-xs text-fg-muted"
    >
      {isFetchingNextPage && (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span>{t('common.loadingMore')}</span>
        </>
      )}
    </div>
  );
}
