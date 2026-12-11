import { useEffect } from 'react';
import { createPortal } from 'react-dom';

interface SnackbarProps {
  /** Shown while set; `null` hides it. */
  message: string | null;
  /** Action button, e.g. "Rückgängig". */
  actionLabel?: string;
  onAction?: () => void;
  /** Called after `duration` ms without an action (commit the pending change here). */
  onTimeout: () => void;
  duration?: number;
}

/**
 * Bottom bar for a reversible action ("Apple entfernt · Rückgängig"), above the safe area. Not for
 * errors: those show inline (`MutationError`).
 */
export function Snackbar({ message, actionLabel, onAction, onTimeout, duration = 5000 }: SnackbarProps) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onTimeout, duration);
    return () => clearTimeout(timer);
  }, [message, onTimeout, duration]);

  if (!message) return null;
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className="folio-snackbar fixed inset-x-3 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:min-w-[360px] bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex items-center justify-between gap-3 rounded-xl border border-border-strong bg-surface px-4 py-3 shadow-2xl"
    >
      <span className="text-sm text-fg min-w-0 truncate">{message}</span>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="shrink-0 text-sm font-semibold text-accent cursor-pointer rounded px-1 focus:outline-none focus-visible:ring-1 focus-visible:ring-accent"
        >
          {actionLabel}
        </button>
      )}
    </div>,
    document.body,
  );
}
