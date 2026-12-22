import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Full-width single-choice rows inside a `BottomSheet` (sort field, reporting period, valuation date). */
export function OptionList({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul className="-mx-5" role="listbox" aria-label={label}>
      {children}
    </ul>
  );
}

export function OptionRow({
  selected,
  onSelect,
  detail,
  marker,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  /** Muted text at the right edge, e.g. the date a preset stands for. */
  detail?: ReactNode;
  /** Replaces the check mark of the selected row. */
  marker?: ReactNode;
  children: ReactNode;
}) {
  return (
    <li role="none">
      <button
        type="button"
        role="option"
        aria-selected={selected}
        onClick={onSelect}
        className={cn(
          'w-full flex items-center justify-between gap-3 min-h-[52px] px-5 text-left text-base cursor-pointer focus:outline-none focus-visible:bg-surface-hover',
          selected ? 'bg-accent/10 font-semibold text-fg' : 'text-fg hover:bg-surface-hover',
        )}
      >
        {children}
        {(detail || selected) && (
          <span className="flex shrink-0 items-center gap-2">
            {detail && <span className="text-sm font-normal text-fg-muted tabular-nums">{detail}</span>}
            {selected && (marker ?? <Check className="h-5 w-5 text-accent" aria-hidden="true" />)}
          </span>
        )}
      </button>
    </li>
  );
}
