import { describe, expect, it } from 'vitest';
import type { StructureAssignment, StructureCategory } from '@/api/types';
import {
  buildBulkAssignChange,
  buildSetCategoryAssignmentChange,
  buildVehicleAssignmentsMap,
  canDropCategory,
  computeCategoryMove,
  defaultCollapsedIds,
  fillRemainingWeight,
  filterCategories,
  flattenCategories,
  freeWeight,
  fromPercent,
  hasSortableBelow,
  isUnconfiguredWeights,
  parsePercentInput,
  siblingWeightSummary,
  toPercent,
  TOP_LEVEL,
  unassignedVehicles,
  vehicleOtherAssignedWeight,
  weightOnParentChange,
} from './taxonomyForm';

const cat = (
  id: string,
  children: StructureCategory[] = [],
  weight = 0,
  assignments: StructureAssignment[] = [],
  note: string | null = null,
): StructureCategory => ({
  id,
  name: id.toUpperCase(),
  color: '#000000',
  note,
  weight,
  children,
  assignments,
});

const assign = (uuid: string, weight = 10000, kind = 'SECURITY'): StructureAssignment => ({
  uuid,
  name: uuid.toUpperCase(),
  kind,
  weight,
  usedForRebalancing: true,
});

describe('flattenCategories', () => {
  it('walks depth-first with depth, parent, sibling index, path and subtree counts', () => {
    const tree = [
      cat('a', [cat('b', [cat('c', [], 10000, [assign('s1')])], 5000, [assign('s2')])], 6000),
      cat('d', [], 4000, [assign('s3')]),
    ];
    const flat = flattenCategories(tree);
    expect(flat.map((c) => [c.node.id, c.depth, c.parentId, c.index, c.path, c.hasChildren, c.descendantCount, c.subtreeAssignments])).toEqual([
      ['a', 0, TOP_LEVEL, 0, 'A', true, 2, 2],
      ['b', 1, 'a', 0, 'A › B', true, 1, 2],
      ['c', 2, 'b', 0, 'A › B › C', false, 0, 1],
      ['d', 0, TOP_LEVEL, 1, 'D', false, 0, 1],
    ]);
  });
});

describe('filterCategories and defaultCollapsedIds', () => {
  const tree = [
    cat('tech', [cat('software', [cat('cloud', [], 10000, [], 'SaaS focus')]), cat('hardware')]),
    cat('energy', [cat('oil')]),
  ];
  const flat = flattenCategories(tree);

  it('hides descendants of collapsed nodes when not searching', () => {
    const visible = filterCategories(flat, '', new Set(['tech']));
    expect(visible.map((c) => c.node.id)).toEqual(['tech', 'energy', 'oil']);
  });

  it('reveals matching deep nodes and their ancestors even when collapsed', () => {
    const visible = filterCategories(flat, 'saas', new Set(['tech', 'software', 'energy']));
    expect(visible.map((c) => c.node.id)).toEqual(['tech', 'software', 'cloud']);
  });

  it('keeps small trees expanded and collapses depth >= 1 for large deep trees', () => {
    expect(defaultCollapsedIds(flat).size).toBe(0);
    const bigTree = Array.from({ length: 8 }, (_, i) =>
      cat(`l0-${i}`, [
        cat(`l1-${i}a`, [cat(`l2-${i}a`)]),
        cat(`l1-${i}b`, [cat(`l2-${i}b`)]),
      ]),
    );
    const bigFlat = flattenCategories(bigTree);
    const collapsed = defaultCollapsedIds(bigFlat);
    expect(collapsed.has('l0-0')).toBe(false);
    expect(collapsed.has('l1-0a')).toBe(true);
    expect(collapsed.has('l2-0a')).toBe(false);
  });
});

