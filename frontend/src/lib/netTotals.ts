/** Sum of booked (net) amounts, one per currency in the order the rows bring them: they are never added across currencies. */
export function netTotals(rows: readonly { amount: number; currency: string }[]): { amount: number; currency: string }[] {
  const byCurrency = new Map<string, number>();
  for (const { amount, currency } of rows) byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + amount);
  return [...byCurrency].map(([currency, amount]) => ({ amount, currency }));
}
