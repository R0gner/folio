import { beforeEach, describe, expect, test, vi } from 'vitest';
import { rememberImportTarget, resolveImportTarget, targetGroups, targetOf, toRequestTargets, withAccount } from '@/lib/importTarget';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
});
beforeEach(() => store.clear());

const depots = [
  { uuid: 'p1', name: 'Scalable Depot' },
  { uuid: 'p2', name: 'Trade Republic' },
  { uuid: 'p3', name: 'Comdirect Bank' },
];
const accounts = [{ uuid: 'a1', name: 'Cash' }];

describe('resolveImportTarget', () => {
  test('matches exactly one depot by a distinctive word', () => {
    expect(resolveImportTarget('f', 'Scalable Capital Bank GmbH', depots, accounts)).toEqual({ portfolioUuid: 'p1', accountUuids: [] });
    expect(resolveImportTarget('f', 'TRADE REPUBLIC BANK GMBH', depots, accounts)).toEqual({ portfolioUuid: 'p2', accountUuids: [] });
  });
  test('generic or short words never match', () => {
    expect(resolveImportTarget('f', 'Bank AG', depots, accounts)).toBeNull();
    expect(resolveImportTarget('f', 'DE', depots, accounts)).toBeNull();
    expect(resolveImportTarget('f', '', depots, accounts)).toBeNull();
  });
  test('ambiguous matches give no pre-selection', () => {
    const two = [...depots, { uuid: 'p4', name: 'Scalable Kids' }];
    expect(resolveImportTarget('f', 'Scalable Capital', two, accounts)).toBeNull();
  });
  test('the last committed target wins, per file and label', () => {
    rememberImportTarget('f', 'Scalable Capital', { portfolioUuid: 'p3', accountUuids: ['a1'] });
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p3', accountUuids: ['a1'] });
    expect(resolveImportTarget('other', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p1', accountUuids: [] });
  });
  test('a remembered depot that is gone falls back; a gone account is dropped', () => {
    rememberImportTarget('f', 'Scalable Capital', { portfolioUuid: 'deleted', accountUuids: [] });
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p1', accountUuids: [] });
    rememberImportTarget('f', 'Scalable Capital', { portfolioUuid: 'p2', accountUuids: ['gone'] });
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p2', accountUuids: [] });
  });
  test('a target stored with a single account still counts', () => {
    store.set('folio.importTarget.f.Scalable Capital', '{"portfolioUuid":"p2","accountUuid":"a1"}');
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p2', accountUuids: ['a1'] });
  });
  test('corrupt storage is ignored', () => {
    store.set('folio.importTarget.f.Scalable Capital', '{not json');
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p1', accountUuids: [] });
    store.set('folio.importTarget.f.Scalable Capital', '{"portfolioUuid":42}');
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p1', accountUuids: [] });
  });
  test('unicode words count', () => {
    expect(resolveImportTarget('f', 'Bürgerbank Süd', [{ uuid: 'u', name: 'Süd Depot' }], accounts)).toEqual({ portfolioUuid: 'u', accountUuids: [] });
  });
});

describe('target groups', () => {
  const file = (document: string, extractorLabel: string, currencies: string[], itemCount = 1) => ({
    document,
    filename: `${document}.pdf`,
    extractorLabel,
    itemCount,
    portfolioUuid: 'p1',
    accounts: currencies.map((currency) => ({ currency, accountUuid: currency === 'SEK' ? null : `${currency}-1` })),
  });
  const files = [file('d1', 'Bank A', ['EUR']), file('d2', 'Bank B', ['EUR']), file('d3', 'Bank A', ['EUR', 'USD', 'SEK']), file('d4', '', [], 0)];

  test('one per bank with every currency of its files, unread files in none', () => {
    const groups = targetGroups(files, {});
    expect(groups.map((g) => [g.key, g.files.length, g.accounts.map((a) => a.currency).join()])).toEqual([
      ['bank:Bank A', 2, 'EUR,USD,SEK'],
      ['bank:Bank B', 1, 'EUR'],
    ]);
    expect(targetOf(groups[0])).toEqual({ portfolioUuid: 'p1', accountUuids: ['EUR-1', 'USD-1'] });
    expect(withAccount(groups[0], 'USD', 'USD-2')).toEqual({ portfolioUuid: 'p1', accountUuids: ['EUR-1', 'USD-2'] });
  });
  test('a document with a target of its own leaves the group of its bank', () => {
    const targets = { 'document:d3': { portfolioUuid: 'p2', accountUuids: [] }, 'bank:Bank A': { portfolioUuid: 'p1', accountUuids: ['x'] } };
    expect(targetGroups(files, targets).map((g) => g.key)).toEqual(['bank:Bank A', 'bank:Bank B', 'document:d3']);
    expect(toRequestTargets(targets)).toEqual([
      { document: 'd3', bank: null, portfolioUuid: 'p2', accountUuids: [] },
      { document: null, bank: 'Bank A', portfolioUuid: 'p1', accountUuids: ['x'] },
    ]);
  });
});
