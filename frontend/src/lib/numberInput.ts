/**
 * The one place that turns typed numbers into values and back (AGENTS.md §3 item 8). Forms never call
 * Number()/parseFloat on user text: a value typed in one locale's format must parse to the same number or
 * be refused, never to a different one (#472, #473, #476). numberInput.test.ts checks this as a property.
 */

/**
 * Parses a number as typed in `locale` ("1.234,5" or "1234,5" in de, "1,234.5" in en); null when empty or not a
 * number. Group separators count only in groups of three before the decimal mark, so the other language's format
 * ("1.234,5" in en) is rejected instead of read as 1.2345.
 */
export function parseNumber(text: string, locale: string): number | null {
  const s = text.trim().replace(/\s/g, '');
  if (!s) return null;
  const decimal = locale.startsWith('de') ? ',' : '.';
  const group = decimal === ',' ? '\\.' : ',';
  const d = decimal === ',' ? ',' : '\\.';
  const shape = new RegExp(`^-?(?:\\d{1,3}(?:${group}\\d{3})+|\\d*)(?:${d}\\d*)?$`);
  if (!shape.test(s) || !/\d/.test(s)) return null;
  const normalized = s.split(decimal === ',' ? '.' : ',').join('').replace(',', '.');
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** Why a typed number cannot be used, or null; empty is no problem here (the form says what is missing). */
export function numberProblem(text: string, locale: string, positive = false): 'notANumber' | 'negative' | 'zero' | null {
  if (!text.trim()) return null;
  const n = parseNumber(text, locale);
  if (n === null) return 'notANumber';
  if (n < 0) return 'negative';
  return positive && n === 0 ? 'zero' : null;
}

/** A number for an input field in `locale`, without grouping, at most `digits` decimals. */
export function formatNumberInput(n: number | null | undefined, locale: string, digits = 6): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  return new Intl.NumberFormat(locale.startsWith('de') ? 'de-DE' : 'en-US', {
    useGrouping: false,
    maximumFractionDigits: digits,
  }).format(n);
}


/** A whole number as typed ("12", "-3"), or null: "2,5", "2.5" and "12a" are refused instead of read as 2 or 12. */
export function parseWholeNumber(text: string): number | null {
  const s = text.trim();
  return /^-?\d{1,15}$/.test(s) ? Number(s) : null;
}
