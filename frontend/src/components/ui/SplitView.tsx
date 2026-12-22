import { forwardRef, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useBack } from '@/hooks/useAppNavigation';
import { usePersistentState } from '@/hooks/usePersistentState';
import { cn } from '@/lib/cn';

interface SplitViewProps {
  /** The resizable side pane (a list, a panel). Without it the main pane takes the full width. */
  aside: ReactNode;
  /** The main pane; it takes the rest of the width. Without it the side pane takes the full width. */
  children?: ReactNode;
  /** Local storage key that remembers the side pane's width. */
  storageKey: string;
  /** Width in px: default, smallest and largest. */
  width: { initial: number; min: number; max: number };
  /** The side pane sits right of the main pane (default: left). */
  asideEnd?: boolean;
  asideClassName?: string;
  className?: string;
  style?: CSSProperties;
}

/**
 * Two panes side by side from lg (1024 px): a side pane (list or panel) and the main pane. A handle on the
 * edge between them drags the side pane's width, which is remembered per view; arrow keys move it, a
 * double-click resets it. Below lg the panes stack (each page decides which one a phone shows).
 * Every list-and-detail or panel layout uses this, so they all resize the same way.
 */
export const SplitView = forwardRef<HTMLDivElement, SplitViewProps>(function SplitView(
  { aside, children, storageKey, width: limits, asideEnd = false, asideClassName, className, style },
  ref,
) {
  const [width, setWidth] = usePersistentState<number>(storageKey, limits.initial, {
    storage: 'local',
    isValid: (v) => typeof v === 'number' && v >= limits.min && v <= limits.max,
  });
  const side = aside ? (
    <div className={cn('relative min-w-0', asideClassName)}>
      {aside}
      {children && <ResizeHandle width={width} limits={limits} asideEnd={asideEnd} onChange={setWidth} />}
    </div>
  ) : null;
  return (
    <div
      ref={ref}
      className={cn(
        'lg:grid lg:gap-5',
        side && children && (asideEnd ? 'lg:grid-cols-[minmax(0,1fr)_min(var(--split-w),65%)]' : 'lg:grid-cols-[min(var(--split-w),65%)_minmax(0,1fr)]'),
        className,
      )}
      style={{ ...style, ['--split-w' as string]: `${width}px` }}
    >
      {!asideEnd && side}
      {children}
      {asideEnd && side}
    </div>
  );
});

function ResizeHandle({
  width,
  limits,
  asideEnd,
  onChange,
}: {
  width: number;
  limits: SplitViewProps['width'];
  asideEnd: boolean;
  onChange: (width: number) => void;
}) {
  const { t } = useTranslation();
  const clamp = (w: number) => Math.round(Math.min(limits.max, Math.max(limits.min, w)));
  // Dragging toward the main pane widens the side pane: rightwards for a left pane, leftwards for a right one.
  const sign = asideEnd ? -1 : 1;
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t('common.resizePane')}
      aria-valuemin={limits.min}
      aria-valuemax={limits.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e) => {
        e.preventDefault();
        const startX = e.clientX;
        const startWidth = width;
        const target = e.currentTarget;
        target.setPointerCapture(e.pointerId);
        const move = (ev: PointerEvent) => onChange(clamp(startWidth + sign * (ev.clientX - startX)));
        const up = () => {
          target.removeEventListener('pointermove', move);
          target.removeEventListener('pointerup', up);
          target.removeEventListener('pointercancel', up);
        };
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', up);
        target.addEventListener('pointercancel', up);
      }}
      onDoubleClick={() => onChange(limits.initial)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          onChange(clamp(width + sign * (e.key === 'ArrowRight' ? 24 : -24)));
        }
      }}
      className={cn(
        'hidden lg:block absolute top-0 bottom-0 w-5 z-10 cursor-col-resize group/handle touch-none focus-visible:outline-none',
        asideEnd ? '-left-5' : '-right-5',
      )}
    >
      <span className="absolute left-1/2 top-3 bottom-3 w-px -translate-x-1/2 bg-transparent group-hover/handle:bg-accent/60 group-focus-visible/handle:bg-accent transition-colors" />
    </div>
  );
}

/** Back above an open object, from tablets on: phones have it in the top bar. It says no more than "Back" anywhere. */
export function BackBar({ className }: { className?: string }) {
  const { t } = useTranslation();
  const back = useBack();
  return (
    <div className={cn('hidden md:flex print:hidden items-center gap-2 mb-2', className)}>
      <Button type="button" variant="ghost" size="sm" onClick={back} className="-ml-2 h-8">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        {t('controls.back')}
      </Button>
    </div>
  );
}

/** Back of a list-and-detail page: only tablets show one pane without the list beside it. */
export function TabletBack() {
  return <BackBar className="lg:hidden" />;
}
