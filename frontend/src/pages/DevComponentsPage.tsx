import { useCallback, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Eye, List, Moon, Pencil, PieChart, Save, Sun } from 'lucide-react';
import type { PerformanceSeriesPoint } from '@/api/types';
import { DonutChart } from '@/components/charts/DonutChart';
import { PerformanceChart } from '@/components/charts/PerformanceChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { MobileFilterSheet } from '@/components/layout/MobileFilterSheet';
import { Page, PageSection } from '@/components/layout/Page';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import type { DataTableColumn } from '@/components/ui/DataTable';
import { DetailFields, DetailSheet } from '@/components/ui/DetailSheet';
import { ColumnsEditor } from '@/components/ui/ColumnsEditor';
import { ColorPicker } from '@/components/ui/ColorPicker';
import { ConfigurableList, type ColumnDef, type FixedColumn } from '@/components/ui/ConfigurableList';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropZone } from '@/components/ui/DropZone';
import { Fab } from '@/components/ui/Fab';
import { BottomSheet, ModalDialog } from '@/components/ui/Dialog';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { ErrorDetail } from '@/components/ui/ErrorDetail';
import { Notice } from '@/components/ui/Notice';
import { PageTabs } from '@/components/ui/PageTabs';
import { ProgressBar } from '@/components/ui/ProgressBar';
import { PagedList, type RowType } from '@/components/ui/PagedList';
import { QueryState } from '@/components/ui/QueryState';
import { SearchInput } from '@/components/ui/SearchInput';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Snackbar } from '@/components/ui/Snackbar';
import { FilterGroup, ListHeader } from '@/components/ui/ListHeader';
import { Switch } from '@/components/ui/Switch';
import { PageMenu } from '@/components/ui/PageMenu';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { SplitView } from '@/components/ui/SplitView';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { byNumber, byText, useSortState, useSortedRows, type Comparator } from '@/hooks/useSort';
import { asIsoDate } from '@/lib/dates';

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

const GALLERY_FIXED: FixedColumn<SampleRow> = {
  header: 'Security',
  sortValue: (r) => r.name,
  cell: (r) => <div className="font-medium text-fg truncate">{r.name}</div>,
  mobile: (r) => <div className="text-sm font-medium text-fg truncate">{r.name}</div>,
};
const GALLERY_DEFS: ColumnDef<SampleRow>[] = [
  { id: 'value', label: 'Value', header: 'Value', group: 'Figures', sortValue: (r) => r.value, cell: (r) => r.value.toFixed(2), compact: (r) => r.value.toFixed(2) },
  { id: 'return', label: 'Return', header: 'Return', group: 'Figures', sortValue: (r) => r.returnPct, cell: (r) => `${(r.returnPct * 100).toFixed(1)} %`, compact: (r) => `${(r.returnPct * 100).toFixed(1)} %` },
  { id: 'id', label: 'Row id', short: 'Id', header: 'Id', group: 'Other', cell: (r) => r.id, compact: (r) => r.id },
];

interface SampleRow {
  id: string;
  name: string;
  value: number;
  returnPct: number;
}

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

