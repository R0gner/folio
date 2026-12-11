import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory, TaxonomyDetail } from '@/api/types';
import { BottomSheet } from '@/components/ui/Dialog';
import { SearchInput } from '@/components/ui/SearchInput';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useTaxonomyTreeQuery } from '@/hooks/useQueries';
import { cn } from '@/lib/cn';

/** PP's pseudo category for unclassified holdings; not a filterable category. */
const UNASSIGNED_ID = '$unassigned$';

interface Node {
  /** Filter value `<taxonomyId>:<categoryId>`; the taxonomy itself uses its bare id. */
  key: string;
  name: string;
  children: Node[];
  /** Taxonomy and ancestor names, for search results. */
  path: string[];
}

function toNodes(taxonomyId: string, categories: TaxonomyCategory[], path: string[]): Node[] {
  return categories
    .filter((c) => c.id !== UNASSIGNED_ID)
    .map((c) => ({
      key: `${taxonomyId}:${c.id}`,
      name: c.name,
      path,
      children: toNodes(taxonomyId, c.children, [...path, c.name]),
    }));
}

function buildTree(taxonomies: TaxonomyDetail[]): Node[] {
  return taxonomies
    .map((tax) => ({ key: tax.id, name: tax.name, path: [], children: toNodes(tax.id, tax.categories, [tax.name]) }))
    .filter((t) => t.children.length > 0);
}

function flatten(nodes: Node[]): Node[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}

/** Keys of the nodes above `selected`, so the current choice is visible when the sheet opens. */
function ancestorsOf(tree: Node[], selected: string | null): Set<string> {
  const out = new Set<string>();
  const walk = (nodes: Node[], trail: string[]): boolean =>
    nodes.some((n) => {
      if (n.key === selected) {
        trail.forEach((k) => out.add(k));
        return true;
      }
      return walk(n.children, [...trail, n.key]);
    });
  if (selected) walk(tree, []);
  return out;
}

/**
 * Global category filter: the file's taxonomies as a collapsible tree (all collapsed except the
 * path to the current choice) with search, in a bottom sheet / side panel.
 */
export function CategoryFilter({ isMobile }: { isMobile: boolean }) {
  const { t } = useTranslation();
  const { categoryFilter, setCategoryFilter } = usePortfolio();
  const { data } = useTaxonomyTreeQuery();
  const tree = useMemo(() => buildTree(data?.taxonomies ?? []), [data]);
  const all = useMemo(() => flatten(tree).filter((n) => n.path.length > 0), [tree]);
  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');

  if (tree.length === 0) return null;

  const selected = all.find((n) => n.key === categoryFilter) ?? null;
  const query = search.trim().toLowerCase();
  const matches = query ? all.filter((n) => n.name.toLowerCase().includes(query)) : [];

  const openSheet = (next: boolean) => {
    setOpen(next);
    if (next) {
      setSearch('');
      setExpanded(ancestorsOf(tree, categoryFilter));
    }
  };
  const choose = (key: string | null) => {
    setCategoryFilter(key);
    setOpen(false);
  };
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const rowClass = (active: boolean) =>
    cn(
      'flex-1 min-w-0 flex items-center justify-between gap-2 min-h-[48px] pr-5 text-left text-base cursor-pointer focus:outline-none focus-visible:bg-surface-hover',
      active ? 'font-semibold text-accent' : 'text-fg',
    );

  const renderNodes = (nodes: Node[], depth: number) =>
    nodes.map((n) => {
      const isTaxonomy = n.path.length === 0;
      const isOpen = expanded.has(n.key);
      const active = n.key === categoryFilter;
      const hasChildren = n.children.length > 0;
      return (
        <li key={n.key} role="treeitem" aria-expanded={hasChildren ? isOpen : undefined} aria-selected={active}>
          <div
            className={cn('flex items-center hover:bg-surface-hover', active && 'bg-accent/10')}
            style={{ paddingLeft: `${0.5 + depth * 1.25}rem` }}
          >
            {hasChildren ? (
              <button
                type="button"
                onClick={() => toggle(n.key)}
                aria-label={isOpen ? t('controls.collapse', { name: n.name }) : t('controls.expand', { name: n.name })}
                className="h-12 w-10 shrink-0 inline-flex items-center justify-center text-fg-muted cursor-pointer focus:outline-none focus-visible:text-accent"
              >
                {isOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
              </button>
            ) : (
              <span className="w-10 shrink-0" aria-hidden="true" />
            )}
            <button
              type="button"
              onClick={() => (isTaxonomy ? toggle(n.key) : choose(n.key))}
              className={cn(rowClass(active), isTaxonomy && 'font-semibold')}
            >
              <span className="truncate">{n.name}</span>
              {active && <Check className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />}
            </button>
          </div>
          {hasChildren && isOpen && <ul role="group">{renderNodes(n.children, depth + 1)}</ul>}
        </li>
      );
    });

  return (
    <div className={cn(isMobile && 'space-y-1.5')}>
      {isMobile && <span className="text-xs font-medium text-fg-muted">{t('controls.categoryFilter')}</span>}
      <BottomSheet
        open={open}
        onOpenChange={openSheet}
        title={t('controls.categoryFilter')}
        panel
        tall
        pinned={<SearchInput value={search} onValueChange={setSearch} label={t('controls.searchCategory')} />}
        trigger={
          <button
            type="button"
            aria-label={t('controls.categoryFilter')}
            className={cn(
              'inline-flex h-8 items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-fg hover:bg-surface-hover hover:border-border-strong focus:outline-none focus:ring-2 focus:ring-accent/50 cursor-pointer max-w-full',
              isMobile ? 'w-full h-11 text-sm' : 'max-w-[180px]',
              selected && 'border-accent text-accent',
            )}
          >
            <span className="truncate">{selected?.name ?? t('controls.allCategories')}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
          </button>
        }
      >
        <div className="-mx-5">
          {query ? (
            <ul role="listbox" aria-label={t('controls.categoryFilter')}>
              {matches.map((n) => (
                <li key={n.key}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={n.key === categoryFilter}
                    onClick={() => choose(n.key)}
                    className={cn(rowClass(n.key === categoryFilter), 'w-full pl-5 hover:bg-surface-hover')}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{n.name}</span>
                      <span className="block truncate text-xs font-normal text-fg-muted">{n.path.join(' › ')}</span>
                    </span>
                    {n.key === categoryFilter && <Check className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <>
              <button
                type="button"
                onClick={() => choose(null)}
                className={cn(rowClass(!categoryFilter), 'w-full pl-5 hover:bg-surface-hover', !categoryFilter && 'bg-accent/10')}
              >
                {t('controls.allCategories')}
                {!categoryFilter && <Check className="h-5 w-5 shrink-0 text-accent" aria-hidden="true" />}
              </button>
              <ul role="tree" aria-label={t('controls.categoryFilter')}>
                {renderNodes(tree, 0)}
              </ul>
            </>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
