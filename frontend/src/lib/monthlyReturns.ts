import { formatPercent, percentSign, type DisplayLocale } from './format';

/** A month of ±7 % gets the full tint. Fixed, so the same colour means the same return in every period and filter. */
const FULL_TINT = 0.07;

/** How strongly a month's cell is tinted (0 to 1) and with which colour; null for a month without return and one shown as 0.0 %. */
export function monthTint(value: number | null): { tone: 'positive' | 'negative'; strength: number } | null {
  const sign = percentSign(value, 1);
  if (value === null || sign === 0) return null;
  const strength = 6 + Math.min(Math.abs(value) / FULL_TINT, 1) * 34;
  return { tone: sign > 0 ? 'positive' : 'negative', strength: Math.round(strength) / 100 };
}

/** A return in a narrow cell: no decimals from 100 % on. */
export const formatCellPercent = (value: number, locale: DisplayLocale, signed = false) =>
  formatPercent(value, locale, { isRatio: true, signed, fractionDigits: Math.abs(value) >= 1 ? 0 : 1 });
