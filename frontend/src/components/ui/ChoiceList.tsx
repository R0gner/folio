import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

export interface Choice<T extends string> {
  value: T;
  label: string;
  /** Second line under the label. */
  description?: ReactNode;
  /** Right side, decorative (e.g. a small chart): hidden from screen readers, so say it in `description` too. */
  aside?: ReactNode;
  disabled?: boolean;
}

interface ChoiceListProps<T extends string> {
  label: string;
  /** The heading above already says it: only screen readers get the label. */
  hideLabel?: boolean;
  /** `null` while nothing is chosen. */
  value: T | null;
  onValueChange: (value: T) => void;
  options: readonly Choice<T>[];
  /** Last row of the frame: a button that unfolds further options, or a link that unlocks a disabled one. */
  footer?: ReactNode;
}

/**
 * One of a few options that need more than a word to choose between (radio buttons with a second line and
 * something on the right). The whole row is the target. Many short options are a `Select`.
 */
export function ChoiceList<T extends string>({ label, hideLabel, value, onValueChange, options, footer }: ChoiceListProps<T>) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <div id={id} className={hideLabel ? 'sr-only' : 'text-xs font-medium text-fg-muted'}>
        {label}
      </div>
      <div className="overflow-hidden rounded-lg border border-border divide-y divide-border">
        <div role="radiogroup" aria-labelledby={id} className="divide-y divide-border">
          {options.map((option) => {
            const checked = option.value === value;
            return (
              <label
                key={option.value}
                className={cn(
                  'flex min-h-11 items-center gap-3 px-3 py-2 has-focus-visible:outline-solid has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-accent',
                  option.disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                  checked ? 'bg-accent/8' : !option.disabled && 'hover:bg-surface-hover',
                )}
              >
                <input
                  type="radio"
                  name={id}
                  value={option.value}
                  checked={checked}
                  disabled={option.disabled}
                  onChange={() => onValueChange(option.value)}
                  className="h-4 w-4 shrink-0 cursor-[inherit] accent-accent focus:outline-none disabled:opacity-40"
                />
                <span className="min-w-0 flex-1">
                  <span className={cn('block text-sm break-words', option.disabled ? 'text-fg-muted' : 'font-medium text-fg')}>
                    {option.label}
                  </span>
                  {option.description && (
                    <span className="block text-xs text-fg-muted tabular-nums break-words">{option.description}</span>
                  )}
                </span>
                {option.aside && (
                  <span aria-hidden="true" className="pointer-events-none shrink-0">
                    {option.aside}
                  </span>
                )}
              </label>
            );
          })}
        </div>
        {footer}
      </div>
    </div>
  );
}
