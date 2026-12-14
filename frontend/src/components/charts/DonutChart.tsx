import { useCallback, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { EChartsCoreOption } from 'echarts/core';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPercent } from '@/lib/format';
import type { SupportedLocale } from '@/lib/format';
import { EChart, type ChartPoint } from './EChart';
import { CHART_PALETTE, getChartThemeTokens } from './chartTheme';

export interface DonutSliceInput {
  id: string;
  name: string;
  value: number;
  /** Share of the total; null while the total is not positive ("—"). */
  weight: number | null;
  color?: string | null;
}

interface DonutChartProps {
  slices: DonutSliceInput[];
  currency: string;
  ariaLabel: string;
  className?: string;
  /** Ring radii without outside labels; with labels the ring shrinks to leave room for them. */
  radius?: [string, string];
  centerValue?: string;
  centerLabel?: string;
  /** Small line under the center value, e.g. the number of positions on this level. */
  centerNote?: string;
  onSelectSlice?: (slice: DonutSliceInput) => void;
  /**
   * Persistent name + percent labels outside the ring; slices too thin for one stay hover-only. By default
   * they appear whenever the chart has room for them (desktop-sized containers), so every donut looks alike.
   */
  labels?: boolean;
  /**
   * The emphasized slice, shared with a legend (`DonutLegend`). Without it the chart tracks hover and
   * touch scrubbing on its own.
   */
  activeId?: string | null;
  onActiveChange?: (id: string | null) => void;
}

/**
 * Donut with a calm detail readout: the slice under the pointer (mouse hover, or a long-press scrub
 * around the ring on touch screens) shows its name, value and weight in the center instead of a
 * floating tooltip. A tap opens the slice via `onSelectSlice`.
 */
