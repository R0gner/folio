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

/** Percent text back to a PP weight 0..10000, or null when empty, unreadable or out of range. */
export function fromPercent(text: string, locale: string): number | null {
  const n = parseNumber(text, locale);
  if (n === null || !Number.isFinite(n)) return null;
  const w = Math.round(n * 100);
  return w >= 0 && w <= 10000 ? w : null;
}
