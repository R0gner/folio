import { describe, expect, it } from 'vitest';
import type { QuoteFeedInfo } from '@/api/types';
import { changedProperties, missingSetting, settingsFor, withProperty } from './feedSettings';

const setting = (name: string, use: 'HISTORICAL' | 'LATEST' | 'BOTH', required = false) => ({ name, use, required, options: [] });
const feed = {
  settings: [setting('DATE', 'HISTORICAL', true), setting('FACTOR', 'HISTORICAL'), setting('DATE-LATEST', 'LATEST', true), setting('ID', 'BOTH')],
} as unknown as QuoteFeedInfo;

describe('feed settings', () => {
  it('lists what each use of the feed reads', () => {
    expect(settingsFor(feed, 'HISTORICAL').map((s) => s.name)).toEqual(['DATE', 'FACTOR', 'ID']);
    expect(settingsFor(feed, 'LATEST').map((s) => s.name)).toEqual(['DATE-LATEST', 'ID']);
    expect(settingsFor(undefined, 'LATEST')).toEqual([]);
  });

  it('puts a value back without leaving a change', () => {
    const stored = { DATE: '$.d', FACTOR: '0.01' };
    const edited = withProperty(withProperty(stored, 'DATE', ''), 'DATE', '$.d');
    expect(JSON.stringify(edited)).toBe(JSON.stringify(stored));
  });

  it('sends only what changed, and an empty text for what is gone', () => {
    expect(changedProperties({ DATE: '$.d', FACTOR: '0.01' }, { DATE: ' $.d ', ID: 'btc ' })).toEqual({ FACTOR: '', ID: 'btc' });
  });

  it('names the missing setting', () => {
    expect(missingSetting(feed.settings, { DATE: ' ' })?.name).toBe('DATE');
    expect(missingSetting(settingsFor(feed, 'HISTORICAL'), { DATE: '$.d' })).toBeUndefined();
  });
});
