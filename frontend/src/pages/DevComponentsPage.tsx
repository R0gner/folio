import { useCallback, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  Layers,
  LayoutTemplate,
  List,
  Moon,
  Palette,
  Pencil,
  PieChart,
  Plus,
  Save,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react';
import type { PerformanceSeriesPoint } from '@/api/types';
import { DayChart } from '@/components/charts/DayChart';
import { DonutChart } from '@/components/charts/DonutChart';
import { PerformanceChart } from '@/components/charts/PerformanceChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { AmountsToggle } from '@/components/layout/AmountsToggle';
import { MobileFilterSheet } from '@/components/layout/MobileFilterSheet';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { MaskList } from '@/components/maintenance/MaskList';
import { EditorPane, MaskFooter, MaskFrame, MaskLayout } from '@/components/maintenance/MaskLayout';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { ChoiceList } from '@/components/ui/ChoiceList';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { ColumnsEditor } from '@/components/ui/ColumnsEditor';
import { ConfigurableList, type ColumnDef, type FixedColumn } from '@/components/ui/ConfigurableList';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailFields, DetailSheet } from '@/components/ui/DetailSheet';
import { BottomSheet, ModalDialog } from '@/components/ui/Dialog';
import { Disclosure } from '@/components/ui/Disclosure';
import { DropZone } from '@/components/ui/DropZone';
import { EditableTitle } from '@/components/ui/EditableTitle';
import { ErrorDetail } from '@/components/ui/ErrorDetail';
import { Fab, PrimaryAction } from '@/components/ui/Fab';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { Notice } from '@/components/ui/Notice';
import { PageMenu } from '@/components/ui/PageMenu';
import { PageTabs, TabPanel } from '@/components/ui/PageTabs';
import { OptionList, OptionRow } from '@/components/ui/OptionList';
import { PagedList, type RowType } from '@/components/ui/PagedList';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { QueryState } from '@/components/ui/QueryState';
import { ReorderList } from '@/components/ui/ReorderList';
import { SearchInput } from '@/components/ui/SearchInput';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/Select';
import { Snackbar } from '@/components/ui/Snackbar';
import { SplitView } from '@/components/ui/SplitView';
import { Switch } from '@/components/ui/Switch';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { TileArrangement } from '@/components/widgets/TileArrangement';
import { useShareImage } from '@/hooks/usePageActions';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { cn } from '@/lib/cn';
import { COLOR_PALETTE, contrastInkFor } from '@/lib/color';
import { newWidget } from '@/lib/dashboards';
import { asIsoDate } from '@/lib/dates';
import { formatCompactAxis, formatCurrency } from '@/lib/format';
import type { ShareModel } from '@/lib/shareImage/model';
import { PERFORMANCE_PATH } from '@/lib/routes';

const SAMPLE_TILES = [newWidget('kpi', 3), newWidget('kpi', 3, { metric: 'ttwror' }), newWidget('performance', 6), newWidget('allocation', 4), newWidget('holdings', 8)];

const SAMPLE_SHARE: ShareModel = {
  title: 'Asset classes',
  subtitle: 'As of Dec 22, 2026',
  rows: [
    { id: 'equity', name: 'Equity', color: '#6366f1', cells: [{ text: () => '72%' }] },
    { id: 'bonds', name: 'Bonds', color: '#10b981', cells: [{ text: () => '28%' }] },
  ],
};

const GALLERY_TABS = ['foundations', 'primitives', 'patterns', 'templates'] as const;
type GalleryTab = (typeof GALLERY_TABS)[number];

function isGalleryTab(value: string | null): value is GalleryTab {
  return GALLERY_TABS.includes(value as GalleryTab);
}

const SURFACE_TOKENS = [
  { name: 'bg', cssVar: '--folio-bg', swatchClass: 'bg-bg', light: '#fbfbfa', dark: '#0b0c0f', note: 'App canvas' },
  { name: 'surface', cssVar: '--folio-surface', swatchClass: 'bg-surface', light: '#ffffff', dark: '#12141a', note: 'Cards, sheets, inputs' },
  { name: 'surface-subtle', cssVar: '--folio-surface-subtle', swatchClass: 'bg-surface-subtle', light: '#f7f6f3', dark: '#15171e', note: 'Table headers, subtle bands' },
  { name: 'surface-hover', cssVar: '--folio-surface-hover', swatchClass: 'bg-surface-hover', light: '#f4f4f2', dark: '#191c24', note: 'Row hover, pill tracks' },
  { name: 'border', cssVar: '--folio-border', swatchClass: 'bg-border', light: '#e6e5e1', dark: '#222631', note: 'Dividers, card outlines' },
  { name: 'border-strong', cssVar: '--folio-border-strong', swatchClass: 'bg-border-strong', light: '#d3d2cc', dark: '#313647', note: 'Popovers, active borders' },
] as const;

const TEXT_TOKENS = [
  { name: 'fg', cssVar: '--folio-fg', textClass: 'text-fg', light: '#1f1f1d', dark: '#f3f4f6', sample: 'Primary headings & financial figures' },
  { name: 'fg-muted', cssVar: '--folio-fg-muted', textClass: 'text-fg-muted', light: '#686762', dark: '#8b91a0', sample: 'Subtitles, labels & table metadata (WCAG AA >= 4.5:1)' },
  { name: 'fg-subtle', cssVar: '--folio-fg-subtle', textClass: 'text-fg-subtle', light: '#71706a', dark: '#7d8495', sample: 'Placeholders, timestamps & micro captions (WCAG AA >= 4.5:1)' },
] as const;

const SEMANTIC_TOKENS = [
  {
    name: 'accent / accent-fg',
    pairClass: 'bg-accent text-accent-fg',
    light: '#4f46e5 / #ffffff',
    dark: '#818cf8 / #0b0c0f',
    sample: 'Primary action',
  },
  {
    name: 'positive / positive-bg',
    pairClass: 'bg-positive-bg text-positive',
    light: '#047857',
    dark: '#34d399',
    sample: '+19.40% Gain',
  },
  {
    name: 'negative / negative-bg',
    pairClass: 'bg-negative-bg text-negative',
    light: '#cc2222',
    dark: '#f87171',
    sample: '-3.20% Loss',
  },
  {
    name: 'negative-solid / negative-fg',
    pairClass: 'bg-negative-solid text-negative-fg',
    light: '#cc2222 / #ffffff',
    dark: '#f87171 / #0b0c0f',
    sample: 'Delete confirm',
  },
  {
    name: 'warning / warning-bg',
    pairClass: 'bg-warning-bg text-warning',
    light: '#a34a07',
    dark: '#fbbf24',
    sample: 'PP Warning',
  },
] as const;

const TYPOGRAPHY_SCALE = [
  { role: 'Hero Figure', classes: 'text-3xl font-semibold tracking-tight tabular-nums', sample: '€124,850.42', usage: 'PageHeader figure=' },
  { role: 'Detail / Pane Title', classes: 'text-xl md:text-2xl font-semibold tracking-tight', sample: 'MSCI World UCITS ETF', usage: 'PageHeader detail / pane' },
  { role: 'Section Title', classes: 'text-xl font-semibold tracking-tight', sample: 'Holdings', usage: 'PageHeader section (desktop)' },
  { role: 'Dialog / Sheet Title', classes: 'text-base font-semibold', sample: 'Edit API key', usage: 'BottomSheet, DetailSheet, ModalDialog' },
  { role: 'Card Heading', classes: 'text-sm font-semibold tracking-tight', sample: 'Performance', usage: 'PageSection title, topbar compact title' },
  { role: 'Body / Row', classes: 'text-sm', sample: 'All valuations come from Portfolio Performance Core.', usage: 'Table rows, forms, body copy' },
  { role: 'Label / Hint', classes: 'text-xs text-fg-muted', sample: '12 positions · fractional shares allowed', usage: 'FormField labels, subtitles, badges' },
  { role: 'Micro Meta', classes: 'text-[11px] text-fg-subtle', sample: 'UPDATED 2 MIN AGO · EUR', usage: 'Counts, timestamps, sidebar sections' },
  { role: 'Monospace', classes: 'font-mono text-xs tabular-nums', sample: 'IE00B4L5Y983 · #818CF8', usage: 'ISIN/WKN, hex codes, backup IDs' },
] as const;

