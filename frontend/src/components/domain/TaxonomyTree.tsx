import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { TaxonomyCategory, TaxonomyDetail } from '@/api/types';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { isFlat } from '@/lib/categoryTree';
import { formatPercent } from '@/lib/format';

interface CategoryNode<T> {
  id: string;
  name: string;
  color: string | null;
  children: T[];
}

/**
 * Collapsible category tree; `render` fills a row behind its color dot (name and figures). Keyboard: one Tab
 * stop, arrow keys move and expand/collapse (WAI-ARIA tree). Each row is a tree item of its own with its `aria-level`, so its name is just the row.
 */
export function CategoryTree<T extends CategoryNode<T>>({
  categories,
  ariaLabel,
  render,
  initiallyOpen,
}: {
  categories: readonly T[];
  ariaLabel: string;
  render: (category: T, depth: number) => ReactNode;
  /** Ids of the categories that start expanded (default: none). */
  initiallyOpen?: readonly string[];
}) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(initiallyOpen));
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // Roving tab stop: the last focused row while it is visible, else the first row.
  const visible = new Set<string>();
  const collect = (nodes: readonly T[]) =>
    nodes.forEach((cat) => {
      visible.add(cat.id);
      if (expanded.has(cat.id)) collect(cat.children);
    });
  collect(categories);
  const flat = isFlat(categories);
  const tabStop = focusedId && visible.has(focusedId) ? focusedId : categories[0]?.id;

  // WAI-ARIA tree keys. Rows are rendered in visible order, so the DOM order is the navigation order.
  const onKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    if (!item) return;
    const items = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="treeitem"]')];
    const index = items.indexOf(item);
    const id = item.dataset.id ?? '';
    const open = item.getAttribute('aria-expanded');
    let target: HTMLElement | null | undefined = null;
    if (e.key === 'ArrowDown') target = items[index + 1];
    else if (e.key === 'ArrowUp') target = items[index - 1];
    else if (e.key === 'Home') target = items[0];
    else if (e.key === 'End') target = items[items.length - 1];
    else if (e.key === 'ArrowRight') {
      if (open === 'false') toggle(id);
      else if (open === 'true') target = items[index + 1];
    } else if (e.key === 'ArrowLeft') {
      if (open === 'true') toggle(id);
      else target = items.slice(0, index).filter((row) => Number(row.ariaLevel) < Number(item.ariaLevel)).pop();
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (open !== null) toggle(id);
    } else return;
    e.preventDefault();
    target?.focus();
  };

  const renderNodes = (nodes: readonly T[], depth: number): ReactNode =>
    nodes.map((cat, idx) => {
      const hasChildren = cat.children.length > 0;
      const isOpen = expanded.has(cat.id);
      return (
        <li key={cat.id} role="none">
          <div
            role="treeitem"
            data-id={cat.id}
            aria-level={depth + 1}
            aria-expanded={hasChildren ? isOpen : undefined}
            tabIndex={cat.id === tabStop ? 0 : -1}
            onClick={hasChildren ? () => toggle(cat.id) : undefined}
            className={cn(
              'w-full flex items-center gap-2 min-h-[36px] pr-3 text-left text-sm rounded-md',
              'focus:outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
              hasChildren ? 'cursor-pointer hover:bg-surface-hover' : 'cursor-default',
            )}
            // Without a chevron the dots start at the left edge of the card title.
            style={{ paddingLeft: flat ? '0.5rem' : `calc(0.25rem + ${depth} * var(--tree-indent, 1.25rem))` }}
          >
            {!flat && (
              <span className="w-5 shrink-0 inline-flex justify-center text-fg-subtle" aria-hidden="true">
                {hasChildren && (isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />)}
              </span>
            )}
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: cat.color ?? CHART_PALETTE[idx % CHART_PALETTE.length] }}
            />
            {render(cat, depth)}
          </div>
          {hasChildren && isOpen && <ul role="none">{renderNodes(cat.children, depth + 1)}</ul>}
        </li>
      );
    });

  return (
    <div className="text-sm">
      <ul
        role="tree"
        aria-label={ariaLabel}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          const id = (e.target as HTMLElement).dataset.id;
          if (id) setFocusedId(id);
        }}
      >
        {renderNodes(categories, 0)}
      </ul>
    </div>
  );
}

/** Browse-only tree of every category of a taxonomy with its weight. Categories without holdings are dimmed. */
export function TaxonomyTree({ taxonomy }: { taxonomy: TaxonomyDetail }) {
  const { locale } = usePortfolio();
  return (
    <CategoryTree<TaxonomyCategory>
      categories={taxonomy.categories}
      ariaLabel={taxonomy.name}
      render={(cat, depth) => {
        const held = cat.actualValue !== 0;
        return (
          <>
            <span className={cn('flex-1 min-w-0 truncate', held ? 'text-fg' : 'text-fg-subtle', depth === 0 && 'font-medium')}>
              {cat.name}
            </span>
            <span className={cn('shrink-0 tabular-nums text-xs w-14 text-right', !held ? 'text-fg-subtle' : cat.actualValue < 0 ? 'text-negative font-medium' : 'text-fg font-medium')}>
              {held ? formatPercent(cat.actualWeight, locale, { isRatio: true, fractionDigits: 1 }) : '—'}
            </span>
          </>
        );
      }}
    />
  );
}
