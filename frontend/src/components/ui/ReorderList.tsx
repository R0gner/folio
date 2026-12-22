import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ChevronRight, GripVertical } from 'lucide-react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';
import { dropPosition, edgeScrollSpeed, moveItem } from '@/lib/reorder';

/** Pointer travel (px) that turns a press on the handle into a drag. */
const DRAG_THRESHOLD = 5;

function scrollParent(el: Element): Element {
  for (let n = el.parentElement; n; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
  }
  return document.documentElement;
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
}) {
  const { t } = useTranslation();
  const listRef = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ id: string; line: number | null } | null>(null);
  /** Row that shows its up and down buttons. */
  const [stepping, setStepping] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const cancelDrag = useRef<(() => void) | null>(null);
  /** Whether the last press became a drag; its closing click is not a tap on the handle. */
  const dragged = useRef(false);

  // A drag works with the rows it started on: end it when they change or the list goes away.
  const order = ids.join();
  useEffect(() => () => cancelDrag.current?.(), [order]);

  const announce = (key: 'moved' | 'cancelled', id: string, index: number) =>
    setAnnouncement(t(`reorder.${key}`, { name: itemLabel(id), position: index + 1, count: ids.length }));

  const move = (id: string, to: number) => {
    const next = moveItem(ids, ids.indexOf(id), to);
    if (next === ids) return;
    // Render now: the row has to be in its new place to be scrolled into view.
    flushSync(() => onReorder(next));
    listRef.current?.children[to]?.scrollIntoView({ block: 'nearest' });
    announce('moved', id, to);
  };

  const startDrag = (e: PointerEvent<HTMLButtonElement>, id: string) => {
    const list = listRef.current;
    if (!list || e.button !== 0 || cancelDrag.current) return;
    dragged.current = false;
    const grip: HTMLButtonElement = e.currentTarget;
    const { pointerId, clientY: startY } = e;
    const from = ids.indexOf(id);
    const scroller = scrollParent(list);
    const startTop = list.getBoundingClientRect().top;
    const rows = Array.from(list.children, (el) => {
      const { top, bottom } = el.getBoundingClientRect();
      return { top: top - startTop, bottom: bottom - startTop };
    });
    const listeners = new AbortController();
    let y = startY;
    let to = from;
    let frame = 0;
    let lastFrame = 0;

    const follow = () => {
      const drop = dropPosition(rows, from, y - list.getBoundingClientRect().top);
      if (drop.to !== to) setDrag({ id, line: drop.line });
      to = drop.to;
    };
    const onFrame = (now: number) => {
      const view = scroller.getBoundingClientRect();
      const top = Math.max(view.top, 0);
      const bottom = Math.min(view.bottom, window.innerHeight);
      const box = list.getBoundingClientRect();
      const speed = edgeScrollSpeed(y, top, bottom);
      // Only the way the pointer went, and only while the list goes on there.
      if (speed < 0 ? y < startY && box.top < top : y > startY && box.bottom > bottom) {
        scroller.scrollTop += (speed * Math.min(now - lastFrame, 50)) / 1000;
      }
      lastFrame = now;
      follow();
      frame = requestAnimationFrame(onFrame);
    };
    const end = () => {
      listeners.abort();
      cancelAnimationFrame(frame);
      cancelDrag.current = null;
      setDrag(null);
    };
    const cancel = () => {
      end();
      if (dragged.current) announce('cancelled', id, from);
    };

    grip.setPointerCapture(pointerId);
    cancelDrag.current = cancel;
    const on = { signal: listeners.signal };
    grip.addEventListener('pointermove', (ev) => {
      if (ev.pointerId !== pointerId) return;
      y = ev.clientY;
      if (dragged.current || Math.abs(y - startY) < DRAG_THRESHOLD) return;
      dragged.current = true;
      setDrag({ id, line: null });
      lastFrame = performance.now();
      frame = requestAnimationFrame(onFrame);
    }, on);
    grip.addEventListener('pointerup', (ev) => {
      if (ev.pointerId !== pointerId) return;
      if (dragged.current) follow();
      end();
      move(id, to);
    }, on);
    grip.addEventListener('pointercancel', (ev) => ev.pointerId === pointerId && cancel(), on);
    // Before the dialog around the list sees the key: Escape ends the drag, not the dialog.
    window.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Escape' || !dragged.current) return;
      ev.stopPropagation();
      cancel();
    }, { ...on, capture: true });
  };

  const onHandleKey = (e: KeyboardEvent, id: string) => {
    const step = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    move(id, ids.indexOf(id) + step);
  };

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
                // Pressed by keyboard or a screen reader, a click has no pointer before it (`detail` 0).
                onClick={(e) => (e.detail === 0 || !dragged.current) && setStepping(stepping === id ? null : id)}
                onKeyDown={(e) => onHandleKey(e, id)}
              >
                <GripVertical className="h-4 w-4" aria-hidden="true" />
              </button>
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(id)}
                  className="flex h-12 flex-1 min-w-0 items-center justify-between gap-2 rounded-md pr-2 text-left font-medium cursor-pointer select-text hover:text-accent focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
                >
                  <span className="truncate">{name}</span>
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
      {drag && drag.line !== null && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 h-0.5 -translate-y-1/2 rounded-full bg-accent"
          style={{ top: drag.line }}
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
