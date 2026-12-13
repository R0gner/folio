import { useEffect, useId, useRef, type RefObject } from 'react';
import { echarts, type ECharts, type EChartsCoreOption } from './echartsCore';
import { cn } from '@/lib/cn';
import { dismissAllChartTooltips, registerChartTooltip, unregisterChartTooltip } from './chartTooltips';

interface EChartProps {
  option: EChartsCoreOption;
  className?: string;
  ariaLabel: string;
  /** Enable capture-phase 100ms long-press touch-scrubbing (default true). */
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
  /**
   * Category time axis: a new period zooms from the old date range to the new one (the old line stays
   * in view and shrinks or grows into place, like a camera move) instead of morphing points. Use with
   * `animationDurationUpdate: 0`.
   */
  rangeTransition?: boolean;
}

export interface ChartPoint {
  x: number;
  y: number;
  width: number;
  height: number;
}

const LONG_PRESS_MS = 100;
const MOVE_CANCEL_PX = 8;
const COMPAT_MOUSE_MS = 800;
const COMPAT_MOUSE_EVENTS = ['mousedown', 'mousemove', 'mouseup', 'click', 'dblclick', 'contextmenu'] as const;
const RANGE_TRANSITION_MS = 300;

type ZoomRange = [number, number];

function categoryDates(option: EChartsCoreOption): unknown[] | null {
  const axis = (option as { xAxis?: unknown }).xAxis;
  const first = Array.isArray(axis) ? axis[0] : axis;
  const data = (first as { type?: string; data?: unknown[] } | undefined)?.data;
  return (first as { type?: string })?.type === 'category' && Array.isArray(data) && data.length > 1 ? data : null;
}

/** Old range inside the new one: zoom out (`expand`); new range inside the old one: zoom in (`shrink`). */
function planRangeTransition(
  prev: EChartsCoreOption,
  next: EChartsCoreOption,
): { kind: 'expand'; from: ZoomRange } | { kind: 'shrink'; to: ZoomRange } | null {
  const a = categoryDates(prev);
  const b = categoryDates(next);
  if (!a || !b) return null;
  const pct = (i: number, n: number) => (i / (n - 1)) * 100;
  const i = b.indexOf(a[0]);
  const j = b.indexOf(a[a.length - 1]);
  if (i >= 0 && j > i && (i > 0 || j < b.length - 1)) return { kind: 'expand', from: [pct(i, b.length), pct(j, b.length)] };
  const k = a.indexOf(b[0]);
  const l = a.indexOf(b[b.length - 1]);
  if (k >= 0 && l > k && (k > 0 || l < a.length - 1)) return { kind: 'shrink', to: [pct(k, a.length), pct(l, a.length)] };
  return null;
}

/**
 * An x-axis window the user cannot move (the chart is scrubbed, not panned). `filterMode: 'none'` keeps
 * every point in the series, so changing the window only rescales the axis and ECharts animates each
 * point to its new place (a camera move, no re-indexing, no criss-cross).
 */
function zoomWindow([start, end]: ZoomRange) {
  return {
    type: 'inside',
    xAxisIndex: 0,
    start,
    end,
    filterMode: 'none',
    zoomOnMouseWheel: false,
    moveOnMouseMove: false,
    moveOnMouseWheel: false,
    preventDefaultMouseMove: false,
  };
}

type YExtent = [number, number];

/** Current extent of the first value axis (ECharts has no public getter; this reads its model). */
function yExtent(chart: ECharts): YExtent | null {
  const model = (chart as unknown as { getModel?: () => { getComponent: (type: string, i: number) => unknown } }).getModel?.();
  const axis = (model?.getComponent('yAxis', 0) as { axis?: { scale?: { getExtent: () => number[] } } } | undefined)?.axis;
  const ext = axis?.scale?.getExtent();
  return ext && Number.isFinite(ext[0]) && Number.isFinite(ext[1]) ? [ext[0], ext[1]] : null;
}

/**
 * Into a longer period: a camera move in RANGE_TRANSITION_MS, whatever the lengths: both ends are set up
 * synchronously (nothing is painted in between), then one animated update moves x window and y extent
 * together, so the y axis rescales during the move instead of jumping at its end.
 */
