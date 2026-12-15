/**
 * Pure sorting and grouping helpers for cash accounts and depots.
 * Active items always precede retired ones; within each group items sort alphabetically
 * (case-insensitive, locale-aware) so inactive entries never interleave with active ones.
 */
export function sortAccounts<T extends { name: string; retired: boolean }>(
  items: readonly T[],
  locale: string,
): T[] {
  return [...items].sort((a, b) => {
    if (a.retired !== b.retired) return a.retired ? 1 : -1;
    return a.name.localeCompare(b.name, locale, { sensitivity: 'base' });
  });
}

/** Splits cash accounts or depots into alphabetically sorted `active` and `inactive` lists. */
export function partitionAccounts<T extends { name: string; retired: boolean }>(
  items: readonly T[],
  locale: string,
): { active: T[]; inactive: T[] } {
  const sorted = sortAccounts(items, locale);
  const active: T[] = [];
  const inactive: T[] = [];
  for (const item of sorted) {
    if (item.retired) inactive.push(item);
    else active.push(item);
  }
  return { active, inactive };
}
