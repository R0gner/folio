import { describe, expect, it } from 'vitest';
import { topBarScope } from './routes';

describe('topBarScope', () => {
  it('gives analysis views the filters', () => {
    for (const p of ['/', '/holdings', '/transactions', '/accounts', '/performance', '/taxonomies', '/dividends', '/trades', '/plans', '/dashboards/abc']) {
      expect(topBarScope(p)).toBe('analysis');
    }
  });
  it('gives object pages and masks only the file switcher', () => {
    for (const p of ['/securities/abc', '/accounts/abc', '/plans/abc', '/watchlists', '/data/securities', '/data/dashboards/edit/abc', '/data/transactions/x']) {
      expect(topBarScope(p)).toBe('object');
    }
  });
  it('gives app pages no portfolio controls', () => {
    for (const p of ['/settings', '/activity', '/notices']) expect(topBarScope(p)).toBe('app');
  });
});
