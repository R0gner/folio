import { beforeEach, expect, test, vi } from 'vitest';
import { recallImportSecurities, rememberImportSecurities, toRequestSecurities } from '@/lib/importSecurity';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
});
beforeEach(() => store.clear());

const found = [
  { key: 'isin:A', securityUuid: null },
  { key: 'name:B|EUR', securityUuid: null },
];
const all = () => true;

test('a booked choice comes back, per file, until it is taken back', () => {
  rememberImportSecurities('f', [{ key: 'isin:A', securityUuid: 's1' }]);
  expect(recallImportSecurities('f', found, {}, all)).toEqual({ 'isin:A': 's1' });
  expect(recallImportSecurities('other', found, {}, all)).toEqual({});
  rememberImportSecurities('f', found);
  expect(recallImportSecurities('f', found, {}, all)).toEqual({});
});

test('what was chosen now wins, also a new security; a deleted one is not offered', () => {
  rememberImportSecurities('f', [{ key: 'isin:A', securityUuid: 's1' }]);
  expect(recallImportSecurities('f', found, { 'isin:A': null }, all)).toEqual({});
  expect(recallImportSecurities('f', found, { 'isin:A': 's2' }, all)).toEqual({});
  expect(recallImportSecurities('f', found, {}, (uuid) => uuid !== 's1')).toEqual({});
});

test('damaged storage counts as empty', () => {
  for (const raw of ['{', 'null', '[1]', '{"isin:A":3}']) {
    store.set('folio.importSecurities.f', raw);
    expect(recallImportSecurities('f', found, {}, all)).toEqual({});
  }
});

test('only assigned securities are sent', () => {
  expect(toRequestSecurities({ a: 's1', b: null })).toEqual([{ key: 'a', securityUuid: 's1' }]);
});
