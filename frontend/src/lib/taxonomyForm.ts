import type { Change, StructureCategory } from '@/api/types';
import { parseNumber } from '@/lib/bookingForm';
import { formatNumberInput } from '@/lib/numberInput';

/** Marks a top-level category (parent = the taxonomy's root) in the flat list and the parent picker. */
export const TOP_LEVEL = '__top';

export interface FlatCategory {
  node: StructureCategory;
  depth: number;
  parentId: string;
  /** 0-based sibling index under `parentId`. */
  index: number;
  /** Names from the top level down, joined with " › " (for the parent picker). */
  path: string;
  hasChildren: boolean;
  /** Total number of descendant categories (recursively). */
  descendantCount: number;
  /** Total assignments across this category and all of its descendants. */
  subtreeAssignments: number;
}

export type DropPosition = 'before' | 'inside' | 'after';

export interface SiblingWeightSummary {
  /** Sum of sibling target weights in PP units (0..10000 = 0..100%). */
  total: number;
  /** Remaining weight to reach 100% (0 when total >= 10000). */
  remaining: number;
  /** Weight above 100% (0 when total <= 10000). */
  overBy: number;
  status: 'complete' | 'under' | 'over';
  /** True when 2+ siblings all carry PP's unconfigured default (all 100% or all 0%). */
  unconfigured: boolean;
}

export interface VehicleRef {
  uuid: string;
  name: string;
  kind: 'SECURITY' | 'ACCOUNT';
  sublabel?: string;
  retired?: boolean;
}

export interface CategoryAssignmentRef {
  categoryId: string;
  weight: number;
}

function countSubtree(node: StructureCategory): { descendants: number; assignments: number } {
  let descendants = 0;
  let assignments = node.assignments.length;
  for (const child of node.children) {
    const sub = countSubtree(child);
    descendants += 1 + sub.descendants;
    assignments += sub.assignments;
  }
  return { descendants, assignments };
}

/** Depth-first flattening of a category tree in PP's order, with hierarchy metadata. */
export function flattenCategories(
  categories: readonly StructureCategory[],
  depth = 0,
  parentId: string = TOP_LEVEL,
  pathPrefix = '',
): FlatCategory[] {
  const out: FlatCategory[] = [];
  for (let index = 0; index < categories.length; index++) {
    const node = categories[index];
    const path = pathPrefix ? `${pathPrefix} › ${node.name}` : node.name;
    const counts = countSubtree(node);
    out.push({
      node,
      depth,
      parentId,
      index,
      path,
      hasChildren: node.children.length > 0,
      descendantCount: counts.descendants,
      subtreeAssignments: counts.assignments,
    });
    out.push(...flattenCategories(node.children, depth + 1, node.id, path));
  }
  return out;
}

/**
 * Default collapsed category IDs for initial tree load:
 * shallow or small trees open fully; deep multi-level trees (e.g. 4-level GICS with > 20 nodes)
 * collapse nodes from depth >= 1 so the top-level overview stays scannable.
 */
export function defaultCollapsedIds(flat: readonly FlatCategory[]): Set<string> {
  const maxDepth = flat.reduce((m, c) => Math.max(m, c.depth), 0);
  if (maxDepth < 2 || flat.length <= 20) return new Set();
  const collapsed = new Set<string>();
  for (const item of flat) {
    if (item.hasChildren && item.depth >= 1) collapsed.add(item.node.id);
  }
  return collapsed;
}

/**
 * Filters a flattened tree by search text and collapsed state:
 * - While searching, ignores `collapsedIds` and keeps every matching category plus all of its ancestors
 *   so hierarchy context stays intact.
 * - Without a search query, hides any node that has a collapsed ancestor.
 */
