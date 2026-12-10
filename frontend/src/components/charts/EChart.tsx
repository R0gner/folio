import { useEffect, useId, useRef } from 'react';
import * as echarts from 'echarts';
import type { ECharts, EChartsCoreOption } from 'echarts';
import { cn } from '@/lib/cn';

export const CHART_PALETTE = [
  '#6366f1', // indigo
  '#10b981', // emerald
  '#3b82f6', // blue
  '#f59e0b', // amber
  '#ec4899', // pink
  '#8b5cf6', // violet
  '#06b6d4', // cyan
  '#f97316', // orange
  '#14b8a6', // teal
  '#84cc16', // lime
];

export const CHART_POSITIVE = '#22c55e';
export const CHART_NEGATIVE = '#ef4444';

export interface ChartThemeTokens {
  textColor: string;
  mutedColor: string;
  borderColor: string;
  tooltipBg: string;
  tooltipBorder: string;
  accent: string;
  positive: string;
  negative: string;
}

export function getChartThemeTokens(theme: 'dark' | 'light'): ChartThemeTokens {
  if (theme === 'dark') {
    return {
      textColor: '#f3f4f6',
      mutedColor: '#9ca3af',
      borderColor: '#222631',
      tooltipBg: 'rgba(18, 20, 26, 0.96)',
      tooltipBorder: '#313647',
      accent: '#818cf8',
      positive: CHART_POSITIVE,
      negative: CHART_NEGATIVE,
    };
  }
  return {
    textColor: '#1f1f1d',
    mutedColor: '#575652',
    borderColor: '#e6e5e1',
    tooltipBg: 'rgba(255, 255, 255, 0.97)',
    tooltipBorder: '#d3d2cc',
    accent: '#4f46e5',
    positive: '#16a34a',
    negative: '#dc2626',
  };
}

/**
 * Scalable Capital-style top-pinned tooltip positioner:
 * overlaps the top edge of the chart (y = 2px) and tracks X horizontally clamped inside bounds.
 */
export function topPinnedTooltipPosition(
  point: [number, number],
  _params: unknown,
  _dom: HTMLElement,
  _rect: unknown,
  size: { contentSize: [number, number]; viewSize: [number, number] },
): [number, number] {
  const [boxW] = size.contentSize;
  const [viewW] = size.viewSize;
  const x = Math.max(4, Math.min(viewW - boxW - 4, point[0] - boxW / 2));
  return [x, 2];
}

// Shared pub/sub registry ensuring only ONE chart tooltip is active at any time
// and allowing drawers / scroll events to dismiss all tooltips + crosshairs immediately.
const chartRegistry = new Map<string, () => void>();
let scrollListenerAttached = false;
let touchScrubActive = false;

/** True while a chart tooltip is being displayed via mobile touch-scrubbing. */
export function isChartTouchScrubbing(): boolean {
  return touchScrubActive;
}

export function dismissAllChartTooltips(exceptId?: string): void {
  for (const [id, hideFn] of chartRegistry.entries()) {
    if (id !== exceptId) {
      hideFn();
    }
  }
}

function ensureGlobalScrollDismiss(): void {
  if (scrollListenerAttached || typeof window === 'undefined') return;
  scrollListenerAttached = true;
  window.addEventListener(
    'scroll',
    () => {
      dismissAllChartTooltips();
    },
    { passive: true, capture: true },
  );
}

interface EChartProps {
  option: EChartsCoreOption;
  className?: string;
  ariaLabel: string;
  /** Enable capture-phase 200ms long-press touch-scrubbing (default true). */
  touchScrub?: boolean;
  /** Optional click handler for interactive charts (e.g. Donut drill-down). */
  onChartClick?: (params: unknown) => void;
}

const LONG_PRESS_MS = 200;
const MOVE_CANCEL_PX = 8;

