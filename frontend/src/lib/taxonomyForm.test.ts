import { describe, expect, it } from 'vitest';
import type { StructureCategory } from '@/api/types';
import { flattenCategories, freeWeight, fromPercent, toPercent, TOP_LEVEL, weightOnParentChange } from './taxonomyForm';

const cat = (id: string, children: StructureCategory[] = [], weight = 0): StructureCategory => ({
  id,
  name: id.toUpperCase(),
  color: '#000000',
  note: null,
  weight,
  children,
  assignments: [],
});

describe('flattenCategories', () => {
  it('walks depth-first with depth, parent and path', () => {
    const flat = flattenCategories([cat('a', [cat('b', [cat('c')])]), cat('d')]);
    expect(flat.map((c) => [c.node.id, c.depth, c.parentId, c.path])).toEqual([
      ['a', 0, TOP_LEVEL, 'A'],
      ['b', 1, 'a', 'A › B'],
      ['c', 2, 'b', 'A › B › C'],
      ['d', 0, TOP_LEVEL, 'D'],
    ]);
  });
});

describe('new category weight', () => {
  const tree = [cat('risk-free', [], 4000), cat('equity', [cat('a', [], 2500), cat('b', [], 500)], 3000)];
  const flat = flattenCategories(tree);

  it('finds the free share of the siblings under a parent', () => {
    expect(freeWeight(flat, tree, TOP_LEVEL)).toBe(3000);
    expect(freeWeight(flat, tree, 'equity')).toBe(7000);
    expect(freeWeight(flat, tree, 'risk-free')).toBe(10000);
  });

  it('recomputes the default when the parent changes, but keeps a typed weight', () => {
    expect(weightOnParentChange(flat, tree, 'risk-free', TOP_LEVEL, '100', 'en-US')).toBe('30');
    expect(weightOnParentChange(flat, tree, 'risk-free', 'equity', '100', 'de-DE')).toBe('70');
    expect(weightOnParentChange(flat, tree, 'equity', TOP_LEVEL, '12.5', 'en-US')).toBe('12.5');
  });
});

describe('percent conversion', () => {
  it('formats PP weights as percent', () => {
    expect(toPercent(10000, 'de-DE')).toBe('100');
    expect(toPercent(3333, 'de-DE')).toBe('33,33');
    expect(toPercent(2550, 'en-US')).toBe('25.5');
  });
  it('parses percent back to weights and rejects bad input', () => {
    expect(fromPercent('33,33', 'de-DE')).toBe(3333);
    expect(fromPercent('25.5', 'en-US')).toBe(2550);
    expect(fromPercent('', 'de-DE')).toBeNull();
    expect(fromPercent('101', 'de-DE')).toBeNull();
    expect(fromPercent('-1', 'de-DE')).toBeNull();
    expect(fromPercent('abc', 'de-DE')).toBeNull();
  });
});