export function filterCategories(
  flat: readonly FlatCategory[],
  query: string,
  collapsedIds: ReadonlySet<string>,
): FlatCategory[] {
  const q = query.trim().toLowerCase();
  if (q) {
    const byId = new Map(flat.map((c) => [c.node.id, c]));
    const visible = new Set<string>();
    for (const item of flat) {
      const hit =
        item.node.name.toLowerCase().includes(q) ||
        item.path.toLowerCase().includes(q) ||
        (item.node.note?.toLowerCase().includes(q) ?? false);
      if (hit) {
        let cur: FlatCategory | undefined = item;
        while (cur) {
          visible.add(cur.node.id);
          cur = cur.parentId === TOP_LEVEL ? undefined : byId.get(cur.parentId);
        }
      }
    }
    return flat.filter((item) => visible.has(item.node.id));
  }

  const out: FlatCategory[] = [];
  let hiddenDepth: number | null = null;
  for (const item of flat) {
    if (hiddenDepth !== null) {
      if (item.depth > hiddenDepth) continue;
      hiddenDepth = null;
    }
    out.push(item);
    if (item.hasChildren && collapsedIds.has(item.node.id)) {
      hiddenDepth = item.depth;
    }
  }
  return out;
}

/** PP weight (0..10000) as a percent string in the locale, up to two decimals. */
export function toPercent(weight: number, locale: string): string {
  return formatNumberInput(weight / 100, locale, 2);
}

/** Siblings directly under `parentId` (or top-level categories when `parentId === TOP_LEVEL`). */
export function siblingsOf(
  flat: readonly FlatCategory[],
  root: readonly StructureCategory[],
  parentId: string,
): readonly StructureCategory[] {
  if (parentId === TOP_LEVEL) return root;
  return flat.find((c) => c.node.id === parentId)?.node.children ?? [];
}

/** Whether the order of its direct sub-categories matters. */
export const isSortable = (node: StructureCategory): boolean => node.children.length > 1;

/** Whether sorting "all levels below" these categories can change anything, however deep. */
export function hasSortableBelow(categories: readonly StructureCategory[]): boolean {
  return categories.some((c) => isSortable(c) || hasSortableBelow(c.children));
}

/** PP weight (0..10000) of what the siblings under `parentId` leave free for a new category. */
export function freeWeight(
  flat: readonly FlatCategory[],
  root: readonly StructureCategory[],
  parentId: string,
): number {
  const siblings = siblingsOf(flat, root, parentId);
  return Math.max(0, 10000 - siblings.reduce((sum, c) => sum + c.weight, 0));
}

/**
 * True when sibling categories have no target-weight split configured yet:
 * PP's built-in templates default every category to 100% (`10000`), and newly created
 * siblings may all sit at `0`. Only applies when there are 2+ siblings; a single category
 * at 100% is a valid complete allocation.
 */
export function isUnconfiguredWeights(siblings: readonly { weight: number }[]): boolean {
  if (siblings.length <= 1) return false;
  return siblings.every((c) => c.weight === 10000) || siblings.every((c) => c.weight === 0);
}

/**
 * Computes the live sibling target-weight summary under `parentId`.
 * When `override` is provided, replaces the matching category's weight (or adds a new unsaved category's
 * weight when `categoryId` is omitted / not among the current siblings).
 */
export function siblingWeightSummary(
  flat: readonly FlatCategory[],
  root: readonly StructureCategory[],
  parentId: string,
  override?: { categoryId?: string; weight: number | null },
): SiblingWeightSummary {
  const siblings = siblingsOf(flat, root, parentId);
  const effective: { weight: number }[] = [];
  let total = 0;
  let seenOverride = false;
  for (const c of siblings) {
    if (override && override.categoryId && c.id === override.categoryId) {
      const w = override.weight ?? 0;
      total += w;
      effective.push({ weight: w });
      seenOverride = true;
    } else {
      total += c.weight;
      effective.push({ weight: c.weight });
    }
  }
  if (override && !seenOverride) {
    const w = override.weight ?? 0;
    total += w;
    effective.push({ weight: w });
  }
  const remaining = Math.max(0, 10000 - total);
  const overBy = Math.max(0, total - 10000);
  const status: SiblingWeightSummary['status'] = total === 10000 ? 'complete' : total < 10000 ? 'under' : 'over';
  const unconfigured = isUnconfiguredWeights(effective);
  return { total, remaining, overBy, status, unconfigured };
}

/**
 * Computes how much remaining sibling weight can be added to the edited category in one click
 * (`+5 % Rest`) without exceeding 100%.
 */
