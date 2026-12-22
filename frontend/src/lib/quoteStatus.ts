import type { TFunction } from 'i18next';
import type { SecurityQuoteStatus } from '@/api/types';
import { feedName } from '@/lib/feedName';
import { formatDate, type DisplayLocale } from '@/lib/format';

/** Session key of the filter "needs attention" in the securities list; Settings turns it on for its link. */
export const ATTENTION_FILTER_KEY = 'folio.data.securities.attention';

/** One line: where the closing prices come from and the last one, or what keeps them from coming. */
export function quoteStatusText(t: TFunction, status: SecurityQuoteStatus, locale: DisplayLocale): string {
  const source = feedName(t, status.feed ?? 'MANUAL', status.feedName);
  const date = status.lastDate ? formatDate(status.lastDate, locale) : null;
  if (status.state === 'current' || status.state === 'manual') return [source, date].filter(Boolean).join(' · ');
  // A security nobody needs prices for states its last one and no problem.
  if (status.state === 'stale' || !status.needsAttention) return date ? t('quoteStatus.stale', { source, date }) : t('quoteStatus.never', { source });
  return t(`quoteStatus.${status.state}`, { source, date });
}
