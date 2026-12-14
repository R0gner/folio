import type { Change, TransactionDraft } from '@/api/types';

/** Booking types the editor creates, in transactions.create terms (PP's own types). */
export type BookingType = TransactionDraft['type'];

/**
 * Types grouped by the fields they need. An existing booking can switch type only inside its group (buy ↔ sell,
 * deposit ↔ removal …), like PP's "convert" actions; dividends and the two transfer kinds keep their type.
 */
export const BOOKING_GROUPS: readonly { id: 'security' | 'account' | 'dividend' | 'transfer' | 'depotTransfer'; types: readonly BookingType[] }[] = [
  { id: 'security', types: ['BUY', 'SELL', 'DELIVERY_INBOUND', 'DELIVERY_OUTBOUND'] },
  { id: 'dividend', types: ['DIVIDENDS'] },
  { id: 'account', types: ['DEPOSIT', 'REMOVAL', 'INTEREST', 'INTEREST_CHARGE', 'FEES', 'FEES_REFUND', 'TAXES', 'TAX_REFUND'] },
  { id: 'transfer', types: ['TRANSFER'] },
  { id: 'depotTransfer', types: ['SECURITY_TRANSFER'] },
];

export function groupOf(type: BookingType) {
  return BOOKING_GROUPS.find((g) => g.types.includes(type))!;
}

/** Which inputs a type shows. */
export function fieldsOf(type: BookingType) {
  const g = groupOf(type).id;
  const trade = g === 'security';
  return {
    security: trade || g === 'dividend' || g === 'depotTransfer',
    depot: trade || g === 'depotTransfer',
    toDepot: g === 'depotTransfer',
    /** Cash account: buys and sells book their cash there (the counter account), account bookings live there. */
    account: type === 'BUY' || type === 'SELL' || g === 'dividend' || g === 'account',
    fromToAccount: g === 'transfer',
    shares: trade || g === 'dividend' || g === 'depotTransfer',
    /** Price per share drives the total (amount = shares × price ± fees ± taxes). */
    price: trade,
    fees: trade || g === 'dividend',
    taxes: trade || g === 'dividend' || type === 'INTEREST',
  };
}

/** Inbound side: fees and taxes add to what is paid (buy, delivery in); outbound subtracts them. */
const ADDS_COSTS: ReadonlySet<BookingType> = new Set(['BUY', 'DELIVERY_INBOUND']);

export interface BookingValues {
  type: BookingType;
  date: string;
  time: string;
  securityUuid: string;
  portfolioUuid: string;
  toPortfolioUuid: string;
  accountUuid: string;
  fromAccountUuid: string;
  toAccountUuid: string;
  /** Number inputs as typed (locale format), parsed on use. */
  shares: string;
  price: string;
  fees: string;
  taxes: string;
  amount: string;
  fxRate: string;
  note: string;
}

export const EMPTY_BOOKING: BookingValues = {
  type: 'BUY',
  date: '',
  time: '',
  securityUuid: '',
  portfolioUuid: '',
  toPortfolioUuid: '',
  accountUuid: '',
  fromAccountUuid: '',
  toAccountUuid: '',
  shares: '',
  price: '',
  fees: '',
  taxes: '',
  amount: '',
  fxRate: '',
  note: '',
};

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

/** A number for an input field in `locale`, without grouping, at most `digits` decimals. */
export function formatNumberInput(n: number | null | undefined, locale: string, digits = 6): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  return new Intl.NumberFormat(locale.startsWith('de') ? 'de-DE' : 'en-US', {
    useGrouping: false,
    maximumFractionDigits: digits,
  }).format(n);
}

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Gross value in the booking currency: shares × price, converted with the exchange rate when there is one. */
function gross(v: BookingValues, locale: string): number | null {
  const shares = parseNumber(v.shares, locale);
  const price = parseNumber(v.price, locale);
  if (shares === null || price === null) return null;
  const fx = parseNumber(v.fxRate, locale) || 1;
  return shares * price * fx;
}

/** Total as PP computes it for a trade: gross ± fees ± taxes (null while shares or price are missing). */
export function computeAmount(v: BookingValues, locale: string): number | null {
  if (!fieldsOf(v.type).price) return null;
  const g = gross(v, locale);
  if (g === null) return null;
  const costs = (parseNumber(v.fees, locale) ?? 0) + (parseNumber(v.taxes, locale) ?? 0);
  return round(ADDS_COSTS.has(v.type) ? g + costs : g - costs, 2);
}

/** Price per share back from a typed total (PP: editing the total adjusts the price). */
export function computePrice(v: BookingValues, locale: string): number | null {
  const amount = parseNumber(v.amount, locale);
  const shares = parseNumber(v.shares, locale);
  if (amount === null || !shares) return null;
  const costs = (parseNumber(v.fees, locale) ?? 0) + (parseNumber(v.taxes, locale) ?? 0);
  const fx = parseNumber(v.fxRate, locale) || 1;
  const g = ADDS_COSTS.has(v.type) ? amount - costs : amount + costs;
  return round(g / shares / fx, 6);
}

