import type { ImportPreviewItem } from '@/api/types';

/** What the user ticked or unticked, by item id. Survives another preview: the ids belong to the documents. */
export type ImportChoice = Readonly<Record<string, boolean>>;

type Item = Pick<ImportPreviewItem, 'id' | 'importable' | 'duplicate'>;

/** Whether the import takes this item. Without a choice of the user's: every new one, no duplicate. */
export function isChosen(item: Item, choice: ImportChoice): boolean {
  return item.importable && (choice[item.id] ?? !item.duplicate);
}

/**
 * The items "all" stands for: the new ones, so that one press never books something twice. Only when there
 * is nothing new, the duplicates.
 */
function scope<T extends Item>(items: readonly T[]): T[] {
  const possible = items.filter((it) => it.importable);
  const fresh = possible.filter((it) => !it.duplicate);
  return fresh.length > 0 ? fresh : possible;
}

export interface ChoiceSummary {
  /** State of "all": every item it stands for, none, or some. */
  all: boolean | 'mixed';
  /** Whether "all" stands for new items (else there are only duplicates). */
  onlyDuplicates: boolean;
  /** Items the import will take. */
  chosen: string[];
  /** Items that could be imported. */
  possible: number;
  /** Duplicates that are not ticked. */
  duplicatesLeft: number;
}

export function summarizeChoice(items: readonly Item[], choice: ImportChoice): ChoiceSummary {
  const all = scope(items);
  const ticked = all.filter((it) => isChosen(it, choice)).length;
  const possible = items.filter((it) => it.importable);
  return {
    all: ticked === 0 ? false : ticked === all.length ? true : 'mixed',
    onlyDuplicates: all.length > 0 && all[0].duplicate,
    chosen: possible.filter((it) => isChosen(it, choice)).map((it) => it.id),
    possible: possible.length,
    duplicatesLeft: possible.filter((it) => it.duplicate && !isChosen(it, choice)).length,
  };
}

export function chooseAll(items: readonly Item[], choice: ImportChoice, value: boolean): ImportChoice {
  return { ...choice, ...Object.fromEntries(scope(items).map((it) => [it.id, value])) };
}
