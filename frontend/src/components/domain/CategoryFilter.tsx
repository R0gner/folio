import { useMemo, useState } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory, TaxonomyDetail } from '@/api/types';
import { Button } from '@/components/ui/Button';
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

/** Keys of the nodes above every selected one, so the current choice is visible when the sheet opens. */
function ancestorsOf(tree: Node[], selected: readonly string[]): Set<string> {
  const out = new Set<string>();
  const walk = (nodes: Node[], trail: string[]) =>
    nodes.forEach((n) => {
      if (selected.includes(n.key)) trail.forEach((k) => out.add(k));
      walk(n.children, [...trail, n.key]);
    });
  walk(tree, []);
  return out;
}

function Checkbox({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'h-5 w-5 shrink-0 rounded-md border inline-flex items-center justify-center',
        checked ? 'border-accent bg-accent text-bg' : 'border-border-strong',
      )}
    >
      {checked && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
    </span>
  );
}

/**
 * Global category filter: the file's taxonomies as a collapsible tree (all collapsed except the paths
 * to the current choice) with search and multi-select, applied with "Übernehmen". Categories of one
 * taxonomy combine with OR, different taxonomies with AND (backend `filter`).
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
  const [draft, setDraft] = useState<string[]>([]);

  if (tree.length === 0) return null;

  const names = new Map(all.map((n) => [n.key, n.name]));
  const applied = categoryFilter.filter((key) => names.has(key));
  const triggerLabel =
    applied.length === 0
      ? t('controls.allCategories')
      : applied.length === 1
        ? names.get(applied[0])
        : t('controls.categoriesMore', { first: names.get(applied[0]), count: applied.length - 1 });
  const query = search.trim().toLowerCase();
  const matches = query ? all.filter((n) => n.name.toLowerCase().includes(query)) : [];

  const openSheet = (next: boolean) => {
    setOpen(next);
    if (next) {
      setSearch('');
      setDraft(applied);
      setExpanded(ancestorsOf(tree, applied));
    }
  };
  const pick = (key: string) =>
    setDraft((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
  const apply = () => {
    setCategoryFilter(draft);
    setOpen(false);
  };
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const rowClass =
    'flex-1 min-w-0 flex items-center justify-between gap-2 min-h-[48px] pr-5 text-left text-base text-fg cursor-pointer focus:outline-none focus-visible:bg-surface-hover';

  const renderNodes = (nodes: Node[], depth: number) =>
    nodes.map((n) => {
      const isTaxonomy = n.path.length === 0;
      const isOpen = expanded.has(n.key);
      const active = draft.includes(n.key);
      const count = isTaxonomy ? draft.filter((k) => k.startsWith(`${n.key}:`)).length : 0;
      const hasChildren = n.children.length > 0;
      return (
        <li
          key={n.key}
          role="treeitem"
          aria-expanded={hasChildren ? isOpen : undefined}
          aria-selected={isTaxonomy ? undefined : active}
        >
          <div
            className="flex items-center hover:bg-surface-hover"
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
              onClick={() => (isTaxonomy ? toggle(n.key) : pick(n.key))}
              className={cn(rowClass, isTaxonomy && 'font-semibold')}
            >
              <span className="truncate">{n.name}</span>
              {isTaxonomy
                ? count > 0 && (
                    <span className="shrink-0 rounded-full bg-accent/15 px-2 text-xs font-semibold text-accent tabular-nums">
                      {count}
                    </span>
                  )
                : <Checkbox checked={active} />}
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
        footer={
          <>
            <Button variant="ghost" onClick={() => setDraft([])} disabled={draft.length === 0}>
              {t('controls.reset')}
            </Button>
            <Button onClick={apply}>{t('controls.apply')}</Button>
          </>
        }
        pinned={<SearchInput value={search} onValueChange={setSearch} label={t('controls.searchCategory')} />}
        trigger={
          <button
            type="button"
            aria-label={t('controls.categoryFilter')}
            className={cn(
              'inline-flex h-8 items-center justify-between gap-2 rounded-lg border border-border bg-surface px-2.5 text-xs font-medium text-fg hover:bg-surface-hover hover:border-border-strong focus:outline-none focus:ring-2 focus:ring-accent/50 cursor-pointer max-w-full',
              isMobile ? 'w-full h-11 text-sm' : 'max-w-[180px]',
              applied.length > 0 && 'border-accent text-accent',
            )}
          >
            <span className="truncate">{triggerLabel}</span>
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
          </button>
        }
      >
        <div className="-mx-5">
          {query ? (
            <ul role="listbox" aria-multiselectable="true" aria-label={t('controls.categoryFilter')}>
              {matches.map((n) => (
                <li key={n.key}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={draft.includes(n.key)}
                    onClick={() => pick(n.key)}
                    className={cn(rowClass, 'w-full pl-5 hover:bg-surface-hover')}
                  >
                    <span className="min-w-0">
                      <span className="block truncate">{n.name}</span>
                      <span className="block truncate text-xs font-normal text-fg-muted">{n.path.join(' › ')}</span>
                    </span>
                    <Checkbox checked={draft.includes(n.key)} />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <ul role="tree" aria-multiselectable="true" aria-label={t('controls.categoryFilter')}>
              {renderNodes(tree, 0)}
            </ul>
          )}
        </div>
      </BottomSheet>
    </div>
  );
}
