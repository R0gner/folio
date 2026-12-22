import type { FeedSetting, QuoteFeedInfo } from '@/api/types';

/** What a feed needs besides ticker and URL, by PP's property name. */
export type FeedProperties = Record<string, string>;

type Use = 'HISTORICAL' | 'LATEST';

/** The settings `feed` reads for the closing prices, or for the latest quote when it is the source of that alone. */
export const settingsFor = (feed: QuoteFeedInfo | undefined, use: Use): FeedSetting[] =>
  feed?.settings.filter((s) => s.use === use || s.use === 'BOTH') ?? [];

/** Sorted and without empty values, as the API lists them: putting a value back leaves nothing to save. */
export function withProperty(values: FeedProperties, name: string, value: string): FeedProperties {
  const entries = Object.entries({ ...values, [name]: value }).filter(([, v]) => v !== '');
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** What a save sends to get from `stored` to `next`: an empty string removes a property. */
export function changedProperties(stored: FeedProperties, next: FeedProperties): FeedProperties {
  const names = new Set([...Object.keys(stored), ...Object.keys(next)]);
  return Object.fromEntries([...names].map((n) => [n, next[n]?.trim() ?? ''] as const).filter(([n, v]) => v !== (stored[n] ?? '')));
}

/** The first setting the feed cannot do without. */
export const missingSetting = (settings: readonly FeedSetting[], values: FeedProperties): FeedSetting | undefined =>
  settings.find((s) => s.required && !values[s.name]?.trim());

/** PP has a second set of names for the latest quote; both mean the same to a reader. */
export const settingLabel = (setting: FeedSetting): string => setting.name.replace(/-LATEST$/, '');
