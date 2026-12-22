import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { IsoDate, TaxonomyCategory, TaxonomyDetail, TaxonomyPositionItem } from '@/api/types';
import { DonutChart, type DonutSliceInput } from '@/components/charts/DonutChart';
import { DonutLegend } from '@/components/charts/DonutLegend';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { OverAssignedNotice } from '@/components/domain/OverAssignedNotice';
import { ringShareModel } from '@/components/share/ringShareModel';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { persistentStore } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { useShareImage } from '@/hooks/usePageActions';
import { useRepeatGuard } from '@/hooks/useRepeatGuard';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPercent } from '@/lib/format';
import { shareSubtitle } from '@/lib/shareImage/subtitle';

const isStringArray = (v: unknown) => Array.isArray(v) && v.every((item) => typeof item === 'string');

function readStoredDrillPath(key: string): string[] {
  return persistentStore.read<string[]>(key, [], { isValid: isStringArray });
}

function writeStoredDrillPath(key: string, path: string[]) {
  persistentStore.write(key, path.length === 0 ? undefined : path);
}

interface DrilldownEntry extends DonutSliceInput {
  entryKind: 'category' | 'position';
  canDrill: boolean;
  positionType?: string;
  positionUuid?: string;
}

function getCategoryPositions(cat: TaxonomyCategory): TaxonomyPositionItem[] {
  if (cat.positions && cat.positions.length > 0) {
    return cat.positions;
  }
  return (cat.items ?? []).map((it) => ({
    id: it.uuid,
    uuid: it.uuid,
    name: it.name,
    ticker: null,
    type: it.kind.toLowerCase(),
    marketValue: it.value,
    weight: it.weight,
  }));
}

function hasDrillTargets(cat: TaxonomyCategory): boolean {
  const hasChildren = cat.children.some((c) => c.actualValue !== 0);
  const hasPositions = getCategoryPositions(cat).some((p) => p.marketValue !== 0);
  return hasChildren || hasPositions;
}

interface DrilldownDonutProps {
  taxonomy: TaxonomyDetail;
  currency: string;
  /** Title shown on the left at root level (e.g. "Allocation" on Overview, taxonomy.name on TaxonomiesPage). */
  rootTitle?: string;
  /** Optional right-side header slot (e.g. taxonomy selector dropdown on Overview). */
  headerRight?: ReactNode;
  chartClassName?: string;
  radius?: [string, string];
  /** Extra classes for the legend list (e.g. its max height). */
  legendClassName?: string;
  legendColumns?: 1 | 2;
  /** Fill the parent's height (flex column): the chart keeps its size, the legend takes the rest and scrolls. */
  fill?: boolean;
  /** The day of the values, on the page whose ⋯ menu shares this donut as an image. */
  shareAsOf?: IsoDate;
  /** Keeps the opened category apart from another donut of the same page and taxonomy. */
  storageScope?: string;
}