/** Form values from a stored booking. */
export function fromDraft(d: TransactionDraft, locale: string): BookingValues {
  const f = fieldsOf(d.type);
  const costs = (d.fees ?? 0) + (d.taxes ?? 0);
  const g = ADDS_COSTS.has(d.type) ? d.amount - costs : d.amount + costs;
  const price = f.price && d.shares ? g / d.shares / (d.fxRate || 1) : null;
  return {
    type: d.type,
    date: d.date,
    time: d.time ?? '',
    securityUuid: d.securityUuid ?? '',
    portfolioUuid: d.portfolioUuid ?? '',
    toPortfolioUuid: d.toPortfolioUuid ?? '',
    accountUuid: d.accountUuid ?? '',
    fromAccountUuid: d.fromAccountUuid ?? '',
    toAccountUuid: d.toAccountUuid ?? '',
    shares: formatNumberInput(d.shares, locale),
    price: formatNumberInput(price === null ? null : round(price, 6), locale),
    fees: formatNumberInput(d.fees, locale, 2),
    taxes: formatNumberInput(d.taxes, locale, 2),
    amount: formatNumberInput(d.amount, locale, 2),
    fxRate: formatNumberInput(d.fxRate, locale),
    note: d.note ?? '',
  };
}

/** Field that blocks saving, or null when the form is complete (the server validates everything again). */
export function missingField(v: BookingValues, locale: string): keyof BookingValues | null {
  const f = fieldsOf(v.type);
  if (!v.date) return 'date';
  if (f.security && !v.securityUuid) return 'securityUuid';
  if (f.depot && !v.portfolioUuid) return 'portfolioUuid';
  if (f.toDepot && !v.toPortfolioUuid) return 'toPortfolioUuid';
  if (f.account && !v.accountUuid) return 'accountUuid';
  if (f.fromToAccount && (!v.fromAccountUuid || !v.toAccountUuid)) return 'toAccountUuid';
  // Every visible number field must parse: an unreadable price, fee or tax would otherwise be dropped silently.
  const typed = (field: 'shares' | 'price' | 'fees' | 'taxes' | 'fxRate') => v[field].trim() !== '' && parseNumber(v[field], locale) === null;
  for (const field of ['shares', 'price', 'fees', 'taxes', 'fxRate'] as const) {
    if ((field === 'fxRate' || f[field]) && typed(field)) return field;
  }
  if (f.shares && groupOf(v.type).id !== 'dividend' && !(parseNumber(v.shares, locale) ?? 0)) return 'shares';
  // '0' and '-0' parse but book nothing (#502); only deliveries and depot transfers may carry no value.
  const amount = parseNumber(v.amount, locale);
  const zeroOk = v.type === 'DELIVERY_INBOUND' || v.type === 'DELIVERY_OUTBOUND' || v.type === 'SECURITY_TRANSFER';
  if (amount === null || amount < 0 || (amount === 0 && !zeroOk)) return 'amount';
  return null;
}

/** The transactions.create item / transaction.update input for the current values. */
function toInput(v: BookingValues, locale: string): Record<string, unknown> {
  const f = fieldsOf(v.type);
  const num = (text: string) => parseNumber(text, locale);
  const input: Record<string, unknown> = {
    type: v.type,
    date: v.date,
    time: v.time || '00:00',
    amount: num(v.amount),
    note: v.note.trim(),
  };
  if (f.security) input.securityUuid = v.securityUuid;
  if (f.depot) input.portfolioUuid = v.portfolioUuid;
  if (f.toDepot) input.toPortfolioUuid = v.toPortfolioUuid;
  if (f.account) input.accountUuid = v.accountUuid;
  if (f.fromToAccount) {
    input.fromAccountUuid = v.fromAccountUuid;
    input.toAccountUuid = v.toAccountUuid;
  }
  if (f.shares) input.shares = num(v.shares) ?? 0;
  if (f.fees) input.fees = num(v.fees) ?? 0;
  if (f.taxes) input.taxes = num(v.taxes) ?? 0;
  input.fxRate = num(v.fxRate) ?? 0;
  return input;
}

/** The changeset that saves the form: a new booking, or an update of `uuid`. */
export function toChanges(v: BookingValues, locale: string, uuid?: string): Change[] {
  const input = toInput(v, locale);
  if (uuid) return [{ op: 'transaction.update', input: { uuid, ...input } }];
  // A new booking has no note to clear and no rate unless one was typed.
  if (!input.note) delete input.note;
  if (!input.fxRate) delete input.fxRate;
  return [{ op: 'transactions.create', input: { skipDuplicates: false, transactions: [input] } }];
}