const SAMPLE_TX_TYPES = [
  'BUY',
  'DELIVERY_INBOUND',
  'DEPOSIT',
  'SELL',
  'DELIVERY_OUTBOUND',
  'REMOVAL',
  'DIVIDENDS',
  'INTEREST',
  'INTEREST_CHARGE',
  'TAXES',
  'TAX_REFUND',
  'FEES',
  'FEES_REFUND',
  'TRANSFER_IN',
  'TRANSFER_OUT',
];

const SAMPLE_DAY = [
  { time: '2026-06-12T07:00:00Z', value: 10_000 },
  { time: '2026-06-12T08:30:00Z', value: 10_042 },
  { time: '2026-06-12T10:00:00Z', value: 9_981 },
  { time: '2026-06-12T11:30:00Z', value: 9_964 },
  { time: '2026-06-12T13:00:00Z', value: 10_061 },
];
const dayAxis = (value: number) => formatCompactAxis(value, 'EUR', 'en', true);
const dayPopup = (index: number) => ({ value: formatCurrency(SAMPLE_DAY[index].value, 'EUR', 'en') });

const SAMPLE_SERIES: PerformanceSeriesPoint[] = [
  { date: asIsoDate('2026-01-01'), totalValue: 10000, investedCapital: 10000, accumulatedReturn: 0, delta: 0, netTransfer: 0 },
  {
    date: asIsoDate('2026-03-01'),
    totalValue: 10850,
    investedCapital: 10200,
    accumulatedReturn: 0.064,
    delta: 650,
    netTransfer: 200,
  },
  {
    date: asIsoDate('2026-06-01'),
    totalValue: 11400,
    investedCapital: 10400,
    accumulatedReturn: 0.098,
    delta: 1000,
    netTransfer: 200,
  },
  {
    date: asIsoDate('2026-09-01'),
    totalValue: 12150,
    investedCapital: 10600,
    accumulatedReturn: 0.148,
    delta: 1550,
    netTransfer: 200,
  },
  {
    date: asIsoDate('2026-12-01'),
    totalValue: 12900,
    investedCapital: 10800,
    accumulatedReturn: 0.194,
    delta: 2100,
    netTransfer: 200,
  },
];

interface SampleRow {
  id: string;
  name: string;
  value: number;
  returnPct: number;
}

const GALLERY_FIXED: FixedColumn<SampleRow> = {
  header: 'Security',
  sortValue: (r) => r.name,
  cell: (r) => <div className="font-medium text-fg truncate">{r.name}</div>,
  mobile: (r) => <div className="text-sm font-medium text-fg truncate">{r.name}</div>,
};

const GALLERY_DEFS: ColumnDef<SampleRow>[] = [
  { id: 'value', label: 'Value', header: 'Value', group: 'Figures', sortValue: (r) => r.value, cell: (r) => r.value.toFixed(2), compact: (r) => r.value.toFixed(2) },
  { id: 'return', label: 'Return', header: 'Return', group: 'Figures', sortValue: (r) => r.returnPct, cell: (r) => `${r.returnPct.toFixed(1)} %`, compact: (r) => `${r.returnPct.toFixed(1)} %` },
  { id: 'id', label: 'Row id', short: 'Id', header: 'Id', group: 'Other', cell: (r) => r.id, compact: (r) => r.id },
];

const SAMPLE_NAMES = [
  'MSCI World UCITS ETF',
  'Euro Stoxx 600 ETF',
  'Global Aggregate Bond',
  'Emerging Markets IMI',
  'S&P 500 Equal Weight',
];
const PAGE_SIZE = 5;
const MAX_PAGES = 4;

/** Fake server pages, so the gallery shows `PagedList` auto-loading like a real `useInfiniteQuery`. */
function samplePage(page: number): SampleRow[] {
  return SAMPLE_NAMES.map((name, i) => {
    const n = page * PAGE_SIZE + i;
    return {
      id: String(n),
      name: page === 0 ? name : `${name} #${page + 1}`,
      value: 15000 - n * 640.5,
      returnPct: 24.8 - n * 2.3,
    };
  });
}

const SORT_FIELDS = ['name', 'value', 'returnPct'] as const;
type SampleSortField = (typeof SORT_FIELDS)[number];
const COMPARATORS: Record<SampleSortField, Comparator<SampleRow>> = {
  name: byText((r) => r.name),
  value: byNumber((r) => r.value),
  returnPct: byNumber((r) => r.returnPct),
};

type QueryDemo = 'data' | 'loading' | 'error' | 'empty';
const QUERY_DEMOS: Record<QueryDemo, { data: SampleRow[] | undefined; error: unknown; isError: boolean }> = {
  data: { data: samplePage(0).slice(0, 2), error: null, isError: false },
  loading: { data: undefined, error: null, isError: false },
  error: { data: undefined, error: new Error('HTTP 503: portfolio is reloading'), isError: true },
  empty: { data: [], error: null, isError: false },
};

const MASK_DEMO_ITEMS = [
  { id: 'acc-1', name: 'Brokerage Cash (EUR)', kind: 'Cash account', currency: 'EUR' },
  { id: 'dep-1', name: 'Main Depot', kind: 'Securities depot', currency: 'EUR' },
] as const;

