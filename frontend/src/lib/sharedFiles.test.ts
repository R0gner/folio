import { describe, expect, it } from 'vitest';
import { addImportFiles } from './sharedFiles';

const file = (name: string, content: string) => new File([content], name);

describe('addImportFiles', () => {
  it('replaces a repaired CSV, whatever its size', () => {
    const old = file('book.csv', '2025-02-30');
    const sameSize = file('book.csv', '2025-02-28');
    const longer = file('book.csv', '2025-02-28;5');
    expect(addImportFiles([old], [sameSize])[0]).toBe(sameSize);
    expect(addImportFiles([old], [longer])).toEqual([longer]);
    expect(addImportFiles([old], [longer])).toHaveLength(1);
  });

  it('replaces a PDF of the same name and size in its place, and keeps others apart', () => {
    const [a, b] = [file('a.pdf', 'one'), file('b.pdf', 'two')];
    const again = file('a.pdf', 'new');
    const other = file('a.pdf', 'longer');
    const result = addImportFiles([a, b], [again, other]);
    expect(result).toHaveLength(3);
    expect(result[0]).toBe(again);
    expect(result[1]).toBe(b);
    expect(result[2]).toBe(other);
  });
});
