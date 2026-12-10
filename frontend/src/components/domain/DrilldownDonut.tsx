import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaxonomyCategory, TaxonomyDetail, TaxonomyPositionItem } from '@/api/types';
import { DonutChart, type DonutSliceInput } from '@/components/charts/DonutChart';
import { CHART_PALETTE } from '@/components/charts/EChart';
import { Button } from '@/components/ui/Button';
import { CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { saveRouteScroll } from '@/hooks/useScrollRestoration';
import { formatCurrency, formatPercent } from '@/lib/format';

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
}

export function DrilldownDonut({
  taxonomy,
  currency,
  rootTitle,
  headerRight,
  chartClassName = 'h-[200px]',
  maxLegendItems = 8,
}: DrilldownDonutProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { locale } = usePortfolio();

  // Store path keyed by taxonomy.id so switching taxonomy cleanly starts at root
  const [pathByTax, setPathByTax] = useState<Record<string, string[]>>({});
  const path = useMemo(() => pathByTax[taxonomy.id] ?? [], [pathByTax, taxonomy.id]);

  const setPath = useCallback(
    (next: string[]) => {
      setPathByTax((prev) => ({ ...prev, [taxonomy.id]: next }));
    },
    [taxonomy.id],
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
        saveRouteScroll(location.pathname);
        const fromTab = location.pathname === '/taxonomies' ? '/taxonomies' : '/';
        navigate(`/securities/${entry.positionUuid}`, { state: { fromTab } });
      }
    },
    [location.pathname, navigate, setPath, trail],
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

  return (
    <>
      {/* Unified Single Header Row: Root title OR in-place Back + Clickable Breadcrumb */}
      <CardHeader className="min-h-[48px] flex-nowrap">
        {trail.length > 0 ? (
          <div
            aria-label="Allocation breadcrumb"
            className="flex items-center gap-1 min-w-0 flex-1 overflow-hidden text-xs"
          >
            <Button
              variant="ghost"
              size="iconSm"
              onClick={() => setPath(trail.slice(0, -1).map((c) => c.id))}
              aria-label={t('taxonomies.back')}
              className="h-7 w-7 -ml-1.5 shrink-0 text-fg-muted hover:text-fg"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="flex items-center gap-1 min-w-0 truncate">
              <button
                type="button"
                onClick={() => setPath([])}
                className="text-fg-muted hover:text-fg transition-colors cursor-pointer truncate shrink"
              >
                {taxonomy.name}
              </button>
              {trail.map((cat, idx) => (
                <span key={cat.id} className="inline-flex items-center gap-1 min-w-0">
                  <span className="text-fg-subtle shrink-0">/</span>
                  {idx === trail.length - 1 ? (
                    <span className="font-semibold text-fg truncate">{cat.name}</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPath(trail.slice(0, idx + 1).map((c) => c.id))}
                      className="text-fg-muted hover:text-fg transition-colors cursor-pointer truncate"
                    >
                      {cat.name}
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        ) : (
          <CardTitle className="truncate">{rootTitle || taxonomy.name}</CardTitle>
        )}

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
          onSelectSlice={handleSelectSlice}
        />

        {/* Interactive Drill-Down Legend */}
        <ul className="divide-y divide-border/60 max-h-[220px] overflow-y-auto">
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
