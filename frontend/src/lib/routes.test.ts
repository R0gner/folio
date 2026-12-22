import { describe, expect, test } from 'vitest';
import {
  NAV_ROUTES,
  dataAccountPath,
  dataTaxonomyPath,
  dataTransactionPath,
  isAppPath,
  newSecurityPath,
  readNewSecurityParams,
  resolveRoute,
  securityPath,
  settingsPath,
} from '@/lib/routes';

describe('resolveRoute', () => {
  test('every nav entry resolves to itself', () => {
    for (const r of NAV_ROUTES) {
      expect(resolveRoute(r.to)).toEqual({ isDetail: false, navRoot: r.to, titleKey: r.labelKey, sharedEntity: false });
    }
  });
  test('sub-paths of a nav entry keep it active, "/" matches only itself', () => {
    expect(resolveRoute('/transactions/abc').navRoot).toBe('/transactions');
    expect(resolveRoute('/unknown').navRoot).toBe('/');
    expect(resolveRoute('/unknown').titleKey).toBe('app.name');
    expect(resolveRoute('/holdingsx').navRoot).toBe('/');
  });
  test('detail views name their parent', () => {
    expect(resolveRoute('/accounts/u1')).toEqual({ isDetail: true, navRoot: '/accounts', titleKey: 'nav.accounts', sharedEntity: false });
    expect(resolveRoute('/securities/u1')).toMatchObject({ isDetail: true, navRoot: '/holdings', sharedEntity: true });
    expect(resolveRoute('/holdings/u1').isDetail).toBe(true);
    expect(resolveRoute('/securities/').isDetail).toBe(false);
    expect(resolveRoute('/data/accounts/u1')).toMatchObject({ isDetail: true, navRoot: '/accounts' });
    expect(resolveRoute('/data/accounts/account/u1')).toMatchObject({ isDetail: true, navRoot: '/accounts' });
    expect(resolveRoute('/data/accounts/depot/u2')).toMatchObject({ isDetail: true, navRoot: '/accounts' });
    expect(resolveRoute('/data/accounts')).toMatchObject({ isDetail: true, navRoot: '/accounts' });
    expect(resolveRoute('/data/transactions/new')).toMatchObject({ isDetail: true, navRoot: '/transactions' });
    expect(resolveRoute('/data/taxonomies')).toEqual({ isDetail: false, navRoot: '/data/taxonomies', titleKey: 'nav.dataTaxonomies', sharedEntity: false });
    expect(resolveRoute('/data/taxonomies/t1')).toEqual({ isDetail: true, navRoot: '/data/taxonomies', titleKey: 'nav.dataTaxonomies', sharedEntity: false });
    expect(resolveRoute('/data/taxonomies/new')).toEqual({ isDetail: true, navRoot: '/data/taxonomies', titleKey: 'nav.dataTaxonomies', sharedEntity: false });
  });
  test('a shared entity follows the list it was opened from', () => {
    expect(resolveRoute('/securities/u1', { fromTab: '/watchlists' }).navRoot).toBe('/watchlists');
    expect(resolveRoute('/securities/u1', { fromTab: '/nope' }).navRoot).toBe('/holdings');
    expect(resolveRoute('/securities/u1', null).navRoot).toBe('/holdings');
    // Only shared entities follow fromTab.
    expect(resolveRoute('/accounts/u1', { fromTab: '/watchlists' }).navRoot).toBe('/accounts');
  });
});

test('path builders', () => {
  expect(settingsPath()).toBe('/settings');
  expect(settingsPath('general')).toBe('/settings');
  expect(settingsPath('rules')).toBe('/settings?tab=rules');
  expect(securityPath('u1')).toBe('/securities/u1');
  expect(securityPath('u1', 'dividends')).toBe('/securities/u1?tab=dividends');
  expect(dataAccountPath()).toBe('/data/accounts');
  expect(dataAccountPath('u1')).toBe('/data/accounts/u1');
  expect(dataTaxonomyPath()).toBe('/data/taxonomies');
  expect(dataTaxonomyPath('t1')).toBe('/data/taxonomies/t1');
  expect(dataTaxonomyPath('t1', 'c1')).toBe('/data/taxonomies/t1?category=c1');
  expect(dataTransactionPath('new', { security: 's1' })).toBe('/data/transactions/new?security=s1');
  expect(dataTransactionPath('t1')).toBe('/data/transactions/t1');
});

describe('new security', () => {
  test('every step carries the parameters, and a key survives the URL', () => {
    const params = { q: 'A&B', watchlist: 'Ideas', returnTo: '/data/transactions/new?type=BUY' };
    const url = new URL(newSecurityPath({ key: 'a/b:c' }, params), 'http://folio.test');
    expect(url.pathname).toBe('/data/securities/new/a%2Fb%3Ac');
    expect(readNewSecurityParams(url.searchParams)).toEqual(params);
    expect(newSecurityPath('search')).toBe('/data/securities/new');
    expect(newSecurityPath('manual', { q: 'x' })).toBe('/data/securities/manual?q=x');
    const known = { q: 'Bayer AG', isin: 'DE000BAY0017', wkn: 'BAY001', ticker: 'BAYN.DE' };
    expect(readNewSecurityParams(new URL(newSecurityPath('manual', known), 'http://folio.test').searchParams)).toEqual(known);
  });
  test('only pages of the app are a return target', () => {
    for (const p of ['/', '/watchlists', '/data/transactions/new?type=BUY', '/securities/u1']) expect(isAppPath(p)).toBe(true);
    for (const p of ['', 'watchlists', '//evil.test/watchlists', '/\\evil.test', '/\t/evil.test', 'https://evil.test/', 'javascript:alert(1)', '/nope']) {
      expect(isAppPath(p)).toBe(false);
    }
    expect(readNewSecurityParams(new URLSearchParams({ return: '//evil.test/watchlists' })).returnTo).toBeUndefined();
  });
});
