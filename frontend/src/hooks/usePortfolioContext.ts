import { createContext, useContext } from 'react';
import type { IsoDate, LockedPortfolioFile, PortfolioFileSummary, ReportingPeriod, TaxonomyDetail, Timeframe, TimeframeKey } from '@/api/types';
import { timeframeStart, todayIsoDate } from '@/lib/dates';
import type { DisplayLocale, SupportedLocale } from '@/lib/format';

export type ThemeMode = 'dark' | 'light';
/** What the user chose; `system` follows the device. */
export type ThemeChoice = 'system' | ThemeMode;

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

export function timeframeToDateRange(timeframe: TimeframeKey): { from?: IsoDate; to: IsoDate } {
  return { from: timeframeStart(timeframe), to: todayIsoDate() };
}

/** The period's end when it lies in the past, for as-of reads (holdings, taxonomies); today otherwise. */
export function pastPeriodEnd(dateRange: { to: IsoDate }): IsoDate | undefined {
  return dateRange.to < todayIsoDate() ? dateRange.to : undefined;
}

export interface PortfolioContextValue {
  files: PortfolioFileSummary[];
  setFiles: (files: PortfolioFileSummary[], locked: readonly LockedPortfolioFile[]) => void;
  /** The file of this tab while it waits for its password: no other file takes its place unasked. */
  lockedFile: LockedPortfolioFile | null;
  selectedFileId: string | null;
  selectedFile: PortfolioFileSummary | null;
  setSelectedFileId: (id: string) => void;
  /** Cleans persisted per-file browser state after deleting a file and switches active file if needed. */
  handleFileDeleted: (deletedFileId: string, remainingFiles: PortfolioFileSummary[]) => PortfolioFileSummary | null;
  /** Request value of the global filter: depots, accounts or a group and categories, comma-separated, or `all`. */
  filter: string;
  /** The depot, account or grouped accounts of the filter; several ids are joined by commas. */
  depotFilter: string;
  setDepotFilter: (filter: string) => void;
  /** Categories the global filter narrows to, as `<taxonomyId>:<categoryId>` (OR within, AND across taxonomies). */
  categoryFilter: string[];
  setCategoryFilter: (categories: string[]) => void;
  currency: string;
  setCurrency: (currency: string) => void;
  timeframe: Timeframe;
  /** Also leaves the day view. */
  setTimeframe: (tf: Timeframe) => void;
  /** The day view (1D) is chosen where a page has one; kept for the session, beside the period of the other pages. */
  dayView: boolean;
  setDayView: (on: boolean) => void;
  dateRange: { from?: IsoDate; to: IsoDate };
  /** The period is that of a dashboard tile: `setTimeframe` changes the app's, not this one. */
  ownPeriod?: boolean;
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
  /** An overview page's title (PageHeader `section`, desktop) once it has scrolled out of view; else null. */
  scrolledSectionTitle: string | null;
  setScrolledSectionTitle: (title: string | null) => void;
  /** The theme on screen. */
  theme: ThemeMode;
  themeChoice: ThemeChoice;
  setThemeChoice: (choice: ThemeChoice) => void;
  /** The UI language, for everything but formatting: typed numbers, draft keys, requests. */
  language: SupportedLocale;
  /** For the formatters of `lib/format`: the language, and whether amounts are hidden. */
  locale: DisplayLocale;
  /** Privacy mode: amounts and share counts show as dots on this device. */
  amountsHidden: boolean;
  setAmountsHidden: (hidden: boolean) => void;
  setLocale: (lang: SupportedLocale) => void;
}

export const PortfolioContext = createContext<PortfolioContextValue | null>(null);

export function usePortfolio(): PortfolioContextValue {
  const ctx = useContext(PortfolioContext);
  if (!ctx) throw new Error('usePortfolio must be used within PortfolioProvider');
  return ctx;
}
