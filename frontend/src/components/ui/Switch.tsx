import { useRepeatGuard } from '@/hooks/useRepeatGuard';
import { cn } from '@/lib/cn';

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Visible label, rendered next to the track and used as the accessible name. */
  label: string;
  /** Ignores presses (e.g. while its change is saving). Stays focusable: a disabled button would drop
   *  keyboard focus to `<body>`, so the user could not toggle back with Space. */
  disabled?: boolean;
  /** Tooltip, e.g. why the switch is disabled. */
  title?: string;
  className?: string;
}

/**
 * Canonical on/off toggle (`role="switch"`) for boolean settings. A double click toggles once: its second
 * click would land before the new `checked` is rendered and send the same value again.
 */
export function Switch({ checked, onCheckedChange, label, disabled = false, title, className }: SwitchProps) {
  const acceptPress = useRepeatGuard();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      title={title}
      onClick={() => !disabled && acceptPress() && onCheckedChange(!checked)}
      className={cn(
        'inline-flex items-center gap-2 rounded-md text-xs font-medium text-fg-muted cursor-pointer min-h-8 max-md:min-h-11 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50',
        className,
      )}
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 rounded-full border transition-[background-color,border-color] duration-150',
          checked ? 'bg-accent border-accent' : 'bg-surface-hover border-border',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-[left] duration-150',
            checked ? 'left-[18px]' : 'left-0.5',
          )}
        />
      </span>
    </button>
  );
}