export function DonutChart({
  slices,
  currency,
  ariaLabel,
  className,
  radius: ringRadius = ['58%', '86%'],
  centerValue,
  centerLabel,
  centerNote,
  onSelectSlice,
  labels: labelsProp,
  activeId,
  onActiveChange,
}: DonutChartProps) {
  const { theme, locale } = usePortfolio();
  const [ownActiveId, setOwnActiveId] = useState<string | null>(null);
  const currentId = activeId === undefined ? ownActiveId : activeId;
  const setActive = useCallback(
    (id: string | null) => {
      setOwnActiveId(id);
      onActiveChange?.(id);
    },
    [onActiveChange],
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const roomy = useRoomForLabels(containerRef, labelsProp === undefined);
  const labels = labelsProp ?? roomy === true;
  // Wait for the first measurement so the chart starts in its final style.
  const measured = labelsProp !== undefined || roomy !== null;
  const radius = labels ? LABELLED_RADIUS : ringRadius;
  const startAngle = useMemo(() => (labels ? labelFriendlyStartAngle(slices) : 90), [labels, slices]);
  const lastTapRef = useRef(0);

  const option = useMemo<EChartsCoreOption>(() => {
    const tokens = getChartThemeTokens(theme);
    const data = slices.map((slice, idx) => ({
      id: slice.id,
      name: slice.name,
      value: slice.value,
      weight: slice.weight,
      itemStyle: {
        color: slice.color || CHART_PALETTE[idx % CHART_PALETTE.length],
        borderColor: theme === 'dark' ? '#12141a' : '#ffffff',
        borderWidth: 2,
      },
    }));

    return {
      animationDuration: 250,
      series: [
        {
          type: 'pie',
          radius,
          center: ['50%', '50%'],
          startAngle,
          avoidLabelOverlap: true,
          cursor: onSelectSlice ? 'pointer' : 'default',
          ...(labels ? outsideLabels(tokens, locale) : { label: { show: false } }),
          emphasis: {
            scale: true,
            scaleSize: 6,
          },
          data,
        },
      ],
    };
  }, [slices, theme, locale, radius, onSelectSlice, labels, startAngle]);

  const sliceAt = useCallback(
    (point: ChartPoint, ringOnly: boolean): DonutSliceInput | null => {
      const index = sliceIndexAt(point, slices, startAngle, ringOnly ? radius : null);
      return index === null ? null : slices[index];
    },
    [slices, startAngle, radius],
  );

  const handleChartClick = useCallback(
    (params: unknown) => {
      // A touch tap was already handled by handleTap; ignore the click some browsers still synthesize.
      if (!onSelectSlice || Date.now() - lastTapRef.current < 600) return;
      const p = params as { dataIndex?: number };
      if (typeof p.dataIndex === 'number' && slices[p.dataIndex]) {
        onSelectSlice(slices[p.dataIndex]);
      }
    },
    [onSelectSlice, slices],
  );

  const handleTap = useCallback(
    (point: ChartPoint) => {
      lastTapRef.current = Date.now();
      const slice = sliceAt(point, true);
      if (slice && onSelectSlice) onSelectSlice(slice);
    },
    [onSelectSlice, sliceAt],
  );

  const handleScrub = useCallback(
    (point: ChartPoint | null) => setActive(point ? (sliceAt(point, false)?.id ?? null) : null),
    [setActive, sliceAt],
  );

  const handleHover = useCallback(
    (index: number | null) => setActive(index === null ? null : (slices[index]?.id ?? null)),
    [setActive, slices],
  );

  const activeIndex = slices.findIndex((s) => s.id === currentId);
  const active = activeIndex >= 0 ? slices[activeIndex] : null;
  const center = active
    ? {
        label: active.name,
        value: formatCurrency(active.value, currency, locale),
        note: formatPercent(active.weight, locale, { isRatio: true, fractionDigits: 1 }),
      }
    : centerValue
      ? { label: centerLabel, value: centerValue, note: centerNote }
      : null;

  return (
    <div ref={containerRef} className={cn('relative w-full', className)}>
      {measured && (
        <EChart
          // ECharts drops the outside labels when they are switched on in place, so a size change redraws.
          key={labels ? 'labelled' : 'plain'}
          option={option}
          className="w-full h-full min-h-0"
          ariaLabel={ariaLabel}
          onChartClick={onSelectSlice ? handleChartClick : undefined}
          onItemHover={handleHover}
          highlightIndex={activeIndex}
          onTouchScrub={handleScrub}
          onTouchTap={handleTap}
        />
      )}
      {center && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"
        >
          {center.label && (
            <span
              className={cn(
                'font-medium text-fg-muted truncate leading-tight',
                labels ? 'text-xs max-w-[200px]' : 'text-[11px] max-w-[120px]',
              )}
            >
              {center.label}
            </span>
          )}
          <span
            className={cn(
              'mt-0.5 font-bold tracking-tight tabular-nums text-fg leading-tight',
              labels ? 'text-xl' : 'text-sm sm:text-base',
            )}
          >
            {center.value}
          </span>
          {center.note && (
            <span
              className={cn(
                'mt-0.5 text-fg-muted tabular-nums leading-tight',
                active ? 'font-semibold text-fg text-xs' : 'text-[11px]',
              )}
            >
              {center.note}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

const LABELLED_RADIUS: [string, string] = ['46%', '72%'];
/** Smallest container that fits outside labels next to a readable ring. */
const LABELS_MIN_WIDTH = 560;
const LABELS_MIN_HEIGHT = 360;

/** Whether the container fits outside labels; null until measured. */
function useRoomForLabels(ref: RefObject<HTMLDivElement | null>, enabled: boolean): boolean | null {
  const [roomy, setRoomy] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const update = () => setRoomy(el.clientWidth >= LABELS_MIN_WIDTH && el.clientHeight >= LABELS_MIN_HEIGHT);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, enabled]);
  return roomy;
}

function outsideLabels(tokens: ReturnType<typeof getChartThemeTokens>, locale: SupportedLocale) {
  return {
    // Thinner slices and labels that would still collide after ECharts shifts them show in the center on hover.
    minShowLabelAngle: 4,
    labelLayout: { hideOverlap: true },
    label: {
      show: true,
      position: 'outside' as const,
      formatter: (p: { name: string; data: { weight: number | null } }) =>
        `{name|${shorten(p.name)}}\n{pct|${formatPercent(p.data.weight, locale, { isRatio: true, fractionDigits: 1 })}}`,
      rich: {
        name: { fontSize: 12, color: tokens.mutedColor, lineHeight: 16 },
        pct: { fontSize: 14, fontWeight: 600 as const, color: tokens.textColor, lineHeight: 18 },
      },
      bleedMargin: 8,
      minMargin: 6,
    },
    labelLine: { show: true, length: 14, length2: 18, lineStyle: { color: tokens.mutedColor, opacity: 0.6 } },
  };
}

const shorten = (name: string) => (name.length > 30 ? `${name.slice(0, 28).trimEnd()}…` : name);

/**
 * Rotates the ring so the longest run of thin slices sits at 9 o'clock, where their outside labels can
 * stack vertically instead of piling up near the top.
 */
function labelFriendlyStartAngle(slices: DonutSliceInput[]): number {
  const total = slices.reduce((sum, s) => sum + Math.max(s.value, 0), 0);
  if (total <= 0 || slices.length < 4) return 90;
  const fractions = slices.map((s) => Math.max(s.value, 0) / total);
  const thin = fractions.map((f) => f < 0.05);
  let best = { start: -1, length: 0 };
  for (let start = 0; start < slices.length; start++) {
    if (!thin[start] || thin[(start - 1 + slices.length) % slices.length]) continue;
    let length = 0;
    while (length < slices.length && thin[(start + length) % slices.length]) length++;
    if (length > best.length) best = { start, length };
  }
  if (best.length < 3) return 90;
  let before = 0;
  for (let i = 0; i < best.start; i++) before += fractions[i];
  let run = 0;
  for (let i = 0; i < best.length; i++) run += fractions[(best.start + i) % slices.length];
  // ECharts angles run counter-clockwise from 3 o'clock while slices are laid out clockwise.
  return 180 + 360 * (before + run / 2);
}

/**
 * Index of the slice at a point, by angle only (scrubbing anywhere around the ring works), or, with
 * `ring`, only when the point lies on the ring itself (taps). Mirrors ECharts' clockwise layout.
 */
function sliceIndexAt(
  point: ChartPoint,
  slices: DonutSliceInput[],
  startAngle: number,
  ring: [string, string] | null,
): number | null {
  const dx = point.x - point.width / 2;
  const dy = point.y - point.height / 2;
  const distance = Math.hypot(dx, dy);
  const maxRadius = Math.min(point.width, point.height) / 2;
  if (ring) {
    const [inner, outer] = ring.map((r) => (parseFloat(r) / 100) * maxRadius);
    if (distance < inner - 8 || distance > outer + 12) return null;
  } else if (distance < 12) {
    return null;
  }
  const total = slices.reduce((sum, s) => sum + Math.max(s.value, 0), 0);
  if (total <= 0) return null;
  const angle = (Math.atan2(-dy, dx) * 180) / Math.PI;
  const fraction = ((((startAngle - angle) % 360) + 360) % 360) / 360;
  let cumulative = 0;
  for (let i = 0; i < slices.length; i++) {
    cumulative += Math.max(slices[i].value, 0) / total;
    if (fraction < cumulative) return i;
  }
  return slices.length - 1;
}
