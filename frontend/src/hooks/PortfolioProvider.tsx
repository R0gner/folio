import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { api } from '@/api/client';
import type { LockedPortfolioFile, PortfolioFileSummary, TaxonomyDetail, Timeframe } from '@/api/types';
import { useAuth } from '@/hooks/useAuth';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { persistentStore, usePersistentState } from '@/hooks/usePersistentState';
import {
  PortfolioContext,
  pickSmartDefaultTaxonomy,
  timeframeToDateRange,
  type PortfolioContextValue,
  type ThemeChoice,
  type ThemeMode,
} from '@/hooks/usePortfolioContext';
import { setAppLanguage } from '@/i18n';
import { isIsoDate } from '@/lib/dates';
import { filterValue } from '@/lib/dashboards';
import { keepFileInTab, setLinkedFile, storeFile, storedFiles } from '@/lib/newTabFile';
import { displayLocale, type SupportedLocale } from '@/lib/format';

const THEME_STORAGE_KEY = 'folio.theme';

function savedThemeChoice(): ThemeChoice {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // ignore
  }
  return 'system';
}

function loadSavedTaxonomyId(fileId: string | null): string | null {
  if (!fileId) return null;
  try {
    return localStorage.getItem(`folio.selectedTaxonomy.${fileId}`);
  } catch {
    return null;
  }
}

function clearDeletedFileStorage(fileId: string): void {
  try {
    localStorage.removeItem(`folio.selectedTaxonomy.${fileId}`);
    const importPrefix = `folio.importTarget.${fileId}.`;
    const localKeys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(importPrefix)) localKeys.push(k);
    }
    for (const k of localKeys) localStorage.removeItem(k);
  } catch {
    // ignore storage errors
  }
  try {
    const draftPrefix = `folio.draft.${fileId}.`;
    const rulesSuffix = `.${fileId}`;
    const sessionKeys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && (k.startsWith(draftPrefix) || (k.startsWith('folio.rules.') && k.endsWith(rulesSuffix)))) {
        sessionKeys.push(k);
      }
    }
    for (const k of sessionKeys) sessionStorage.removeItem(k);
  } catch {
    // ignore storage errors
  }
}

const PRESET_KEYS: readonly string[] = ['1M', '3M', 'YTD', '1Y', '3Y', '5Y', 'MAX'];

/** A stored timeframe the API accepts; anything else (hand-edited, outdated) falls back to the default. */
function isTimeframe(value: unknown): boolean {
  if (typeof value === 'string') return PRESET_KEYS.includes(value);
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.code === 'string' &&
    isIsoDate(v.from) &&
    isIsoDate(v.to) &&
    v.from <= v.to
  );
}

