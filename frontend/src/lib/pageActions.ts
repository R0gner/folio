import type { LucideIcon } from 'lucide-react';

/** One entry of a page's ⋯ menu in the top bar (see `usePageActions`). */
export interface PageAction {
  /** Stable id (React key, e2e selector). */
  id: string;
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  /** Deletes something: shown in red like every other Delete. */
  danger?: boolean;
  /** Entries of another group start after a divider (e.g. the open item's actions, then the collection's). */
  group?: string;
}
