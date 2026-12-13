import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Minimize2, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { dismissAllChartTooltips } from '@/components/charts/chartTooltips';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { Button } from '@/components/ui/Button';
import { useOverlayFocus } from '@/hooks/useReturnFocus';
import { useScrollLock } from '@/hooks/useScrollLock';

interface ExpandableChartModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  rightControls?: ReactNode;
  children: ReactNode;
}

/**
 * Canonical responsive chart expand overlay used by PerformanceChart & PriceHistoryChart:
 * - Desktop (>= 768px): expands cleanly inside the main content area (`top-14`, `left: var(--folio-sidebar-width)`)
 *   keeping the sidebar and top header fully interactive, with a `Minimize2` collapse icon.
 * - Mobile (< 768px): true edge-to-edge fullscreen (`fixed inset-0 z-50 h-[100dvh]`) with
 *   2-row Portrait / 1-row Landscape header and `X` close icon.
 * Keyboard: focus moves into the overlay, Tab stays inside, closing returns focus to the opener.
 * The page behind does not scroll while it is open.
 */
export function ExpandableChartModal({
  open,
  onOpenChange,
  title,
  rightControls,
  children,
}: ExpandableChartModalProps) {
  const { t } = useTranslation();
  const overlayRef = useRef<HTMLDivElement>(null);
  useOverlayFocus(open, overlayRef);
  useScrollLock(open);

  useEffect(() => {
    if (!open) return;
    dismissAllChartTooltips();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        dismissAllChartTooltips();
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onOpenChange]);

  if (!open || typeof document === 'undefined') return null;

  const close = () => {
    dismissAllChartTooltips();
    onOpenChange(false);
  };

  return createPortal(
    <div
      ref={overlayRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      tabIndex={-1}
      className="focus:outline-none fixed inset-0 h-[100dvh] w-screen z-50 flex flex-col bg-bg pb-[env(safe-area-inset-bottom)] overflow-hidden md:top-14 md:left-[var(--folio-sidebar-width,14rem)] md:right-0 md:bottom-0 md:h-auto md:w-auto md:z-20 md:p-5 md:transition-[left] md:duration-300 md:ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none"
    >
      <div className="flex-1 min-h-0 flex flex-col bg-bg md:bg-surface md:rounded-xl md:border md:border-border overflow-hidden">
        {/* Mobile Portrait (<640px & portrait): 2 Clean Rows, zero horizontal scroll */}
        <div className="flex flex-col sm:hidden landscape:hidden border-b border-border bg-surface shrink-0">
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border/60">
            <span className="text-sm font-semibold text-fg truncate">{title}</span>
            <div className="flex items-center gap-1.5 shrink-0">
              {rightControls}
              <Button
                variant="ghost"
                size="iconSm"
                onClick={close}
                aria-label={t('overview.closeFullscreen')}
                className="h-9 w-9"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <TimeframeBar className="px-2 py-1.5" />
        </div>

        {/* Mobile Landscape & Desktop: one compact row. The title only shows where it fits next to the
            controls (lg+); if the controls still do not fit, they wrap instead of overlapping. */}
        <div className="hidden sm:flex landscape:flex flex-wrap items-center gap-x-3 gap-y-1 min-h-11 md:min-h-12 px-2 md:px-4 py-1 border-b border-border shrink-0 bg-surface">
          <span className="hidden lg:block min-w-0 max-w-64 text-sm font-semibold text-fg truncate">{title}</span>
          <TimeframeBar layout="row" />
          <div className="flex items-center gap-2 ml-auto">
            {rightControls}
            <Button
              variant="ghost"
              size="iconSm"
              onClick={close}
              aria-label={t('overview.closeFullscreen')}
              title={t('overview.closeFullscreen')}
              className="h-9 w-9"
            >
              <X className="h-4 w-4 md:hidden" />
              <Minimize2 className="h-4 w-4 hidden md:block" />
            </Button>
          </div>
        </div>

        <div className="flex-1 min-h-0 w-full px-1 pt-1 md:p-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
