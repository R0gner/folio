import type { StructureCategory } from '@/api/types';
import { parseNumber } from '@/lib/bookingForm';

/** Marks a top-level category (parent = the taxonomy's root) in the flat list and the parent picker. */
export const TOP_LEVEL = '__top';

export interface FlatCategory {
  node: StructureCategory;
  depth: number;
  parentId: string;
  /** Names from the top level down, joined with " › " (for the parent picker). */
  path: string;
}

/** Depth-first flattening of a category tree in PP's order, for the indented list. */
export function flattenCategories(
  categories: readonly StructureCategory[],
  depth = 0,
  parentId: string = TOP_LEVEL,
  pathPrefix = '',
): FlatCategory[] {
  const out: FlatCategory[] = [];
  for (const node of categories) {
    const path = pathPrefix ? `${pathPrefix} › ${node.name}` : node.name;
    out.push({ node, depth, parentId, path });
    out.push(...flattenCategories(node.children, depth + 1, node.id, path));
  }
  return out;
}

/** PP weight (0..10000) as a percent string in the locale, up to two decimals. */
export function toPercent(weight: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false }).format(weight / 100);
}

/** PP weight (0..10000) of what the siblings under `parentId` leave free for a new category. */
export function freeWeight(
  flat: readonly FlatCategory[],
  root: readonly StructureCategory[],
  parentId: string,
): number {
  const parent = parentId === TOP_LEVEL ? undefined : flat.find((c) => c.node.id === parentId)?.node;
  const siblings = parent ? parent.children : root;
  return Math.max(0, 10000 - siblings.reduce((sum, c) => sum + c.weight, 0));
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

/** Percent text back to a PP weight 0..10000, or null when empty, unreadable or out of range. */
export function fromPercent(text: string, locale: string): number | null {
  const n = parseNumber(text, locale);
  if (n === null || !Number.isFinite(n)) return null;
  const w = Math.round(n * 100);
  return w >= 0 && w <= 10000 ? w : null;
}
