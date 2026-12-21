import { expect, expectTypeOf, test } from 'vitest';
import type { OverviewResponse, TransactionItem } from '@/api/types';
import de from '@/i18n/de.json';
import en from '@/i18n/en.json';
import { readSharedStatus } from '@/lib/sharedFiles';
import { translator } from '@/lib/testI18n';
import { INBOUND_TYPES, OUTBOUND_TYPES, TRANSACTION_TYPE_FILTERS } from '@/lib/transactionTypes';
import { UNASSIGNED_ID, localizeOverview } from '@/lib/unassigned';

test('transaction types: chart markers are disjoint and filterable', () => {
  expect([...INBOUND_TYPES].filter((t) => OUTBOUND_TYPES.has(t))).toEqual([]);
  for (const t of [...INBOUND_TYPES, ...OUTBOUND_TYPES]) expect(TRANSACTION_TYPE_FILTERS).toContain(t);
  expect(new Set(TRANSACTION_TYPE_FILTERS).size).toBe(TRANSACTION_TYPE_FILTERS.length);
});

test('transaction types: every type the API can return is in the filter and has a label', () => {
  type Returned = TransactionItem['type'];
  // Compared by the type checker, so a new type in the API contract fails `npm run check`.
  // A transfer is listed once, as its outbound leg.
  expectTypeOf<(typeof TRANSACTION_TYPE_FILTERS)[number]>().toEqualTypeOf<Exclude<Returned, 'TRANSFER_IN'>>();
  expectTypeOf(en.transactions.types).toExtend<Record<Returned, string>>();
  expectTypeOf(de.transactions.types).toExtend<Record<Returned, string>>();
});

test('readSharedStatus', () => {
  expect(readSharedStatus('')).toBeNull();
  expect(readSharedStatus('?shared=empty')).toBe('empty');
  expect(readSharedStatus('?shared=error')).toBe('error');
  expect(readSharedStatus('?x=1&shared=')).toBe('ok');
});

test('localizeOverview renames only the unassigned slice', async () => {
  const t = await translator('de');
  const data = { allocation: { slices: [{ id: UNASSIGNED_ID, name: 'Without classification' }, { id: 'c', name: 'Stocks' }] } };
  const out = localizeOverview(data as unknown as OverviewResponse, t);
  expect(out.allocation.slices.map((s) => s.name)).toEqual([t('taxonomies.unassigned'), 'Stocks']);
});
