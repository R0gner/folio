import { useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, GripVertical } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { useReorder } from '@/hooks/useReorder';
import { dropPosition, type DropTarget, type ItemBox } from '@/lib/reorder';

function locate(rows: ItemBox[], from: number, _x: number, y: number): DropTarget {
  const { to, line } = dropPosition(rows, from, y);
  return { to, line: line === null ? null : { left: 0, top: line, length: rows[0].right, vertical: false } };
}

/**
 * An ordered list the user rearranges by the handle of each row:
 * - Drag it. All rows stay where they are and a line marks where this one will land; the list scrolls along
 *   at the edges, Escape cancels.
 * - Arrow keys on it move the row one place.
 * - Tap or click it for up and down buttons, so no move needs a drag (WCAG 2.2, 2.5.7).
 * Moves are announced to screen readers. Rows change places without an animation, so there is no motion to
 * turn off for `prefers-reduced-motion`.
 */
export function ReorderList({
  ids,
  onReorder,
  label,
  itemLabel,
  action,
  onSelect,
  rowContent,
}: {
  ids: string[];
  onReorder: (ids: string[]) => void;
  /** Accessible name of the list. */
  label: string;
  itemLabel: (id: string) => string;
  /** Control at the end of a row, e.g. a button that removes it. */
  action?: (id: string) => ReactNode;
  /** Makes the name of a row a button that opens it. */
  onSelect?: (id: string) => void;
  /** What a row shows instead of its bare name (icon, second line); `itemLabel` stays its spoken name. */
  rowContent?: (id: string) => ReactNode;
}) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLOListElement>(null);
  /** Row that shows its up and down buttons. */
  const [stepping, setStepping] = useState<string | null>(null);
  const { drag, announcement, move, startDrag, onHandleKey, endedDrag } = useReorder({ ids, onReorder, itemLabel, listRef, locate });

  return (
    <div className="relative">
      <ol ref={listRef} className="rounded-lg border border-border divide-y divide-border select-none" aria-label={label}>
        {ids.map((id, index) => {
          const name = itemLabel(id);
          return (
            <li
              key={id}
              className={cn('flex items-center gap-1 pr-1 text-sm text-fg first:rounded-t-lg last:rounded-b-lg', drag?.id === id && 'bg-accent/15')}
            >
              <button
                type="button"
                data-swipe-ignore=""
                aria-label={t('reorder.handle', { name })}
                title={t('reorder.handle', { name })}
                aria-expanded={stepping === id}
                className="flex h-9 w-8 tap:h-11 tap:w-11 shrink-0 items-center justify-center text-fg-subtle cursor-grab active:cursor-grabbing touch-none focus:outline-none focus-visible:ring-1 focus-visible:ring-accent rounded-md"
                onPointerDown={(e) => startDrag(e, id)}
                onClick={(e) => !endedDrag(e) && setStepping(stepping === id ? null : id)}
                onKeyDown={(e) => onHandleKey(e, id)}
              >
                <GripVertical className="h-4 w-4" aria-hidden="true" />
              </button>
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(id)}
                  className="flex min-h-12 flex-1 min-w-0 items-center justify-between gap-2 rounded-md pr-2 text-left font-medium cursor-pointer select-text hover:text-accent focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  {rowContent ? rowContent(id) : <span className="flex-1 truncate">{name}</span>}
                  <ChevronRight className="h-4 w-4 shrink-0 text-fg-subtle" aria-hidden="true" />
                </button>
              ) : (
                <span className="flex-1 min-w-0 truncate">{name}</span>
              )}
              {stepping === id && (
                <>
                  <StepButton label={t('reorder.up', { name })} end={index === 0} onStep={() => move(id, index - 1)}>
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </StepButton>
                  <StepButton label={t('reorder.down', { name })} end={index === ids.length - 1} onStep={() => move(id, index + 1)}>
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </StepButton>
                </>
              )}
              {action?.(id)}
            </li>
          );
        })}
      </ol>
      {drag?.line && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 h-0.5 -translate-y-1/2 rounded-full bg-accent"
          style={{ top: drag.line.top }}
        />
      )}
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}

/** `end`: no place left in that direction. Stays focusable: a disabled button would drop the keyboard focus. */
function StepButton({ label, end, onStep, children }: { label: string; end: boolean; onStep: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="iconSm" aria-label={label} title={label} aria-disabled={end} className="aria-disabled:opacity-50" onClick={onStep}>
      {children}
    </Button>
  );
}
