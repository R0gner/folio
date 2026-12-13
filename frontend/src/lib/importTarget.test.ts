import { beforeEach, describe, expect, test, vi } from 'vitest';
import { rememberImportTarget, resolveImportTarget } from '@/lib/importTarget';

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
    expect(resolveImportTarget('f', 'Scalable Capital Bank GmbH', depots, accounts)).toEqual({ portfolioUuid: 'p1' });
    expect(resolveImportTarget('f', 'TRADE REPUBLIC BANK GMBH', depots, accounts)).toEqual({ portfolioUuid: 'p2' });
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
    rememberImportTarget('f', 'Scalable Capital', { portfolioUuid: 'p3', accountUuid: 'a1' });
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p3', accountUuid: 'a1' });
    expect(resolveImportTarget('other', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p1' });
  });
  test('a remembered depot that is gone falls back; a gone account is dropped', () => {
    rememberImportTarget('f', 'Scalable Capital', { portfolioUuid: 'deleted' });
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p1' });
    rememberImportTarget('f', 'Scalable Capital', { portfolioUuid: 'p2', accountUuid: 'gone' });
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p2', accountUuid: undefined });
  });
  test('corrupt storage is ignored', () => {
    store.set('folio.importTarget.f.Scalable Capital', '{not json');
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p1' });
    store.set('folio.importTarget.f.Scalable Capital', '{"portfolioUuid":42}');
    expect(resolveImportTarget('f', 'Scalable Capital', depots, accounts)).toEqual({ portfolioUuid: 'p1' });
  });
  test('unicode words count', () => {
    expect(resolveImportTarget('f', 'Bürgerbank Süd', [{ uuid: 'u', name: 'Süd Depot' }], accounts)).toEqual({ portfolioUuid: 'u' });
  });
});