export function DevComponentsPage() {
  useShareImage(SAMPLE_SHARE);
  const { theme, setThemeChoice, language, setLocale } = usePortfolio();
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab');
  const tab: GalleryTab = isGalleryTab(rawTab) ? rawTab : 'foundations';
  const setTab = (next: GalleryTab) =>
    setParams(next === 'foundations' ? {} : { tab: next }, { replace: true });

  // Patterns tab state lifted only when needed to disable page swipe while removable rows are shown.
  const [rowType, setRowType] = useState<RowType>('event');

  return (
    <div className="min-h-screen bg-bg text-fg">
      {/* Minimal Standalone Gallery Top Bar (No Portfolio Sidebar / No Filter Controls) */}
      <header className="sticky top-0 z-30 h-12 md:h-14 border-b border-border bg-surface/95 backdrop-blur-md px-3.5 md:px-4 lg:px-6 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <FolioLogo className="h-7 w-7 shrink-0" />
          <span className="text-sm sm:text-base font-semibold tracking-tight text-fg truncate">Design System</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <SegmentedControl
            value={language}
            onValueChange={setLocale}
            ariaLabel="Language"
            size="sm"
            options={[
              { value: 'en', label: 'EN' },
              { value: 'de', label: 'DE' },
            ]}
          />

          <Button
            variant="secondary"
            size="iconSm"
            onClick={() => setThemeChoice(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>

          <Button variant="secondary" size="sm" asChild>
            <Link to="/">
              <span>Open App</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto md:px-4 md:py-6 lg:px-6">
        <Page>
          <PageHeader
            title="Folio Design System"
            subtitle="4-tier living component handbook — Foundations → Primitives → Patterns → Page Templates"
            tabs={
              <PageTabs
                value={tab}
                onValueChange={setTab}
                ariaLabel="Design system tiers"
                swipe={tab !== 'patterns' || rowType !== 'object'}
                tabs={[
                  { value: 'foundations', label: 'Foundations', icon: Palette },
                  { value: 'primitives', label: 'Primitives', icon: SlidersHorizontal },
                  { value: 'patterns', label: 'Patterns', icon: Layers },
                  { value: 'templates', label: 'Templates', icon: LayoutTemplate },
                ]}
              />
            }
          />

          <TabPanel index={GALLERY_TABS.indexOf(tab)}>
            {tab === 'foundations' && <FoundationsTab theme={theme} />}
            {tab === 'primitives' && <PrimitivesTab />}
            {tab === 'patterns' && <PatternsTab rowType={rowType} onRowTypeChange={setRowType} />}
            {tab === 'templates' && <TemplatesTab />}
          </TabPanel>
        </Page>
      </main>
    </div>
  );
}

function FoundationsTab({ theme }: { theme: 'dark' | 'light' }) {
  const [showHitAreas, setShowHitAreas] = useState(true);
  const [pillMode, setPillMode] = useState<'monthly' | 'yearly'>('monthly');
  const [touchSelect, setTouchSelect] = useState('eur');

  return (
    <>
      <PageSection
        title="Semantic Color Tokens"
        aside={<Badge variant="accent">{theme === 'dark' ? 'Dark · Linear Charcoal' : 'Light · Notion Warm'}</Badge>}
      >
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Surfaces &amp; Borders</h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {SURFACE_TOKENS.map((tok) => (
                <div key={tok.name} className="rounded-lg border border-border bg-bg p-2.5 space-y-2">
                  <div className={cn('h-10 w-full rounded-md border border-border-strong', tok.swatchClass)} />
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-fg">{tok.name}</span>
                      <span className="font-mono text-[11px] tabular-nums text-fg-muted">
                        {theme === 'dark' ? tok.dark : tok.light}
                      </span>
                    </div>
                    <div className="text-[11px] text-fg-subtle">{tok.note}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Text Hierarchy</h3>
            <div className="rounded-lg border border-border bg-surface divide-y divide-border">
              {TEXT_TOKENS.map((tok) => (
                <div key={tok.name} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 px-3 py-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-xs font-medium text-fg shrink-0">{tok.name}</span>
                    <span className={cn('text-sm truncate', tok.textClass)}>{tok.sample}</span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-fg-muted shrink-0">
                    {theme === 'dark' ? tok.dark : tok.light}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">
              Accent &amp; Status Pairs (WCAG AA Checked)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {SEMANTIC_TOKENS.map((tok) => (
                <div key={tok.name} className="rounded-lg border border-border bg-bg p-2.5 space-y-2">
                  <div className={cn('rounded-md px-3 py-2 text-xs font-semibold', tok.pairClass)}>{tok.sample}</div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-fg">{tok.name}</span>
                    <span className="font-mono text-[11px] tabular-nums text-fg-muted">
                      {theme === 'dark' ? tok.dark : tok.light}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </PageSection>

      <PageSection title="Curated 16-Color Palette (lib/color.ts)" aside={`${COLOR_PALETTE.length} swatches`}>
        <CardContent className="space-y-3">
          <p className="text-xs text-fg-muted">
            Shared between <code>ColorPicker</code> and chart-harmonious category styling. Tested in both Dark and Light
            themes; checkmarks and icons inside swatches pick ink via <code>contrastInkFor(hex)</code>.
          </p>
          <div className="grid grid-cols-4 sm:grid-cols-8 gap-2.5">
            {COLOR_PALETTE.map((swatch) => (
              <div key={swatch.key} className="rounded-lg border border-border bg-bg p-2 space-y-1.5">
                <div
                  className="h-9 w-full rounded-md ring-1 ring-inset ring-black/15 dark:ring-white/15 flex items-center justify-center text-[11px] font-semibold"
                  style={{ backgroundColor: swatch.hex, color: contrastInkFor(swatch.hex) }}
                >
                  Aa
                </div>
                <div className="text-xs font-medium text-fg capitalize truncate">{swatch.key}</div>
                <div className="font-mono text-[11px] uppercase tabular-nums text-fg-muted">{swatch.hex}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </PageSection>

      <PageSection title="Typography Scale & tabular-nums">
        <CardContent className="space-y-5">
          <div className="divide-y divide-border rounded-lg border border-border bg-surface">
            {TYPOGRAPHY_SCALE.map((row) => (
              <div key={row.role} className="px-3.5 py-2.5 flex flex-col md:flex-row md:items-baseline justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[11px] font-medium text-fg-subtle">
                    {row.role} · <code>{row.usage}</code>
                  </div>
                  <div className={cn('text-fg break-words', row.classes)}>{row.sample}</div>
                </div>
                <code className="text-[11px] text-fg-muted shrink-0">{row.classes}</code>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-border bg-bg p-3 space-y-1">
              <div className="text-xs font-semibold text-fg-muted">Proportional digits (avoid for figures)</div>
              <div className="text-base font-medium text-fg">€111,111.11</div>
              <div className="text-base font-medium text-fg">€888,888.88</div>
              <div className="text-base font-medium text-fg">€124,045.10</div>
            </div>
            <div className="rounded-lg border border-accent/40 bg-bg p-3 space-y-1">
              <div className="text-xs font-semibold text-accent">tabular-nums (mandatory for every number)</div>
              <div className="text-base font-medium text-fg tabular-nums">€111,111.11</div>
              <div className="text-base font-medium text-fg tabular-nums">€888,888.88</div>
              <div className="text-base font-medium text-fg tabular-nums">€124,045.10</div>
            </div>
          </div>
        </CardContent>
      </PageSection>

      <PageSection
        title="Touch Targets: Standard (44 px) vs. Compact Pills (32 px + ::after)"
        aside={
          <Switch label="Highlight 44 px hit area" checked={showHitAreas} onCheckedChange={setShowHitAreas} />
        }
      >
        <CardContent className="space-y-4">
          <p className="text-xs text-fg-muted">
            The <code>tap:</code> variant activates on phones (<code>&lt; 768 px</code>) and coarse pointers (tablets).
            Standard controls grow visibly to <code>44 px</code> (<code>tap:h-11</code>); compact pills stay visually slim
            (<code>h-8</code>, 32 px) and reach 44 px via an invisible <code>::after</code> hit-area extension (<code>-inset-y-1.5</code>).
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-lg border border-border bg-bg p-3.5 space-y-3">
              <div className="text-xs font-semibold text-fg">Standard Controls (h-9 desktop · tap:h-11 touch)</div>
              <div className="flex flex-wrap items-center gap-2">
                <Button>Primary</Button>
                <Button variant="secondary">Secondary</Button>
                <div className="w-32">
                  <Input placeholder="Amount" aria-label="Touch target sample input" />
                </div>
                <Select value={touchSelect} onValueChange={setTouchSelect}>
                  <SelectTrigger className="w-24" aria-label="Touch target sample currency">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="eur">EUR</SelectItem>
                    <SelectItem value="usd">USD</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-bg p-3.5 space-y-3">
              <div className="text-xs font-semibold text-fg">Compact Pills (h-8 visual · 44 px ::after hit area)</div>
              <div className="flex flex-wrap items-center gap-4 py-2">
                <div className="relative inline-flex">
                  {showHitAreas && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-y-1.5 inset-x-0 rounded-full border border-dashed border-accent"
                    />
                  )}
                  <SegmentedControl
                    value={pillMode}
                    onValueChange={setPillMode}
                    ariaLabel="Hit area sample mode"
                    options={[
                      { value: 'monthly', label: 'Monthly' },
                      { value: 'yearly', label: 'Yearly' },
                    ]}
                  />
                </div>
                <div className="relative inline-flex gap-1.5">
                  {showHitAreas && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute -inset-y-1.5 inset-x-0 rounded-full border border-dashed border-accent"
                    />
                  )}
                  <Button variant="pill" size="pill">
                    1Y
                  </Button>
                  <Button variant="pillActive" size="pill">
                    MAX
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </PageSection>
    </>
  );
}

function PrimitivesTab() {
  const [busyDemo, setBusyDemo] = useState(false);
  const [fieldValue, setFieldValue] = useState('12,5');
  const [currencyMd, setCurrencyMd] = useState('EUR');
  const [scopeSm, setScopeSm] = useState('all');
  const [colorValue, setColorValue] = useState('#f59e0b');
  const [switchOn, setSwitchOn] = useState(true);
  const [search, setSearch] = useState('');
  const [choice, setChoice] = useState('a');
  const [inlineTab, setInlineTab] = useState<'bookings' | 'trades' | 'dividends'>('bookings');
  const [segMode, setSegMode] = useState<'value' | 'percent'>('value');
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [editableSample, setEditableSample] = useState('Industries (GICS)');

  return (
    <>
      <PageSection title="Button — Roles, Sizes & States">
        <CardContent className="space-y-5">
          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">6 Semantic Roles</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-border bg-bg p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-fg">default</div>
                  <div className="text-[11px] text-fg-muted">One main action per area</div>
                </div>
                <Button variant="default" size="sm">Save</Button>
              </div>
              <div className="rounded-lg border border-border bg-bg p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-fg">secondary</div>
                  <div className="text-[11px] text-fg-muted">Cancel, Reset, Discard, toolbar</div>
                </div>
                <Button variant="secondary" size="sm">Cancel</Button>
              </div>
              <div className="rounded-lg border border-border bg-bg p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-fg">edit</div>
                  <div className="text-[11px] text-fg-muted">Edit triggers only</div>
                </div>
                <Button variant="edit" size="sm">
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  Edit
                </Button>
              </div>
              <div className="rounded-lg border border-border bg-bg p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-fg">danger</div>
                  <div className="text-[11px] text-fg-muted">Delete trigger (never ghost+red)</div>
                </div>
                <Button variant="danger" size="sm">
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Delete
                </Button>
              </div>
              <div className="rounded-lg border border-border bg-bg p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-fg">dangerSolid</div>
                  <div className="text-[11px] text-fg-muted">ConfirmDialog final confirm only</div>
                </div>
                <Button variant="dangerSolid" size="sm">Delete</Button>
              </div>
              <div className="rounded-lg border border-border bg-bg p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-fg">ghost</div>
                  <div className="text-[11px] text-fg-muted">Icon buttons &amp; subtle inline</div>
                </div>
                <Button variant="ghost" size="sm">Back</Button>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Sizes &amp; Pill Variants</h3>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm">size=&quot;sm&quot;</Button>
              <Button variant="secondary" size="default">size=&quot;default&quot;</Button>
              <Button variant="secondary" size="lg">size=&quot;lg&quot;</Button>
              <Button variant="secondary" size="icon" aria-label="Icon size button">
                <Plus className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button variant="secondary" size="iconSm" aria-label="Small icon size button">
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button variant="pill" size="pill">pill</Button>
              <Button variant="pillActive" size="pill">pillActive</Button>
            </div>
          </div>

          <div className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-fg-subtle">Busy &amp; Disabled States</h3>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                busy={busyDemo}
                onClick={() => {
                  setBusyDemo(true);
                  setTimeout(() => setBusyDemo(false), 2000);
                }}
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                Save (busy for 2 s)
              </Button>
              <Button variant="secondary" size="sm" busy>
                Checking
              </Button>
              <Button variant="ghost" size="iconSm" busy aria-label="Busy icon button">
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button disabled>Disabled Primary</Button>
              <Button variant="secondary" disabled>Disabled Secondary</Button>
              <Button variant="danger" disabled>Disabled Danger</Button>
            </div>
          </div>
        </CardContent>
      </PageSection>

      <PageSection title="Form Controls — FormField, Input, Select, ColorPicker, Switch, SearchInput, ChoiceList, EditableTitle & DropZone">
        <CardContent className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-start">
            <FormField
              label="Shares (Input)"
              hint="Fractional shares allowed"
              error={/^\d+([.,]\d+)?$/.test(fieldValue) ? null : 'Enter a number'}
            >
              {(field) => <Input {...field} value={fieldValue} onChange={(e) => setFieldValue(e.target.value)} />}
            </FormField>

            <FormField label='Select (size="md" · default)' hint="Matches Input height (h-9 / tap:h-11)">
              {(field) => (
                <Select value={currencyMd} onValueChange={setCurrencyMd}>
                  <SelectTrigger {...field} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="EUR">EUR — Euro</SelectItem>
                    <SelectItem value="USD">USD — US Dollar</SelectItem>
                    <SelectItem value="CHF">CHF — Swiss Franc</SelectItem>
                    <SelectItem value="GBP">GBP — British Pound</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </FormField>

            <FormField label='Select (size="sm" · toolbar)' hint="Compact height (h-8 / tap:h-11)">
              {(field) => (
                <Select value={scopeSm} onValueChange={setScopeSm}>
                  <SelectTrigger {...field} size="sm" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All accounts &amp; depots</SelectItem>
                    <SelectItem value="main">Main Depot</SelectItem>
                    <SelectItem value="cash">Brokerage Cash</SelectItem>
                  </SelectContent>
                </Select>
              )}
            </FormField>
          </div>

          <div className="flex flex-wrap items-start gap-6 pt-2 border-t border-border">
            <FormField label="ColorPicker" hint="Desktop popover, mobile BottomSheet">
              {(field) => (
                <ColorPicker
                  {...field}
                  value={colorValue}
                  onChange={setColorValue}
                  parentColor="#818cf8"
                  usedColors={['#818cf8', '#34d399', '#f59e0b']}
                />
              )}
            </FormField>

            <div className="space-y-1.5">
              <div className="text-xs font-medium text-fg-muted">Switch (never raw checkbox)</div>
              <div className="pt-1">
                <Switch label="Active savings plan" checked={switchOn} onCheckedChange={setSwitchOn} />
              </div>
            </div>

            <div className="flex-1 min-w-52 max-w-xs space-y-1.5">
              <div className="text-xs font-medium text-fg-muted">SearchInput</div>
              <SearchInput value={search} onValueChange={setSearch} label="Search securities…" />
            </div>
          </div>

          <div className="max-w-md pt-2 border-t border-border">
            <ChoiceList
              label="ChoiceList (few options that need a second line)"
              value={choice}
              onValueChange={setChoice}
              options={[
                { value: 'a', label: 'Source A', description: '104.20 · Dec 18, 2026', aside: <Badge>Chart</Badge> },
                { value: 'b', label: 'Source B', description: 'No quotes' },
                { value: 'c', label: 'Source C', description: 'Login needed', disabled: true },
              ]}
              footer={
                <Button type="button" variant="ghost" className="w-full justify-start rounded-none px-3">
                  Set up sources
                </Button>
              }
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-border">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-fg-muted">
                EditableTitle (click or tap title or pencil)
              </div>
              <EditableTitle
                as="h3"
                value={editableSample}
                onSave={(next) => setEditableSample(next)}
                editLabel="Rename sample classification"
              />
            </div>
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-fg-muted">EditableTitle (disabled / read-only)</div>
              <EditableTitle as="h3" value="Regions (read-only)" onSave={() => undefined} disabled />
            </div>
          </div>

          <div className="pt-2 border-t border-border">
            <Disclosure label="Disclosure (what most people never need)">
              <p className="text-xs text-fg-muted">Folded until somebody asks for it.</p>
            </Disclosure>
          </div>

          <div className="pt-2 border-t border-border">
            <DropZone
              accept=".portfolio,.xml"
              onFiles={() => setActionMsg('File selected in gallery DropZone')}
              title="Import a Portfolio Performance file"
              hint="Drop a .portfolio or .xml file here"
              buttonLabel="Choose file"
            />
          </div>
        </CardContent>
      </PageSection>

      <PageSection title="Status & Feedback — Badge, TransactionBadge, Notice, ErrorDetail & ProgressBar">
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">Default</Badge>
            <Badge variant="positive">+12.40%</Badge>
            <Badge variant="negative">-3.20%</Badge>
            <Badge variant="warning">Warning</Badge>
            <Badge variant="accent">Accent</Badge>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-medium text-fg-muted">TransactionBadge (Unified Semantic Palette)</div>
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_TX_TYPES.map((type) => (
                <TransactionBadge key={type} type={type} />
              ))}
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-border">
            <Notice>Read-only mode: changes are disabled.</Notice>
            <Notice tone="success" onDismiss={() => undefined}>
              Saved.
            </Notice>
            <Notice tone="hint">Tip: start from a Portfolio Performance template.</Notice>
            <Notice tone="warning">Trades incomplete: Example Corp sold more than held.</Notice>
            <Notice tone="warning" actions={<Button size="sm" variant="secondary">Reload</Button>}>
              Changed elsewhere in the meantime.
            </Notice>
          </div>

          <ErrorDetail
            text={`Download error (attempt 1) for ticker AR4.DE: 404 Not Found --> https://query1.finance.yahoo.com/v8/finance/chart/AR4.DE?range=5y&interval=1d\n${'<li><a>DAX 40 Werte</a> <span>(<a>Realtime</a>)</span></li> '.repeat(30)}`}
          />

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-fg-muted tabular-nums">
              <span>Analyzing files…</span>
              <span>12 / 40</span>
            </div>
            <ProgressBar value={12} max={40} label="Analyzing files" />
          </div>
        </CardContent>
      </PageSection>

      <PageSection title="Navigation & Actions — PageTabs, SegmentedControl, TimeframeBar, PageMenu, AmountsToggle & Fab">
        <CardContent className="space-y-4">
          <p className="text-xs text-fg-muted">
            <code>PageTabs</code> switch views of a page (gliding underline, swipe on phones).{' '}
            <code>SegmentedControl</code> switches a mode inside a view. <code>TimeframeBar</code> selects chart ranges.{' '}
            <code>PageMenu</code> hosts contextual mask actions in one <code>⋯</code> menu. <code>PrimaryAction</code>{' '}
            / <code>Fab</code> are reserved for <code>editing: true</code> pages only. <code>useShareImage(model)</code>{' '}
            adds “Share image” to the top bar’s <code>⋯</code> menu, as on this page.
          </p>

          <PageTabs
            value={inlineTab}
            onValueChange={setInlineTab}
            ariaLabel="Sample activity tabs"
            swipe={false}
            tabs={[
              { value: 'bookings', label: 'Bookings', icon: List, count: 42 },
              { value: 'trades', label: 'Trades', count: 8 },
              { value: 'dividends', label: 'Dividends', icon: PieChart, count: 14 },
            ]}
          />

          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl
              value={segMode}
              onValueChange={setSegMode}
              ariaLabel="Sample chart mode"
              options={[
                { value: 'value', label: 'Value' },
                { value: 'percent', label: 'Return (%)' },
              ]}
            />
            <SegmentedControl
              value={segMode}
              onValueChange={setSegMode}
              ariaLabel="Sample mode with icons"
              size="sm"
              options={[
                { value: 'value', label: 'Preview', icon: Eye },
                { value: 'percent', label: 'Edit', icon: Pencil },
              ]}
            />
            <TimeframeBar />
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border">
            <PrimaryAction
              label="New entry"
              fab={false}
              onClick={() => setActionMsg('PrimaryAction triggered (desktop header button)')}
            />
            <AmountsToggle />
            <PageMenu
              label="Sample contextual actions"
              actions={[
                { id: 'edit', label: 'Edit item', icon: Pencil, onSelect: () => setActionMsg('Edit selected from PageMenu') },
                { id: 'new', label: 'New booking', icon: Plus, group: 'create', onSelect: () => setActionMsg('New booking selected from PageMenu') },
              ]}
            />
            <span className="text-xs text-fg-muted">
              {actionMsg ?? 'On phones (< md), Fab floats bottom-right for editing pages.'}
            </span>
          </div>
          <Fab label="New entry" onClick={() => setActionMsg('Fab triggered (phone floating button)')} />
        </CardContent>
      </PageSection>
    </>
  );
}

function PatternsTab({
  rowType,
  onRowTypeChange,
}: {
  rowType: RowType;
  onRowTypeChange: (next: RowType) => void;
}) {
  const sort = useSortState<SampleSortField>({ fields: SORT_FIELDS, initial: 'value', ascending: ['name'] });
  const [pages, setPages] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const loaded = Array.from({ length: pages }, (_, p) => samplePage(p)).flat();
  const sortedRows = useSortedRows(loaded, sort, COMPARATORS);
  const fetchNextPage = useCallback(() => {
    setLoadingMore(true);
    window.setTimeout(() => {
      setPages((p) => Math.min(p + 1, MAX_PAGES));
      setLoadingMore(false);
    }, 700);
  }, []);

  const [queryDemo, setQueryDemo] = useState<QueryDemo>('data');
  const [search, setSearch] = useState('');
  const [sheetStandardOpen, setSheetStandardOpen] = useState(false);
  const [sheetDestructiveOpen, setSheetDestructiveOpen] = useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [sheetRow, setSheetRow] = useState<SampleRow | null>(null);
  const [removed, setRemoved] = useState<SampleRow | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [galleryView, setGalleryView] = useState('list');
  const [filterKinds, setFilterKinds] = useState<('etf' | 'bond' | 'stock')[]>([]);
  const [dialogSize, setDialogSize] = useState<'sm' | 'md' | 'lg' | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDangerOpen, setConfirmDangerOpen] = useState(false);
  const [galleryColumns, setGalleryColumns] = useState<string[]>(['value', 'return']);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [ordered, setOrdered] = useState(SAMPLE_NAMES);
  const [tiles, setTiles] = useState(SAMPLE_TILES);
  const [tile, setTile] = useState<string>();

  const columns: DataTableColumn<SampleRow>[] = [
    {
      id: 'name',
      header: 'Security',
      sortKey: 'name',
      fill: true,
      cell: (r) => <div className="font-medium text-fg truncate">{r.name}</div>,
    },
    {
      id: 'value',
      header: 'Value',
      align: 'right',
      sortKey: 'value',
      cellClassName: 'tabular-nums font-semibold text-fg',
      cell: (r) => `€${r.value.toFixed(2)}`,
    },
    {
      id: 'returnPct',
      header: 'Return %',
      // Gallery: shows column priority (hidden below xl).
      secondary: true,
      align: 'right',
      sortKey: 'returnPct',
      cell: (r) => (
        <Badge variant={r.returnPct >= 0 ? 'positive' : 'negative'} className="tabular-nums">
          {r.returnPct >= 0 ? `+${r.returnPct.toFixed(1)}%` : `${r.returnPct.toFixed(1)}%`}
        </Badge>
      ),
    },
  ];

  const filteredRows = sortedRows.filter((r) => {
    if (removed && r.id === removed.id) return false;
    if (search.trim() && !r.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
    return true;
  });

  return (
    <>
      <PageSection title="Interactive Overlays — BottomSheet, DetailSheet, ConfirmDialog & ModalDialog">
        <CardContent className="space-y-4">
          <p className="text-xs text-fg-muted">
            Every dialog/sheet footer pairs <code>variant=&quot;secondary&quot;</code> (Cancel/Reset/Discard — never{' '}
            <code>ghost</code>) with <code>variant=&quot;default&quot;</code> (or <code>dangerSolid</code> inside{' '}
            <code>ConfirmDialog</code>). Secondary destructive actions sit in the sheet body below the form (Option B),
            keeping every footer a clean 2-button pair.
          </p>

          <div className="flex flex-wrap gap-2">
            <BottomSheet
              open={sheetStandardOpen}
              onOpenChange={setSheetStandardOpen}
              title="Standard BottomSheet"
              trigger={<Button variant="secondary" size="sm">BottomSheet (2-button footer)</Button>}
              footer={
                <>
                  <Button variant="secondary" onClick={() => setSheetStandardOpen(false)}>
                    Cancel
                  </Button>
                  <Button onClick={() => setSheetStandardOpen(false)}>Apply</Button>
                </>
              }
            >
              <p className="text-sm text-fg-muted">
                Slides up from the bottom on phones (&lt; md) and opens as a centered fixed-width dialog from md.
              </p>
              <div className="mt-3">
                <OptionList label="OptionList">
                  <OptionRow selected onSelect={() => setSheetStandardOpen(false)} detail="detail">
                    OptionRow (selected)
                  </OptionRow>
                  <OptionRow selected={false} onSelect={() => setSheetStandardOpen(false)}>
                    OptionRow
                  </OptionRow>
                </OptionList>
              </div>
            </BottomSheet>

            <BottomSheet
              open={sheetDestructiveOpen}
              onOpenChange={setSheetDestructiveOpen}
              title="API Key (Option-B Body Destructive)"
              trigger={<Button variant="secondary" size="sm">BottomSheet (body destructive)</Button>}
              footer={
                <>
                  <Button variant="secondary" onClick={() => setSheetDestructiveOpen(false)}>
                    Cancel
                  </Button>
                  <Button onClick={() => setSheetDestructiveOpen(false)}>Save</Button>
                </>
              }
            >
              <div className="space-y-3">
                <FormField label="API Key" hint="Stored key ends with ••••9A2F">
                  {(field) => (
                    <Input
                      {...field}
                      type="password"
                      className="font-mono"
                      placeholder="Enter new key…"
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                    />
                  )}
                </FormField>
                <div className="border-t border-border pt-3">
                  <Button variant="danger" size="sm" onClick={() => setConfirmRemoveOpen(true)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove stored key
                  </Button>
                </div>
              </div>
              <ConfirmDialog
                open={confirmRemoveOpen}
                onOpenChange={setConfirmRemoveOpen}
                title="Remove stored key?"
                description="Opens on top of the sheet; Back closes one overlay at a time."
                confirmLabel="Remove"
                tone="danger"
                onConfirm={() => {
                  setConfirmRemoveOpen(false);
                  setSheetDestructiveOpen(false);
                }}
              />
            </BottomSheet>

            <Button variant="secondary" size="sm" onClick={() => setSheetRow(sortedRows[0] ?? null)}>
              DetailSheet + DetailFields
            </Button>
            <DetailSheet
              open={Boolean(sheetRow)}
              onOpenChange={(open) => !open && setSheetRow(null)}
              title={sheetRow?.name ?? ''}
              subtitle="Event row detail: bottom sheet on phones, 420 px side panel on desktop"
              actions={
                <>
                  <Button variant="edit" onClick={() => setSheetRow(null)}>
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    Edit
                  </Button>
                  <Button variant="secondary" onClick={() => setSheetRow(null)}>
                    To security
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </>
              }
            >
              {sheetRow && (
                <DetailFields
                  fields={[
                    { label: 'Value', value: `€${sheetRow.value.toFixed(2)}` },
                    { label: 'Return', value: `${sheetRow.returnPct.toFixed(1)}%` },
                    { label: 'Empty fields are hidden', value: null },
                    {
                      label: 'ID',
                      value: `backup-${sheetRow.id}-20261211T101500000Z.xml`,
                      mono: true,
                      copy: `backup-${sheetRow.id}-20261211T101500000Z.xml`,
                    },
                  ]}
                />
              )}
            </DetailSheet>

            <Button variant="secondary" size="sm" onClick={() => setConfirmOpen(true)}>
              ConfirmDialog (default)
            </Button>
            <ConfirmDialog
              open={confirmOpen}
              onOpenChange={setConfirmOpen}
              title="Apply stock split?"
              description="Historical prices and transactions will be adjusted."
              confirmLabel="Apply"
              onConfirm={() => setConfirmOpen(false)}
            />

            <Button variant="danger" size="sm" onClick={() => setConfirmDangerOpen(true)}>
              ConfirmDialog (danger)
            </Button>
            <ConfirmDialog
              open={confirmDangerOpen}
              onOpenChange={setConfirmDangerOpen}
              title="Delete item?"
              description="This action cannot be undone."
              confirmLabel="Delete"
              tone="danger"
              onConfirm={() => setConfirmDangerOpen(false)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
            <span className="text-xs font-medium text-fg-muted">ModalDialog sizes:</span>
            {(['sm', 'md', 'lg'] as const).map((sz) => (
              <Button key={sz} variant="secondary" size="sm" onClick={() => setDialogSize(sz)}>
                size=&quot;{sz}&quot;
              </Button>
            ))}
            <ModalDialog
              open={dialogSize !== null}
              onOpenChange={(open) => !open && setDialogSize(null)}
              size={dialogSize ?? 'md'}
              title={`ModalDialog (size="${dialogSize ?? 'md'}")`}
              description={
                dialogSize === 'lg'
                  ? 'Wide multi-step workflow container (max-w-3xl, scrollable body, subtle footer — used by ImportModal).'
                  : 'Centered modal for confirmations (sm) and short structured dialogs (md).'
              }
              footer={
                <>
                  <Button variant="secondary" size="sm" onClick={() => setDialogSize(null)}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={() => setDialogSize(null)}>
                    Confirm
                  </Button>
                </>
              }
            >
              <p className="text-sm text-fg-muted">
                Dialog content area. Focus returns to the invoking control on close.
              </p>
            </ModalDialog>
          </div>
        </CardContent>
      </PageSection>

      <PageSection
        title="QueryState (data / loading / error / empty)"
        aside={
          <SegmentedControl
            value={queryDemo}
            onValueChange={setQueryDemo}
            ariaLabel="Query state"
            size="sm"
            options={[
              { value: 'data', label: 'Data' },
              { value: 'loading', label: 'Loading' },
              { value: 'error', label: 'Error' },
              { value: 'empty', label: 'Empty' },
            ]}
          />
        }
      >
        <CardContent>
          <QueryState
            query={{ ...QUERY_DEMOS[queryDemo], refetch: () => setQueryDemo('data') }}
            isEmpty={(rows) => rows.length === 0}
            emptyTitle="No positions yet"
            errorClassName=""
          >
            {(rows) => (
              <ul className="text-sm text-fg space-y-1">
                {rows.map((r) => (
                  <li key={r.id}>{r.name}</li>
                ))}
              </ul>
            )}
          </QueryState>
        </CardContent>
      </PageSection>

      <PageSection
        title="ListHeader + FilterGroup + PagedList + Snackbar"
        aside={
          <SegmentedControl
            value={rowType}
            onValueChange={onRowTypeChange}
            ariaLabel="Row type"
            size="sm"
            options={[
              { value: 'object', label: 'object' },
              { value: 'aggregate', label: 'aggregate' },
              { value: 'event', label: 'event' },
              { value: 'choice', label: 'choice' },
              { value: 'display', label: 'display' },
            ]}
          />
        }
      >
        <p className="px-3.5 pb-2 md:px-5 text-xs text-fg-muted">
          One row = one action: <code>object</code> opens a detail page (here also showing <code>removable</code> +{' '}
          <code>Snackbar</code> undo), <code>aggregate</code> drills into its items, <code>event</code> opens a{' '}
          <code>DetailSheet</code>, <code>choice</code> ticks the row (with a <code>Checkbox</code> for all of them above the
          list), <code>display</code> is read-only.
        </p>
        <ListHeader
          sticky={false}
          summary={
            <>
              <span className="font-semibold text-fg">€24,550.50</span> · {filteredRows.length} positions
            </>
          }
          search={{ value: search, onChange: setSearch, placeholder: 'Search securities…' }}
          sort={{
            state: sort,
            options: [
              { value: 'value', label: 'Value' },
              { value: 'returnPct', label: 'Return %' },
              { value: 'name', label: 'Security' },
            ],
          }}
          views={{
            value: galleryView,
            onChange: setGalleryView,
            options: [
              { value: 'list', label: 'List', icon: List },
              { value: 'donut', label: 'Donut', icon: PieChart },
            ],
          }}
          filter={{
            activeCount: filterKinds.length,
            onReset: () => setFilterKinds([]),
            children: (
              <FilterGroup
                label="Kind (multiple; none = all)"
                multiple
                value={filterKinds}
                onChange={setFilterKinds}
                chips={[
                  { value: 'etf', label: 'ETFs', count: 12 },
                  { value: 'bond', label: 'Bonds', count: 8 },
                  { value: 'stock', label: 'Stocks', count: 5 },
                ]}
              />
            ),
          }}
        />
        {rowType === 'choice' && (
          <div className="px-3.5 pb-2 md:px-5">
            <Checkbox
              label="Select all"
              checked={chosen.length === 0 ? false : filteredRows.every((r) => chosen.includes(r.id)) || 'mixed'}
              onCheckedChange={(on) => setChosen(on ? filteredRows.map((r) => r.id) : [])}
            />
          </div>
        )}
        <Snackbar
          message={removed && `${removed.name} removed`}
          actionLabel="Undo"
          onAction={() => setRemoved(null)}
          onTimeout={() => setRemoved(null)}
        />
        <PagedList
          rows={filteredRows}
          columns={columns}
          getRowKey={(r) => r.id}
          sort={sort}
          removable={rowType === 'object' ? { onRemove: setRemoved, label: (r) => `Remove ${r.name}` } : undefined}
          {...(rowType === 'display'
            ? { rowType }
            : rowType === 'choice'
              ? {
                  rowType,
                  isChosen: (r: SampleRow) => chosen.includes(r.id),
                  onRowClick: (r: SampleRow) =>
                    setChosen((ids) => (ids.includes(r.id) ? ids.filter((id) => id !== r.id) : [...ids, r.id])),
                  getRowAriaLabel: (r: SampleRow) => r.name,
                }
              : {
                ...(rowType === 'event' ? { rowType } : { rowType, getRowHref: () => '/dev/components' }),
                onRowClick: (r: SampleRow) => (rowType === 'event' ? setSheetRow(r) : undefined),
                getRowAriaLabel: (r: SampleRow) => r.name,
              })}
          compact
          borderedTop
          pagination={{ hasNextPage: pages < MAX_PAGES, isFetchingNextPage: loadingMore, fetchNextPage }}
          renderMobileRow={(r) => ({
            main: <div className="text-sm font-medium text-fg truncate">{r.name}</div>,
            aside: (
              <>
                <div className="text-sm font-semibold tabular-nums text-fg">€{r.value.toFixed(2)}</div>
                <div className={`text-[11px] tabular-nums ${r.returnPct >= 0 ? 'text-positive' : 'text-negative'}`}>
                  {r.returnPct.toFixed(1)}%
                </div>
              </>
            ),
          })}
        />
      </PageSection>

      <PageSection
        title="ConfigurableList + ColumnsEditor"
        aside={
          <Button variant="secondary" size="sm" onClick={() => setColumnsOpen(true)}>
            Columns
          </Button>
        }
      >
        <p className="px-3.5 pb-2 md:px-5 text-xs text-fg-muted">
          User-chosen, ordered value columns persisted per list; phones show the first two columns.
        </p>
        <ConfigurableList
          rows={loaded.slice(0, 4)}
          fixed={GALLERY_FIXED}
          defs={GALLERY_DEFS}
          columnIds={galleryColumns}
          sortKey="folio.gallery.configurable"
          summary="4 rows"
          getRowKey={(r) => r.id}
          rowType="display"
          compact
          borderedTop
        />
        <ColumnsEditor
          open={columnsOpen}
          onOpenChange={setColumnsOpen}
          options={GALLERY_DEFS}
          value={galleryColumns}
          defaults={['value', 'return']}
          onApply={(ids) => {
            setGalleryColumns(ids);
            setColumnsOpen(false);
          }}
        />
      </PageSection>

      <PageSection title="ReorderList">
        <CardContent className="space-y-3">
          <p className="text-xs text-fg-muted">
            Drag a handle (a line marks the drop position, Escape cancels), use the arrow keys on it, or press it for
            up and down buttons. With `onSelect` the name opens the row.
          </p>
          <ReorderList ids={ordered} onReorder={setOrdered} label="Sample order" itemLabel={(name) => name} />
          <ReorderList ids={ordered} onReorder={setOrdered} label="Sample order with links" itemLabel={(name) => name} onSelect={() => {}} />
        </CardContent>
      </PageSection>

      <PageSection title="TileArrangement">
        <CardContent className="space-y-3">
          <p className="text-xs text-fg-muted">
            The tiles of a dashboard: a list on phones, a grid with real widths from md. Drag a tile by mouse, its
            handle by touch, or use the arrow keys on the handle. Both share `useReorder` with `ReorderList`.
          </p>
          <TileArrangement widgets={tiles} periods={[]} selected={tile} onSelect={setTile} onReorder={setTiles} />
        </CardContent>
      </PageSection>

      <SplitView
        storageKey="folio.split.gallery"
        width={{ initial: 260, min: 180, max: 480 }}
        className="lg:items-start"
        aside={
          <PageSection title="SplitView (side pane)">
            <CardContent className="text-xs text-fg-muted">
              Drag the divider on the right (lg and up); arrow keys resize, double-click resets.
            </CardContent>
          </PageSection>
        }
      >
        <PageSection title="Main pane">
          <CardContent className="text-xs text-fg-muted">Takes the remaining width.</CardContent>
        </PageSection>
      </SplitView>
    </>
  );
}

function TemplatesTab() {
  const [previewTab, setPreviewTab] = useState<'list' | 'donut'>('list');
  const [previewSearch, setPreviewSearch] = useState('');
  const [chartMode, setChartMode] = useState<'value' | 'percent'>('value');
  const [maskSelectedId, setMaskSelectedId] = useState<string | null>(MASK_DEMO_ITEMS[0].id);
  const selectedMaskItem = MASK_DEMO_ITEMS.find((i) => i.id === maskSelectedId) ?? null;
  const [maskName, setMaskName] = useState<string>(MASK_DEMO_ITEMS[0].name);
  const [maskSavedMsg, setMaskSavedMsg] = useState<string | null>(null);
  const [maskDeleteOpen, setMaskDeleteOpen] = useState(false);

  const selectMaskItem = (id: string) => {
    const found = MASK_DEMO_ITEMS.find((i) => i.id === id);
    setMaskSelectedId(id);
    if (found) setMaskName(found.name);
    setMaskSavedMsg(null);
  };

  const maskDirty = Boolean(selectedMaskItem && maskName !== selectedMaskItem.name);

  return (
    <>
      <PageSection title="Page + PageHeader (section, detail & pane) + PageSection">
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-dashed border-border p-3 md:p-4 space-y-4">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              variant=&quot;section&quot; (overview pages)
            </div>
            <Page>
              <PageHeader
                title="Holdings"
                subtitle="12 positions · €24,550.50"
                tabs={
                  <PageTabs
                    value={previewTab}
                    onValueChange={setPreviewTab}
                    ariaLabel="Sample overview tabs"
                    swipe={false}
                    tabs={[
                      { value: 'list', label: 'List', icon: List, count: 12 },
                      { value: 'donut', label: 'Donut', icon: PieChart },
                    ]}
                  />
                }
              >
                <SearchInput
                  value={previewSearch}
                  onValueChange={setPreviewSearch}
                  label="Search securities…"
                  className="sm:max-w-xs"
                />
              </PageHeader>
              <PageSection title="Section title" aside="3 items">
                <CardContent className="text-xs text-fg-muted">
                  Full-bleed on phones, rounded card on desktop.
                </CardContent>
              </PageSection>
            </Page>
          </div>

          <div className="rounded-lg border border-dashed border-border p-3 md:p-4 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              variant=&quot;detail&quot; (object detail pages — h1 + desktop back button)
            </div>
            <PageHeader
              variant="detail"
              title="Brokerage Cash (EUR)"
              adornment={<Badge variant="positive" className="shrink-0">Active</Badge>}
              actions={<div className="text-xl font-bold tabular-nums text-fg">€1,450.00</div>}
              subtitle={<div className="mt-1 text-xs text-fg-muted">Cash account · EUR</div>}
            />
          </div>

          <div className="rounded-lg border border-dashed border-border p-3 md:p-4 space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">
              variant=&quot;pane&quot; (inside master/detail panes — h2, no outer frame)
            </div>
            <PageHeader
              variant="pane"
              title="MSCI World UCITS ETF"
              adornment={<Badge className="shrink-0">Inactive</Badge>}
              actions={<div className="text-xl font-bold tabular-nums text-fg">€98.42</div>}
              subtitle={
                <div className="flex items-center gap-1.5 mt-1.5 text-xs text-fg-muted">
                  <Badge>EUNL.DE</Badge>
                  <span className="font-mono">IE00B4L5Y983</span>
                </div>
              }
            />
          </div>
        </CardContent>
      </PageSection>

      <PageSection
        title="The Mask Pattern — MaskLayout, MaskList, EditorPane, MaskFrame & MaskFooter"
        aside={
          selectedMaskItem ? (
            <Button variant="secondary" size="sm" className="lg:hidden" onClick={() => setMaskSelectedId(null)}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Show list
            </Button>
          ) : null
        }
      >
        <CardContent className="space-y-3">
          <p className="text-xs text-fg-muted">
            <code>MaskLayout</code> owns the collection header and unmounts it below <code>lg</code> (1024 px) while an
            item is selected so parent and child <code>PageHeader</code> titles never collide. <code>EditorPane</code>{' '}
            has its title in the card, Delete and further actions left, Cancel or Discard (<code>secondary</code>) and Save
            (<code>default</code>) right. On phones the fixed bar holds only the last two; the others end the form.{' '}
            <code>MaskFrame</code> is the same card without a form.
          </p>
          <div className="rounded-lg border border-dashed border-border p-3 md:p-4">
            <MaskLayout
              header={
                <PageHeader
                  title="Accounts & Depots (Collection Header)"
                  subtitle="Automatically hidden below lg while an item is open"
                  className="mb-3"
                />
              }
              selected={Boolean(selectedMaskItem)}
              emptyHint="Select an item to preview EditorPane"
              list={
                <MaskList
                  rows={MASK_DEMO_ITEMS}
                  getKey={(item) => item.id}
                  getHref={() => '/dev/components'}
                  selected={selectedMaskItem?.id}
                  onSelect={selectMaskItem}
                  name={(item) => item.name}
                  facts={(item) => [item.kind]}
                  emptyTitle="No items"
                />
              }
              editor={
                selectedMaskItem && (
                  <EditorPane
                    formId="gallery-mask-demo"
                    title={selectedMaskItem.name}
                    subtitle={selectedMaskItem.kind}
                    dirty={maskDirty}
                    draft={null}
                    isNew={false}
                    saving={false}
                    mutation={{ isError: false, error: null }}
                    onSubmit={() => setMaskSavedMsg(`Saved "${maskName}"`)}
                    onDiscard={() => {
                      setMaskName(selectedMaskItem.name);
                      setMaskSavedMsg(null);
                    }}
                    onDelete={() => setMaskDeleteOpen(true)}
                  >
                    <FormField label="Name" hint="Edit to enable Discard & Save in the action bar">
                      {(field) => (
                        <Input {...field} value={maskName} onChange={(e) => setMaskName(e.target.value)} />
                      )}
                    </FormField>
                    {maskSavedMsg && <Notice tone="success">{maskSavedMsg}</Notice>}
                  </EditorPane>
                )
              }
            />
          </div>
          <div className="rounded-lg border border-dashed border-border p-3 md:p-4">
            <MaskFrame title="MaskFrame" subtitle={<p className="text-xs text-fg-muted mt-0.5">With a MaskFooter in the flow</p>}>
              <div className="px-3.5 py-4 md:px-5">
                <MaskFooter place="flow" note="Missing: Name" aside={<Button variant="ghost">Further action</Button>}>
                  <Button variant="secondary">Cancel</Button>
                  <Button disabled>Create</Button>
                </MaskFooter>
              </div>
            </MaskFrame>
          </div>
          <ConfirmDialog
            open={maskDeleteOpen}
            onOpenChange={setMaskDeleteOpen}
            title="Delete sample item?"
            description="Gallery preview confirmation."
            confirmLabel="Delete"
            tone="danger"
            onConfirm={() => {
              setMaskDeleteOpen(false);
              setMaskSavedMsg('Deleted (gallery demo)');
            }}
          />
        </CardContent>
      </PageSection>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 px-3.5 md:px-0">
        <KpiCard label="Total Gain" value="+2.100,00 €" subValue="Invested 10.800,00 €" trend="positive" to={PERFORMANCE_PATH} explains={['absoluteGain']} />
        <KpiCard label="TTWROR" value="+19,40%" subValue="+19,40% p.a." trend="positive" explains={['ttwror', 'ttwrorAnnualized']} />
        <KpiCard label="IRR" value="-2,15%" subValue="Max. drawdown -8,40%" trend="negative" />
        <KpiCard label="Cash" value="1.450,00 €" subValue="Dividends 320,50 €" trend="neutral" />
        <KpiCard label="TTWROR" value="+4,10%" trend="positive" aside={<Badge>2024</Badge>} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 px-3.5 md:px-0">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle>PerformanceChart</CardTitle>
            <SegmentedControl
              value={chartMode}
              onValueChange={setChartMode}
              ariaLabel="Chart mode"
              size="sm"
              options={[
                { value: 'value', label: 'Value' },
                { value: 'percent', label: '%' },
              ]}
            />
          </CardHeader>
          <CardContent>
            <PerformanceChart series={SAMPLE_SERIES} mode={chartMode} currency="EUR" className="h-[240px]" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>DayChart (one day, against the previous close)</CardTitle>
          </CardHeader>
          <CardContent>
            <DayChart
              points={SAMPLE_DAY}
              baseline={10_000}
              baselineLabel="Previous close"
              closesAt="2026-06-12T15:30:00Z"
              formatAxis={dayAxis}
              popup={dayPopup}
              ariaLabel="Sample day"
              className="h-[240px]"
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>DonutChart (Centered Total)</CardTitle>
          </CardHeader>
          <CardContent>
            <DonutChart
              slices={[
                { id: '1', name: 'Equity', value: 20700, weight: 0.843, color: '#6366f1' },
                { id: '2', name: 'Bonds', value: 3850, weight: 0.157, color: '#10b981' },
              ]}
              currency="EUR"
              ariaLabel="Sample Allocation"
              centerValue="€24,550.50"
              centerLabel="Total"
              className="h-[240px]"
            />
          </CardContent>
        </Card>
      </div>

      <PageSection title="Shell Utilities & Brand — MobileFilterSheet & FolioLogo">
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <MobileFilterSheet />
            <span className="text-xs text-fg-muted">
              Phone-only filter sheet with in-sheet multi-level back navigation.
            </span>
          </div>
          <div className="flex items-center gap-3">
            <FolioLogo className="h-6 w-6" />
            <FolioLogo className="h-8 w-8" />
            <FolioLogo className="h-12 w-12" />
          </div>
        </CardContent>
      </PageSection>
    </>
  );
}
