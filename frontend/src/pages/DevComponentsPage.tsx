import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Moon, Sun } from 'lucide-react';
import type { PerformanceSeriesPoint } from '@/api/types';
import { DonutChart } from '@/components/charts/DonutChart';
import { PerformanceChart } from '@/components/charts/PerformanceChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { TimeframeBar } from '@/components/domain/TimeframeBar';
import { PageHeader } from '@/components/layout/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { DataTable, type DataTableColumn } from '@/components/ui/DataTable';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { Input } from '@/components/ui/Input';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import { usePortfolio } from '@/hooks/usePortfolioContext';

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
  { date: '2026-01-01', totalValue: 10000, investedCapital: 10000, accumulatedReturn: 0, delta: 0, netTransfer: 0 },
  { date: '2026-03-01', totalValue: 10850, investedCapital: 10200, accumulatedReturn: 0.064, delta: 650, netTransfer: 200 },
  { date: '2026-06-01', totalValue: 11400, investedCapital: 10400, accumulatedReturn: 0.098, delta: 1000, netTransfer: 200 },
  { date: '2026-09-01', totalValue: 12150, investedCapital: 10600, accumulatedReturn: 0.148, delta: 1550, netTransfer: 200 },
  { date: '2026-12-01', totalValue: 12900, investedCapital: 10800, accumulatedReturn: 0.194, delta: 2100, netTransfer: 200 },
];

interface SampleRow {
  id: string;
  name: string;
  value: number;
  returnPct: number;
}

const SAMPLE_ROWS: SampleRow[] = [
  { id: '1', name: 'MSCI World UCITS ETF', value: 14500.0, returnPct: 24.8 },
  { id: '2', name: 'Euro Stoxx 600 ETF', value: 6200.5, returnPct: 11.2 },
  { id: '3', name: 'Global Aggregate Bond', value: 3850.0, returnPct: -2.4 },
];

export function DevComponentsPage() {
  const { theme, toggleTheme, locale, setLocale } = usePortfolio();
  const [segMode, setSegMode] = useState<'value' | 'percent'>('value');
  const [switchOn, setSwitchOn] = useState(true);
  const [sortBy, setSortBy] = useState<'name' | 'value' | 'returnPct'>('value');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const sortedRows = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return SAMPLE_ROWS.slice().sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name) * dir;
      return (a[sortBy] - b[sortBy]) * dir;
    });
  }, [sortBy, sortDir]);

  const columns: DataTableColumn<SampleRow>[] = [
    { id: 'name', header: 'Security', sortKey: 'name', cell: (r) => <span className="font-medium text-fg">{r.name}</span> },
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
          <h1 className="text-sm sm:text-base font-semibold tracking-tight text-fg truncate">
            Component Gallery
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            role="group"
            aria-label="Language"
            className="inline-flex rounded-lg border border-border bg-bg p-0.5"
          >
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
          Canonical Folio UI primitives (PageHeader, DataTable, SegmentedControl, TransactionBadge, KpiCard, EChart, DonutChart)
        </p>

      <Card>
        <CardHeader>
          <CardTitle>PageHeader (Detail Page Title Convention)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <PageHeader
            title="MSCI World UCITS ETF"
            adornment={<Badge className="shrink-0">Inactive</Badge>}
            actions={<div className="text-xl font-bold tabular-nums text-fg">€98.42</div>}
          >
            <div className="flex items-center gap-1.5 mt-1.5 text-xs text-fg-muted">
              <Badge>EUNL.DE</Badge>
              <span>IE00B4L5Y983</span>
            </div>
          </PageHeader>
          <p className="text-xs text-fg-muted">
            Detail pages show their title large in the content. The app top bar shows it compactly only after
            it has scrolled out of view. Overview pages keep their title in the top bar only.
          </p>
        </CardContent>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader>
          <CardTitle>DataTable (Interactive Sorting, Zero Border Flicker)</CardTitle>
        </CardHeader>
        <DataTable
          data={sortedRows}
          columns={columns}
          getRowKey={(r) => r.id}
          sortBy={sortBy}
          sortDir={sortDir}
          onSort={(key) => {
            const f = key as 'name' | 'value' | 'returnPct';
            if (sortBy === f) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
            else {
              setSortBy(f);
              setSortDir(f === 'name' ? 'asc' : 'desc');
            }
          }}
          compact
          borderedTop
        />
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
          <CardTitle>SegmentedControl, TimeframeBar, Switch, Buttons, Badges &amp; Inputs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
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
            <TimeframeBar />
            <Switch label="Active" checked={switchOn} onCheckedChange={setSwitchOn} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="default">Primary</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="pill">Pill</Button>
            <Button variant="pillActive">Active Pill</Button>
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
            <PerformanceChart
              series={SAMPLE_SERIES}
              mode={segMode}
              currency="EUR"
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
      </main>
    </div>
  );
}