export function PortfolioProvider({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  const [files, setFilesState] = useState<PortfolioFileSummary[]>([]);
  const [selectedFileId, setSelectedFileIdState] = useState<string | null>(() => storedFiles()[0] ?? null);
  const [locked, setLocked] = useState<readonly LockedPortfolioFile[]>([]);
  const { authenticated } = useAuth();
  const [depotFilter, setDepotFilter] = useState<string>('all');
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  // Reporting currency chosen in the settings, per portfolio file (falls back to the file's base currency).
  const [currencyByFile, setCurrencyByFile] = usePersistentState<Record<string, string>>('folio.currency', {}, {
    storage: 'local',
  });
  const [timeframe, setStoredTimeframe] = usePersistentState<Timeframe>('folio.timeframe', 'MAX', {
    storage: 'local',
    isValid: isTimeframe,
  });
  const [dayView, setDayView] = usePersistentState('folio.day-view', false, { isValid: (v) => typeof v === 'boolean' });
  const setTimeframe = useCallback(
    (tf: Timeframe) => {
      setDayView(false);
      setStoredTimeframe(tf);
    },
    [setDayView, setStoredTimeframe],
  );
  const [themeChoice, setThemeChoiceState] = useState<ThemeChoice>(savedThemeChoice);
  const deviceDark = useMediaQuery('(prefers-color-scheme: dark)');
  const theme: ThemeMode = themeChoice === 'system' ? (deviceDark ? 'dark' : 'light') : themeChoice;
  const [taxonomyByFile, setTaxonomyByFile] = useState<Record<string, string>>({});
  const [detailTitle, setDetailTitle] = useState<string | null>(null);
  const [largeTitleInView, setLargeTitleInView] = useState<boolean | null>(null);
  const [scrolledSectionTitle, setScrolledSectionTitle] = useState<string | null>(null);

  const language: SupportedLocale = i18n.language.startsWith('de') ? 'de' : 'en';
  // Read before the first render, so a reload in front of others never shows an amount.
  const [amountsHidden, setAmountsHidden] = usePersistentState('folio.amounts-hidden', false, {
    storage: 'local',
    isValid: (v) => typeof v === 'boolean',
  });
  const locale = displayLocale(language, amountsHidden);

  // Same rule as the inline script in index.html, which runs before the first paint.
  useLayoutEffect(() => {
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
  }, [theme]);

  const setThemeChoice = useCallback((choice: ThemeChoice) => {
    setThemeChoiceState(choice);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, choice);
    } catch {
      // ignore
    }
  }, []);

  const setLocale = useCallback((lang: SupportedLocale) => {
    setAppLanguage(lang);
  }, []);

  const setFiles = useCallback((incoming: PortfolioFileSummary[], incomingLocked: readonly LockedPortfolioFile[]) => {
    setFilesState(incoming);
    setLocked(incomingLocked);
    if (incoming.length > 0) {
      const exists = (id: string) => incoming.some((f) => f.id === id) || incomingLocked.some((f) => f.id === id);
      setSelectedFileIdState((current) =>
        current && exists(current) ? current : (storedFiles().find(exists) ?? incoming[0].id),
      );
    } else {
      setSelectedFileIdState(null);
    }
  }, []);

  const setSelectedFileId = useCallback((id: string) => {
    setSelectedFileIdState(id);
    setDepotFilter('all');
    setCategoryFilter([]);
    storeFile(id);
  }, []);

  const lockedFile = locked.find((f) => f.id === selectedFileId) ?? null;
  const selectedFile = useMemo(
    () => (lockedFile ? null : (files.find((f) => f.id === selectedFileId) ?? files[0] ?? null)),
    [files, lockedFile, selectedFileId],
  );

  const activeFileId = selectedFile?.id ?? null;
  useEffect(() => setLinkedFile(files.length > 1 ? activeFileId : null), [files.length, activeFileId]);
  useEffect(() => {
    if (activeFileId) keepFileInTab(activeFileId);
  }, [activeFileId]);

  const handleFileDeleted = useCallback(
    (deletedFileId: string, remainingFiles: PortfolioFileSummary[]): PortfolioFileSummary | null => {
      clearDeletedFileStorage(deletedFileId);
      setCurrencyByFile((prev) => {
        const next = { ...persistentStore.read('folio.currency', prev, { storage: 'local' }) };
        delete next[deletedFileId];
        return next;
      });
      setTaxonomyByFile((prev) => {
        if (!(deletedFileId in prev)) return prev;
        const next = { ...prev };
        delete next[deletedFileId];
        return next;
      });
      setFilesState(remainingFiles);
      if (activeFileId !== deletedFileId && selectedFileId !== deletedFileId) {
        return null;
      }
      if (remainingFiles.length === 0) {
        setSelectedFileIdState(null);
        setDepotFilter('all');
        setCategoryFilter([]);
        storeFile(null);
        return null;
      }
      const sorted = [...remainingFiles].sort((a, b) => a.name.localeCompare(b.name, language));
      const nextActive = sorted[0];
      setSelectedFileId(nextActive.id);
      return nextActive;
    },
    [activeFileId, selectedFileId, language, setCurrencyByFile, setSelectedFileId],
  );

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
        // Another tab may have chosen a currency for its file since this one was loaded.
        const next = { ...persistentStore.read('folio.currency', prev, { storage: 'local' }) };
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
  // A selected custom period removed elsewhere (another tab, an agent) falls back to the default.
  const knownPeriods = useRef<{ fileId: string | null; codes: Set<string> } | null>(null);
  const customCode = typeof timeframe === 'string' ? null : timeframe.code;
  useEffect(() => {
    if (!periodsQuery.data) return;
    const codes = new Set(periodsQuery.data.periods.map((p) => p.code));
    const previous = knownPeriods.current;
    knownPeriods.current = { fileId: activeFileId, codes };
    if (customCode && previous?.fileId === activeFileId && previous.codes.has(customCode) && !codes.has(customCode)) {
      setStoredTimeframe('MAX');
    }
  }, [periodsQuery.data, activeFileId, customCode, setStoredTimeframe]);
  const dateRange = useMemo(() => {
    if (typeof timeframe === 'string') return timeframeToDateRange(timeframe);
    // the file's list re-resolves relative periods each day; the stored range covers the first render
    const current = reportingPeriods.find((p) => p.code === timeframe.code) ?? timeframe;
    return { from: current.from, to: current.to };
  }, [timeframe, reportingPeriods]);
  const filter = useMemo(
    () => filterValue(depotFilter, categoryFilter),
    [depotFilter, categoryFilter],
  );

  const value = useMemo<PortfolioContextValue>(
    () => ({
      files,
      setFiles,
      lockedFile,
      selectedFileId: activeFileId,
      selectedFile,
      setSelectedFileId,
      handleFileDeleted,
      filter,
      depotFilter,
      setDepotFilter,
      categoryFilter,
      setCategoryFilter,
      currency,
      setCurrency,
      timeframe,
      setTimeframe,
      dayView,
      setDayView,
      dateRange,
      reportingPeriods,
      selectedTaxonomyId,
      setSelectedTaxonomyId,
      resolveActiveTaxonomy,
      detailTitle,
      setDetailTitle,
      largeTitleInView,
      setLargeTitleInView,
      scrolledSectionTitle,
      setScrolledSectionTitle,
      theme,
      themeChoice,
      setThemeChoice,
      language,
      locale,
      amountsHidden,
      setAmountsHidden,
      setLocale,
    }),
    [
      files,
      setFiles,
      lockedFile,
      activeFileId,
      selectedFile,
      setSelectedFileId,
      handleFileDeleted,
      filter,
      depotFilter,
      categoryFilter,
      currency,
      setCurrency,
      timeframe,
      setTimeframe,
      dayView,
      setDayView,
      dateRange,
      reportingPeriods,
      selectedTaxonomyId,
      setSelectedTaxonomyId,
      resolveActiveTaxonomy,
      detailTitle,
      largeTitleInView,
      scrolledSectionTitle,
      theme,
      themeChoice,
      setThemeChoice,
      language,
      locale,
      amountsHidden,
      setAmountsHidden,
      setLocale,
    ],
  );

  return <PortfolioContext.Provider value={value}>{children}</PortfolioContext.Provider>;
}

