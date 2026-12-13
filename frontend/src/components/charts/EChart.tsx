import { useEffect, useId, useRef, type RefObject } from 'react';
import { echarts, type ECharts, type EChartsCoreOption } from './echartsCore';
import { cn } from '@/lib/cn';
import { dismissAllChartTooltips, registerChartTooltip, unregisterChartTooltip } from './chartTooltips';

interface EChartProps {
  option: EChartsCoreOption;
  className?: string;
  ariaLabel: string;
  /** Enable capture-phase 200ms long-press touch-scrubbing (default true). */
  touchScrub?: boolean;
  /** Optional click handler for interactive charts (e.g. Donut drill-down). */
  onChartClick?: (params: unknown) => void;
  /** Mouse hover over a data item of series 0 (`null` when the pointer leaves it). */
  onItemHover?: (dataIndex: number | null) => void;
  /** Data item of series 0 to keep emphasized (e.g. the legend row under the pointer). */
  highlightIndex?: number | null;
  /**
   * Replaces the built-in touch scrub tooltip: receives the finger position (chart-relative px) while
   * scrubbing and `null` when it ends. A short tap that never turned into a scrub goes to `onTouchTap`.
   */
  onTouchScrub?: (point: ChartPoint | null) => void;
  onTouchTap?: (point: ChartPoint) => void;
  /** Receives the chart instance while it is mounted (e.g. for pixel math in a tooltip formatter). */
  chartRef?: RefObject<ECharts | null>;
  /** Moves the pointer's x (chart px) while hovering or scrubbing, e.g. onto a nearby booking day. */
  snapX?: (x: number) => number;
}

export interface ChartPoint {
  x: number;
  y: number;
  width: number;
  height: number;
}

