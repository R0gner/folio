import { cn } from '@/lib/cn';

interface ProgressBarProps {
  value: number;
  max: number;
  /** Accessible name, e.g. "Analyzing files". */
  label: string;
  className?: string;
}

/** Thin determinate progress bar (e.g. "12 of 100 files analyzed"); the width animates between steps. */
export function ProgressBar({ value, max, label, className }: ProgressBarProps) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-fg/10', className)}
    >
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-200 ease-out motion-reduce:transition-none"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
