import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory, TaxonomyDetail } from '@/api/types';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTaxonomyTreeQuery } from '@/hooks/useQueries';
import { UNASSIGNED_ID } from '@/lib/unassigned';

export interface CategoryNode {
  /** Filter value `<taxonomyId>:<categoryId>`; the taxonomy itself uses its bare id. */
  key: string;
  name: string;
  /** Null for a taxonomy, and for a category without one. */
  color: string | null;
  children: CategoryNode[];
  /** Taxonomy and ancestor names, for search results. */
  path: string[];
}

function toNodes(taxonomyId: string, categories: TaxonomyCategory[], path: string[]): CategoryNode[] {
  return categories
    .filter((c) => c.id !== UNASSIGNED_ID)
    .map((c) => ({
      key: `${taxonomyId}:${c.id}`,
      name: c.name,
      color: c.color,
      path,
      children: toNodes(taxonomyId, c.children, [...path, c.name]),
    }));
}

function buildTree(taxonomies: TaxonomyDetail[]): CategoryNode[] {
  return taxonomies
    .map((tax) => ({ key: tax.id, name: tax.name, color: null, path: [], children: toNodes(tax.id, tax.categories, [tax.name]) }))
    .filter((t) => t.children.length > 0);
}

function flatten(nodes: CategoryNode[]): CategoryNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}

/** The file's taxonomies as filter nodes, plus the label of a selection (default: the one applied in the app). */
export function useCategoryOptions(selection?: readonly string[]) {
  const { t } = useTranslation();
  const { categoryFilter } = usePortfolio();
  const { data, isPending } = useTaxonomyTreeQuery();
  const tree = useMemo(() => buildTree(data?.taxonomies ?? []), [data]);
  const all = useMemo(() => flatten(tree).filter((n) => n.path.length > 0), [tree]);
  const names = useMemo(() => new Map(all.map((n) => [n.key, n.name])), [all]);
  const applied = (selection ?? categoryFilter).filter((key) => names.has(key));
  const label =
    applied.length === 0
      ? t('controls.allCategories')
      : applied.length === 1
        ? (names.get(applied[0]) ?? '')
        : t('controls.categoriesMore', { first: names.get(applied[0]), count: applied.length - 1 });
  return { tree, all, applied, label, isPending };
}
