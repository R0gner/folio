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
