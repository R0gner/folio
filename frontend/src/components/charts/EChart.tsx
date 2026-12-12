import { useEffect, useId, useRef } from 'react';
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
    registerChartTooltip(chartId, hideTipAndCrosshair);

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
      unregisterChartTooltip(chartId);
      el.removeEventListener('mouseleave', handleMouseLeave);
      observer.disconnect();
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      chart.dispose();
      instanceRef.current = null;
    };
  }, [chartId]);

  // Draw after the browser has painted the page around the chart: a long price history takes a few
  // hundred ms on a phone, and inside React's commit it held back the header and lists as well.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const frame = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        const chart = instanceRef.current;
        if (chart && !chart.isDisposed()) chart.setOption(option, { notMerge: true });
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
