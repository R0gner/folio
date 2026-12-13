/**
 * Locale-aware number, currency, percentage, and date formatters.
 * Invariant (AGENTS.md): ZERO financial math in TypeScript — formatting only.
 */

export type SupportedLocale = 'en' | 'de';

function resolveIntlLocale(locale: SupportedLocale): string {
  return locale === 'de' ? 'de-DE' : 'en-US';
}

// Constructing an Intl formatter costs far more than formatting with it, and charts call these
// for every point (axis labels of a 10-year price history), so formatters are built once per options.
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function numberFormat(intlLocale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `n|${intlLocale}|${JSON.stringify(options)}`;
  let fmt = formatters.get(key) as Intl.NumberFormat | undefined;
  if (!fmt) {
    fmt = new Intl.NumberFormat(intlLocale, options);
    formatters.set(key, fmt);
  }
  return fmt;
}

function dateFormat(intlLocale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `d|${intlLocale}|${JSON.stringify(options)}`;
  let fmt = formatters.get(key) as Intl.DateTimeFormat | undefined;
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(intlLocale, options);
    formatters.set(key, fmt);
  }
  return fmt;
}

/** A blank currency (PP indices have none) formats as a plain number without a symbol. */
export function formatCurrency(
  value: number | null | undefined,
  currency: string | null | undefined,
  locale: SupportedLocale,
  options?: { compact?: boolean; signed?: boolean },
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  const intlLocale = resolveIntlLocale(locale);
  try {
    return numberFormat(intlLocale, {
      ...(currency ? { style: 'currency', currency } : {}),
      notation: options?.compact ? 'compact' : 'standard',
      signDisplay: options?.signed ? 'exceptZero' : 'auto',
      minimumFractionDigits: options?.compact ? 1 : 2,
      maximumFractionDigits: options?.compact ? 1 : 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency ?? ''}`.trim();
  }
}

export function formatPercent(
  value: number | null | undefined,
  locale: SupportedLocale,
  options?: { signed?: boolean; isRatio?: boolean; fractionDigits?: number },
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  const intlLocale = resolveIntlLocale(locale);
  const digits = options?.fractionDigits ?? 2;
  // Backend percentage values: if isRatio is true (e.g. 0.125 -> 12.50%), use style: 'percent'.
  // Otherwise format as plain number with '%' suffix to avoid dividing/multiplying in TS.
  if (options?.isRatio) {
    return numberFormat(intlLocale, {
      style: 'percent',
      signDisplay: options?.signed ? 'exceptZero' : 'auto',
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  }
  const formatted = numberFormat(intlLocale, {
    signDisplay: options?.signed ? 'exceptZero' : 'auto',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
  return `${formatted}%`;
}

/**
 * Format an annualized IRR ratio (e.g. 0.125 -> +12.50%) while clamping extreme
 * short-duration annualized spikes (>= +10,000% or <= -10,000%) so table columns
 * never blow out horizontally. Pass the un-clamped `formatPercent` in `title` on hover.
 */
export function formatIrr(
  value: number | null | undefined,
  locale: SupportedLocale,
  options?: { signed?: boolean; fractionDigits?: number },
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  if (value >= 100) {
    return locale === 'de' ? '> +9.999 %' : '> +9,999%';
  }
  if (value <= -100) {
    return locale === 'de' ? '< -9.999 %' : '< -9,999%';
  }
  return formatPercent(value, locale, {
    signed: options?.signed ?? true,
    isRatio: true,
    fractionDigits: options?.fractionDigits ?? 2,
  });
}

function resolveCurrencySymbol(currency: string | null | undefined, intlLocale: string): string {
  if (!currency) {
    return '';
  }
  try {
    const parts = numberFormat(intlLocale, {
      style: 'currency',
      currency,
      currencyDisplay: 'narrowSymbol',
    }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value ?? currency;
  } catch {
    return currency;
  }
}

export function formatCompactAxis(
  value: number | null | undefined,
  currency: string | null | undefined,
  locale: SupportedLocale,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '';
  }
  const intlLocale = resolveIntlLocale(locale);
  const symbol = resolveCurrencySymbol(currency, intlLocale);
  if (value === 0) {
    return (locale === 'de' ? `0 ${symbol}` : `${symbol}0`).trim();
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  let numStr: string;
  if (abs >= 1_000_000) {
    const scaled = numberFormat(intlLocale, {
      maximumFractionDigits: 1,
      minimumFractionDigits: 0,
    }).format(abs / 1_000_000);
    numStr = `${scaled}M`;
  } else if (abs >= 1_000) {
    const scaled = numberFormat(intlLocale, {
      maximumFractionDigits: abs >= 10_000 ? 0 : 1,
      minimumFractionDigits: 0,
    }).format(abs / 1_000);
    numStr = `${scaled}k`;
  } else {
    numStr = numberFormat(intlLocale, {
      maximumFractionDigits: abs < 10 ? 1 : 0,
      minimumFractionDigits: 0,
    }).format(abs);
  }
  return (locale === 'de' ? `${sign}${numStr} ${symbol}` : `${sign}${symbol}${numStr}`).trim();
}

export function formatShares(
  value: number | null | undefined,
  locale: SupportedLocale,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  return numberFormat(resolveIntlLocale(locale), {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  }).format(value);
}

/** Share delta with explicit sign (+ inbound, − outbound), e.g. depot bookings. */
export function formatSignedShares(shares: number, locale: SupportedLocale): string {
  const formatted = formatShares(Math.abs(shares), locale);
  return shares > 0 ? `+${formatted}` : shares < 0 ? `−${formatted}` : formatted;
}

export function formatDurationDays(
  days: number | null | undefined,
  locale: SupportedLocale,
): string {
  if (days === null || days === undefined || Number.isNaN(days)) {
    return '—';
  }
  const intlLocale = resolveIntlLocale(locale);
  if (days >= 365) {
    const years = numberFormat(intlLocale, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(days / 365.25);
    return locale === 'de' ? `${years} J.` : `${years} y`;
  }
  const rounded = Math.round(days);
  return locale === 'de' ? `${rounded} T.` : `${rounded} d`;
}

export function formatDate(
  isoDate: string | null | undefined,
  locale: SupportedLocale,
  style: 'short' | 'medium' | 'monthYear' = 'medium',
): string {
  if (!isoDate) return '—';
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const intlLocale = resolveIntlLocale(locale);
  if (style === 'monthYear') {
    return dateFormat(intlLocale, {
      month: 'short',
      year: 'numeric',
    }).format(parsed);
  }
  if (style === 'short') {
    return dateFormat(intlLocale, {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    }).format(parsed);
  }
  return dateFormat(intlLocale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

/** Date + time of an event (audit log, backups). */
export function formatTimestamp(iso: string, locale: SupportedLocale, withSeconds = false): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return dateFormat(resolveIntlLocale(locale), {
    dateStyle: 'short',
    timeStyle: withSeconds ? 'medium' : 'short',
  }).format(parsed);
}

/** File size in B / KB / MB (binary units). */
export function formatBytes(bytes: number, locale: SupportedLocale): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const fmt = numberFormat(resolveIntlLocale(locale), { maximumFractionDigits: 1 });
  if (bytes >= 1_048_576) return `${fmt.format(bytes / 1_048_576)} MB`;
  if (bytes >= 1024) return `${fmt.format(bytes / 1024)} KB`;
  return `${bytes} B`;
}
