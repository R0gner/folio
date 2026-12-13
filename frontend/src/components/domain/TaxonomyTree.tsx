import { useId, useState, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory, TaxonomyDetail } from '@/api/types';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPercent } from '@/lib/format';

/**
 * Browse-only, collapsible tree of every category of a taxonomy (same expand pattern as the category
 * filter, without selection). Categories without holdings are dimmed. Keyboard: one Tab stop, arrow
 * keys move and expand/collapse (WAI-ARIA tree).
 */
export function TaxonomyTree({ taxonomy, currency }: { taxonomy: TaxonomyDetail; currency: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const idPrefix = useId();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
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
  const collect = (nodes: TaxonomyCategory[]) =>
    nodes.forEach((cat) => {
      visible.add(cat.id);
      if (expanded.has(cat.id)) collect(cat.children);
    });
  collect(taxonomy.categories);
  const tabStop = focusedId && visible.has(focusedId) ? focusedId : taxonomy.categories[0]?.id;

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
      else target = item.parentElement?.closest<HTMLElement>('[role="treeitem"]');
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (open !== null) toggle(id);
    } else return;
    e.preventDefault();
    target?.focus();
  };

  const renderNodes = (nodes: TaxonomyCategory[], depth: number) =>
    nodes.map((cat, idx) => {
      const hasChildren = cat.children.length > 0;
      const isOpen = expanded.has(cat.id);
      const held = cat.actualValue !== 0;
      const rowId = `${idPrefix}-${cat.id}`;
      return (
        <li
          key={cat.id}
          role="treeitem"
          data-id={cat.id}
          aria-level={depth + 1}
          aria-expanded={hasChildren ? isOpen : undefined}
          aria-labelledby={rowId}
          tabIndex={cat.id === tabStop ? 0 : -1}
          className="focus:outline-none [&:focus-visible>div]:outline-solid [&:focus-visible>div]:outline-2 [&:focus-visible>div]:-outline-offset-2 [&:focus-visible>div]:outline-accent"
        >
          <div
            id={rowId}
            onClick={hasChildren ? () => toggle(cat.id) : undefined}
            className={cn(
              'w-full flex items-center gap-2 min-h-[36px] pr-3 text-left text-sm rounded-md',
              hasChildren ? 'cursor-pointer hover:bg-surface-hover' : 'cursor-default',
            )}
            style={{ paddingLeft: `${0.25 + depth * 1.25}rem` }}
          >
            <span className="w-5 shrink-0 inline-flex justify-center text-fg-subtle" aria-hidden="true">
              {hasChildren && (isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />)}
            </span>
            <span
              className="h-2 w-2 rounded-full shrink-0"
              style={{ backgroundColor: cat.color ?? CHART_PALETTE[idx % CHART_PALETTE.length] }}
            />
            <span className={cn('flex-1 min-w-0 truncate', held ? 'text-fg' : 'text-fg-subtle', depth === 0 && 'font-medium')}>
              {cat.name}
            </span>
            <span className={cn('shrink-0 tabular-nums text-xs w-14 text-right', !held ? 'text-fg-subtle' : cat.actualValue < 0 ? 'text-negative font-medium' : 'text-fg font-medium')}>
              {held ? formatPercent(cat.actualWeight, locale, { isRatio: true, fractionDigits: 1 }) : '—'}
            </span>
          </div>
          {hasChildren && isOpen && <ul role="group">{renderNodes(cat.children, depth + 1)}</ul>}
        </li>
      );
    });

  return (
    <div className="text-sm">
      <ul
        role="tree"
        aria-label={taxonomy.name}
        onKeyDown={onKeyDown}
        onFocus={(e) => {
          const id = (e.target as HTMLElement).dataset.id;
          if (id) setFocusedId(id);
        }}
      >
        {renderNodes(taxonomy.categories, 0)}
      </ul>
      {taxonomy.unassignedValue > 0 && (
        <div className="flex items-center gap-2 min-h-[36px] pl-8 pr-3 text-fg-muted border-t border-border/60 mt-1">
          <span className="flex-1 truncate">{t('taxonomies.unassigned')}</span>
          <span className="tabular-nums text-xs">{formatCurrency(taxonomy.unassignedValue, currency, locale)}</span>
        </div>
      )}
    </div>
  );
}
