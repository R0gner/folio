import { useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { BottomSheet } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useCategoryOptions, type CategoryNode as Node } from '@/hooks/useCategoryOptions';
import { cn } from '@/lib/cn';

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

export function CategorySearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const { t } = useTranslation();
  return <SearchInput value={value} onValueChange={onChange} label={t('controls.searchCategory')} />;
}

const ROW =
  'flex-1 min-w-0 flex items-center justify-between gap-2 min-h-[48px] pr-5 text-left text-base text-fg cursor-pointer focus:outline-none focus-visible:bg-surface-hover';

/**
 * Collapsible taxonomy tree with multi-select (all collapsed except the paths to the selection when it
 * mounts); a non-empty `search` shows the matching categories with their path instead.
 */
export function CategoryTree({
  tree,
  all,
  draft,
  onDraftChange,
  search,
}: {
  tree: Node[];
  all: Node[];
  draft: string[];
  onDraftChange: (draft: string[]) => void;
  search: string;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState<Set<string>>(() => ancestorsOf(tree, draft));
  const query = search.trim().toLowerCase();
  const matches = query ? all.filter((n) => n.name.toLowerCase().includes(query)) : [];

  const pick = (key: string) =>
    onDraftChange(draft.includes(key) ? draft.filter((k) => k !== key) : [...draft, key]);
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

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
              className={cn(ROW, isTaxonomy && 'font-semibold')}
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
    <div className="-mx-5">
      {query && matches.length === 0 ? (
        <EmptyState title={t('controls.noCategoryMatch')} />
      ) : query ? (
        <ul role="listbox" aria-multiselectable="true" aria-label={t('controls.categoryFilter')}>
          {matches.map((n) => (
            <li key={n.key}>
              <button
                type="button"
                role="option"
                aria-selected={draft.includes(n.key)}
                onClick={() => pick(n.key)}
                className={cn(ROW, 'w-full pl-5 hover:bg-surface-hover')}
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
  );
}

/** The category tree in a sheet (from md a side panel); the choice counts once applied. */
export function CategorySheet({
  value,
  onApply,
  trigger,
}: {
  value: readonly string[];
  onApply: (categories: string[]) => void;
  trigger: ReactNode;
}) {
  const { t } = useTranslation();
  const { tree, all, applied } = useCategoryOptions(value);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<string[]>([]);

  const openSheet = (next: boolean) => {
    setOpen(next);
    if (next) {
      setSearch('');
      setDraft(applied);
    }
  };

  return (
    <BottomSheet
      open={open}
      onOpenChange={openSheet}
      title={t('controls.categoryFilter')}
      panel
      tall
      footer={
        <>
          <Button variant="secondary" onClick={() => setDraft([])} disabled={draft.length === 0}>
            {t('controls.reset')}
          </Button>
          <Button
            onClick={() => {
              onApply(draft);
              setOpen(false);
            }}
          >
            {t('controls.apply')}
          </Button>
        </>
      }
      pinned={<CategorySearch value={search} onChange={setSearch} />}
      trigger={trigger}
    >
      <CategoryTree tree={tree} all={all} draft={draft} onDraftChange={setDraft} search={search} />
    </BottomSheet>
  );
}

/**
 * Desktop category filter: header trigger opening the tree in a side panel, applied with "Übernehmen".
 * Categories of one taxonomy combine with OR, different taxonomies with AND (backend `filter`).
 * Phones use the same tree as a level of the filter sheet (`MobileFilterSheet`).
 */
export function CategoryFilter() {
  const { t } = useTranslation();
  const { setCategoryFilter } = usePortfolio();
  const { tree, applied, label } = useCategoryOptions();
  if (tree.length === 0) return null;
  return (
    <CategorySheet
      value={applied}
      onApply={setCategoryFilter}
      trigger={
        <button
          type="button"
          // The name contains the visible text ("All categories", "Category: Rohstoffe"), for voice control.
          aria-label={applied.length > 0 ? `${t('controls.categoryFilter')}: ${label}` : label}
          className={cn(
            'inline-flex h-8 tap:h-11 min-w-0 max-w-[180px] items-center justify-between gap-2 rounded-lg border bg-surface px-2.5 text-xs font-medium hover:bg-surface-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 cursor-pointer',
            applied.length > 0 ? 'border-accent text-accent' : 'border-border text-fg hover:border-border-strong',
          )}
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-fg-muted" />
        </button>
      }
    />
  );
}
