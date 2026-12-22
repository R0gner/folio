import { useMemo, useState } from 'react';
import type { UseQueryResult } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Benchmark } from '@/api/types';
import { PICKER_ROW, SearchOnlineRow } from '@/components/domain/SecurityPicker';
import { BottomSheet } from '@/components/ui/Dialog';
import { InfiniteScrollSentinel } from '@/components/ui/InfiniteScrollSentinel';
import { EmptyState, ListSkeleton, QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { useCategoryOptions, type CategoryNode } from '@/hooks/useCategoryOptions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useAccountsQuery, useInstrumentsQuery, useTaxonomyTreeQuery } from '@/hooks/useQueries';
import { useRevealedRows } from '@/hooks/useRevealedRows';
import { useScopeOptions } from '@/hooks/useScopeOptions';
import { comparisonId } from '@/lib/benchmarks';
import { cn } from '@/lib/cn';
import type { ScopeGroup } from '@/lib/scopeOptions';

type Section = 'securities' | 'scopes' | 'categories';

interface Option extends Benchmark {
  /** Second line, also searched. */
  detail?: string;
  /** Colour of a category; null when it has none. */
  color?: string | null;
}

type Row = { heading: string; id: string } | Option;

const SCOPE_KIND: Record<ScopeGroup['id'], Benchmark['kind']> = { depots: 'DEPOT', grouped: 'GROUP', accounts: 'ACCOUNT' };

function categoryOptions(nodes: readonly CategoryNode[]): Option[] {
  return nodes.flatMap((n) => [
    { id: n.key, kind: 'CATEGORY' as const, name: n.name, detail: n.path.slice(1).join(' › '), color: n.color },
    ...categoryOptions(n.children),
  ]);
}

/**
 * Picks a line for the performance chart: a security, or a part of the portfolio. One section at a time, so that
 * none is out of reach below a hundred entries of another; a search looks through all of them.
 */
export function ComparisonPickerSheet({
  onOpenChange,
  chosen,
  onPick,
  returnTo,
}: {
  onOpenChange: (open: boolean) => void;
  chosen: readonly string[];
  onPick: (benchmark: Benchmark) => void;
  returnTo: string;
}) {
  const { t } = useTranslation();
  const { filter } = usePortfolio();
  const instruments = useInstrumentsQuery();
  const accounts = useAccountsQuery();
  const taxonomies = useTaxonomyTreeQuery();
  const { groups, nameOf } = useScopeOptions();
  const { tree } = useCategoryOptions();
  const [section, setSection] = useState<Section>('securities');
  const [typed, setTyped] = useState('');
  const text = typed.trim();

  const sections = useMemo((): Record<Section, { heading: string; options: Option[] }[]> => {
    const whole: Option = { id: 'all', kind: 'PORTFOLIO', name: t('dashboards.wholePortfolio') };
    return {
      scopes: [
        { heading: '', options: [whole] },
        ...groups.map((g) => ({
          heading: t(`controls.scopeGroups.${g.id}`),
          options: g.options.map(({ value, label }): Option => {
            const id = comparisonId(value);
            return { id, kind: id === value ? SCOPE_KIND[g.id] : 'DEPOT_WITH_ACCOUNT', name: nameOf(value) ?? label };
          }),
        })),
      ],
      categories: tree.map((tax) => ({ heading: tax.name, options: categoryOptions(tax.children) })),
      securities: [
        {
          heading: t('overview.compareSections.securities'),
          options: [...(instruments.data?.instruments ?? [])]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((i) => ({
              id: i.uuid,
              kind: 'SECURITY',
              name: i.name,
              detail: [i.ticker, i.isin, i.wkn, i.currency].filter(Boolean).join(' · '),
            })),
        },
      ],
    };
  }, [t, groups, nameOf, tree, instruments.data]);

  const q = text.toLowerCase();
  // The line that is there already needs no second one.
  const own = comparisonId(filter);
  const offered = (o: Option) =>
    !chosen.includes(o.id) && o.id !== own && (!q || o.name.toLowerCase().includes(q) || o.detail?.toLowerCase().includes(q));
  const rows: Row[] = (text ? [...sections.scopes, ...sections.categories, ...sections.securities] : sections[section]).flatMap(
    ({ heading, options }, i) => {
      const matching = options.filter(offered);
      if (matching.length === 0) return [];
      const headed = heading && (text || section !== 'securities');
      return headed ? [{ heading, id: `heading-${i}` }, ...matching] : matching;
    },
  );
  const { shown, sentinel } = useRevealedRows(rows, `${section}:${text}`);

  const queries = { securities: instruments, scopes: accounts, categories: taxonomies };
  // A search waits for all of them, else "no match" would come too early.
  const query: UseQueryResult<unknown> = text ? (Object.values(queries).find((one) => !one.data) ?? instruments) : queries[section];

  return (
    <BottomSheet
      open
      onOpenChange={onOpenChange}
      title={t('overview.compareWith')}
      tall
      pinned={
        <div className="space-y-3">
          <SearchInput value={typed} onValueChange={setTyped} label={t('overview.compareSearch')} />
          {!text && (
            <SegmentedControl
              value={section}
              onValueChange={setSection}
              ariaLabel={t('overview.compareWith')}
              options={(['securities', 'scopes', ...(tree.length > 0 ? (['categories'] as const) : [])] as const).map((value) => ({
                value,
                label: t(`overview.compareSections.${value}`),
              }))}
            />
          )}
        </div>
      }
    >
      <div className="space-y-3">
        <QueryState query={query} loading={<ListSkeleton rows={3} rowClassName="h-10" />}>
          {() =>
            rows.length === 0 ? (
              <EmptyState title={t('overview.compareNone')} />
            ) : (
              <>
                <ul className="-mx-5" aria-label={t('overview.compareWith')}>
                  {shown.map((row) =>
                    'heading' in row ? (
                      <li key={row.id} className="truncate px-5 pt-4 pb-1 text-xs font-medium text-fg-muted first:pt-1">
                        {row.heading}
                      </li>
                    ) : (
                      <li key={row.id} className="border-b border-border last:border-b-0">
                        <button type="button" onClick={() => onPick({ id: row.id, kind: row.kind, name: row.name })} className={PICKER_ROW}>
                          {row.color !== undefined && (
                            <span
                              className="h-2.5 w-2.5 shrink-0 rounded-full"
                              style={{ backgroundColor: row.color ?? 'var(--color-border-strong)' }}
                              aria-hidden="true"
                            />
                          )}
                          <span className="min-w-0 flex-1">
                            <span className={cn('block text-sm font-medium text-fg', row.kind === 'SECURITY' ? 'truncate' : 'line-clamp-2 break-words')}>
                              {row.name}
                            </span>
                            {row.detail && <span className="block truncate text-[11px] text-fg-muted">{row.detail}</span>}
                          </span>
                          <Plus className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                        </button>
                      </li>
                    ),
                  )}
                </ul>
                <InfiniteScrollSentinel {...sentinel} />
              </>
            )
          }
        </QueryState>
        {(text || section === 'securities') && <SearchOnlineRow text={text} search={{ returnTo }} />}
      </div>
    </BottomSheet>
  );
}
