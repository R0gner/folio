/**
 * A split ratio "new:old" (e.g. 2:1, 1:10, 3,5:1) as numbers, or null: both sides positive and different
 * (#517, #523, #527). Comma and point are both read as the decimal mark.
 */
export function splitRatio(text: string): [number, number] | null {
  const m = /^(\d+(?:[.,]\d+)?):(\d+(?:[.,]\d+)?)$/.exec(text.trim());
  if (!m) return null;
  const a = Number(m[1].replace(',', '.'));
  const b = Number(m[2].replace(',', '.'));
  return a > 0 && b > 0 && a !== b ? [a, b] : null;
}
