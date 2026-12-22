import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PriceChartOptions } from '@/components/charts/priceChartOptions';
import { MARKER_STYLES, PURCHASE_LINE_COLOR } from '@/components/charts/priceMarkers';
import { BottomSheet } from '@/components/ui/Dialog';
import { Switch } from '@/components/ui/Switch';
import { usePortfolio } from '@/hooks/usePortfolioContext';
import { areAmountsHidden } from '@/lib/format';

const glyph = (kind: keyof typeof MARKER_STYLES) => <span style={{ color: MARKER_STYLES[kind].color }}>{MARKER_STYLES[kind].glyph}</span>;

const ROWS: { key: keyof PriceChartOptions; symbol?: ReactNode }[] = [
  { key: 'trades', symbol: <>{glyph('buy')}{glyph('sell')}</> },
  { key: 'dividends', symbol: glyph('dividend') },
  { key: 'events', symbol: glyph('event') },
  { key: 'purchasePrice', symbol: <span className="w-4 border-t-2 border-dashed" style={{ borderColor: PURCHASE_LINE_COLOR }} /> },
  { key: 'logScale' },
];

/** What the price chart shows, with the symbols as its legend. Applies at once, on this device, for every security. */
export function PriceChartOptionsSheet({
  open,
  onOpenChange,
  options,
  onChange,
  hasPosition,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: PriceChartOptions;
  onChange: (next: PriceChartOptions) => void;
  hasPosition: boolean;
}) {
  const { t } = useTranslation();
  const { locale } = usePortfolio();
  const hints: Partial<Record<keyof PriceChartOptions, string>> = {
    logScale: t('instrument.chartOption.logScaleHint'),
    purchasePrice: areAmountsHidden(locale)
      ? t('instrument.chartOption.purchasePriceHidden')
      : hasPosition
        ? undefined
        : t('instrument.chartOption.purchasePriceNone'),
  };
  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={t('instrument.chartOptions')}>
      <ul className="divide-y divide-border">
        {ROWS.map(({ key, symbol }) => (
          <li key={key} className="flex items-start gap-3 py-1.5">
            <span aria-hidden="true" className="flex h-8 tap:h-11 w-6 shrink-0 items-center justify-center text-xs leading-none">
              {symbol}
            </span>
            <div className="min-w-0 flex-1">
              <Switch
                checked={options[key]}
                onCheckedChange={(checked) => onChange({ ...options, [key]: checked })}
                label={t(`instrument.chartOption.${key}`)}
                className="w-full justify-between text-sm"
              />
              {hints[key] && <p className="pb-1 pr-12 text-xs text-fg-muted">{hints[key]}</p>}
            </div>
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}
