/**
 * Locale-aware number, currency, percentage, and date formatters.
 * Invariant (AGENTS.md): ZERO financial math in TypeScript — formatting only.
 */
import type { IsoDate } from '@/api/types';
import { monthStart, parseIsoDate, parseTimestamp } from '@/lib/dates';

export type SupportedLocale = 'en' | 'de';

/**
 * What the formatters take: the UI language, plus whether amounts are hidden (privacy mode). Carried in the
 * locale (valid BCP 47), because every place that shows a number already passes it and re-renders with it.
 */
export type DisplayLocale = SupportedLocale | 'de-x-private' | 'en-x-private';

export function displayLocale(lang: SupportedLocale, amountsHidden: boolean): DisplayLocale {
  return amountsHidden ? `${lang}-x-private` : lang;
}

export function areAmountsHidden(locale: DisplayLocale): boolean {
  return locale.endsWith('-x-private');
}

/** Stands for a hidden amount or share count: the same for every size, only the sign stays. */
const HIDDEN = '•••';

function hidden(value: number, signed = false): string {
  return value < 0 ? `-${HIDDEN}` : signed && value > 0 ? `+${HIDDEN}` : HIDDEN;
}

function language(locale: DisplayLocale): SupportedLocale {
  return locale.startsWith('de') ? 'de' : 'en';
}

function resolveIntlLocale(locale: DisplayLocale): string {
  return language(locale) === 'de' ? 'de-DE' : 'en-US';
}

