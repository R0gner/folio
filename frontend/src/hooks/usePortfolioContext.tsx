import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import type {
  PortfolioFileSummary,
  ReportingPeriod,
  TaxonomyDetail,
  Timeframe,
  TimeframeKey,
} from '@/api/types';
import { useAuth } from '@/hooks/useAuth';
import { usePersistentState } from '@/hooks/usePersistentState';
import { setAppLanguage } from '@/i18n';
import type { SupportedLocale } from '@/lib/format';

export type ThemeMode = 'dark' | 'light';

const THEME_STORAGE_KEY = 'folio.theme';
const FILE_STORAGE_KEY = 'folio.fileId';
const PREFERRED_TAXONOMY_RE = /wertpapierart|asset|anlagekategorien/i;

function getInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return 'dark';
}

function loadSavedTaxonomyId(fileId: string | null): string | null {
  if (!fileId) return null;
  try {
    return localStorage.getItem(`folio.selectedTaxonomy.${fileId}`);
  } catch {
    return null;
  }
}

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

const PRESET_KEYS: readonly string[] = ['1M', '3M', 'YTD', '1Y', '3Y', '5Y', 'MAX'];

function isTimeframe(value: unknown): boolean {
  if (typeof value === 'string') return PRESET_KEYS.includes(value);
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.code === 'string' && typeof v.from === 'string' && typeof v.to === 'string';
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

interface PortfolioContextValue {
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

const PortfolioContext = createContext<PortfolioContextValue | null>(null);

export function PortfolioProvider({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  const [files, setFilesState] = useState<PortfolioFileSummary[]>([]);
  const [selectedFileId, setSelectedFileIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(FILE_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const { authenticated } = useAuth();
  const [depotFilter, setDepotFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  // Reporting currency chosen in the settings, per portfolio file (falls back to the file's base currency).
  const [currencyByFile, setCurrencyByFile] = usePersistentState<Record<string, string>>('folio.currency', {}, {
    storage: 'local',
  });
  const [timeframe, setTimeframe] = usePersistentState<Timeframe>('folio.timeframe', 'MAX', {
    storage: 'local',
    isValid: isTimeframe,
  });
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [taxonomyByFile, setTaxonomyByFile] = useState<Record<string, string>>({});
  const [detailTitle, setDetailTitle] = useState<string | null>(null);
  const [largeTitleInView, setLargeTitleInView] = useState<boolean | null>(null);

  const locale: SupportedLocale = i18n.language.startsWith('de') ? 'de' : 'en';

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
      root.classList.remove('light');
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0b0c0f' : '#fbfbfa');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setLocale = useCallback((lang: SupportedLocale) => {
    setAppLanguage(lang);
  }, []);

  const setFiles = useCallback((incoming: PortfolioFileSummary[]) => {
    setFilesState(incoming);
    if (incoming.length > 0) {
      setSelectedFileIdState((current) => {
        if (current && incoming.some((f) => f.id === current)) {
          return current;
        }
        return incoming[0].id;
      });
    }
  }, []);

  const setSelectedFileId = useCallback((id: string) => {
    setSelectedFileIdState(id);
    setDepotFilter('all');
    setCategoryFilter([]);
    try {
      localStorage.setItem(FILE_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  const selectedFile = useMemo(
    () => files.find((f) => f.id === selectedFileId) ?? files[0] ?? null,
    [files, selectedFileId],
  );

  const activeFileId = selectedFile?.id ?? null;

  const selectedTaxonomyId = useMemo(() => {
    if (!activeFileId) return null;
    return taxonomyByFile[activeFileId] ?? loadSavedTaxonomyId(activeFileId);
  }, [activeFileId, taxonomyByFile]);

  const setSelectedTaxonomyId = useCallback(
    (taxonomyId: string) => {
      if (!activeFileId) return;
      setTaxonomyByFile((prev) => ({ ...prev, [activeFileId]: taxonomyId }));
      try {
        localStorage.setItem(`folio.selectedTaxonomy.${activeFileId}`, taxonomyId);
      } catch {
        // ignore
      }
    },
    [activeFileId],
  );

  const resolveActiveTaxonomy = useCallback(
    (taxonomies: TaxonomyDetail[]): TaxonomyDetail | null => {
      if (taxonomies.length === 0) return null;
      if (selectedTaxonomyId) {
        const match = taxonomies.find((tax) => tax.id === selectedTaxonomyId);
        if (match) return match;
      }
      return pickSmartDefaultTaxonomy(taxonomies);
    },
    [selectedTaxonomyId],
  );

  const baseCurrency = selectedFile?.baseCurrency ?? 'EUR';
  const currency = (activeFileId && currencyByFile[activeFileId]) || baseCurrency;
  const setCurrency = useCallback(
    (code: string) => {
      if (!activeFileId) return;
      setCurrencyByFile((prev) => {
        const next = { ...prev };
        if (code === baseCurrency) delete next[activeFileId];
        else next[activeFileId] = code;
        return next;
      });
    },
    [activeFileId, baseCurrency, setCurrencyByFile],
  );
  const periodsQuery = useQuery({
    queryKey: ['reporting-periods', activeFileId],
    queryFn: () => api.getReportingPeriods(activeFileId!),
    enabled: Boolean(activeFileId) && authenticated,
    staleTime: 5 * 60_000,
  });
  const reportingPeriods = useMemo(() => periodsQuery.data?.periods ?? [], [periodsQuery.data]);
  const dateRange = useMemo(() => {
    if (typeof timeframe === 'string') return timeframeToDateRange(timeframe);
    // the file's list re-resolves relative periods each day; the stored range covers the first render
    const current = reportingPeriods.find((p) => p.code === timeframe.code) ?? timeframe;
    return { from: current.from, to: current.to };
  }, [timeframe, reportingPeriods]);
  const filter = useMemo(
    () => [...(depotFilter === 'all' ? [] : [depotFilter]), ...categoryFilter].join(',') || 'all',
    [depotFilter, categoryFilter],
  );

  const value = useMemo<PortfolioContextValue>(
    () => ({
      files,
      setFiles,
      selectedFileId: activeFileId,
      selectedFile,
      setSelectedFileId,
      filter,
      depotFilter,
      setDepotFilter,
      categoryFilter,
      setCategoryFilter,
      currency,
      setCurrency,
      timeframe,
      setTimeframe,
      dateRange,
      reportingPeriods,
      selectedTaxonomyId,
      setSelectedTaxonomyId,
      resolveActiveTaxonomy,
      detailTitle,
      setDetailTitle,
      largeTitleInView,
      setLargeTitleInView,
      theme,
      toggleTheme,
      locale,
      setLocale,
    }),
    [
      files,
      setFiles,
      activeFileId,
      selectedFile,
      setSelectedFileId,
      filter,
      depotFilter,
      categoryFilter,
      currency,
      setCurrency,
      timeframe,
      setTimeframe,
      dateRange,
      reportingPeriods,
      selectedTaxonomyId,
      setSelectedTaxonomyId,
      resolveActiveTaxonomy,
      detailTitle,
      largeTitleInView,
      theme,
      toggleTheme,
      locale,
      setLocale,
    ],
  );

  return <PortfolioContext.Provider value={value}>{children}</PortfolioContext.Provider>;
}

export function usePortfolio(): PortfolioContextValue {
  const ctx = useContext(PortfolioContext);
  if (!ctx) throw new Error('usePortfolio must be used within PortfolioProvider');
  return ctx;
}