export function EChart({
  option,
  className,
  ariaLabel,
  touchScrub = true,
  onChartClick,
}: EChartProps) {
  const chartId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ECharts | null>(null);
  const onChartClickRef = useRef(onChartClick);

  useEffect(() => {
    onChartClickRef.current = onChartClick;
  }, [onChartClick]);

  useEffect(() => {
    ensureGlobalScrollDismiss();
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el, undefined, { renderer: 'canvas' });
    instanceRef.current = chart;

    const hideTipAndCrosshair = () => {
      if (!chart.isDisposed()) {
        chart.dispatchAction({ type: 'hideTip' });
        chart.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
      }
    };
    chartRegistry.set(chartId, hideTipAndCrosshair);

    const onShowTip = () => {
      dismissAllChartTooltips(chartId);
    };
    chart.on('showTip', onShowTip);
    chart.on('mouseover', onShowTip);
    chart.on('click', (params: unknown) => {
      onChartClickRef.current?.(params);
    });

    const handleMouseLeave = () => {
      hideTipAndCrosshair();
    };
    el.addEventListener('mouseleave', handleMouseLeave);

    const handleResize = () => {
      if (!chart.isDisposed()) {
        chart.resize();
      }
    };

    const observer = new ResizeObserver(handleResize);
    observer.observe(el);
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);

    return () => {
      chartRegistry.delete(chartId);
      el.removeEventListener('mouseleave', handleMouseLeave);
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      chart.dispose();
      instanceRef.current = null;
    };
  }, [chartId]);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart || chart.isDisposed()) return;
    chart.setOption(option, { notMerge: true });
  }, [option]);

  // Capture-phase 200ms long-press touch-scrubbing:
  // Blocks zrender from seeing raw touch/touch-pointer events so vertical swipes scroll
  // smoothly with ZERO tooltip/crosshair; 200ms stationary hold activates scrubbing;
  // releasing the finger immediately hides BOTH tooltip AND vertical crosshair.
  useEffect(() => {
    if (!touchScrub) return;
    const el = containerRef.current;
    if (!el) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    let scrubbing = false;
    let startX = 0;
    let startY = 0;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const hideAll = () => {
      const chart = instanceRef.current;
      if (chart && !chart.isDisposed()) {
        chart.dispatchAction({ type: 'hideTip' });
        chart.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
      }
    };

    const showTipAtCoords = (clientX: number, clientY: number) => {
      const chart = instanceRef.current;
      if (!chart || chart.isDisposed()) return;
      dismissAllChartTooltips(chartId);
      const rect = el.getBoundingClientRect();
      const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
      chart.dispatchAction({ type: 'showTip', x, y });
    };

    const blockTouchPointer = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        e.stopPropagation();
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      e.stopPropagation();
      if (e.touches.length !== 1) {
        clearTimer();
        return;
      }
      const touch = e.touches[0];
      startX = touch.clientX;
      startY = touch.clientY;
      scrubbing = false;
      clearTimer();

      timer = setTimeout(() => {
        scrubbing = true;
        touchScrubActive = true;
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate(10);
        }
        showTipAtCoords(startX, startY);
      }, LONG_PRESS_MS);
    };

    const onTouchMove = (e: TouchEvent) => {
      e.stopPropagation();
      if (e.touches.length !== 1) return;
      const touch = e.touches[0];
      if (!scrubbing) {
        const dx = Math.abs(touch.clientX - startX);
        const dy = Math.abs(touch.clientY - startY);
        if (dx > MOVE_CANCEL_PX || dy > MOVE_CANCEL_PX) {
          clearTimer();
        }
        return;
      }
      e.preventDefault();
      showTipAtCoords(touch.clientX, touch.clientY);
    };

    const endScrub = (e: TouchEvent) => {
      e.stopPropagation();
      clearTimer();
      scrubbing = false;
      touchScrubActive = false;
      hideAll();
    };

    el.addEventListener('pointerdown', blockTouchPointer, { capture: true });
    el.addEventListener('pointermove', blockTouchPointer, { capture: true });
    el.addEventListener('pointerup', blockTouchPointer, { capture: true });
    el.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    el.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
    el.addEventListener('touchend', endScrub, { capture: true, passive: true });
    el.addEventListener('touchcancel', endScrub, { capture: true, passive: true });

    return () => {
      clearTimer();
      el.removeEventListener('pointerdown', blockTouchPointer, { capture: true });
      el.removeEventListener('pointermove', blockTouchPointer, { capture: true });
      el.removeEventListener('pointerup', blockTouchPointer, { capture: true });
      el.removeEventListener('touchstart', onTouchStart, { capture: true });
      el.removeEventListener('touchmove', onTouchMove, { capture: true });
      el.removeEventListener('touchend', endScrub, { capture: true });
      el.removeEventListener('touchcancel', endScrub, { capture: true });
    };
  }, [touchScrub, chartId]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      className={cn(
        'relative z-0 w-full h-full min-h-[180px] select-none',
        className,
      )}
    />
  );
}
