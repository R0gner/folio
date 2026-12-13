import { useEffect, useRef, type CSSProperties } from 'react';
import { ChevronRight } from 'lucide-react';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPercent } from '@/lib/format';
import { suppressNextClick } from '@/lib/suppressClick';
import { CHART_PALETTE } from './chartTheme';
import type { DonutSliceInput } from './DonutChart';

export interface DonutLegendItem extends DonutSliceInput {
  /** Whether a tap opens something (drill-down, security page); otherwise the row is display only. */
  clickable: boolean;
}

const LONG_PRESS_MS = 200;
const MOVE_CANCEL_PX = 8;
/** Distance from the list's top/bottom edge where scrubbing starts to scroll it. */
const EDGE_PX = 32;
const MAX_SPEED = 14;

/**
 * Legend of a `DonutChart`, linked through `activeId`: hovering a row (or long-press scrubbing up and
 * down the list on touch screens, which then doesn't scroll the page; near or past the list's edge it
 * scrolls on by itself) emphasizes its slice, and the
 * slice under the pointer highlights its row.
 */
export function DonutLegend<T extends DonutLegendItem>({
  items,
  currency,
  activeId,
  onActiveChange,
  onSelect,
  columns = 1,
  className,
}: {
  items: T[];
  currency: string;
  activeId: string | null;
  onActiveChange: (id: string | null) => void;
  onSelect: (item: T) => void;
  /** 2 lays the rows out in two columns where the legend is wide enough, filled top to bottom like the ring. */
  columns?: 1 | 2;
  className?: string;
}) {
  const { locale } = usePortfolio();
  const listRef = useRef<HTMLDivElement | null>(null);
  const onActiveChangeRef = useRef(onActiveChange);
  useEffect(() => {
    onActiveChangeRef.current = onActiveChange;
  }, [onActiveChange]);

  // Keep the active row visible inside the scrolling list (e.g. while hovering the ring).
  useEffect(() => {
    const list = listRef.current;
    if (!list || !activeId) return;
    const row = list.querySelector<HTMLElement>(`[data-slice-id="${CSS.escape(activeId)}"]`);
    if (!row) return;
    const top = row.offsetTop - list.offsetTop;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top + row.offsetHeight - list.clientHeight;
    }
  }, [activeId]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let scrubbing = false;
    let startX = 0;
    let startY = 0;
    let fingerX = 0;
    let fingerY = 0;
    let frame = 0;

    // The row at the finger, clamped into the list so dragging past its edge picks the edge row.
    const pick = () => {
      const rect = list.getBoundingClientRect();
      const y = Math.min(Math.max(fingerY, rect.top + 4), rect.bottom - 4);
      const x = Math.min(Math.max(fingerX, rect.left + 4), rect.right - 4);
      const id =
        (document.elementFromPoint(x, y)?.closest('[data-slice-id]') as HTMLElement | null)?.dataset.sliceId ?? null;
      if (id) onActiveChangeRef.current(id);
    };
    // Near or past the top/bottom edge the list keeps scrolling while scrubbing, faster the further out.
    const autoScroll = () => {
      frame = 0;
      if (!scrubbing) return;
      const rect = list.getBoundingClientRect();
      const depth =
        fingerY > rect.bottom - EDGE_PX ? fingerY - (rect.bottom - EDGE_PX) : fingerY < rect.top + EDGE_PX ? fingerY - (rect.top + EDGE_PX) : 0;
      if (depth === 0) return;
      const before = list.scrollTop;
      list.scrollTop += Math.max(-MAX_SPEED, Math.min(MAX_SPEED, depth * 0.25));
      if (list.scrollTop !== before) pick();
      frame = requestAnimationFrame(autoScroll);
    };
    const clearTimer = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };
    const onStart = (e: TouchEvent) => {
      clearTimer();
      if (e.touches.length !== 1) return;
      startX = fingerX = e.touches[0].clientX;
      startY = fingerY = e.touches[0].clientY;
      timer = setTimeout(() => {
        scrubbing = true;
        navigator.vibrate?.(10);
        pick();
      }, LONG_PRESS_MS);
    };
    const onMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;
      fingerX = touch.clientX;
      fingerY = touch.clientY;
      if (!scrubbing) {
        if (Math.abs(fingerX - startX) > MOVE_CANCEL_PX || Math.abs(fingerY - startY) > MOVE_CANCEL_PX) {
          clearTimer();
        }
        return;
      }
      e.preventDefault();
      pick();
      if (!frame) frame = requestAnimationFrame(autoScroll);
    };
    const onEnd = () => {
      clearTimer();
      cancelAnimationFrame(frame);
      frame = 0;
      if (!scrubbing) return;
      scrubbing = false;
      suppressNextClick('touch');
      onActiveChangeRef.current(null);
    };
    list.addEventListener('touchstart', onStart, { passive: true });
    list.addEventListener('touchmove', onMove, { passive: false });
    list.addEventListener('touchend', onEnd, { passive: true });
    list.addEventListener('touchcancel', onEnd, { passive: true });
    return () => {
      clearTimer();
      cancelAnimationFrame(frame);
      list.removeEventListener('touchstart', onStart);
      list.removeEventListener('touchmove', onMove);
      list.removeEventListener('touchend', onEnd);
      list.removeEventListener('touchcancel', onEnd);
    };
  }, []);

  return (
    // Columns and the value column follow the legend's own width (container queries), not the viewport:
    // next to an open category tree or in a narrow card the names keep their room.
    <div
      ref={listRef}
      onPointerLeave={(e) => e.pointerType === 'mouse' && onActiveChange(null)}
      className={cn('@container overflow-y-auto', className)}
    >
      <ul
        className={cn(
          'divide-y divide-border/60',
          columns === 2 &&
            'lg:@2xl:grid lg:@2xl:grid-flow-col lg:@2xl:grid-cols-2 lg:@2xl:grid-rows-[repeat(var(--legend-rows),auto)] lg:@2xl:gap-x-10 lg:@2xl:divide-y-0',
        )}
        style={{ '--legend-rows': Math.ceil(items.length / 2) } as CSSProperties}
      >
        {items.map((item, idx) => (
          <li key={item.id} data-slice-id={item.id} className="@container">
            <button
              type="button"
              disabled={!item.clickable}
              onClick={() => onSelect(item)}
              onPointerEnter={(e) => e.pointerType === 'mouse' && onActiveChange(item.id)}
              className={cn(
                'w-full flex items-center justify-between gap-2 min-h-[40px] max-md:min-h-11 py-1.5 px-1.5 rounded-lg text-left text-xs transition-colors',
                item.clickable ? 'cursor-pointer' : 'cursor-default',
                item.id === activeId && 'bg-surface-hover',
              )}
            >
              <span className="flex items-center gap-2 min-w-0 flex-1">
                <span
                  className="h-2.5 w-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: item.color || CHART_PALETTE[idx % CHART_PALETTE.length] }}
                />
                <span className="truncate text-fg font-medium text-sm">{item.name}</span>
              </span>
              <span className="flex items-center gap-2 shrink-0">
                <span className="tabular-nums text-fg-muted hidden sm:@xs:inline">
                  {formatCurrency(item.value, currency, locale)}
                </span>
                <span className={cn('tabular-nums font-semibold w-14 text-right', (item.weight ?? 0) < 0 ? 'text-negative' : 'text-fg')}>
                  {formatPercent(item.weight, locale, { isRatio: true, fractionDigits: 1 })}
                </span>
                {item.clickable ? (
                  <ChevronRight className="h-3.5 w-3.5 text-fg-subtle shrink-0" aria-hidden="true" />
                ) : (
                  <span className="w-3.5 shrink-0" aria-hidden="true" />
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
