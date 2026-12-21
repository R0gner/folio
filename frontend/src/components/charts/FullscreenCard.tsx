import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { dismissAllChartTooltips } from '@/components/charts/chartTooltips';
import { useAutoClose } from '@/hooks/useAutoClose';
import { useOverlayEntry } from '@/hooks/useOverlayEntry';
import { useOverlayFocus } from '@/hooks/useReturnFocus';
import { useScrollLock } from '@/hooks/useScrollLock';

/**
 * A chart card shown full screen: the same card as on the page (header, chart,
 * timeframe bar), not a separate layout; only the chart gets the extra height (`flex-1`).
 * - Below lg (phones, also held sideways, and tablets): edge to edge (`fixed inset-0`, dynamic viewport height).
 * - Desktop: fills the content area next to the sidebar, below the top bar.
 * Escape, Back and a link beside it close it (as with sheets); focus moves in and back to the
 * opener; the page behind does not scroll. Stacks above the page chrome (up to 40) but below the chart's
 * tooltip (45) and sheets (50), which open on top of it.
 */
export function FullscreenCard({
  open,
  onOpenChange,
  label,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  /** The card's content laid out as a flex column (give the chart `flex-1 min-h-0`). */
  children: ReactNode;
}) {
  const overlayRef = useRef<HTMLDivElement>(null);
  useOverlayFocus(open, overlayRef);
  useScrollLock(open);
  useAutoClose(open, onOpenChange);
  useOverlayEntry(open, () => onOpenChange(false));

  useEffect(() => {
    if (!open) return;
    dismissAllChartTooltips();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      dismissAllChartTooltips();
    };
  }, [open, onOpenChange]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label={label}
      tabIndex={-1}
      className="focus:outline-none fixed inset-0 h-[100dvh] w-screen z-[44] flex flex-col bg-surface pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] overflow-hidden lg:top-14 lg:left-[var(--folio-sidebar-width,14rem)] lg:right-0 lg:bottom-0 lg:h-auto lg:w-auto lg:z-20 lg:p-5 lg:bg-bg"
    >
      <div className="flex-1 min-h-0 flex flex-col bg-surface lg:rounded-xl lg:border lg:border-border overflow-hidden">
        {children}
      </div>
    </div>,
    document.body,
  );
}