// Constructing an Intl formatter costs far more than formatting with it, and charts call these
// for every point (axis labels of a 10-year price history), so formatters are built once per options.
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function numberFormat(intlLocale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `n|${intlLocale}|${JSON.stringify(options)}`;
  let fmt = formatters.get(key) as Intl.NumberFormat | undefined;
  if (!fmt) {
    // A value that rounds to zero has no sign: "0.0%", never "-0.0%" ("exceptZero" does the same for signed ones).
    const signDisplay = options.signDisplay === 'exceptZero' ? 'exceptZero' : 'negative';
    fmt = new Intl.NumberFormat(intlLocale, { ...options, signDisplay });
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

/**
 * An amount of money. Which formatter a value goes through says what it is: amounts `formatCurrency`,
 * share counts `formatShares`, prices per share `formatPrice`, their axes `formatCompactAxis` / `formatPriceAxis`.
 * A blank currency (PP indices have none) formats as a plain number without a symbol.
 */
export function formatCurrency(
  value: number | null | undefined,
  currency: string | null | undefined,
  locale: DisplayLocale,
  options?: { compact?: boolean; signed?: boolean; whole?: boolean },
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  if (areAmountsHidden(locale)) return hidden(value, options?.signed);
  const intlLocale = resolveIntlLocale(locale);
  try {
    return numberFormat(intlLocale, {
      ...(currency ? { style: 'currency', currency } : {}),
      notation: options?.compact ? 'compact' : 'standard',
      signDisplay: options?.signed ? 'exceptZero' : 'auto',
      // A currency brings its own minor-unit digits (JPY 0, EUR 2); only compact, whole and symbol-less values are fixed.
      ...(options?.compact
        ? { minimumFractionDigits: 1, maximumFractionDigits: 1 }
        : options?.whole
          ? { minimumFractionDigits: 0, maximumFractionDigits: 0 }
          : currency
            ? {}
            : { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    }).format(value);
  } catch {
    return `${value.toFixed(options?.whole ? 0 : 2)} ${currency ?? ''}`.trim();
  }
}

/**
 * Per-share price (quote, average purchase price, execution price): 2 to 4 fraction digits like PP's quote
 * format, so a price of 0.0001 never reads as 0.00. Amounts use `formatCurrency` (2 digits).
 */
export function formatPrice(
  value: number | null | undefined,
  currency: string | null | undefined,
  locale: DisplayLocale,
  /** 2 for compact previews where a line must not wrap. */
  maxDecimals: 2 | 4 = 4,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  const intlLocale = resolveIntlLocale(locale);
  try {
    return numberFormat(intlLocale, {
      ...(currency ? { style: 'currency', currency } : {}),
      minimumFractionDigits: 2,
      maximumFractionDigits: maxDecimals,
    }).format(value);
  } catch {
    return `${value.toFixed(maxDecimals)} ${currency ?? ''}`.trim();
  }
}

export function formatPercent(
  value: number | null | undefined,
  locale: DisplayLocale,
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
 * Sign of a ratio as `formatPercent` shows it: 0 when it rounds to "0.00%". Colours follow this, not the raw
 * value, so a shown zero is never green or red.
 */
export function percentSign(ratio: number | null | undefined, fractionDigits = 2): -1 | 0 | 1 {
  if (!ratio || Math.abs(ratio) < 0.5 / 10 ** (fractionDigits + 2)) return 0;
  return ratio > 0 ? 1 : -1;
}

/**
 * Format an annualized ratio (IRR, annualized TTWROR; e.g. 0.125 -> +12.50%) while clamping extreme
 * short-duration annualized spikes (>= +10,000% or <= -10,000%) so table columns
 * never blow out horizontally. Pass the un-clamped `formatPercent` in `title` on hover.
 */
export function formatIrr(
  value: number | null | undefined,
  locale: DisplayLocale,
  options?: { signed?: boolean; fractionDigits?: number },
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  if (value >= 100) {
    return language(locale) === 'de' ? '> +9.999 %' : '> +9,999%';
  }
  if (value <= -100) {
    return language(locale) === 'de' ? '< -9.999 %' : '< -9,999%';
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

/**
 * Fewest fraction digits (up to `max`) that show `value` exactly. Axis ticks are round multiples of
 * the tick step, so labels with these digits never repeat (`€15.5k`, `€16k`, `€16.5k`).
 */
function exactFractionDigits(value: number, max: number): number {
  for (let digits = 0; digits < max; digits++) {
    const factor = 10 ** digits;
    if (Math.abs(Math.round(value * factor) / factor - value) <= Math.abs(value) * 1e-9) return digits;
  }
  return max;
}

const COMPACT_UNITS: { size: number; en: string; de: string }[] = [
  { size: 1_000_000_000, en: 'B', de: ' Mrd.' },
  { size: 1_000_000, en: 'M', de: 'M' },
  { size: 1_000, en: 'k', de: 'k' },
];

/** Whether amounts carry a one-character sign (`€`, `$`) and not a code (`CHF`). */
export function hasCurrencySign(currency: string, locale: DisplayLocale): boolean {
  try {
    const parts = numberFormat(resolveIntlLocale(locale), { style: 'currency', currency }).formatToParts(0);
    return parts.find((p) => p.type === 'currency')?.value.length === 1;
  } catch {
    return false;
  }
}

/**
 * An amount for narrow table cells: `378M €`, `12.3k €`, below 1,000 in whole units. At most `decimals` digits
 * after the separator and none from 100 on; show the exact amount next to it (`title`, screen readers).
 */
export function formatCompactAmount(
  value: number,
  currency: string | null | undefined,
  locale: DisplayLocale,
  decimals: 0 | 1 = 1,
): string {
  if (areAmountsHidden(locale)) return hidden(value);
  const abs = Math.abs(value);
  const digits = (size: number) => (abs / size < 100 ? decimals : 0);
  // The unit in which the rounded number is at least 1, so 999,999 reads 1M and not 1,000k.
  const unit = COMPACT_UNITS.find((u) => Number((abs / u.size).toFixed(digits(u.size))) >= 1);
  if (!unit) return formatCurrency(value, currency, locale, { whole: true });
  try {
    const parts = numberFormat(resolveIntlLocale(locale), {
      ...(currency ? { style: 'currency', currency } : {}),
      minimumFractionDigits: 0,
      maximumFractionDigits: digits(unit.size),
    }).formatToParts(value / unit.size);
    const last = Math.max(...parts.map((p, i) => (p.type === 'integer' || p.type === 'fraction' ? i : -1)));
    return parts.map((p, i) => (i === last ? `${p.value}${unit[language(locale)]}` : p.value)).join('');
  } catch {
    return formatCurrency(value, currency, locale, { whole: true });
  }
}

/**
 * Axis tick of an amount (portfolio value, dividends); empty while amounts are hidden. `full` writes large values
 * out, for an axis over a small range (`€92,450`, not `€92.45k` next to `€92.5k`).
 */
export function formatCompactAxis(
  value: number | null | undefined,
  currency: string | null | undefined,
  locale: DisplayLocale,
  full = false,
): string {
  return areAmountsHidden(locale) ? '' : axisLabel(value, currency, locale, full);
}

/** Axis tick of a price per share; amounts use `formatCompactAxis`. */
export function formatPriceAxis(
  value: number | null | undefined,
  currency: string | null | undefined,
  locale: DisplayLocale,
  full = false,
): string {
  return axisLabel(value, currency, locale, full);
}

function axisLabel(
  value: number | null | undefined,
  currency: string | null | undefined,
  locale: DisplayLocale,
  full: boolean,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '';
  }
  const intlLocale = resolveIntlLocale(locale);
  const symbol = resolveCurrencySymbol(currency, intlLocale);
  if (value === 0) {
    return (language(locale) === 'de' ? `0 ${symbol}` : `${symbol}0`).trim();
  }
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  const plain = (n: number, maxDigits: number) =>
    numberFormat(intlLocale, { maximumFractionDigits: exactFractionDigits(n, maxDigits), minimumFractionDigits: 0 }).format(n);
  let numStr = plain(abs, abs < 1 ? 6 : 2);
  const unit = full ? undefined : COMPACT_UNITS.find((u) => abs >= u.size);
  // Scale only when the tick still reads exactly (narrow ranges keep the full value: `€29,679.5`).
  if (unit && exactFractionDigits(abs / unit.size, 3) < 3) {
    numStr = `${plain(abs / unit.size, 2)}${language(locale) === 'de' ? unit.de : unit.en}`;
  }
  return (language(locale) === 'de' ? `${sign}${numStr} ${symbol}` : `${sign}${symbol}${numStr}`).trim();
}

/** Percentage axis tick from a ratio, with as many digits as the tick needs (`0.5%`, `1%`, never `-0%`). */
export function formatPercentAxis(value: number | null | undefined, locale: DisplayLocale): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '';
  }
  const digits = Math.max(0, exactFractionDigits(value, 6) - 2);
  return formatPercent(value === 0 ? 0 : value, locale, { isRatio: true, fractionDigits: digits });
}

export function formatShares(
  value: number | null | undefined,
  locale: DisplayLocale,
  /** Fewer decimals for compact previews (e.g. 2); PP's 8 by default. */
  maxDecimals = 8,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  if (areAmountsHidden(locale)) return hidden(value);
  return numberFormat(resolveIntlLocale(locale), {
    minimumFractionDigits: 0,
    // PP stores shares with 8 decimals (Values.Share) and shows all of them.
    maximumFractionDigits: maxDecimals,
  }).format(value);
}

/** An exchange rate; two more decimals for small ones (yen), so that the booking can be recalculated. */
export function formatExchangeRate(rate: number, locale: DisplayLocale): string {
  return numberFormat(resolveIntlLocale(locale), { minimumFractionDigits: 2, maximumFractionDigits: rate < 0.1 ? 8 : 6 }).format(rate);
}

/** A plain ratio that is neither an amount nor a percentage (Sharpe ratio). */
export function formatRatio(value: number | null | undefined, locale: DisplayLocale): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '—';
  }
  return numberFormat(resolveIntlLocale(locale), { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

/** An amount or share count without a unit (activity log values): grouped, at most 2 decimals. */
export function formatPlainNumber(value: number, locale: DisplayLocale): string {
  if (areAmountsHidden(locale)) return hidden(value);
  return numberFormat(resolveIntlLocale(locale), { maximumFractionDigits: 2 }).format(value);
}

/** A number of things in a text ("21,993 transactions"); how many there are is no amount, so privacy mode shows it. */
export function formatCount(value: number, locale: SupportedLocale): string {
  return numberFormat(resolveIntlLocale(locale), { maximumFractionDigits: 0 }).format(value);
}

/** Share delta with explicit sign (+ inbound, − outbound), e.g. depot bookings. */
export function formatSignedShares(shares: number, locale: DisplayLocale): string {
  const formatted = formatShares(Math.abs(shares), locale);
  return shares > 0 ? `+${formatted}` : shares < 0 ? `−${formatted}` : formatted;
}

export function formatDurationDays(
  days: number | null | undefined,
  locale: DisplayLocale,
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
    return language(locale) === 'de' ? `${years} J.` : `${years} y`;
  }
  const rounded = Math.round(days);
  return language(locale) === 'de' ? `${rounded} T.` : `${rounded} d`;
}

/**
 * A calendar day (`IsoDate`); instants with a time go through `formatTimestamp`. `short` is for tight columns:
 * "02.03.26" in German, while English keeps "Mar 2, 2026", because 03/02/26 reads as two different days.
 */
export function formatDate(
  isoDate: IsoDate | null | undefined,
  locale: DisplayLocale,
  style: 'short' | 'medium' | 'monthYear' = 'medium',
): string {
  if (!isoDate) return '—';
  const parsed = parseIsoDate(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const intlLocale = resolveIntlLocale(locale);
  if (style === 'monthYear') {
    return dateFormat(intlLocale, {
      month: 'short',
      year: 'numeric',
    }).format(parsed);
  }
  if (style === 'short' && language(locale) === 'de') {
    return dateFormat(intlLocale, {
      day: '2-digit',
      month: '2-digit',
      year: '2-digit',
    }).format(parsed);
  }
  return dateFormat(intlLocale, {
    day: language(locale) === 'de' ? '2-digit' : 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

/** Short name of a month (1–12), three letters without a dot: "Jan", "Mär", "Dez". */
export function formatShortMonth(month: number, locale: DisplayLocale): string {
  const iso = monthStart(`2024-${String(month).padStart(2, '0')}`);
  const parsed = parseIsoDate(iso);
  if (Number.isNaN(parsed.getTime())) return String(month);
  return dateFormat(resolveIntlLocale(locale), { month: 'short' }).format(parsed).replace('.', '').slice(0, 3);
}

/** Weekday name of a calendar day: "Friday" / "Freitag". */
export function formatWeekday(isoDate: IsoDate, locale: DisplayLocale): string {
  const parsed = parseIsoDate(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return dateFormat(resolveIntlLocale(locale), { weekday: 'long' }).format(parsed);
}

/**
 * Compact time-axis label: `day` "1.3." / "3/1", `month` "Jun 26" (three letters, no dot), `year` "2026".
 */
export function formatAxisDate(isoDate: IsoDate, locale: DisplayLocale, unit: 'day' | 'month' | 'year'): string {
  const parsed = parseIsoDate(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const intlLocale = resolveIntlLocale(locale);
  if (unit === 'year') return String(parsed.getFullYear());
  if (unit === 'day') return dateFormat(intlLocale, { day: 'numeric', month: 'numeric' }).format(parsed);
  const month = dateFormat(intlLocale, { month: 'short' }).format(parsed).replace('.', '').slice(0, 3);
  const year = dateFormat(intlLocale, { year: '2-digit' }).format(parsed);
  return `${month} ${year}`;
}

/** Date + time of an event (audit log, backups). */
export function formatTimestamp(iso: string, locale: DisplayLocale, withSeconds = false): string {
  const parsed = parseTimestamp(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return dateFormat(resolveIntlLocale(locale), {
    dateStyle: language(locale) === 'de' ? 'short' : 'medium',
    timeStyle: withSeconds ? 'medium' : 'short',
  }).format(parsed);
}

/** Time of day of an instant (ISO text or milliseconds): `14:30` / `2:30 PM`. */
export function formatTime(iso: string | number, locale: DisplayLocale): string {
  return dateFormat(resolveIntlLocale(locale), { timeStyle: 'short' }).format(parseTimestamp(iso));
}

/** File size in B / KB / MB (binary units). */
export function formatBytes(bytes: number, locale: DisplayLocale): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const fmt = numberFormat(resolveIntlLocale(locale), { maximumFractionDigits: 1 });
  if (bytes >= 1_048_576) return `${fmt.format(bytes / 1_048_576)} MB`;
  if (bytes >= 1024) return `${fmt.format(bytes / 1024)} KB`;
  return `${bytes} B`;
}

/** Escapes dynamic text interpolated into ECharts HTML tooltip formatters so names cannot inject DOM/markup. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
