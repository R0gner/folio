import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { edgeScrollSpeed, moveItem, type DropTarget, type ItemBox } from '@/lib/reorder';

/** Pointer travel (px) that turns a press into a drag. */
const DRAG_THRESHOLD = 5;

function scrollParent(el: Element): Element {
  for (let n = el.parentElement; n; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
  }
  return document.documentElement;
}

export interface Reorder {
  drag: { id: string; line: DropTarget['line'] } | null;
  /** For a `role="status"` element: what a move did. */
  announcement: string;
  move: (id: string, to: number) => void;
  /** `onPointerDown` of what an item is dragged by. */
  startDrag: (e: PointerEvent<HTMLElement>, id: string) => void;
  /** `onKeyDown` of an item's handle: arrow keys move it one place. */
  onHandleKey: (e: KeyboardEvent, id: string) => void;
  /** Whether a click ends a drag and is no press. One by keyboard or a screen reader never does. */
  endedDrag: (e: { detail: number }) => boolean;
}

/**
 * Rearranging the children of `listRef` (one per id, in order) by dragging or by keyboard: all items stay where
 * they are and a line marks where the dragged one lands, the page scrolls along at the edges, Escape cancels.
 * `locate` says where a pointer position drops, so that lists and grids share the rest.
 */
export function useReorder({
  ids,
  onReorder,
  itemLabel,
  listRef,
  locate,
}: {
  ids: string[];
  onReorder: (ids: string[]) => void;
  itemLabel: (id: string) => string;
  listRef: RefObject<HTMLElement | null>;
  locate: (boxes: ItemBox[], from: number, x: number, y: number) => DropTarget;
}): Reorder {
  const { t } = useTranslation();
  const [drag, setDrag] = useState<Reorder['drag']>(null);
  const [announcement, setAnnouncement] = useState('');
  const cancelDrag = useRef<(() => void) | null>(null);
  /** Whether the last press became a drag; its closing click is not a tap. */
  const dragged = useRef(false);

  // A drag works with the items it started on: end it when they change or the list goes away.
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

  const startDrag = (e: PointerEvent<HTMLElement>, id: string) => {
    const list = listRef.current;
    if (!list || e.button !== 0 || cancelDrag.current) return;
    dragged.current = false;
    const grip: HTMLElement = e.currentTarget;
    const { pointerId, clientX: startX, clientY: startY } = e;
    const from = ids.indexOf(id);
    const scroller = scrollParent(list);
    const origin = list.getBoundingClientRect();
    const boxes = Array.from(list.children, (el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return { left: left - origin.left, right: right - origin.left, top: top - origin.top, bottom: bottom - origin.top };
    });
    const listeners = new AbortController();
    let x = startX;
    let y = startY;
    let to = from;
    let frame = 0;
    let lastFrame = 0;

    const follow = () => {
      const { left, top } = list.getBoundingClientRect();
      const drop = locate(boxes, from, x - left, y - top);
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
      // A drag by finger has no closing click: the next press starts afresh, also where nothing can be dragged.
      if (dragged.current) window.addEventListener('pointerdown', () => (dragged.current = false), { capture: true, once: true });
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
      x = ev.clientX;
      y = ev.clientY;
      if (dragged.current || Math.hypot(x - startX, y - startY) < DRAG_THRESHOLD) return;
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
    const step = /^Arrow(Up|Left)$/.test(e.key) ? -1 : /^Arrow(Down|Right)$/.test(e.key) ? 1 : 0;
    if (!step) return;
    e.preventDefault();
    move(id, ids.indexOf(id) + step);
  };

  return { drag, announcement, move, startDrag, onHandleKey, endedDrag: (e) => e.detail !== 0 && dragged.current };
}
