import { useMemo } from 'react';
import type { QueryLike } from '@/components/ui/QueryState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTaxonomyTreeQuery } from '@/hooks/useQueries';
import { withParams } from '@/lib/tileLink';
import type { WidgetOption, WidgetOptions } from './widget';

export const TAXONOMY_OPTION: WidgetOption = { kind: 'taxonomy', key: 'taxonomy', labelKey: 'dashboards.options.taxonomy' };

/** The classification a tile is set to, or the one chosen in the app. */
export function useTileTaxonomy(options: WidgetOptions) {
  const { resolveActiveTaxonomy } = usePortfolio();
  const query = useTaxonomyTreeQuery();
  const { taxonomy: chosen } = options;
  const taxonomies = query.data?.taxonomies;
  const taxonomy = useMemo(
    () => (chosen ? taxonomies?.find((tax) => tax.id === chosen) : taxonomies && resolveActiveTaxonomy(taxonomies)),
    [chosen, taxonomies, resolveActiveTaxonomy],
  );
  const state = !taxonomies ? 'loading' : taxonomy ? 'found' : chosen ? 'missing' : 'none';
  return { id: taxonomy?.id, name: taxonomy?.name, state, query } as const;
}

/** For `useMoreTo`: the page opens on the classification the tile shows (`useLinkParams` there). */
export function useTaxonomyLink(path: string, options: WidgetOptions): string {
  return withParams(path, { taxonomy: useTileTaxonomy(options).id });
}

/** For `useReport`: the tile's own report, or why its classification did not load. */
export function reportOf(taxonomy: ReturnType<typeof useTileTaxonomy>, report: QueryLike<unknown>): QueryLike<unknown> {
  return taxonomy.query.isError && !taxonomy.query.data ? taxonomy.query : report;
}