export function DrilldownDonut({
  taxonomy,
  currency,
  rootTitle,
  headerRight,
  chartClassName = 'h-[200px]',
  radius,
  legendClassName = 'max-h-[220px]',
  legendColumns = 1,
  fill = false,
  shareAsOf,
  storageScope = '',
}: DrilldownDonutProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const openSecurity = useOpenSecurity();
  const { locale, selectedFileId, filter } = usePortfolio();

  const storageKey = `folio:donut-path:${selectedFileId ?? 'default'}:${location.pathname}:${storageScope && `${storageScope}:`}${taxonomy.id}`;
  const prevTaxIdRef = useRef<string>(taxonomy.id);

  const [pathByKey, setPathByKey] = useState<Record<string, string[]>>(() => ({
    [storageKey]: readStoredDrillPath(storageKey),
  }));

  // Reset the path when the user explicitly switches taxonomy while on the same page (screen and storage).
  useEffect(() => {
    if (prevTaxIdRef.current !== taxonomy.id) {
      prevTaxIdRef.current = taxonomy.id;
      writeStoredDrillPath(storageKey, []);
      setPathByKey((prev) => ({ ...prev, [storageKey]: [] }));
    }
  }, [taxonomy.id, storageKey]);

  const path = useMemo(() => {
    if (storageKey in pathByKey) {
      return pathByKey[storageKey];
    }
    return readStoredDrillPath(storageKey);
  }, [pathByKey, storageKey]);

  const setPath = useCallback(
    (next: string[]) => {
      writeStoredDrillPath(storageKey, next);
      setPathByKey((prev) => ({ ...prev, [storageKey]: next }));
    },
    [storageKey],
  );

  // Resolve breadcrumb trail of categories from root
  const trail = useMemo(() => {
    const resolved: TaxonomyCategory[] = [];
    let pool = taxonomy.categories;
    for (const id of path) {
      const found = pool.find((c) => c.id === id);
      if (!found) break;
      resolved.push(found);
      pool = found.children;
    }
    return resolved;
  }, [taxonomy.categories, path]);

  const activeCategory = trail.length > 0 ? trail[trail.length - 1] : null;
  const trailRef = useRef<HTMLElement>(null);
  const [trailCut, setTrailCut] = useState(false);
  useLayoutEffect(() => {
    const el = trailRef.current;
    if (el) el.scrollLeft = el.scrollWidth;
  }, [trail]);

  const entries: DrilldownEntry[] = useMemo(() => {
    if (!activeCategory) {
      return taxonomy.categories
        .filter((c) => c.actualValue !== 0)
        .map((c, idx) => ({
          id: c.id,
          name: c.name,
          value: c.actualValue,
          weight: c.actualWeight,
          color: c.color || CHART_PALETTE[idx % CHART_PALETTE.length],
          entryKind: 'category' as const,
          canDrill: hasDrillTargets(c),
        }));
    }

    const childEntries: DrilldownEntry[] = activeCategory.children
      .filter((c) => c.actualValue !== 0)
      .map((c, idx) => ({
        id: c.id,
        name: c.name,
        value: c.actualValue,
        weight: c.actualWeight,
        color: c.color || CHART_PALETTE[idx % CHART_PALETTE.length],
        entryKind: 'category' as const,
        canDrill: hasDrillTargets(c),
      }));

    const posEntries: DrilldownEntry[] = getCategoryPositions(activeCategory)
      .filter((p) => p.marketValue !== 0)
      .map((p, idx) => ({
        id: `pos:${p.uuid}`,
        name: p.name,
        value: p.marketValue,
        weight: p.weight,
        color: CHART_PALETTE[(childEntries.length + idx) % CHART_PALETTE.length],
        entryKind: 'position' as const,
        canDrill: p.type === 'security',
        positionType: p.type,
        positionUuid: p.uuid,
      }));

    return [...childEntries, ...posEntries];
  }, [activeCategory, taxonomy.categories]);

  const [activeId, setActiveId] = useState<string | null>(null);
  // Negative entries (loans, overdrawn accounts) stay in the legend with their weight, like in PP, but a
  // ring can't draw them.
  const ringSlices = useMemo(() => entries.filter((e) => e.value > 0), [entries]);
  const hasNegative = ringSlices.length < entries.length;
  const legendItems = useMemo(() => entries.map((e) => ({ ...e, clickable: e.canDrill })), [entries]);

  // A double click or tap drills one level: its second press would hit the row or slice of the next level.
  const acceptPress = useRepeatGuard();
  const handleActivateEntry = useCallback(
    (entry: DrilldownEntry) => {
      if (!acceptPress()) return;
      setActiveId(null);
      if (entry.entryKind === 'category' && entry.canDrill) {
        setPath([...trail.map((c) => c.id), entry.id]);
      } else if (
        entry.entryKind === 'position' &&
        entry.positionType === 'security' &&
        entry.positionUuid
      ) {
        openSecurity(entry.positionUuid);
      }
    },
    [acceptPress, openSecurity, setPath, trail],
  );

  const handleSelectSlice = useCallback(
    (slice: DonutSliceInput) => {
      const match = entries.find((e) => e.id === slice.id);
      if (match) handleActivateEntry(match);
    },
    [entries, handleActivateEntry],
  );

  const ariaTitle = activeCategory ? `${taxonomy.name} / ${activeCategory.name}` : taxonomy.name;
  const currentTotal = activeCategory ? activeCategory.actualValue : taxonomy.totalValue;
  const currentLabel = activeCategory ? activeCategory.name : t('common.total');
  // A negative entry has no slice, so the ring can't show its readout; the center shows it instead.
  const activeOffRing = entries.find((e) => e.id === activeId && e.value <= 0);
  const categoryCount = entries.filter((e) => e.entryKind === 'category').length;
  const positionCount = entries.length - categoryCount;
  const entryCountLabel = [
    categoryCount > 0 ? t('donut.categories', { count: categoryCount }) : null,
    positionCount > 0 ? t('donut.positions', { count: positionCount }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const shareModel = useMemo(
    () =>
      shareAsOf && entries.length > 0
        ? ringShareModel(
            {
              title: activeCategory?.name ?? taxonomy.name,
              subtitle: shareSubtitle({ lead: activeCategory && taxonomy.name, to: shareAsOf, filter }, t, locale),
              entries,
              total: { label: t('common.total'), value: currentTotal, currency },
              note: entryCountLabel.split(' · '),
              hasNegative,
            },
            t,
          )
        : null,
    [shareAsOf, entries, activeCategory, taxonomy.name, t, locale, filter, currentTotal, currency, entryCountLabel, hasNegative],
  );
  useShareImage(shareModel);

  return (
    <>
      {/* Fixed-Height Single Header Row: Root title + inline clickable breadcrumb (ZERO vertical jump) */}
      <CardHeader className="h-12 md:h-15 py-0 md:pt-3 md:pb-0 flex-nowrap items-center">
        <div className="h-8 flex items-center min-w-0 flex-1 overflow-hidden">
          {trail.length > 0 ? (
            // A deep path scrolls sideways and starts at its end, so the open level can always be read.
            <nav
              ref={trailRef}
              aria-label={t('taxonomies.breadcrumb')}
              onScroll={(e) => setTrailCut(e.currentTarget.scrollLeft > 0)}
              className={cn(
                'flex items-center gap-1.5 min-w-0 flex-1 overflow-x-auto overscroll-x-contain [scrollbar-width:none] text-sm tracking-tight',
                trailCut && 'mask-l-from-[calc(100%-1.5rem)]',
              )}
            >
              <button
                type="button"
                onClick={() => setPath([])}
                className="font-semibold text-fg-muted hover:text-accent hover:underline underline-offset-4 transition-colors cursor-pointer truncate shrink-0 max-w-full"
              >
                {rootTitle || taxonomy.name}
              </button>
              {trail.map((cat, idx) => (
                <span key={cat.id} className="inline-flex items-center gap-1.5 shrink-0 max-w-full">
                  <span className="text-fg-subtle shrink-0" aria-hidden="true">
                    ›
                  </span>
                  {idx === trail.length - 1 ? (
                    <span className="font-semibold text-fg truncate">{cat.name}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPath(trail.slice(0, idx + 1).map((c) => c.id))}
                      className="font-semibold text-fg-muted hover:text-accent hover:underline underline-offset-4 transition-colors cursor-pointer truncate"
                    >
                      {cat.name}
                    </button>
                  )}
                </span>
              ))}
            </nav>
          ) : (
            <CardTitle className="truncate">{rootTitle || taxonomy.name}</CardTitle>
          )}
        </div>

        {headerRight && <div className="flex max-w-[60%] shrink-0 justify-end">{headerRight}</div>}
      </CardHeader>

      <CardContent className={fill ? 'flex-1 min-h-0 flex flex-col gap-3 pb-0 md:pb-0' : 'space-y-3'}>
        <DonutChart
          slices={ringSlices}
          currency={currency}
          ariaLabel={ariaTitle}
          className={cn(chartClassName, fill && 'shrink-0')}
          centerValue={formatCurrency(activeOffRing ? activeOffRing.value : currentTotal, currency, locale)}
          centerLabel={activeOffRing ? activeOffRing.name : currentLabel}
          centerNote={
            activeOffRing
              ? formatPercent(activeOffRing.weight, locale, { isRatio: true, fractionDigits: 1 })
              : entryCountLabel
          }
          onSelectSlice={handleSelectSlice}
          radius={radius}
          activeId={activeId}
          onActiveChange={setActiveId}
        />

        {hasNegative && (
          <p className="flex items-center justify-center gap-1 text-[11px] text-warning shrink-0">
            <TriangleAlert className="h-3 w-3" aria-hidden="true" />
            {t('donut.negativeNotInChart')}
          </p>
        )}
        {!activeCategory && <OverAssignedNotice names={taxonomy.overAssigned} className="shrink-0" />}
        <DonutLegend
          items={legendItems}
          currency={currency}
          activeId={activeId}
          onActiveChange={setActiveId}
          onSelect={handleActivateEntry}
          columns={legendColumns}
          className={legendClassName}
        />
      </CardContent>
    </>
  );
}
