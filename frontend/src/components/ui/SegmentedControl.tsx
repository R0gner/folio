import { cn } from '@/lib/cn';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  ariaLabel: string;
  size?: 'sm' | 'md';
  variant?: 'surface' | 'accent';
  className?: string;
}

/**
 * Canonical SegmentedControl primitive used for mode toggles
 * (`Value | Return (%)`, `List | Donut`, `All | Open | Closed`, `Monthly | Annual`, `Donut | Over Time | Treemap`).
 */
export function SegmentedControl<T extends string>({
  value,
  onValueChange,
  options,
  ariaLabel,
  size = 'md',
  variant = 'surface',
  className,
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('inline-flex rounded-lg border border-border bg-bg p-0.5 shrink-0', className)}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onValueChange(opt.value)}
            aria-pressed={active}
            className={cn(
              'font-medium rounded-md transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-accent',
              size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs',
              active
                ? variant === 'accent'
                  ? 'bg-accent/15 text-accent'
                  : 'bg-surface text-fg shadow-xs'
                : 'text-fg-muted hover:text-fg',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