export function fillRemainingWeight(
  flat: readonly FlatCategory[],
  root: readonly StructureCategory[],
  parentId: string,
  categoryId: string | undefined,
  currentWeight: number | null,
): { addable: number; nextWeight: number } {
  const cur = Math.max(0, Math.min(10000, currentWeight ?? 0));
  const summary = siblingWeightSummary(flat, root, parentId, { categoryId, weight: cur });
  const addable = Math.min(summary.remaining, Math.max(0, 10000 - cur));
  return { addable, nextWeight: cur + addable };
}

/**
 * Percent text of a new category after changing its parent picker: an untouched default follows the
 * new parent's free share; a weight typed in by hand stays.
 */
export function weightOnParentChange(
  flat: readonly FlatCategory[],
  root: readonly StructureCategory[],
  currentParentId: string,
  nextParentId: string,
  weight: string,
  locale: string,
): string {
  const followsDefault = weight === toPercent(freeWeight(flat, root, currentParentId), locale);
  return followsDefault ? toPercent(freeWeight(flat, root, nextParentId), locale) : weight;
}

export type PercentParseResult =
  | { kind: 'ok'; weight: number }
  | { kind: 'nan' }
  | { kind: 'range' };

/** Distinguishes unparseable input from out-of-range numbers (0..100 %) for clear form error messages. */
export function parsePercentInput(text: string, locale: string): PercentParseResult {
  const n = parseNumber(text, locale);
  if (n === null || !Number.isFinite(n)) return { kind: 'nan' };
  const w = Math.round(n * 100);
  if (w < 0 || w > 10000) return { kind: 'range' };
  return { kind: 'ok', weight: w };
}

/** Percent text back to a PP weight 0..10000, or null when empty, unreadable or out of range. */
export function fromPercent(text: string, locale: string): number | null {
  const res = parsePercentInput(text, locale);
  return res.kind === 'ok' ? res.weight : null;
}

/** Returns all descendant IDs of `categoryId` (not including `categoryId` itself). */
export function descendantIdsOf(flat: readonly FlatCategory[], categoryId: string): Set<string> {
  const entry = flat.find((c) => c.node.id === categoryId);
  if (!entry) return new Set();
  return new Set(flattenCategories(entry.node.children).map((c) => c.node.id));
}

/**
 * Computes the target `{ parentId, position }` (matching `TaxonomyOps.place()`'s remove-then-insert
 * 0-based index) when dropping `draggedId` onto `targetId` at `dropPosition`.
 * Returns `null` when the drop is invalid (into self or descendant) or is a no-op.
 */
export function computeCategoryMove(
  flat: readonly FlatCategory[],
  root: readonly StructureCategory[],
  draggedId: string,
  targetId: string,
  dropPosition: DropPosition,
): { parentId: string; position: number } | null {
  if (draggedId === targetId) return null;
  const dragged = flat.find((c) => c.node.id === draggedId);
  const target = flat.find((c) => c.node.id === targetId);
  if (!dragged || !target) return null;

  // Reject dropping a node onto or inside one of its own descendants.
  const descendants = descendantIdsOf(flat, draggedId);
  if (descendants.has(targetId)) return null;

  if (dropPosition === 'inside') {
    const nextParentId = target.node.id;
    const remaining = siblingsOf(flat, root, nextParentId).filter((c) => c.id !== draggedId);
    const position = remaining.length;
    if (dragged.parentId === nextParentId && dragged.index === position) return null;
    return { parentId: nextParentId, position };
  }

  const nextParentId = target.parentId;
  const remaining = siblingsOf(flat, root, nextParentId).filter((c) => c.id !== draggedId);
  const targetIdxInRemaining = remaining.findIndex((c) => c.id === targetId);
  if (targetIdxInRemaining === -1) return null;
  const position = dropPosition === 'before' ? targetIdxInRemaining : targetIdxInRemaining + 1;

  if (dragged.parentId === nextParentId && dragged.index === position) return null;
  return { parentId: nextParentId, position };
}

/** Whether dropping `draggedId` onto `targetId` at `dropPosition` is a valid, non-no-op move. */
export function canDropCategory(
  flat: readonly FlatCategory[],
  root: readonly StructureCategory[],
  draggedId: string,
  targetId: string,
  dropPosition: DropPosition,
): boolean {
  return computeCategoryMove(flat, root, draggedId, targetId, dropPosition) !== null;
}

