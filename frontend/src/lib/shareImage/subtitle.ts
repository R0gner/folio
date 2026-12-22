import type { TFunction } from 'i18next';
import type { IsoDate } from '@/api/types';
import { formatDate, type DisplayLocale } from '@/lib/format';

interface SubtitleInput {
  /** In front of the date, e.g. what the title is part of. */
  lead?: string | null;
  /** Start of a period; without it the image shows one day. */
  from?: IsoDate;
  to: IsoDate;
  /** The app's filter: an image of a part says so, but not of which one (an account name is private). */
  filter: string;
}

export function shareSubtitle({ lead, from, to, filter }: SubtitleInput, t: TFunction, locale: DisplayLocale): string {
  const until = formatDate(to, locale);
  return [lead, from ? `${formatDate(from, locale)} – ${until}` : t('overview.asOf', { date: until }), filter !== 'all' && t('share.partOfPortfolio')]
    .filter(Boolean)
    .join(' · ');
}