describe('sibling weight calculations and remaining-weight fill', () => {
  const tree = [
    cat('risk-free', [], 4000),
    cat('equity', [cat('a', [], 2500), cat('b', [], 500)], 3000),
    cat('energy', [], 2500),
  ];
  const flat = flattenCategories(tree);

  it('finds the free share of the siblings under a parent', () => {
    expect(freeWeight(flat, tree, TOP_LEVEL)).toBe(500);
    expect(freeWeight(flat, tree, 'equity')).toBe(7000);
    expect(freeWeight(flat, tree, 'risk-free')).toBe(10000);
  });

  it('summarizes sibling totals (under, complete, over) with live overrides', () => {
    expect(siblingWeightSummary(flat, tree, TOP_LEVEL)).toEqual({
      total: 9500,
      remaining: 500,
      overBy: 0,
      status: 'under',
      unconfigured: false,
    });
    expect(siblingWeightSummary(flat, tree, TOP_LEVEL, { categoryId: 'energy', weight: 3000 })).toEqual({
      total: 10000,
      remaining: 0,
      overBy: 0,
      status: 'complete',
      unconfigured: false,
    });
    expect(siblingWeightSummary(flat, tree, TOP_LEVEL, { categoryId: 'energy', weight: 4000 })).toEqual({
      total: 11000,
      remaining: 0,
      overBy: 1000,
      status: 'over',
      unconfigured: false,
    });
    // New unsaved category adds to the existing siblings.
    expect(siblingWeightSummary(flat, tree, TOP_LEVEL, { weight: 500 })).toEqual({
      total: 10000,
      remaining: 0,
      overBy: 0,
      status: 'complete',
      unconfigured: false,
    });
  });

  it('detects PP unconfigured default weights (all 100% or all 0% for 2+ siblings)', () => {
    expect(isUnconfiguredWeights([])).toBe(false);
    expect(isUnconfiguredWeights([cat('only', [], 10000)])).toBe(false);
    expect(isUnconfiguredWeights([cat('only', [], 0)])).toBe(false);
    expect(isUnconfiguredWeights([cat('a', [], 10000), cat('b', [], 10000)])).toBe(true);
    expect(isUnconfiguredWeights([cat('a', [], 0), cat('b', [], 0)])).toBe(true);
    expect(isUnconfiguredWeights([cat('a', [], 10000), cat('b', [], 5000)])).toBe(false);
    expect(isUnconfiguredWeights([cat('a', [], 10000), cat('b', [], 0)])).toBe(false);

    const gicsTree = Array.from({ length: 16 }, (_, i) => cat(`s${i}`, [], 10000));
    const gicsFlat = flattenCategories(gicsTree);
    expect(siblingWeightSummary(gicsFlat, gicsTree, TOP_LEVEL)).toEqual({
      total: 160000,
      remaining: 0,
      overBy: 150000,
      status: 'over',
      unconfigured: true,
    });
    // Editing one sibling to a real partial weight immediately exits the unconfigured state.
    expect(siblingWeightSummary(gicsFlat, gicsTree, TOP_LEVEL, { categoryId: 's0', weight: 2000 }).unconfigured).toBe(false);
  });

  it('computes 1-click fill remaining weight cleanly', () => {
    expect(fillRemainingWeight(flat, tree, TOP_LEVEL, 'energy', 2500)).toEqual({
      addable: 500,
      nextWeight: 3000,
    });
    // Already at or over 100% -> 0 addable.
    expect(fillRemainingWeight(flat, tree, TOP_LEVEL, 'energy', 3500)).toEqual({
      addable: 0,
      nextWeight: 3500,
    });
    // New category under equity (existing 30%) with 10% typed -> can add 60% to reach 70%.
    expect(fillRemainingWeight(flat, tree, 'equity', undefined, 1000)).toEqual({
      addable: 6000,
      nextWeight: 7000,
    });
  });

  it('recomputes the default when the parent changes, but keeps a typed weight', () => {
    expect(weightOnParentChange(flat, tree, 'risk-free', TOP_LEVEL, '100', 'en-US')).toBe('5');
    expect(weightOnParentChange(flat, tree, 'risk-free', 'equity', '100', 'de-DE')).toBe('70');
    expect(weightOnParentChange(flat, tree, 'equity', TOP_LEVEL, '12.5', 'en-US')).toBe('12.5');
  });
});

describe('drag-and-drop validation and move computation', () => {
  const tree = [
    cat('a', [cat('a1', [cat('a1x')]), cat('a2')]),
    cat('b', [cat('b1')]),
    cat('c'),
  ];
  const flat = flattenCategories(tree);

  it('rejects dropping onto itself or any descendant', () => {
    expect(canDropCategory(flat, tree, 'a', 'a', 'before')).toBe(false);
    expect(canDropCategory(flat, tree, 'a', 'a', 'inside')).toBe(false);
    expect(canDropCategory(flat, tree, 'a', 'a1', 'inside')).toBe(false);
    expect(canDropCategory(flat, tree, 'a', 'a1x', 'before')).toBe(false);
    expect(canDropCategory(flat, tree, 'a', 'a1x', 'after')).toBe(false);
  });

  it('rejects no-op drops in the same position', () => {
    expect(computeCategoryMove(flat, tree, 'a', 'b', 'before')).toBeNull();
    expect(computeCategoryMove(flat, tree, 'b', 'a', 'after')).toBeNull();
    expect(computeCategoryMove(flat, tree, 'b1', 'b', 'inside')).toBeNull();
  });

  it('computes 0-based post-removal positions matching TaxonomyOps.place', () => {
    // [a, b, c] -> move a after b => remaining [b, c], insert at 1 -> [b, a, c]
    expect(computeCategoryMove(flat, tree, 'a', 'b', 'after')).toEqual({ parentId: TOP_LEVEL, position: 1 });
    // [a, b, c] -> move c before b => remaining [a, b], insert at 1 -> [a, c, b]
    expect(computeCategoryMove(flat, tree, 'c', 'b', 'before')).toEqual({ parentId: TOP_LEVEL, position: 1 });
    // Reparent c inside b (b has [b1]) -> appended at index 1
    expect(computeCategoryMove(flat, tree, 'c', 'b', 'inside')).toEqual({ parentId: 'b', position: 1 });
    // Reparent a1 to top-level after b -> remaining top-level [a, b, c], insert at 2
    expect(computeCategoryMove(flat, tree, 'a1', 'b', 'after')).toEqual({ parentId: TOP_LEVEL, position: 2 });
    // Move a1 inside a (already under a at index 0, siblings [a1, a2] -> moves to end index 1)
    expect(computeCategoryMove(flat, tree, 'a1', 'a', 'inside')).toEqual({ parentId: 'a', position: 1 });
  });
});

