import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { PortfolioFileSummary, TaxonomyDetail, TimeframeKey } from '@/api/types';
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
  filter: string;
  setFilter: (filter: string) => void;
  currency: string;
  setCurrency: (currency: string) => void;
  timeframe: TimeframeKey;
  setTimeframe: (tf: TimeframeKey) => void;
  dateRange: { from?: string; to: string };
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
  const [filter, setFilter] = useState<string>('all');
  const [currencyOverride, setCurrencyOverride] = useState<string | null>(null);
  const [timeframe, setTimeframe] = useState<TimeframeKey>('MAX');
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
    setFilter('all');
    setCurrencyOverride(null);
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

  const currency = currencyOverride ?? selectedFile?.baseCurrency ?? 'EUR';
  const dateRange = useMemo(() => timeframeToDateRange(timeframe), [timeframe]);

  const value = useMemo<PortfolioContextValue>(
    () => ({
      files,
      setFiles,
      selectedFileId: activeFileId,
      selectedFile,
      setSelectedFileId,
      filter,
      setFilter,
      currency,
      setCurrency: setCurrencyOverride,
      timeframe,
      setTimeframe,
      dateRange,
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
      currency,
      timeframe,
      dateRange,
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
