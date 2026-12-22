import type { CashHoldingItem, HoldingGroup, HoldingItem } from '@/api/types';

type PositionRow =
  | { kind: 'security'; item: HoldingItem }
  | { kind: 'cash'; item: CashHoldingItem };

/** A row of the holdings list. A position divided among categories has a row in each, with its `part` there. */
export type HoldingsRow =
  | { kind: 'group'; group: HoldingGroup; open: boolean; shown: number; total: number }
  | (PositionRow & { category?: HoldingGroup; part?: number });

export function holdingRowKey(row: HoldingsRow): string {
  if (row.kind === 'group') return `group:${row.group.id}`;
  return `${row.category?.id ?? ''}:${row.kind === 'security' ? row.item.securityUuid : row.item.accountUuid}`;
}

export interface HoldingRowOptions {
  /** Lower-case search text; empty for none. */
  query: string;
  sort: (items: readonly HoldingItem[]) => HoldingItem[];
}

const includes = (query: string, ...fields: (string | null)[]) => !query || fields.some((f) => f?.toLowerCase().includes(query));

/** Matching securities in the chosen order, then the matching cash accounts (like PP's statement of assets). */
export function positionRows(
  { holdings, cashAccounts }: { holdings: readonly HoldingItem[]; cashAccounts: readonly CashHoldingItem[] },
  { query, sort }: HoldingRowOptions,
): PositionRow[] {
  return [
    ...sort(holdings.filter((h) => includes(query, h.name, h.ticker, h.isin, h.wkn))).map((item) => ({ kind: 'security' as const, item })),
    ...cashAccounts.filter((a) => includes(query, a.name)).map((item) => ({ kind: 'cash' as const, item })),
  ];
}

/**
 * Category rows, each followed by its positions unless folded. While searching, categories without a match go and
 * the others are open, so a match never hides in a folded one.
 */
export function groupedRows(groups: readonly HoldingGroup[], folded: readonly string[], options: HoldingRowOptions): HoldingsRow[] {
  return groups.flatMap((group): HoldingsRow[] => {
    const positions = positionRows(group, options);
    if (positions.length === 0) return [];
    const open = Boolean(options.query) || !folded.includes(group.id);
    const header = { kind: 'group' as const, group, open, shown: positions.length, total: group.holdings.length + group.cashAccounts.length };
    if (!open) return [header];
    return [
      header,
      ...positions.map((row) => ({
        ...row,
        category: group,
        part: group.parts[row.kind === 'security' ? row.item.securityUuid : row.item.accountUuid],
      })),
    ];
  });
}
