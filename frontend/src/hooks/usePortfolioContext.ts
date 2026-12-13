import { createContext, useContext } from 'react';
import type { PortfolioFileSummary, ReportingPeriod, TaxonomyDetail, Timeframe, TimeframeKey } from '@/api/types';
import type { SupportedLocale } from '@/lib/format';

export type ThemeMode = 'dark' | 'light';

const PREFERRED_TAXONOMY_RE = /wertpapierart|asset|anlagekategorien/i;

export function pickSmartDefaultTaxonomy(taxonomies: TaxonomyDetail[]): TaxonomyDetail | null {
  if (taxonomies.length === 0) return null;
  const preferred = taxonomies.find(
    (tax) =>
      PREFERRED_TAXONOMY_RE.test(tax.name) &&
      tax.categories.some((c) => c.actualValue > 0),
  );
  if (preferred) return preferred;

  let best: TaxonomyDetail = taxonomies[0];
  let bestClassified = -1;
  for (const tax of taxonomies) {
    const classified = tax.totalValue - tax.unassignedValue;
    if (classified > bestClassified) {
      bestClassified = classified;
      best = tax;
    }
  }
  return best;
}

function formatIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function timeframeToDateRange(timeframe: TimeframeKey): { from?: string; to: string } {
  const today = new Date();
  const to = formatIsoDate(today);
  if (timeframe === 'MAX') {
    return { from: undefined, to };
  }
  const start = new Date(today);
  switch (timeframe) {
    case '1M':
      start.setMonth(start.getMonth() - 1);
      break;
    case '3M':
      start.setMonth(start.getMonth() - 3);
      break;
    case 'YTD':
      start.setMonth(0, 1);
      break;
    case '1Y':
      start.setFullYear(start.getFullYear() - 1);
      break;
    case '3Y':
      start.setFullYear(start.getFullYear() - 3);
      break;
    case '5Y':
      start.setFullYear(start.getFullYear() - 5);
      break;
  }
  return { from: formatIsoDate(start), to };
}

/** The period's end when it lies in the past, for as-of reads (holdings, taxonomies); today otherwise. */
export function pastPeriodEnd(dateRange: { to: string }): string | undefined {
  return dateRange.to < formatIsoDate(new Date()) ? dateRange.to : undefined;
}

export interface PortfolioContextValue {
  files: PortfolioFileSummary[];
  setFiles: (files: PortfolioFileSummary[]) => void;
  selectedFileId: string | null;
  selectedFile: PortfolioFileSummary | null;
  setSelectedFileId: (id: string) => void;
  /** Request value of the global filter: depot/account and category, comma-separated, or `all`. */
  filter: string;
  depotFilter: string;
  setDepotFilter: (filter: string) => void;
  /** Categories the global filter narrows to, as `<taxonomyId>:<categoryId>` (OR within, AND across taxonomies). */
  categoryFilter: string[];
  setCategoryFilter: (categories: string[]) => void;
  currency: string;
  setCurrency: (currency: string) => void;
  timeframe: Timeframe;
  setTimeframe: (tf: Timeframe) => void;
  dateRange: { from?: string; to: string };
  /** The file's custom reporting periods (shared with PP desktop). */
  reportingPeriods: ReportingPeriod[];
  selectedTaxonomyId: string | null;
  setSelectedTaxonomyId: (taxonomyId: string) => void;
  resolveActiveTaxonomy: (taxonomies: TaxonomyDetail[]) => TaxonomyDetail | null;
  detailTitle: string | null;
  setDetailTitle: (title: string | null) => void;
  /** Whether the page's large title (PageHeader) is on screen; null when the page has none. */
  largeTitleInView: boolean | null;
  setLargeTitleInView: (inView: boolean | null) => void;
  theme: ThemeMode;
  toggleTheme: () => void;
  locale: SupportedLocale;
  setLocale: (lang: SupportedLocale) => void;
}

export const PortfolioContext = createContext<PortfolioContextValue | null>(null);

export function usePortfolio(): PortfolioContextValue {
  const ctx = useContext(PortfolioContext);
  if (!ctx) throw new Error('usePortfolio must be used within PortfolioProvider');
  return ctx;
}
