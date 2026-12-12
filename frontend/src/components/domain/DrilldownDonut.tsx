import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory, TaxonomyDetail, TaxonomyPositionItem } from '@/api/types';
import { DonutChart, type DonutSliceInput } from '@/components/charts/DonutChart';
import { CHART_PALETTE } from '@/components/charts/chartTheme';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { useOpenSecurity } from '@/hooks/useAppNavigation';
import { persistentStore } from '@/hooks/usePersistentState';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { cn } from '@/lib/cn';
import { formatCurrency, formatPercent } from '@/lib/format';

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
  const hasChildren = cat.children.some((c) => c.actualValue > 0);
  const hasPositions = getCategoryPositions(cat).some((p) => p.marketValue > 0);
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
  maxLegendItems?: number;
  labels?: ComponentProps<typeof DonutChart>['labels'];
  radius?: [string, string];
  /** Extra classes for the legend list, e.g. a multi-column grid on wide cards. */
  legendClassName?: string;
}

export function DrilldownDonut({
  taxonomy,
  currency,
  rootTitle,
  headerRight,
  chartClassName = 'h-[200px]',
  maxLegendItems = 8,
  labels,
  radius,
  legendClassName,
}: DrilldownDonutProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const openSecurity = useOpenSecurity();
  const { locale, selectedFileId } = usePortfolio();

  const storageKey = `folio:donut-path:${selectedFileId ?? 'default'}:${location.pathname}:${taxonomy.id}`;
  const prevTaxIdRef = useRef<string>(taxonomy.id);

  const [pathByKey, setPathByKey] = useState<Record<string, string[]>>(() => ({
    [storageKey]: readStoredDrillPath(storageKey),
  }));

  // Reset stored path when the user explicitly switches taxonomy while on the same page
  useEffect(() => {
    if (prevTaxIdRef.current !== taxonomy.id) {
      prevTaxIdRef.current = taxonomy.id;
      writeStoredDrillPath(storageKey, []);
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

  const entries: DrilldownEntry[] = useMemo(() => {
    if (!activeCategory) {
      return taxonomy.categories
        .filter((c) => c.actualValue > 0)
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
      .filter((c) => c.actualValue > 0)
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
      .filter((p) => p.marketValue > 0)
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

  const handleActivateEntry = useCallback(
    (entry: DrilldownEntry) => {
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
    [openSecurity, setPath, trail],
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
  const categoryCount = entries.filter((e) => e.entryKind === 'category').length;
  const positionCount = entries.length - categoryCount;
  const entryCountLabel = [
    categoryCount > 0 ? t('donut.categories', { count: categoryCount }) : null,
    positionCount > 0 ? t('donut.positions', { count: positionCount }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      {/* Fixed-Height Single Header Row: Root title + inline clickable breadcrumb (ZERO vertical jump) */}
      <CardHeader className="h-12 py-0 md:py-0 flex-nowrap items-center">
        <div className="h-8 flex items-center min-w-0 flex-1 overflow-hidden">
          {trail.length > 0 ? (
            <nav
              aria-label="Allocation breadcrumb"
              className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden text-sm tracking-tight"
            >
              <button
                type="button"
                onClick={() => setPath([])}
                className="font-semibold text-fg-muted hover:text-accent hover:underline underline-offset-4 transition-colors cursor-pointer truncate shrink"
              >
                {rootTitle || taxonomy.name}
              </button>
              {trail.map((cat, idx) => (
                <span key={cat.id} className="inline-flex items-center gap-1.5 min-w-0">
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

        {headerRight && <div className="shrink-0">{headerRight}</div>}
      </CardHeader>

      <CardContent className="space-y-3">
        <DonutChart
          slices={entries}
          currency={currency}
          ariaLabel={ariaTitle}
          className={chartClassName}
          centerValue={formatCurrency(currentTotal, currency, locale)}
          centerLabel={currentLabel}
          centerNote={entryCountLabel}
          onSelectSlice={handleSelectSlice}
          labels={labels}
          radius={radius}
        />

        {/* Interactive Drill-Down Legend */}
        <ul
          className={cn('divide-y divide-border/60 max-h-[220px] overflow-y-auto', legendClassName)}
          // Multi-column legends fill top to bottom, so the order still reads like the ring.
          style={{ '--legend-rows': Math.ceil(Math.min(entries.length, maxLegendItems) / 2) } as CSSProperties}
        >
          {entries.slice(0, maxLegendItems).map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                disabled={!entry.canDrill}
                onClick={() => handleActivateEntry(entry)}
                className={`w-full flex items-center justify-between gap-2 min-h-[38px] py-1.5 px-1.5 -mx-1.5 rounded-lg text-left text-xs transition-colors ${
                  entry.canDrill
                    ? 'hover:bg-surface-hover active:bg-surface-hover cursor-pointer'
                    : 'cursor-default'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <span
                    className="h-2.5 w-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: entry.color || CHART_PALETTE[0] }}
                  />
                  <span className="truncate text-fg font-medium">{entry.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="tabular-nums text-fg-muted hidden sm:inline">
                    {formatCurrency(entry.value, currency, locale)}
                  </span>
                  <span className="tabular-nums text-fg font-medium w-11 text-right">
                    {formatPercent(entry.weight, locale, { isRatio: true, fractionDigits: 1 })}
                  </span>
                  {entry.canDrill ? (
                    <ChevronRight
                      className="h-3.5 w-3.5 text-fg-subtle shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <span className="w-3.5 shrink-0" aria-hidden="true" />
                  )}
                </div>
              </button>
            </li>
          ))}
        </ul>
      </CardContent>
    </>
  );
}
