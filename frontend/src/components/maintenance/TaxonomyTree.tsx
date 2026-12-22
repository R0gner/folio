import { useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { StructureCategory } from '@/api/types';
import { Button } from '@/components/ui/Button';
import { EmptyState, MutationError } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { FROM_TABLET } from '@/lib/breakpoints';
import { cn } from '@/lib/cn';
import {
  canDropCategory,
  computeCategoryMove,
  defaultCollapsedIds,
  filterCategories,
  siblingsOf,
  toPercent,
  TOP_LEVEL,
  type DropPosition,
  type FlatCategory,
} from '@/lib/taxonomyForm';

interface DropTarget {
  id: string;
  position: DropPosition;
}

export interface TaxonomyTreeProps {
  taxonomyId: string;
  root: readonly StructureCategory[];
  flat: readonly FlatCategory[];
  /** Optimistically hidden category IDs (pending undo-delete). */
  hiddenIds?: ReadonlySet<string>;
  selectedCategoryId?: string;
  readOnly: boolean;
  /** Number of active securities/accounts not yet assigned to any category in this taxonomy. */
  unassignedCount: number;
  moveError?: { isError: boolean; error: unknown };
  onSelect: (categoryId: string) => void;
  onAddChild: (parentId: string) => void;
  onRequestDelete: (entry: FlatCategory) => void;
  onMove: (categoryId: string, parentId: string, position: number) => void;
  onOpenQuickAssign: () => void;
  onSort: () => void;
}

/**
 * Interactive collapsible drag-and-drop category tree for the Concept A classification mask:
 * - Instant search filtering preserving ancestor hierarchy
 * - Expand/collapse nodes (plus Expand/Collapse all for nested trees)
 * - Direct HTML5 drag-and-drop reordering & reparenting with visual drop indicators + keyboard fallback
 * - Desktop hover quick actions (+ subcategory, delete) & mobile swipe-left-to-delete
 * - Bottom bar surfacing unassigned securities & cash accounts for batch assignment
 */
export function TaxonomyTree({
  taxonomyId,
  root,
  flat,
  hiddenIds,
  selectedCategoryId,
  readOnly,
  unassignedCount,
  moveError,
  onSelect,
  onAddChild,
  onRequestDelete,
  onMove,
  onOpenQuickAssign,
  onSort,
}: TaxonomyTreeProps) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const fromTablet = useMediaQuery(FROM_TABLET);

  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(() => defaultCollapsedIds(flat));
  const lastTaxonomyRef = useRef(taxonomyId);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

  // Reset collapse state and search when switching to another taxonomy.
  useEffect(() => {
    if (lastTaxonomyRef.current !== taxonomyId) {
      lastTaxonomyRef.current = taxonomyId;
      setSearch('');
      setCollapsed(defaultCollapsedIds(flat));
    }
  }, [taxonomyId, flat]);

  // Ensure the selected category's ancestors are expanded so the active node stays visible.
  useEffect(() => {
    if (!selectedCategoryId) return;
    const byId = new Map(flat.map((c) => [c.node.id, c]));
    let cur = byId.get(selectedCategoryId);
    const ancestorsToOpen: string[] = [];
    while (cur && cur.parentId !== TOP_LEVEL) {
      ancestorsToOpen.push(cur.parentId);
      cur = byId.get(cur.parentId);
    }
    if (ancestorsToOpen.length === 0) return;
    setCollapsed((prev) => {
      if (ancestorsToOpen.every((id) => !prev.has(id))) return prev;
      const next = new Set(prev);
      for (const id of ancestorsToOpen) next.delete(id);
      return next;
    });
  }, [selectedCategoryId, flat]);

  const activeFlat = useMemo(
    () => (hiddenIds && hiddenIds.size > 0 ? flat.filter((c) => !hiddenIds.has(c.node.id)) : flat),
    [flat, hiddenIds],
  );
  const visible = useMemo(() => filterCategories(activeFlat, search, collapsed), [activeFlat, search, collapsed]);
  const isFiltering = search.trim().length > 0;
  const collapsibleIds = useMemo(() => activeFlat.filter((c) => c.hasChildren).map((c) => c.node.id), [activeFlat]);
  const allCollapsed = collapsibleIds.length > 0 && collapsibleIds.every((id) => collapsed.has(id));

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    setCollapsed(allCollapsed ? new Set() : new Set(collapsibleIds));
  };

  const handleDragStart = (e: DragEvent<HTMLElement>, id: string) => {
    if (readOnly || isFiltering) {
      e.preventDefault();
      return;
    }
    setDraggedId(id);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (e: DragEvent<HTMLElement>, targetId: string) => {
    if (!draggedId || readOnly || isFiltering) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
    const position: DropPosition = ratio < 0.28 ? 'before' : ratio > 0.72 ? 'after' : 'inside';
    if (!canDropCategory(flat, root, draggedId, targetId, position)) {
      if (dropTarget?.id === targetId) setDropTarget(null);
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropTarget?.id !== targetId || dropTarget.position !== position) {
      setDropTarget({ id: targetId, position });
    }
  };

  const handleDrop = (e: DragEvent<HTMLElement>, targetId: string) => {
    e.preventDefault();
    if (!draggedId || !dropTarget || dropTarget.id !== targetId) {
      setDraggedId(null);
      setDropTarget(null);
      return;
    }
    const move = computeCategoryMove(flat, root, draggedId, targetId, dropTarget.position);
    setDraggedId(null);
    setDropTarget(null);
    if (move) {
      // Expand the target node if we reparented inside it so the moved category stays visible.
      if (move.parentId !== TOP_LEVEL) {
        setCollapsed((prev) => {
          if (!prev.has(move.parentId)) return prev;
          const next = new Set(prev);
          next.delete(move.parentId);
          return next;
        });
      }
      onMove(draggedId, move.parentId, move.position);
    }
  };

  const handleDragEnd = () => {
    setDraggedId(null);
    setDropTarget(null);
  };

  const handleReorderKeyDown = (e: KeyboardEvent<HTMLButtonElement>, item: FlatCategory) => {
    if (readOnly || isFiltering) return;
    const siblings = siblingsOf(flat, root, item.parentId);
    if (e.key === 'ArrowUp' && item.index > 0) {
      e.preventDefault();
      onMove(item.node.id, item.parentId, item.index - 1);
    } else if (e.key === 'ArrowDown' && item.index < siblings.length - 1) {
      e.preventDefault();
      onMove(item.node.id, item.parentId, item.index + 1);
    } else if (e.key === 'ArrowRight' && item.index > 0) {
      // Indent into the previous sibling.
      e.preventDefault();
      const prevSibling = siblings[item.index - 1];
      setCollapsed((prev) => {
        if (!prev.has(prevSibling.id)) return prev;
        const next = new Set(prev);
        next.delete(prevSibling.id);
        return next;
      });
      onMove(item.node.id, prevSibling.id, prevSibling.children.length);
    } else if (e.key === 'ArrowLeft' && item.parentId !== TOP_LEVEL) {
      // Outdent to the parent's parent, right after the current parent.
      e.preventDefault();
      const parentEntry = flat.find((c) => c.node.id === item.parentId);
      if (!parentEntry) return;
      onMove(item.node.id, parentEntry.parentId, parentEntry.index + 1);
    }
  };

  const countLabel = isFiltering
    ? t('data.taxonomies.filteredCount', { shown: visible.length, total: activeFlat.length })
    : t('data.taxonomies.categoryCount', { count: activeFlat.length });

  return (
    <div className="flex flex-col">
      {/* Tree toolbar: search + count + expand/collapse all */}
      <div className="flex items-center gap-2 border-b border-border px-3 py-2.5">
        <SearchInput
          value={search}
          onValueChange={setSearch}
          label={t('data.taxonomies.filterPlaceholder')}
          className="flex-1 min-w-0"
        />
        {collapsibleIds.length > 0 && !isFiltering && (
          <Button
            type="button"
            variant="ghost"
            size="iconSm"
            onClick={toggleAll}
            aria-label={allCollapsed ? t('data.taxonomies.expandAll') : t('data.taxonomies.collapseAll')}
            title={allCollapsed ? t('data.taxonomies.expandAll') : t('data.taxonomies.collapseAll')}
            className="shrink-0"
          >
            {allCollapsed ? (
              <ChevronsUpDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronsDownUp className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>
        )}
        {activeFlat.length > 1 && !readOnly && !isFiltering && (
          <Button
            type="button"
            variant="ghost"
            size="iconSm"
            onClick={onSort}
            aria-label={t('data.taxonomies.sortTitle')}
            title={t('data.taxonomies.sortTitle')}
            className="shrink-0"
          >
            <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
          </Button>
        )}
      </div>

      {activeFlat.length > 0 && (
        <div className="flex items-center justify-between px-3.5 py-1.5 text-[11px] font-medium text-fg-muted border-b border-border/60 bg-surface-subtle/50 tabular-nums">
          <span>{countLabel}</span>
          {!readOnly && !isFiltering && (
            <span className="hidden lg:inline text-fg-subtle">{t('data.taxonomies.dragHint')}</span>
          )}
        </div>
      )}

      {moveError?.isError && (
        <div className="px-3 pt-2.5">
          <MutationError mutation={moveError} />
        </div>
      )}

      {/* Category tree rows */}
      {activeFlat.length === 0 ? (
        <EmptyState title={t('data.taxonomies.noCategories')} />
      ) : visible.length === 0 ? (
        <EmptyState title={t('data.taxonomies.noFilterMatch')} />
      ) : (
        <ul className="divide-y divide-border/60">
          {visible.map((item, index) => {
            const isSelected = item.node.id === selectedCategoryId;
            const isCollapsed = collapsed.has(item.node.id) && !isFiltering;
            const isDragging = draggedId === item.node.id;
            const drop = dropTarget?.id === item.node.id ? dropTarget.position : null;
            const indentPx = Math.min(item.depth, fromTablet ? 5 : 3) * (fromTablet ? 16 : 14);
            const assignmentCount = item.node.assignments.length;
            const subCount = item.node.children.length;
            const weightText = `${toPercent(item.node.weight, locale)} %`;
            const mobileMetaParts: string[] = [];
            if (subCount > 0) mobileMetaParts.push(t('data.taxonomies.subCountShort', { count: subCount }));
            if (assignmentCount > 0) mobileMetaParts.push(t('data.taxonomies.vehicleCountShort', { count: assignmentCount }));

            const rowContent = (
              <div
                draggable={!readOnly && !isFiltering}
                onDragStart={(e) => handleDragStart(e, item.node.id)}
                onDragOver={(e) => handleDragOver(e, item.node.id)}
                onDrop={(e) => handleDrop(e, item.node.id)}
                onDragEnd={handleDragEnd}
                className={cn(
                  'group/row relative flex items-center gap-1 pr-2 md:pr-2.5 min-h-[48px] md:min-h-[42px] transition-colors',
                  isSelected ? 'bg-accent/10' : 'hover:bg-surface-hover',
                  isDragging && 'opacity-45',
                  drop === 'inside' && 'ring-2 ring-inset ring-accent bg-accent/12',
                )}
                style={{ paddingLeft: `${8 + indentPx}px` }}
              >
                {/* Drop indicator line (before / after) */}
                {drop === 'before' && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2 top-0 h-0.5 bg-accent rounded-full z-10 before:absolute before:-left-1 before:-top-[3px] before:h-2 before:w-2 before:rounded-full before:bg-accent"
                  />
                )}
                {drop === 'after' && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2 bottom-0 h-0.5 bg-accent rounded-full z-10 before:absolute before:-left-1 before:-top-[3px] before:h-2 before:w-2 before:rounded-full before:bg-accent"
                  />
                )}

                {/* Active left bar */}
                {isSelected && (
                  <span aria-hidden="true" className="absolute left-0 top-1.5 bottom-1.5 w-0.5 rounded-r bg-accent" />
                )}

                {/* Drag handle (desktop + keyboard reorder) */}
                {!readOnly && !isFiltering && (
                  <button
                    type="button"
                    aria-label={t('data.taxonomies.reorderHandle', { name: item.node.name })}
                    title={t('data.taxonomies.reorderHint')}
                    onKeyDown={(e) => handleReorderKeyDown(e, item)}
                    className="hidden md:inline-flex h-7 w-5 tap:h-11 tap:w-11 shrink-0 items-center justify-center rounded text-fg-subtle opacity-60 hover:opacity-100 hover:text-fg hover:bg-surface-hover cursor-grab active:cursor-grabbing focus:outline-none focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}

                {/* Collapse / expand toggle (sibling button — never nested inside row select button) */}
                {item.hasChildren ? (
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    aria-label={
                      isCollapsed
                        ? t('data.taxonomies.expandCategory', { name: item.node.name })
                        : t('data.taxonomies.collapseCategory', { name: item.node.name })
                    }
                    onClick={() => toggleCollapse(item.node.id)}
                    className="inline-flex h-7 w-7 tap:h-11 tap:w-11 shrink-0 items-center justify-center rounded-md text-fg-muted hover:text-fg hover:bg-surface-hover cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                  >
                    {isCollapsed ? (
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                ) : (
                  <span aria-hidden="true" className="w-7 tap:w-11 shrink-0" />
                )}

                {/* Main selectable category button */}
                <button
                  type="button"
                  aria-current={isSelected ? 'true' : undefined}
                  onClick={() => onSelect(item.node.id)}
                  className="flex flex-1 min-w-0 items-center justify-between gap-2 py-2 tap:min-h-11 text-left cursor-pointer rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      aria-hidden="true"
                      className="h-2.5 w-2.5 rounded-full shrink-0 ring-1 ring-inset ring-black/15 dark:ring-white/20"
                      style={{ backgroundColor: item.node.color ?? 'var(--color-border-strong)' }}
                    />
                    <span className="min-w-0">
                      <span
                        className={cn(
                          'block truncate text-sm',
                          isSelected ? 'font-semibold text-fg' : 'font-medium text-fg',
                        )}
                      >
                        {item.node.name}
                      </span>
                      {mobileMetaParts.length > 0 && (
                        <span className="block md:hidden text-[11px] text-fg-muted truncate tabular-nums">
                          {mobileMetaParts.join(' · ')}
                        </span>
                      )}
                    </span>
                  </span>

                  <span className="flex items-center gap-1.5 shrink-0">
                    {assignmentCount > 0 && (
                      <span className="hidden md:inline text-[11px] text-fg-muted tabular-nums">
                        {t('data.taxonomies.vehicleCountShort', { count: assignmentCount })}
                      </span>
                    )}
                    <span
                      className={cn(
                        'inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums',
                        isSelected
                          ? 'bg-surface text-fg border border-border-strong'
                          : item.node.weight > 0
                            ? 'bg-surface-hover text-fg-muted'
                            : 'text-fg-subtle',
                      )}
                    >
                      {weightText}
                    </span>
                    <ChevronRight className="h-4 w-4 text-fg-subtle md:hidden shrink-0" aria-hidden="true" />
                  </span>
                </button>

                {/* Desktop hover quick actions (+ subcategory, delete) */}
                {!readOnly && (
                  <div className="hidden md:flex items-center gap-0.5 shrink-0 opacity-0 group-hover/row:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100 transition-opacity">
                    <Button
                      type="button"
                      variant="ghost"
                      size="iconSm"
                      onClick={() => onAddChild(item.node.id)}
                      aria-label={t('data.taxonomies.addSubcategoryFor', { name: item.node.name })}
                      title={t('data.taxonomies.addSubcategory')}
                      className="md:h-7 md:w-7 tap:h-11 tap:w-11"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      size="iconSm"
                      onClick={() => onRequestDelete(item)}
                      aria-label={t('data.taxonomies.deleteCategoryFor', { name: item.node.name })}
                      title={t('data.delete')}
                      className="md:h-7 md:w-7 tap:h-11 tap:w-11"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>
            );

            // Include parent + index so duplicate PP category IDs (e.g. sample.xml regions) never leave stale DOM rows.
            const rowKey = `${item.parentId}:${item.node.id}:${index}`;
            return !fromTablet && !readOnly ? (
              <SwipeTreeRow
                key={rowKey}
                deleteLabel={t('data.taxonomies.deleteCategoryFor', { name: item.node.name })}
                onSwipeDelete={() => onRequestDelete(item)}
              >
                {rowContent}
              </SwipeTreeRow>
            ) : (
              <li key={rowKey}>{rowContent}</li>
            );
          })}
        </ul>
      )}

      {/* Unassigned securities & accounts bar at the bottom of the tree */}
      {unassignedCount > 0 && activeFlat.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-border bg-surface-subtle/60 px-3.5 py-2.5 text-xs">
          <span className="text-fg-muted tabular-nums">
            {t('data.taxonomies.unassignedBanner', { count: unassignedCount })}
          </span>
          {!readOnly && (
            <Button type="button" variant="ghost" size="sm" onClick={onOpenQuickAssign} className="text-accent hover:text-accent shrink-0 -mr-1.5">
              {t('data.taxonomies.quickAssign')}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Mobile swipe-left-to-delete wrapper matching `PagedList`'s `SwipeRow` ergonomics:
 * reveals `bg-negative-solid text-negative-fg` behind the row and snaps back cleanly before
 * invoking `onSwipeDelete` (which either optimistically hides empty categories with an undo
 * Snackbar or opens `ConfirmDialog` for categories with subcategories/assignments).
 */
function SwipeTreeRow({
  deleteLabel,
  onSwipeDelete,
  children,
}: {
  deleteLabel: string;
  onSwipeDelete: () => void;
  children: ReactNode;
}) {
  const rowRef = useRef<HTMLLIElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const drag = useRef({ x0: 0, y0: 0, dx: 0, mode: null as 'h' | 'v' | null });

  const setX = (x: number, animate: boolean) => {
    const el = contentRef.current;
    if (!el) return;
    el.style.transition = animate ? 'transform 180ms cubic-bezier(0.32, 0.72, 0, 1)' : 'none';
    el.style.transform = x ? `translateX(${x}px)` : '';
  };

  return (
    <li
      ref={rowRef}
      data-swipe-ignore=""
      className="relative overflow-hidden touch-pan-y"
      onTouchStart={(e) => {
        drag.current = { x0: e.touches[0].clientX, y0: e.touches[0].clientY, dx: 0, mode: null };
      }}
      onTouchMove={(e) => {
        const d = drag.current;
        const dx = e.touches[0].clientX - d.x0;
        const dy = e.touches[0].clientY - d.y0;
        if (!d.mode && Math.max(Math.abs(dx), Math.abs(dy)) > 8) d.mode = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
        if (d.mode !== 'h') return;
        d.dx = Math.min(0, dx);
        setX(d.dx, false);
      }}
      onTouchEnd={() => {
        const d = drag.current;
        if (d.mode !== 'h') return;
        const width = rowRef.current?.offsetWidth ?? 1;
        setX(0, true);
        if (-d.dx > width * 0.36) {
          onSwipeDelete();
        }
      }}
      onClickCapture={(e) => {
        if (drag.current.mode === 'h') {
          e.stopPropagation();
          e.preventDefault();
          drag.current.mode = null;
        }
      }}
    >
      <div
        className="absolute inset-0 flex items-center justify-end pr-6 bg-negative-solid text-negative-fg"
        aria-hidden="true"
      >
        <Trash2 className="h-5 w-5" />
      </div>
      <div ref={contentRef} aria-description={deleteLabel} className="relative bg-surface">
        {children}
      </div>
    </li>
  );
}
