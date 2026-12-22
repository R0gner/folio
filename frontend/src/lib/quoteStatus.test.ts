import { describe, expect, it } from 'vitest';
import type { SecurityQuoteStatus } from '@/api/types';
import { asIsoDate } from './dates';
import { quoteStatusText } from './quoteStatus';
import { translator } from './testI18n';

const status = (over: Partial<SecurityQuoteStatus>): SecurityQuoteStatus => ({
  uuid: 'u',
  feed: 'YAHOO',
  feedName: 'Yahoo Finance',
  lastDate: asIsoDate('2026-12-18'),
  state: 'current',
  error: null,
  needsAttention: false,
  ...over,
});

describe('quoteStatusText', () => {
  it('names source and last close, or what is wrong', async () => {
    const t = await translator('en');
    const text = (over: Partial<SecurityQuoteStatus>) => quoteStatusText(t, status(over), 'en');
    expect(text({})).toMatch(/^Yahoo Finance · .*18/);
    expect(text({ state: 'manual', feed: 'MANUAL', feedName: 'No automatic quote download' })).toMatch(/^Manual · /);
    expect(text({ state: 'manual-old', feed: null, feedName: null, needsAttention: true })).toMatch(/^No price entered since .*18/);
    expect(text({ state: 'manual-old', feed: null, feedName: null })).toMatch(/^Manual · last price .*18/);
    expect(text({ state: 'stale' })).toMatch(/^Yahoo Finance · .*18/);
    expect(text({ state: 'stale', lastDate: null })).toBe('Yahoo Finance · no price yet');
    expect(text({ state: 'error', needsAttention: true })).toBe('Yahoo Finance · download failed');
    expect(text({ state: 'error' })).toMatch(/^Yahoo Finance · last price .*18/);
    expect(text({ state: 'no-source', feed: null, feedName: null, needsAttention: true })).toBe('No quote source');
  });
});