/** Maps each vehicle UUID to all `{ categoryId, weight }` assignments it has in this taxonomy. */
export function buildVehicleAssignmentsMap(flat: readonly FlatCategory[]): Map<string, CategoryAssignmentRef[]> {
  const map = new Map<string, CategoryAssignmentRef[]>();
  for (const item of flat) {
    for (const a of item.node.assignments) {
      const list = map.get(a.uuid) ?? [];
      list.push({ categoryId: item.node.id, weight: a.weight });
      map.set(a.uuid, list);
    }
  }
  return map;
}

/** Sum of weights a vehicle already has in categories OTHER than `excludeCategoryId`. */
export function vehicleOtherAssignedWeight(
  assignmentsMap: ReadonlyMap<string, readonly CategoryAssignmentRef[]>,
  vehicleUuid: string,
  excludeCategoryId: string,
): number {
  const list = assignmentsMap.get(vehicleUuid);
  if (!list) return 0;
  return list.reduce((sum, entry) => (entry.categoryId === excludeCategoryId ? sum : sum + entry.weight), 0);
}

/** Active (non-retired) vehicles that have no assignment in this taxonomy yet. */
export function unassignedVehicles(allVehicles: readonly VehicleRef[], flat: readonly FlatCategory[]): VehicleRef[] {
  const assigned = new Set<string>();
  for (const item of flat) {
    for (const a of item.node.assignments) assigned.add(a.uuid);
  }
  return allVehicles.filter((v) => !v.retired && !assigned.has(v.uuid));
}

/**
 * Builds a `taxonomy.assign` change that sets (or removes when `newWeight === null`) a single vehicle's
 * share in `categoryId`, preserving all of that vehicle's assignments in other categories of this taxonomy.
 */
export function buildSetCategoryAssignmentChange(
  taxonomyId: string,
  flat: readonly FlatCategory[],
  categoryId: string,
  vehicleUuid: string,
  newWeight: number | null,
): Change {
  const map = buildVehicleAssignmentsMap(flat);
  const others = (map.get(vehicleUuid) ?? []).filter((e) => e.categoryId !== categoryId);
  const categories =
    newWeight !== null && newWeight > 0
      ? [...others, { categoryId, weight: newWeight }]
      : others;
  return {
    op: 'taxonomy.assign',
    input: {
      taxonomyId,
      assignments: [{ uuid: vehicleUuid, categories }],
    },
  };
}

/**
 * Builds one atomic `taxonomy.assign` change for a batch of vehicles.
 * When `replaceExisting` is false (default), preserves each vehicle's other categories in this taxonomy
 * and assigns its free share (or explicit `weight`) to `categoryId`; if the vehicle is already at 100%
 * elsewhere, replaces its categories with `{ categoryId, weight: 10000 }`.
 */
export function buildBulkAssignChange(
  taxonomyId: string,
  flat: readonly FlatCategory[],
  entries: readonly { uuid: string; categoryId: string; weight?: number }[],
): Change {
  const map = buildVehicleAssignmentsMap(flat);
  const assignments = entries.map(({ uuid, categoryId, weight }) => {
    const others = (map.get(uuid) ?? []).filter((e) => e.categoryId !== categoryId);
    const otherSum = others.reduce((s, e) => s + e.weight, 0);
    const free = Math.max(0, 10000 - otherSum);
    if (weight !== undefined) {
      const clamped = Math.min(Math.max(1, weight), 10000);
      if (otherSum + clamped <= 10000) {
        return { uuid, categories: [...others, { categoryId, weight: clamped }] };
      }
      return { uuid, categories: [{ categoryId, weight: clamped }] };
    }
    if (free > 0) {
      return { uuid, categories: [...others, { categoryId, weight: free }] };
    }
    // Vehicle was already 100% assigned to another category: move it cleanly to the picked category.
    return { uuid, categories: [{ categoryId, weight: 10000 }] };
  });
  return {
    op: 'taxonomy.assign',
    input: { taxonomyId, assignments },
  };
}
