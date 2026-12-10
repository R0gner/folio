import { PerformanceChart } from '@/components/charts/PerformanceChart';
import { KpiCard } from '@/components/domain/KpiCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { FolioLogo } from '@/components/ui/FolioLogo';
import { Input } from '@/components/ui/Input';
import { TransactionBadge } from '@/components/ui/TransactionBadge';
import type { PerformanceSeriesPoint } from '@/api/types';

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

export function DevComponentsPage() {
  return (
    <div className="space-y-5 p-3.5 md:p-0">
      <div className="flex items-center gap-3">
        <FolioLogo className="h-9 w-9" />
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-fg">Folio Component Gallery</h1>
          <p className="text-xs text-fg-muted">
            Shared UI primitives for visual consistency &amp; contrast verification
          </p>
        </div>
      </div>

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
          <CardTitle>Buttons, Badges &amp; Inputs</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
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

      <Card>
        <CardHeader>
          <CardTitle>Sample EChart (Top-Pinned Tooltip &amp; 200ms Hold-to-Scrub)</CardTitle>
        </CardHeader>
        <CardContent>
          <PerformanceChart
            series={SAMPLE_SERIES}
            mode="value"
            currency="EUR"
            className="h-[240px]"
          />
        </CardContent>
      </Card>
    </div>
  );
}