const LONG_PRESS_MS = 200;
const MOVE_CANCEL_PX = 8;
const COMPAT_MOUSE_MS = 800;
const COMPAT_MOUSE_EVENTS = ['mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'contextmenu'] as const;

export function EChart({
  option,
  className,
  ariaLabel,
  touchScrub = true,
  onChartClick,
  onItemHover,
  highlightIndex,
  onTouchScrub,
  onTouchTap,
  chartRef,
  snapX,
}: EChartProps) {
  const chartId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ECharts | null>(null);
  const onChartClickRef = useRef(onChartClick);
  const onItemHoverRef = useRef(onItemHover);
  const onTouchScrubRef = useRef(onTouchScrub);
  const onTouchTapRef = useRef(onTouchTap);
  const snapXRef = useRef(snapX);
  const customScrub = Boolean(onTouchScrub);

  useEffect(() => {
    onChartClickRef.current = onChartClick;
    onItemHoverRef.current = onItemHover;
    onTouchScrubRef.current = onTouchScrub;
    onTouchTapRef.current = onTouchTap;
    snapXRef.current = snapX;
  }, [onChartClick, onItemHover, onTouchScrub, onTouchTap, snapX]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el, undefined, { renderer: 'canvas' });
    instanceRef.current = chart;
    if (chartRef) chartRef.current = chart;

    const hideTipAndCrosshair = () => {
      if (!chart.isDisposed()) {
        chart.dispatchAction({ type: 'hideTip' });
        chart.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
      }
    };
    registerChartTooltip(chartId, hideTipAndCrosshair);

    const onShowTip = () => {
      dismissAllChartTooltips(chartId);
    };
    chart.on('showTip', onShowTip);
    chart.on('mouseover', onShowTip);
    chart.on('click', (params: unknown) => {
      onChartClickRef.current?.(params);
    });
    chart.on('mouseover', (params: unknown) => {
      const p = params as { seriesIndex?: number; dataIndex?: number };
      if (p.seriesIndex === 0 && typeof p.dataIndex === 'number') onItemHoverRef.current?.(p.dataIndex);
    });
    chart.on('mouseout', () => onItemHoverRef.current?.(null));

    const handleMouseLeave = () => {
      hideTipAndCrosshair();
    };
    el.addEventListener('mouseleave', handleMouseLeave);

    // With a magnet the mouse pointer is placed by hand, so ECharts never sees the raw position.
    const handleSnappedMouseMove = (e: MouseEvent) => {
      const snap = snapXRef.current;
      if (!snap || chart.isDisposed()) return;
      e.stopPropagation();
      const rect = el.getBoundingClientRect();
      dismissAllChartTooltips(chartId);
      chart.dispatchAction({ type: 'showTip', x: snap(e.clientX - rect.left), y: e.clientY - rect.top });
    };
    el.addEventListener('mousemove', handleSnappedMouseMove, { capture: true });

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
      unregisterChartTooltip(chartId);
      el.removeEventListener('mouseleave', handleMouseLeave);
      el.removeEventListener('mousemove', handleSnappedMouseMove, { capture: true });
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      chart.dispose();
      instanceRef.current = null;
      if (chartRef) chartRef.current = null;
    };
  }, [chartId, chartRef]);

  const highlightRef = useRef(highlightIndex);
  useEffect(() => {
    highlightRef.current = highlightIndex;
    const chart = instanceRef.current;
    if (chart && !chart.isDisposed()) applyHighlight(chart, highlightIndex);
  }, [highlightIndex]);

  // Draw after the browser has painted the page around the chart: a long price history takes a few
  // hundred ms on a phone, and inside React's commit it held back the header and lists as well.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        const chart = instanceRef.current;
        if (!chart || chart.isDisposed()) return;
        chart.setOption(option, { notMerge: true });
        applyHighlight(chart, highlightRef.current);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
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
    let moved = false;

    const clearTimer = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };

    const toPoint = (clientX: number, clientY: number): ChartPoint => {
      const rect = el.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top, width: rect.width, height: rect.height };
    };

    const hideAll = () => {
      if (customScrub) {
        onTouchScrubRef.current?.(null);
        return;
      }
      const chart = instanceRef.current;
      if (chart && !chart.isDisposed()) {
        chart.dispatchAction({ type: 'hideTip' });
        chart.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
      }
    };

    const showTipAtCoords = (clientX: number, clientY: number) => {
      if (customScrub) {
        onTouchScrubRef.current?.(toPoint(clientX, clientY));
        return;
      }
      const chart = instanceRef.current;
      if (!chart || chart.isDisposed()) return;
      dismissAllChartTooltips(chartId);
      const rect = el.getBoundingClientRect();
      const rawX = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const x = snapXRef.current ? snapXRef.current(rawX) : rawX;
      const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
      chart.dispatchAction({ type: 'showTip', x, y });
    };

    const blockTouchPointer = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        e.stopPropagation();
      }
    };

    // After a tap the browser still fires compatibility mouse events (mousemove, click). ECharts shows
    // the tooltip on that click and nothing hides it again, so they are kept away from zrender too.
    let lastTouchEnd = 0;
    const blockCompatMouse = (e: MouseEvent) => {
      if (Date.now() - lastTouchEnd < COMPAT_MOUSE_MS) {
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
      moved = false;
      clearTimer();

      timer = setTimeout(() => {
        scrubbing = true;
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
          moved = true;
          clearTimer();
        }
        return;
      }
      e.preventDefault();
      showTipAtCoords(touch.clientX, touch.clientY);
    };

    const endScrub = (e: TouchEvent) => {
      e.stopPropagation();
      lastTouchEnd = Date.now();
      const wasTap = !scrubbing && !moved && e.type === 'touchend';
      clearTimer();
      if (wasTap) onTouchTapRef.current?.(toPoint(startX, startY));
      scrubbing = false;
      hideAll();
    };

    el.addEventListener('pointerdown', blockTouchPointer, { capture: true });
    el.addEventListener('pointermove', blockTouchPointer, { capture: true });
    el.addEventListener('pointerup', blockTouchPointer, { capture: true });
    for (const type of COMPAT_MOUSE_EVENTS) el.addEventListener(type, blockCompatMouse, { capture: true });
    el.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    el.addEventListener('touchmove', onTouchMove, { capture: true, passive: false });
    el.addEventListener('touchend', endScrub, { capture: true, passive: true });
    el.addEventListener('touchcancel', endScrub, { capture: true, passive: true });

    return () => {
      clearTimer();
      el.removeEventListener('pointerdown', blockTouchPointer, { capture: true });
      el.removeEventListener('pointermove', blockTouchPointer, { capture: true });
      el.removeEventListener('pointerup', blockTouchPointer, { capture: true });
      for (const type of COMPAT_MOUSE_EVENTS) el.removeEventListener(type, blockCompatMouse, { capture: true });
      el.removeEventListener('touchstart', onTouchStart, { capture: true });
      el.removeEventListener('touchmove', onTouchMove, { capture: true });
      el.removeEventListener('touchend', endScrub, { capture: true });
      el.removeEventListener('touchcancel', endScrub, { capture: true });
    };
  }, [touchScrub, chartId, customScrub]);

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

function applyHighlight(chart: ECharts, index: number | null | undefined) {
  if (index === undefined) return;
  chart.dispatchAction({ type: 'downplay', seriesIndex: 0 });
  if (index !== null && index >= 0) chart.dispatchAction({ type: 'highlight', seriesIndex: 0, dataIndex: index });
}
