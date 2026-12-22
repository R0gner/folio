import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { useBack } from '@/hooks/useAppNavigation';
import { usePersistentState } from '@/hooks/usePersistentState';
import { cn } from '@/lib/cn';

/** `lg:gap-5`. */
const GAP_PX = 20;
/** What the main pane keeps: about the width of a phone, for which every pane has a layout. */
const MAIN_MIN_PX = 360;

interface SplitViewProps {
  /** The resizable side pane (a list, a panel). Without it the main pane takes the full width. */
  aside: ReactNode;
  /** The main pane; it takes the rest of the width. Without it the side pane takes the full width. */
  children?: ReactNode;
  /** Local storage key that remembers the side pane's width. */
  storageKey: string;
  /** Width in px: default, smallest and largest; in a narrow window less, so that the main pane stays usable. */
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
 * double-click resets it. A remembered width the window has no room for is shown narrower and kept. Below lg the panes stack (each page decides which one a phone shows).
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
  const box = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => box.current!);
  const [room, setRoom] = useState(Infinity);
  const split = Boolean(aside && children);
  useLayoutEffect(() => {
    const el = box.current;
    if (!split || !el) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [split]);
  const max = Math.max(limits.min, Math.min(limits.max, room - GAP_PX - MAIN_MIN_PX));
  const shownWidth = Math.min(width, max);
  const side = aside ? (
    <div className={cn('relative min-w-0', asideClassName)}>
      {aside}
      {children && <ResizeHandle width={shownWidth} limits={{ ...limits, max }} asideEnd={asideEnd} onChange={setWidth} />}
    </div>
  ) : null;
  return (
    <div
      ref={box}
      className={cn(
        'lg:grid lg:gap-5',
        split && (asideEnd ? 'lg:grid-cols-[minmax(0,1fr)_var(--split-w)]' : 'lg:grid-cols-[var(--split-w)_minmax(0,1fr)]'),
        className,
      )}
      style={{ ...style, ['--split-w' as string]: `${shownWidth}px` }}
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
  /** At the limit nothing changes, so a wider remembered width stays for a wider window. */
  const resize = (w: number) => {
    const next = Math.round(Math.min(limits.max, Math.max(limits.min, w)));
    if (next !== width) onChange(next);
  };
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
        const move = (ev: PointerEvent) => resize(startWidth + sign * (ev.clientX - startX));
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
          resize(width + sign * (e.key === 'ArrowRight' ? 24 : -24));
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
