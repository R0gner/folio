import { describe, expect, it } from 'vitest';
import { gridDropPosition, type ItemBox, dropPosition, edgeScrollSpeed, moveItem, type RowExtent } from './reorder';

/** Rows of different heights, stacked from the list's top. */
const stack = (...heights: number[]): RowExtent[] => {
  let top = 0;
  return heights.map((h) => ({ top, bottom: (top += h) }));
};
const rows = stack(44, 44, 88, 30, 44);
const ids = ['a', 'b', 'c', 'd', 'e'];

describe('moveItem', () => {
  it('moves one item and keeps the order of the others', () => {
    expect(moveItem(ids, 0, 3)).toEqual(['b', 'c', 'd', 'a', 'e']);
    expect(moveItem(ids, 4, 0)).toEqual(['e', 'a', 'b', 'c', 'd']);
    expect(ids).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('returns the same list when nothing changes', () => {
    for (const [from, to] of [[2, 2], [0, -1], [4, 5], [-1, 0]]) expect(moveItem(ids, from, to)).toBe(ids);
  });
});

describe('dropPosition', () => {
  it('lands every row in front of and behind every other row, with the line at that gap', () => {
    ids.forEach((id, from) => {
      ids.forEach((other, over) => {
        if (over === from) return;
        const { top, bottom } = rows[over];
        for (const [y, gap, side] of [[top + 1, top, 0], [bottom - 1, bottom, 1]]) {
          const { to, line } = dropPosition(rows, from, y);
          const result = moveItem(ids, from, to);
          expect(result.indexOf(id) - result.indexOf(other)).toBe(side ? 1 : -1);
          // Next to its old place the row does not move, so nothing is marked.
          expect(line).toBe(to === from ? null : gap);
        }
      });
    });
  });

  it('stays put over its own row', () => {
    rows.forEach((r, from) => {
      for (const y of [r.top + 1, r.bottom - 1]) expect(dropPosition(rows, from, y)).toEqual({ to: from, line: null });
    });
  });

  it('goes to the ends when dropped outside the list', () => {
    expect(dropPosition(rows, 2, -500)).toEqual({ to: 0, line: 0 });
    expect(dropPosition(rows, 2, 9999)).toEqual({ to: 4, line: 250 });
  });
});

describe('edgeScrollSpeed', () => {
  it('scrolls towards the near edge only, faster further out', () => {
    expect(edgeScrollSpeed(300, 100, 500)).toBe(0);
    expect(edgeScrollSpeed(148, 100, 500)).toBe(0);
    expect(edgeScrollSpeed(140, 100, 500)).toBeLessThan(0);
    expect(edgeScrollSpeed(460, 100, 500)).toBeGreaterThan(0);
    expect(edgeScrollSpeed(490, 100, 500)).toBeGreaterThan(edgeScrollSpeed(460, 100, 500));
    expect(edgeScrollSpeed(9999, 100, 500)).toBe(edgeScrollSpeed(500, 100, 500));
  });
});

describe('gridDropPosition', () => {
  // two rows of tiles, 100 wide and 50 high, 10 apart; then one over the full width
  const box = (col: number, row: number, width = 100): ItemBox => ({
    left: col * 110,
    right: col * 110 + width,
    top: row * 60,
    bottom: row * 60 + 50,
  });
  const boxes = [box(0, 0), box(1, 0), box(2, 0), box(0, 1), box(1, 1), box(0, 2, 320)];

  it('goes into the gap next to the tile whose middle the pointer passed', () => {
    expect(gridDropPosition(boxes, 0, 170, 20)).toEqual({ to: 1, line: { left: 210, top: 0, length: 50, vertical: true } });
    expect(gridDropPosition(boxes, 4, 20, 20)).toEqual({ to: 0, line: { left: 0, top: 0, length: 50, vertical: true } });
  });
  it('goes to the end of the row under the pointer', () => {
    expect(gridDropPosition(boxes, 0, 900, 80).to).toBe(4);
  });
  it('passes a tile alone in its row from its middle down', () => {
    expect(gridDropPosition(boxes, 0, 10, 130)).toEqual({ to: 4, line: { left: 0, top: 120, length: 320, vertical: false } });
    expect(gridDropPosition(boxes, 0, 10, 160)).toEqual({ to: 5, line: { left: 0, top: 170, length: 320, vertical: false } });
  });
  it('stays in place on both sides of the dragged tile', () => {
    for (const x of [120, 200]) expect(gridDropPosition(boxes, 1, x, 20)).toEqual({ to: 1, line: null });
  });
  it('takes the last row below everything and the first above', () => {
    expect(gridDropPosition(boxes, 0, 10, 900).to).toBe(5);
    expect(gridDropPosition(boxes, 5, 10, -40).to).toBe(0);
  });
});