describe('vehicle assignment helpers', () => {
  const tree = [
    cat('tech', [], 5000, [assign('sec-1', 6000), assign('sec-2', 10000)]),
    cat('energy', [], 5000, [assign('sec-1', 4000)]),
  ];
  const flat = flattenCategories(tree);

  it('tracks split assignments and finds active unassigned vehicles', () => {
    const map = buildVehicleAssignmentsMap(flat);
    expect(vehicleOtherAssignedWeight(map, 'sec-1', 'tech')).toBe(4000);
    expect(vehicleOtherAssignedWeight(map, 'sec-2', 'energy')).toBe(10000);

    const missing = unassignedVehicles(
      [
        { uuid: 'sec-1', name: 'Apple', kind: 'SECURITY' },
        { uuid: 'sec-3', name: 'SAP', kind: 'SECURITY' },
        { uuid: 'sec-old', name: 'Old', kind: 'SECURITY', retired: true },
        { uuid: 'acc-1', name: 'Cash EUR', kind: 'ACCOUNT' },
      ],
      flat,
    );
    expect(missing.map((v) => v.uuid)).toEqual(['sec-3', 'acc-1']);
  });

  it('preserves other categories when updating or removing one category assignment', () => {
    const updated = buildSetCategoryAssignmentChange('tx-1', flat, 'tech', 'sec-1', 5000);
    expect(updated).toEqual({
      op: 'taxonomy.assign',
      input: {
        taxonomyId: 'tx-1',
        assignments: [
          {
            uuid: 'sec-1',
            categories: [
              { categoryId: 'energy', weight: 4000 },
              { categoryId: 'tech', weight: 5000 },
            ],
          },
        ],
      },
    });

    const removed = buildSetCategoryAssignmentChange('tx-1', flat, 'tech', 'sec-1', null);
    expect(removed).toEqual({
      op: 'taxonomy.assign',
      input: {
        taxonomyId: 'tx-1',
        assignments: [{ uuid: 'sec-1', categories: [{ categoryId: 'energy', weight: 4000 }] }],
      },
    });
  });

  it('builds bulk assign changes respecting free share and reassigning 100%-allocated vehicles', () => {
    const bulk = buildBulkAssignChange('tx-1', flat, [
      { uuid: 'sec-3', categoryId: 'energy' },
      { uuid: 'sec-2', categoryId: 'energy' },
    ]);
    expect(bulk).toEqual({
      op: 'taxonomy.assign',
      input: {
        taxonomyId: 'tx-1',
        assignments: [
          { uuid: 'sec-3', categories: [{ categoryId: 'energy', weight: 10000 }] },
          { uuid: 'sec-2', categories: [{ categoryId: 'energy', weight: 10000 }] },
        ],
      },
    });
  });
});

describe('percent conversion', () => {
  it('formats PP weights as percent', () => {
    expect(toPercent(10000, 'de-DE')).toBe('100');
    expect(toPercent(3333, 'de-DE')).toBe('33,33');
    expect(toPercent(2550, 'en-US')).toBe('25.5');
  });
  it('parses percent back to weights and distinguishes syntax vs range errors', () => {
    expect(fromPercent('33,33', 'de-DE')).toBe(3333);
    expect(fromPercent('25.5', 'en-US')).toBe(2550);
    expect(fromPercent('', 'de-DE')).toBeNull();
    expect(fromPercent('101', 'de-DE')).toBeNull();
    expect(fromPercent('-1', 'de-DE')).toBeNull();
    expect(fromPercent('abc', 'de-DE')).toBeNull();
    expect(parsePercentInput('120', 'de-DE')).toEqual({ kind: 'range' });
    expect(parsePercentInput('-1', 'en-US')).toEqual({ kind: 'range' });
    expect(parsePercentInput('abc', 'de-DE')).toEqual({ kind: 'nan' });
    expect(parsePercentInput('42,5', 'de-DE')).toEqual({ kind: 'ok', weight: 4250 });
  });
});

describe('hasSortableBelow', () => {
  it('looks past a level with a single category', () => {
    expect(hasSortableBelow([cat('a', [cat('b', [cat('z'), cat('y')])]), cat('c')])).toBe(true);
  });
  it('is false when no level below has two categories', () => {
    expect(hasSortableBelow([cat('a', [cat('b')]), cat('c')])).toBe(false);
  });
});
