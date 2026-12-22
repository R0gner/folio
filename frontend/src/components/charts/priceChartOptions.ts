/** What the price chart of a security shows besides the price; one choice per device for all securities. */
export interface PriceChartOptions {
  logScale: boolean;
  purchasePrice: boolean;
  trades: boolean;
  dividends: boolean;
  events: boolean;
}

export const DEFAULT_PRICE_CHART_OPTIONS: PriceChartOptions = {
  logScale: false,
  purchasePrice: false,
  trades: true,
  dividends: false,
  events: false,
};

export function isPriceChartOptions(value: unknown): value is PriceChartOptions {
  if (!value || typeof value !== 'object') return false;
  const stored = value as Record<string, unknown>;
  return Object.keys(DEFAULT_PRICE_CHART_OPTIONS).every((key) => typeof stored[key] === 'boolean');
}
