import { Plus, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

/**
 * Floating action button for a page's one primary action on phones (< md), bottom right above the
 * safe area. Desktop shows the action as a regular button in the page instead. Pages that use it end
 * their content with `<FabSpacer/>` so the last row can scroll clear of it.
 */
export function Fab({
  label,
  icon: Icon = Plus,
  onClick,
  disabled,
  title,
}: {
  label: string;
  icon?: LucideIcon;
  onClick: () => void;
  disabled?: boolean;
  /** Tooltip, e.g. why it is disabled. */
  title?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'md:hidden print:hidden fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-30 flex h-12 w-12 items-center justify-center rounded-full bg-accent text-accent-fg shadow-lg shadow-black/30',
        'transition-transform active:scale-95 disabled:opacity-50 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-bg',
      )}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}

/** Room under a page's last row for the `Fab` (phones only). */
export function FabSpacer() {
  return <div aria-hidden="true" className="h-20 md:hidden" />;
}
