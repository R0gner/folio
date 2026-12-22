/**
 * Calendar matrix precision rule: show whole currency amounts once any cell or total reaches 100
 * (so 12 equal-width month columns stay compact from 768 px up), and keep two decimals when every
 * amount in the calendar is below 100 (so small fees like 1.50 € are never rounded into 2 €).
 */
export function shouldUseWholeCalendarAmounts(values: readonly number[]): boolean {
  return values.some((v) => Math.abs(v) >= 100);
}
