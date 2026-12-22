/** Top and bottom edge of a row, measured from the top of its list. */
export interface RowExtent {
  top: number;
  bottom: number;
}

/** `list` with the item at index `from` moved to index `to`; `list` itself when that changes nothing. */
export function moveItem<T>(list: T[], from: number, to: number): T[] {
  if (from === to || !(from in list) || !(to in list)) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/**
 * Where the row dragged from index `from` lands when it is dropped at height `y`: its new index and the
 * height of the gap it goes into (null: it stays where it is). A row counts as passed from its middle on.
 */
export function dropPosition(rows: RowExtent[], from: number, y: number): { to: number; line: number | null } {
  const gap = rows.filter((r) => y > (r.top + r.bottom) / 2).length;
  const to = gap > from ? gap - 1 : gap;
  if (to === from) return { to, line: null };
  return { to, line: gap === 0 ? rows[0].top : rows[gap - 1].bottom };
}

const EDGE = 48;

/** Scroll speed (px/s, negative = up) while a drag is held at `y` near an edge of the visible area; faster further out. */
export function edgeScrollSpeed(y: number, top: number, bottom: number): number {
  const zone = Math.min(EDGE, (bottom - top) / 4);
  const above = top + zone - y;
  const below = y - (bottom - zone);
  const depth = Math.min(Math.max(above, below) / zone, 1);
  if (depth <= 0) return 0;
  return (above > below ? -1 : 1) * (240 + 660 * depth);
}

/** Where a dragged item lands: its new index and the line that marks the gap (null: it stays where it is). */
export interface DropTarget {
  to: number;
  line: { left: number; top: number; length: number; vertical: boolean } | null;
}

/** An item's box, measured from the top left corner of its container. */
export interface ItemBox extends RowExtent {
  left: number;
  right: number;
}

/**
 * `dropPosition` for items that stand side by side: the row under the pointer, then the gap between its items. An
 * item alone in its row is passed from its middle down, like a list row; others from their middle to the right.
 */
export function gridDropPosition(boxes: ItemBox[], from: number, x: number, y: number): DropTarget {
  const rows: number[][] = [];
  boxes.forEach((box, i) => {
    const row = rows.at(-1);
    if (row && Math.abs(boxes[row[0]].top - box.top) < 1) row.push(i);
    else rows.push([i]);
  });
  const row = rows.find((r) => y <= boxes[r[0]].bottom) ?? rows[rows.length - 1];
  const first = boxes[row[0]];
  let gap: number;
  let line: NonNullable<DropTarget['line']>;
  if (row.length === 1) {
    const after = y > (first.top + first.bottom) / 2;
    gap = row[0] + (after ? 1 : 0);
    line = { left: first.left, top: after ? first.bottom : first.top, length: first.right - first.left, vertical: false };
  } else {
    const passed = row.filter((i) => x > (boxes[i].left + boxes[i].right) / 2).length;
    gap = row[0] + passed;
    const left = passed === 0 ? first.left : boxes[row[passed - 1]].right;
    line = { left, top: first.top, length: first.bottom - first.top, vertical: true };
  }
  const to = gap > from ? gap - 1 : gap;
  return { to, line: to === from ? null : line };
}
