import { areAmountsHidden, formatCompactAmount, formatCurrency, hasCurrencySign, type DisplayLocale } from '@/lib/format';

/** How the amounts of one calendar column group are written, from the most to the least exact. */
export type CalendarAmountStyle = 'exact' | 'whole' | 'compact' | 'compactWhole';

export interface CalendarAmountFormat {
  style: CalendarAmountStyle;
  /** null = the amounts stand without their currency. */
  currency: string | null;
}

/**
 * Room of a cell in digits of its font: a month column at its narrowest (768 px) and the total column, which
 * hold the same at the larger font from 1280 px on, and a month in the phone's grid.
 */
export const CALENDAR_ROOM = { month: 7.7, total: 10.2, phone: 13 } as const;

/** Approximate width of a formatted amount in digits: separators are half as wide, letters a bit wider. */
function widthInDigits(text: string): number {
  let width = 0;
  for (const char of text) width += /[.,\s'’-]/.test(char) ? 0.5 : /\p{L}/u.test(char) ? 1.25 : 1;
  return width;
}

/** An amount in the given style. Below one unit it reads "<1 €", never "0 €", unless cents are shown. */
export function formatCalendarAmount(
  value: number,
  { style, currency }: CalendarAmountFormat,
  locale: DisplayLocale,
): string {
  if (style === 'exact') return formatCurrency(value, currency, locale);
  if (value !== 0 && Math.abs(value) < 1 && !areAmountsHidden(locale)) {
    return `${value < 0 ? '>' : '<'}${formatCurrency(Math.sign(value), currency, locale, { whole: true })}`;
  }
  if (style === 'whole') return formatCurrency(value, currency, locale, { whole: true });
  return formatCompactAmount(value, currency, locale, style === 'compact' ? 1 : 0);
}

/**
 * One format for all amounts of a group, so they compare at a glance: the most exact one in which each fits its
 * cell. Month columns drop the cents once one month reaches 100; small payments keep them. They also leave out
 * a currency code (`CHF`), which would cost them the digits; the total column names it.
 */
export function calendarAmountFormat(
  cell: keyof typeof CALENDAR_ROOM,
  values: readonly number[],
  currency: string,
  locale: DisplayLocale,
): CalendarAmountFormat {
  const shown = cell === 'month' && !hasCurrencySign(currency, locale) ? null : currency;
  const fits = (style: CalendarAmountStyle) =>
    values.every((v) => widthInDigits(formatCalendarAmount(v, { style, currency: shown }, locale)) <= CALENDAR_ROOM[cell]);
  const cents = cell !== 'month' || values.every((v) => Math.abs(v) < 100);
  const styles: CalendarAmountStyle[] = [...(cents ? ['exact' as const] : []), 'whole', 'compact'];
  return { style: styles.find(fits) ?? 'compactWhole', currency: shown };
}

/** The formats of a payment calendar's cells, from all its month amounts and all its totals. */
export function calendarAmountFormats(months: readonly number[], totals: readonly number[], currency: string, locale: DisplayLocale) {
  return {
    month: calendarAmountFormat('month', months, currency, locale),
    total: calendarAmountFormat('total', totals, currency, locale),
    phone: calendarAmountFormat('phone', months, currency, locale),
  };
}
