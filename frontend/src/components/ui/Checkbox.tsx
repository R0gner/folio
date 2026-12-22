import { Check, Minus } from 'lucide-react';
import { cn } from '@/lib/cn';

export type CheckState = boolean | 'mixed';

/** The box itself, decorative: a `choice` row of a `PagedList` and `Checkbox` carry the role and the name. */
export function CheckMark({ checked, disabled = false }: { checked: CheckState; disabled?: boolean }) {
  const Icon = checked === 'mixed' ? Minus : Check;
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded border align-middle',
        checked ? 'border-accent bg-accent text-accent-fg' : 'border-fg-subtle bg-surface',
        disabled && 'opacity-40',
      )}
    >
      {checked && <Icon className="h-3.5 w-3.5" strokeWidth={3} />}
    </span>
  );
}

interface CheckboxProps {
  checked: CheckState;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}

/** Ticks everything in the list below it: `mixed` while only some of it is ticked. A setting is a `Switch`. */
export function Checkbox({ checked, onCheckedChange, label, disabled = false, className }: CheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      onClick={() => !disabled && onCheckedChange(checked !== true)}
      className={cn(
        'inline-flex items-center gap-2.5 rounded-md text-xs font-medium text-fg cursor-pointer min-h-8 tap:min-h-11 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
        className,
      )}
    >
      <CheckMark checked={checked} />
      <span>{label}</span>
    </button>
  );
}
