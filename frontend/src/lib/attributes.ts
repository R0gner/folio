import { formatNumberInput, parseNumber } from '@/lib/numberInput';
import type { AttributeTypeInfo, LimitState } from '@/api/types';
import { formatPrice, type DisplayLocale } from '@/lib/format';

/** The attributes of securities Folio shows and edits: all of PP's kinds but images (the logo). */
export const securityAttributeTypes = (types: readonly AttributeTypeInfo[]): AttributeTypeInfo[] =>
  types.filter((type) => type.target === 'SECURITY' && type.writable);

const SIGNS: Record<string, string> = { '>=': '≥', '<=': '≤' };

/** A limit price as shown: "≥ 120,50 €". */
export function limitText(limit: LimitState, currency: string | null, locale: DisplayLocale): string {
  return `${SIGNS[limit.operator] ?? limit.operator} ${formatPrice(limit.price, currency, locale)}`;
}

export const LIMIT_OPERATORS = ['>=', '>', '<=', '<'] as const;
export type LimitOperator = (typeof LIMIT_OPERATORS)[number];

/** ">= 120.5" (API) or ">= 120,5" (as typed) in its parts; the price may still be missing. */
export function splitLimit(text: string): { operator: LimitOperator; price: string } {
  const match = /^(>=|<=|>|<)\s*(.*)$/.exec(text.trim());
  return match ? { operator: match[1] as LimitOperator, price: match[2] } : { operator: '>=', price: '' };
}

/** Decimals PP stores per kind; a percentage is stored as a fraction and typed in percent. */
const DIGITS: Record<string, number> = { NUMBER: 2, AMOUNT: 2, PERCENT: 6, PERCENT_PLAIN: 6, SHARES: 8, PRICE: 8, LIMIT_PRICE: 8 };

export const isNumberKind = (kind: string | null): boolean => kind !== null && kind in DIGITS;

/** A stored value as text of its field; empty when not set. */
export function attributeText(kind: string | null, value: unknown, language: string): string {
  if (value === null || value === undefined) return '';
  if (kind === 'LIMIT_PRICE') {
    const { operator, price } = splitLimit(String(value));
    return `${operator} ${formatNumberInput(parseNumber(price, 'en'), language, DIGITS.LIMIT_PRICE)}`;
  }
  if (typeof value === 'number') return formatNumberInput(kind === 'PERCENT' ? value * 100 : value, language, DIGITS[kind ?? ''] ?? 6);
  return String(value);
}

/** The API value of a field's text: null removes the attribute, undefined means the text is not valid. */
export function attributeValue(kind: string | null, text: string, language: string): unknown {
  const typed = kind === 'LIMIT_PRICE' ? splitLimit(text).price : text.trim();
  if (typed === '') return null;
  if (kind === 'BOOLEAN') return typed === 'true';
  if (!isNumberKind(kind)) return typed;
  const n = parseNumber(typed, language);
  if (n === null) return undefined;
  if (kind === 'LIMIT_PRICE') return n > 0 ? `${splitLimit(text).operator} ${formatNumberInput(n, 'en', DIGITS.LIMIT_PRICE)}` : undefined;
  return kind === 'PERCENT' ? Math.round(n * 1e10) / 1e12 : n;
}

/** "[label](url)" or a bare URL, as PP writes a link; null when it is no web address. */
export function parseLink(text: string): { label: string; url: string } | null {
  const match = /^\[(.*)\]\((.*)\)$/.exec(text.trim());
  const url = match ? match[2] : text.trim();
  return /^https?:\/\//i.test(url) ? { label: match?.[1] || url, url } : null;
}
