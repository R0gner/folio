import type { ReactNode } from 'react';
import { SELECTED_ROW } from '@/components/ui/DataTable';
import { PagedList } from '@/components/ui/PagedList';

/** What a row of a mask's list says about its object, on every width: the name, then lines of facts. */
export function MaskRow({ name, badge, facts }: { name: string; badge?: ReactNode; facts: readonly ReactNode[] }) {
  return (
    <>
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="truncate text-sm font-medium text-fg">{name}</span>
        {badge}
      </div>
      {facts.map(
        (line, i) =>
          line && (
            <div key={i} className="truncate text-xs tabular-nums text-fg-muted">
              {line}
            </div>
          ),
      )}
    </>
  );
}

/**
 * The list beside a mask (docs/design-system.md, "The Mask Pattern"): name, facts, at most one value, chevron. No
 * column heads: a list of names needs no "Name" above it. A list in the user's own order is a `ReorderList`.
 */
export function MaskList<T>({
  rows,
  getKey,
  getHref,
  selected,
  onSelect,
  name,
  badge,
  facts,
  value,
  emptyTitle,
}: {
  rows: readonly T[];
  getKey: (row: T) => string;
  getHref: (row: T) => string;
  selected?: string;
  onSelect: (key: string) => void;
  name: (row: T) => string;
  badge?: (row: T) => ReactNode;
  facts: (row: T) => readonly ReactNode[];
  value?: (row: T) => string;
  emptyTitle: string;
}) {
  const main = (row: T) => <MaskRow name={name(row)} badge={badge?.(row)} facts={facts(row)} />;
  const label = (row: T) =>
    [name(row), ...facts(row).filter((line) => typeof line === 'string'), value?.(row)].filter(Boolean).join(' ');
  return (
    <PagedList
      rows={rows}
      rowType="object"
      getRowKey={getKey}
      getRowHref={getHref}
      onRowClick={(row) => onSelect(getKey(row))}
      getRowAriaLabel={label}
      getRowClassName={(row) => (getKey(row) === selected ? SELECTED_ROW : undefined)}
      emptyTitle={emptyTitle}
      columns={[
        { id: 'name', header: '', fill: true, cell: main },
        ...(value
          ? [{ id: 'value', header: '', align: 'right' as const, cellClassName: 'tabular-nums whitespace-nowrap', cell: value }]
          : []),
      ]}
      renderMobileRow={(row) => ({
        main: main(row),
        aside: value && <span className="text-sm tabular-nums">{value(row)}</span>,
      })}
    />
  );
}