export function DevComponentsPage() {
  const { theme, toggleTheme, locale, setLocale } = usePortfolio();
  const [segMode, setSegMode] = useState<'value' | 'percent'>('value');
  const [switchOn, setSwitchOn] = useState(true);
  const [busyDemo, setBusyDemo] = useState(false);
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
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetRow, setSheetRow] = useState<SampleRow | null>(null);
  const [rowType, setRowType] = useState<RowType>('event');
  const [removed, setRemoved] = useState<SampleRow | null>(null);
  const [galleryView, setGalleryView] = useState('list');
  const [filterKinds, setFilterKinds] = useState<('etf' | 'bond' | 'stock')[]>([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDangerOpen, setConfirmDangerOpen] = useState(false);
  const [fieldValue, setFieldValue] = useState('12,5');
  const [colorValue, setColorValue] = useState('#f59e0b');
  const [galleryColumns, setGalleryColumns] = useState<string[]>(['value', 'return']);
  const [columnsOpen, setColumnsOpen] = useState(false);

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

  return (
    <div className="min-h-screen bg-bg text-fg">
      {/* Minimal Standalone Gallery Top Bar (No Portfolio Sidebar / No Filter Controls) */}
      <header className="sticky top-0 z-30 h-14 border-b border-border bg-surface/95 backdrop-blur-md px-4 lg:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <FolioLogo className="h-7 w-7" />
          <h1 className="text-sm sm:text-base font-semibold tracking-tight text-fg truncate">Component Gallery</h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div role="group" aria-label="Language" className="inline-flex rounded-lg border border-border bg-bg p-0.5">
            <button
              type="button"
              onClick={() => setLocale('en')}
              aria-pressed={locale === 'en'}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                locale === 'en' ? 'bg-accent/15 text-accent' : 'text-fg-muted hover:text-fg'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLocale('de')}
              aria-pressed={locale === 'de'}
              className={`px-2 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                locale === 'de' ? 'bg-accent/15 text-accent' : 'text-fg-muted hover:text-fg'
              }`}
            >
              DE
            </button>
          </div>

          <Button
            variant="secondary"
            size="iconSm"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </Button>

          <Button variant="secondary" size="sm" asChild>
            <Link to="/">
              <span>Open App</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 py-6 lg:px-6 space-y-5">
        <p className="text-xs text-fg-muted">
          Canonical Folio building blocks. Pages are assembled from these (AGENTS.md, Page Standard): Page, PageHeader,
          PageSection, QueryState, PagedList (secondary columns hide below xl, fill column truncates; + ListHeader: count, search inline from md, sort and filter sheets; useSortState),
          Notice, ModalDialog, BottomSheet, FormField, plus the primitives below.
        </p>

        <Card>
          <CardHeader>
            <CardTitle>Page + PageHeader (section) + PageSection</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="rounded-lg border border-dashed border-border md:p-4">
              <Page>
                <PageHeader
                  title="Holdings"
                  subtitle="12 positions · €24,550.50"
                  tabs={
                    <PageTabs
                      value={segMode}
                      onValueChange={setSegMode}
                      ariaLabel="Sample view"
                      swipe={false}
                      tabs={[
                        { value: 'value', label: 'List', icon: List, count: 12 },
                        { value: 'percent', label: 'Donut', icon: PieChart },
                      ]}
                    />
                  }
                >
                  <SearchInput
                    value={search}
                    onValueChange={setSearch}
                    label="Search securities…"
                    className="sm:max-w-xs"
                  />
                </PageHeader>
                <PageSection title="Section title" aside="3 items">
                  <CardContent className="text-xs text-fg-muted">
                    Full-bleed on phones, rounded card on desktop. Overview pages: section header, title in the mobile
                    top bar only.
                  </CardContent>
                </PageSection>
              </Page>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>PageHeader (detail / pane: large title that fades into the top bar)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <PageHeader
              variant="pane"
              title="MSCI World UCITS ETF"
              adornment={<Badge className="shrink-0">Inactive</Badge>}
              actions={<div className="text-xl font-bold tabular-nums text-fg">€98.42</div>}
              subtitle={
                <div className="flex items-center gap-1.5 mt-1.5 text-xs text-fg-muted">
                  <Badge>EUNL.DE</Badge>
                  <span>IE00B4L5Y983</span>
                </div>
              }
            />
            <p className="text-xs text-fg-muted">
              <code>variant="detail"</code> on detail pages (h1, desktop back button, mobile bar frame);{' '}
              <code>variant="pane"</code> inside a master/detail pane (h2). The app top bar shows the title compactly
              only after it has scrolled out of view.
            </p>
          </CardContent>
        </Card>

        <PageSection
          title="PagedList (desktop table + mobile cards, sortable, auto-loading pages)"
          aside={
            <SegmentedControl
              value={rowType}
              onValueChange={setRowType}
              ariaLabel="Row type"
              size="sm"
              options={[
                { value: 'object', label: 'object' },
                { value: 'aggregate', label: 'aggregate' },
                { value: 'event', label: 'event' },
                { value: 'display', label: 'display' },
              ]}
            />
          }
        >
          <p className="px-3.5 pb-2 md:px-5 text-xs text-fg-muted">
            One row = one action (AGENTS.md "List rows"): <code>object</code> opens a detail page,{' '}
            <code>aggregate</code> drills into its items, <code>event</code> opens a <code>DetailSheet</code>,{' '}
            <code>display</code> is read-only.
            <code>object</code> here also shows <code>removable</code>: swipe a card left (phone) or the bin on hover
            (desktop), then <code>Snackbar</code> with undo. Cells never hold links or buttons.
          </p>
          <ListHeader
            summary={
              <>
                <span className="font-semibold text-fg">€24,550.50</span> · {sortedRows.length} positions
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
          <Snackbar
            message={removed && `${removed.name} removed`}
            actionLabel="Undo"
            onAction={() => setRemoved(null)}
            onTimeout={() => setRemoved(null)}
          />
          <PagedList
            rows={removed ? sortedRows.filter((r) => r.id !== removed.id) : sortedRows}
            columns={columns}
            getRowKey={(r) => r.id}
            sort={sort}
            removable={rowType === 'object' ? { onRemove: setRemoved, label: (r) => `Remove ${r.name}` } : undefined}
            {...(rowType === 'display'
              ? { rowType }
              : {
                  rowType,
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
          title="ConfigurableList + ColumnsEditor + Fab"
          aside={
            <Button variant="secondary" size="sm" onClick={() => setColumnsOpen(true)}>
              Columns
            </Button>
          }
        >
          <p className="px-3.5 pb-2 md:px-5 text-xs text-fg-muted">
            <code>ConfigurableList</code>: a <code>PagedList</code> whose value columns come from ids (name stays first; heads
            sort, third click restores the order; phones show the first two). <code>ColumnsEditor</code> picks and orders
            them (drag or arrow keys). <code>Fab</code>: the page&apos;s primary action on phones (bottom right).
          </p>
          <ConfigurableList
            rows={loaded.slice(0, 4)}
            fixed={GALLERY_FIXED}
            defs={GALLERY_DEFS}
            columnIds={galleryColumns}
            sortKey="folio.gallery.configurable"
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
          <Fab label="Add" onClick={() => setColumnsOpen(true)} />
        </PageSection>

        <PageSection title="Button roles: main action (default), Edit (edit), Delete (danger), neutral (secondary)">
          <CardContent className="flex flex-wrap gap-2">
            <Button size="sm">Save</Button>
            <Button size="sm" variant="edit">Edit</Button>
            <Button size="sm" variant="danger">Delete</Button>
            <Button size="sm" variant="secondary">To security</Button>
          </CardContent>
        </PageSection>

        <SplitView
          storageKey="folio.split.gallery"
          width={{ initial: 260, min: 180, max: 480 }}
          className="lg:items-start"
          aside={
            <PageSection title="SplitView (side pane)">
              <CardContent className="text-xs text-fg-muted">Drag the edge on the right (lg and up).</CardContent>
            </PageSection>
          }
        >
          <PageSection title="Main pane">
            <CardContent className="text-xs text-fg-muted">Takes the rest of the width.</CardContent>
          </PageSection>
        </SplitView>

        <PageSection title="ProgressBar (determinate, e.g. files analyzed)">
          <CardContent className="space-y-2">
            <div className="flex justify-between text-xs text-fg-muted tabular-nums">
              <span>Analyzing files…</span>
              <span>12 / 40</span>
            </div>
            <ProgressBar value={12} max={40} label="Analyzing files" />
          </CardContent>
        </PageSection>

        <PageSection title="DropZone (drag & drop or choose a file)">
          <CardContent>
            <DropZone
              accept=".portfolio,.xml"
              onFiles={() => undefined}
              title="Import a Portfolio Performance file"
              hint="Drop a .portfolio or .xml file here"
              buttonLabel="Choose file"
            />
          </CardContent>
        </PageSection>

        <PageSection
          title="QueryState (loading / error / empty / data)"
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

        <Card>
          <CardHeader>
            <CardTitle>Notice, ErrorDetail, FormField, ModalDialog, ConfirmDialog, BottomSheet</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Notice>Read-only mode: changes are disabled.</Notice>
            <Notice tone="success" onDismiss={() => undefined}>
              Saved.
            </Notice>
            <Notice tone="hint">Tip: start from the template.</Notice>
            <Notice tone="warning">Trades incomplete: Example Corp sold more than held.</Notice>
            <Notice tone="warning" actions={<Button size="sm" variant="secondary">Reload</Button>}>
              Changed meanwhile.
            </Notice>
            <ErrorDetail
              text={`Download error (attempt 1) for ticker AR4.DE: 404 Not Found --> https://query1.finance.yahoo.com/v8/finance/chart/AR4.DE?range=5y&interval=1d\n${'<li><a>DAX 40 Werte</a> <span>(<a>Realtime</a>)</span></li> '.repeat(40)}`}
            />
            <div className="flex flex-wrap items-start gap-4">
              <div className="max-w-xs flex-1 min-w-44">
                <FormField
                  label="Shares"
                  hint="Fractional shares allowed"
                  error={/^\d+([.,]\d+)?$/.test(fieldValue) ? null : 'Enter a number'}
                >
                  {(field) => <Input {...field} value={fieldValue} onChange={(e) => setFieldValue(e.target.value)} />}
                </FormField>
              </div>
              <FormField label="Category colour" hint="Popover on desktop, BottomSheet on mobile">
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
            </div>
            <div className="flex flex-wrap gap-2">
              <ModalDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                title="Restore backup?"
                description="The current file is backed up first."
                trigger={<Button variant="secondary">Open dialog</Button>}
                footer={
                  <>
                    <Button variant="secondary" size="sm" onClick={() => setDialogOpen(false)}>
                      Cancel
                    </Button>
                    <Button size="sm" onClick={() => setDialogOpen(false)}>
                      Restore
                    </Button>
                  </>
                }
              >
                {null}
              </ModalDialog>
              <Button variant="secondary" onClick={() => setConfirmOpen(true)}>
                Open confirm
              </Button>
              <ConfirmDialog
                open={confirmOpen}
                onOpenChange={setConfirmOpen}
                title="Apply stock split?"
                description="Historical prices and transactions will be adjusted."
                confirmLabel="Apply"
                onConfirm={() => setConfirmOpen(false)}
              />
              <Button variant="danger" onClick={() => setConfirmDangerOpen(true)}>
                Open danger confirm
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
              <Button variant="secondary" onClick={() => setSheetRow(sortedRows[0] ?? null)}>
                Open detail sheet
              </Button>
              <DetailSheet
                open={Boolean(sheetRow)}
                onOpenChange={(open) => !open && setSheetRow(null)}
                title={sheetRow?.name ?? ''}
                subtitle="Event row detail: bottom sheet on phones, side panel on desktop"
                actions={
                  <Button variant="secondary" onClick={() => setSheetRow(null)}>
                    To security
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                }
              >
                {sheetRow && (
                  <DetailFields
                    fields={[
                      { label: 'Value', value: `€${sheetRow.value.toFixed(2)}` },
                      { label: 'Return', value: `${sheetRow.returnPct.toFixed(1)}%` },
                      { label: 'Empty fields are hidden', value: null },
                      { label: 'ID', value: `backup-${sheetRow.id}-20261211T101500000Z.xml`, mono: true },
                    ]}
                  />
                )}
              </DetailSheet>
              <BottomSheet
                open={sheetOpen}
                onOpenChange={setSheetOpen}
                title="Filters"
                trigger={<Button variant="secondary">Open bottom sheet</Button>}
              >
                <p className="text-sm text-fg-muted">Mobile sheet for filters, settings and short edit forms.</p>
              </BottomSheet>
              {/* In-sheet levels: "Zurück" (onBack) replaces the close button, no nested sheets or popups. */}
              <MobileFilterSheet />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>TransactionBadge (Unified Semantic Palette)</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {SAMPLE_TX_TYPES.map((type) => (
              <TransactionBadge key={type} type={type} />
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>SegmentedControl, TimeframeBar, Switch, Buttons, Badges &amp; Input</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-xs text-fg-muted">
              <code>PageTabs</code> (above, in the PageHeader) switch the views of a page: underline that glides, swipe
              on phones. <code>SegmentedControl</code> switches a mode inside a view: compact pill with a sliding thumb.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <SegmentedControl
                value={segMode}
                onValueChange={setSegMode}
                ariaLabel="Sample mode"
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
              <Switch label="Active" checked={switchOn} onCheckedChange={setSwitchOn} />
              <PageMenu actions={[{ id: 'edit', label: 'Edit', icon: Pencil, onSelect: () => setSwitchOn((v) => !v) }]} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="default">Primary</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="edit">Edit</Button>
              <Button variant="danger">Danger</Button>
              <Button variant="dangerSolid">Danger solid</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="pill">Pill</Button>
              <Button variant="pillActive">Active Pill</Button>
            </div>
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
                <Save className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">Default</Badge>
              <Badge variant="positive">+12.40%</Badge>
              <Badge variant="negative">-3.20%</Badge>
              <Badge variant="warning">Taxes</Badge>
              <Badge variant="accent">Accent</Badge>
            </div>
            <div className="max-w-xs">
              <Input placeholder="Search sample input…" aria-label="Sample input" />
            </div>
          </CardContent>
        </Card>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <KpiCard label="Total Gain" value="+2.100,00 €" subValue="Inv. 10.800,00 €" trend="positive" />
          <KpiCard label="TTWROR" value="+19,40%" subValue="+19,40% p.a." trend="positive" />
          <KpiCard label="IRR" value="-2,15%" subValue="DD -8,40%" trend="negative" />
          <KpiCard label="Cash" value="1.450,00 €" subValue="Div. 320,50 €" trend="neutral" />
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>PerformanceChart (Baseline Gradient &amp; Top-Pinned Tooltip)</CardTitle>
            </CardHeader>
            <CardContent>
              <PerformanceChart series={SAMPLE_SERIES} mode={segMode} currency="EUR" className="h-[240px]" />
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
      </main>
    </div>
  );
}