function runRangeTransition(
  chart: ECharts,
  next: EChartsCoreOption,
  plan: NonNullable<ReturnType<typeof planRangeTransition>>,
): { cancel: () => void } | null {
  if (plan.kind === 'expand') {
    // New data, shown at the old window and y range, then zoomed out to all of it. Its y range at full
    // width is read from the new option itself (set without painting), so the axis lands exactly there.
    const fromY = yExtent(chart);
    chart.setOption(next, { notMerge: true });
    const toY = yExtent(chart);
    const yRange = (e: YExtent | null) => [{ min: e?.[0], max: e?.[1] }];
    chart.setOption({ dataZoom: [zoomWindow(plan.from)], yAxis: yRange(fromY) });
    // Driven frame by frame (no ECharts animation): its own update animation skips the line's x move
    // for some windows (1M -> YTD jumped). Window and y extent are interpolated together, so the axis
    // never snaps to "nice" steps mid-move.
    const t0 = performance.now();
    const lerp = (a: number, b: number, e: number) => a + (b - a) * e;
    let frame = 0;
    const step = (now: number) => {
      if (chart.isDisposed()) return;
      const t = Math.min(1, (now - t0) / RANGE_TRANSITION_MS);
      const e = 1 - (1 - t) ** 3;
      chart.setOption({
        dataZoom: [{ start: lerp(plan.from[0], 0, e), end: lerp(plan.from[1], 100, e) }],
        // In-between extents are odd numbers: no labels at the axis ends while moving.
        yAxis:
          fromY && toY
            ? [{ min: lerp(fromY[0], toY[0], e), max: lerp(fromY[1], toY[1], e), axisLabel: { showMinLabel: false, showMaxLabel: false } }]
            : yRange(toY),
      });
      if (t < 1) frame = requestAnimationFrame(step);
      // Land on the plain new option (same view), so nothing of the move stays in the chart.
      else chart.setOption(next, { notMerge: true });
    };
    frame = requestAnimationFrame(step);
    return { cancel: () => cancelAnimationFrame(frame) };
  }
  // Into a shorter period: the new chart replaces the old one at once, with a short fade. A zoom-in on the
  // old data cannot be drawn cleanly (ECharts skips or distorts that update), and a late swap made the
  // y axis jump after the move.
  chart.setOption(next, { notMerge: true });
  chart.getDom().animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
  return null;
}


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
  rangeTransition = false,
}: EChartProps) {
  const chartId = useId();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<ECharts | null>(null);
  const appliedRef = useRef<EChartsCoreOption | null>(null);
  const transitionRef = useRef<{ cancel: () => void } | null>(null);
  const onChartClickRef = useRef(onChartClick);
  const onItemHoverRef = useRef(onItemHover);
  const onTouchScrubRef = useRef(onTouchScrub);
  const onTouchTapRef = useRef(onTouchTap);
  const customScrub = Boolean(onTouchScrub);

  useEffect(() => {
    onChartClickRef.current = onChartClick;
    onItemHoverRef.current = onItemHover;
    onTouchScrubRef.current = onTouchScrub;
    onTouchTapRef.current = onTouchTap;
  }, [onChartClick, onItemHover, onTouchScrub, onTouchTap]);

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
        transitionRef.current?.cancel();
        transitionRef.current = null;
        const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const prev = appliedRef.current;
        const plan = rangeTransition && prev && !reduceMotion ? planRangeTransition(prev, option) : null;
        appliedRef.current = option;
        if (plan && prev) transitionRef.current = runRangeTransition(chart, option, plan);
        else chart.setOption(option, { notMerge: true });
        applyHighlight(chart, highlightRef.current);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [option, rangeTransition]);

  // Capture-phase 100ms long-press touch-scrubbing:
  // Blocks zrender from seeing raw touch/touch-pointer events so vertical swipes scroll
  // smoothly with ZERO tooltip/crosshair; 100ms stationary hold activates scrubbing;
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
      const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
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
