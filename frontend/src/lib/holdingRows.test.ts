import { describe, expect, test } from 'vitest';
import type { CashHoldingItem, HoldingGroup, HoldingItem } from '@/api/types';
import { groupedRows, holdingRowKey, positionRows, type HoldingsRow } from './holdingRows';

const holding = (name: string, marketValue: number) => ({ securityUuid: `s-${name}`, name, marketValue, ticker: null, isin: null, wkn: null }) as HoldingItem;
const cash = (name: string) => ({ accountUuid: `a-${name}`, name }) as CashHoldingItem;
const group = (id: string, holdings: HoldingItem[], cashAccounts: CashHoldingItem[] = [], parts = {}) =>
  ({ id, name: id, holdings, cashAccounts, parts }) as unknown as HoldingGroup;

const sort = (items: readonly HoldingItem[]) => items.slice().sort((a, b) => b.marketValue - a.marketValue);
const GROUPS = [
  group('equity', [holding('Mixed', 60), holding('World', 100)], [], { 's-Mixed': 0.6 }),
  group('bonds', [holding('Mixed', 40)], [], { 's-Mixed': 0.4 }),
  group('cash', [], [cash('Checking')]),
];
const text = (rows: HoldingsRow[]) => rows.map((r) => (r.kind === 'group' ? `[${r.group.id} ${r.shown}/${r.total}]` : r.item.name + (r.part ? ` ${r.part}` : '')));

describe('groupedRows', () => {
  test('categories keep their order, positions are sorted inside them', () => {
    expect(text(groupedRows(GROUPS, [], { query: '', sort }))).toEqual(['[equity 2/2]', 'World', 'Mixed 0.6', '[bonds 1/1]', 'Mixed 0.4', '[cash 1/1]', 'Checking']);
  });

  test('a folded category shows only its own row', () => {
    expect(text(groupedRows(GROUPS, ['equity', 'gone'], { query: '', sort }))).toEqual(['[equity 2/2]', '[bonds 1/1]', 'Mixed 0.4', '[cash 1/1]', 'Checking']);
  });

  test('a search opens folded categories and drops those without a match', () => {
    expect(text(groupedRows(GROUPS, ['equity'], { query: 'mix', sort }))).toEqual(['[equity 1/2]', 'Mixed 0.6', '[bonds 1/1]', 'Mixed 0.4']);
    expect(groupedRows(GROUPS, [], { query: 'nothing', sort })).toEqual([]);
  });

  test('a position in two categories has two keys', () => {
    const keys = groupedRows(GROUPS, [], { query: '', sort }).map(holdingRowKey);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

test('positionRows lists cash after the securities', () => {
  expect(positionRows({ holdings: [holding('A', 1), holding('B', 2)], cashAccounts: [cash('C')] }, { query: '', sort }).map((r) => r.item.name)).toEqual(['B', 'A', 'C']);
});
