import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory, TaxonomyDetail } from '@/api/types';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPercent } from '@/lib/format';

/**
 * Browse-only, collapsible tree of every category of a taxonomy (same expand pattern as the category
 * filter, without selection). Categories without holdings are dimmed.
 */
export function TaxonomyTree({ taxonomy, currency }: { taxonomy: TaxonomyDetail; currency: string }) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const toggle = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const renderNodes = (nodes: TaxonomyCategory[], depth: number) =>
    nodes.map((cat, idx) => {
      const hasChildren = cat.children.length > 0;
      const isOpen = expanded.has(cat.id);
      const held = cat.actualValue !== 0;
      return (
        <li key={cat.id} role="treeitem" aria-expanded={hasChildren ? isOpen : undefined}>
          <button
            type="button"
            disabled={!hasChildren}
            onClick={() => toggle(cat.id)}
            className={cn(
              'w-full flex items-center gap-2 min-h-[36px] pr-3 text-left text-sm',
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
          </button>
          {hasChildren && isOpen && <ul role="group">{renderNodes(cat.children, depth + 1)}</ul>}
        </li>
      );
    });

  return (
    <div className="text-sm">
      <ul role="tree" aria-label={taxonomy.name}>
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
