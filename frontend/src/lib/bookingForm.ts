import type { Change, TransactionDraft } from '@/api/types';
import { formatNumberInput, numberProblem, parseNumber } from './numberInput';

export { formatNumberInput, parseNumber } from './numberInput';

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
    exDate: g === 'dividend',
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
  exDate: string;
  /** The user typed the total: it stays, and the price follows from it. Otherwise the total follows the price. */
  totalTyped: boolean;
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
  exDate: '',
  totalTyped: false,
};

/** What the form knows about currencies; the lookups take the UUID of a field and return nothing for an empty one. */
export interface BookingCurrencies {
  security: (uuid: string) => string | null | undefined;
  account: (uuid: string) => string | undefined;
  /** Currency of the depot's reference account. */
  depot: (uuid: string) => string | undefined;
  base: string;
  /** The booking the form started from (edited or duplicated): it may be in another currency than a new one would be. */
  origin?: { values: BookingValues; currency: string };
  /** An edited booking keeps the security it is linked to, also where its type has no field for it (fees, taxes). */
  editing: boolean;
}

/** What the server takes when none is sent: the cash account's currency, else that of the depot's reference account. */
function defaultCurrency(v: BookingValues, c: BookingCurrencies): string {
  const f = fieldsOf(v.type);
  if (f.toDepot) return c.security(v.securityUuid) || c.base;
  const own = f.fromToAccount ? c.account(v.fromAccountUuid) : f.account ? c.account(v.accountUuid) : c.depot(v.portfolioUuid);
  return own || c.base;
}

/** Currency of the total. */
export function bookingCurrency(v: BookingValues, c: BookingCurrencies): string {
  const now = defaultCurrency(v, c);
  return c.origin && now === defaultCurrency(c.origin.values, c) ? c.origin.currency : now;
}

/** The exchange rate of a booking is the price of one unit of `from` in `to`. */
export interface RatePair {
  from: string;
  to: string;
}

/** The two currencies the booking converts between; null when it needs no exchange rate. */
export function ratePair(v: BookingValues, c: BookingCurrencies): RatePair | null {
  const f = fieldsOf(v.type);
  const total = bookingCurrency(v, c);
  let pair: { from?: string | null; to?: string | null };
  if (f.fromToAccount) pair = { from: total, to: c.account(v.toAccountUuid) };
  else if (f.toDepot || !(f.security || c.editing)) return null;
  else pair = { from: c.security(v.securityUuid), to: total };
  return pair.from && pair.to && pair.from !== pair.to ? { from: pair.from, to: pair.to } : null;
}

const samePair = (a: RatePair | null, b: RatePair | null) => a?.from === b?.from && a?.to === b?.to;

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits;

/** A number that cannot be used changes no other field: the total would follow a fee of -5 or `abc` read as 0. */
const usable = (v: BookingValues, locale: string, fields: readonly ('shares' | 'price' | 'fees' | 'taxes' | 'amount')[]) =>
  fields.every((field) => numberProblem(v[field], locale) === null);

/** Factor from the security's to the booking's currency: 1 within one currency, null while the rate is missing. */
function rateOf(v: BookingValues, locale: string, pair: RatePair | null): number | null {
  if (!pair) return 1;
  const rate = parseNumber(v.fxRate, locale);
  return rate !== null && rate > 0 ? rate : null;
}

/** Gross value in the booking currency: shares × price, converted with the exchange rate. */
function gross(v: BookingValues, locale: string, pair: RatePair | null): number | null {
  const shares = parseNumber(v.shares, locale);
  const price = parseNumber(v.price, locale);
  const rate = rateOf(v, locale, pair);
  return shares === null || price === null || rate === null ? null : shares * price * rate;
}

/** Total as PP computes it for a trade: gross ± fees ± taxes (null while shares, price or a needed rate are missing). */
export function computeAmount(v: BookingValues, locale: string, pair: RatePair | null): number | null {
  if (!fieldsOf(v.type).price || !usable(v, locale, ['shares', 'price', 'fees', 'taxes'])) return null;
  const g = gross(v, locale, pair);
  if (g === null) return null;
  const costs = (parseNumber(v.fees, locale) ?? 0) + (parseNumber(v.taxes, locale) ?? 0);
  return round(ADDS_COSTS.has(v.type) ? g + costs : g - costs, 2);
}

/** Price per share back from a typed total (PP: editing the total adjusts the price). */
export function computePrice(v: BookingValues, locale: string, pair: RatePair | null): number | null {
  const amount = parseNumber(v.amount, locale);
  const shares = parseNumber(v.shares, locale);
  const rate = rateOf(v, locale, pair);
  if (amount === null || !shares || rate === null || !usable(v, locale, ['shares', 'fees', 'taxes', 'amount'])) return null;
  const costs = (parseNumber(v.fees, locale) ?? 0) + (parseNumber(v.taxes, locale) ?? 0);
  const g = ADDS_COSTS.has(v.type) ? amount - costs : amount + costs;
  return round(g / shares / rate, 6);
}

const TRADE_INPUTS = ['type', 'shares', 'price', 'fees', 'taxes', 'fxRate', 'amount'] as const;

/**
 * The form after an edit, with everything that follows from it. A rate belongs to its two currencies, so it goes when
 * they change. Total and price are kept in step like in PP: the total follows the price, unless the user typed the
 * total; and nothing is converted while the rate is missing.
 */
export function editBooking(v: BookingValues, edit: Partial<BookingValues>, locale: string, currencies: BookingCurrencies): BookingValues {
  const next = { ...v, ...edit };
  const pair = ratePair(next, currencies);
  const pairChanged = !samePair(ratePair(v, currencies), pair);
  if (pairChanged) next.fxRate = '';
  // Not typed yet; a text that is no number changes nothing, like in the other fields.
  const rateMissing = rateOf(next, locale, pair) === null && !numberProblem(next.fxRate, locale);
  if (edit.amount !== undefined) next.totalTyped = edit.amount.trim() !== '';
  // A typed price takes over from a typed total only once it can be converted into one.
  else if (edit.price !== undefined && !rateMissing) next.totalTyped = false;
  if (!fieldsOf(next.type).price || !(pairChanged || TRADE_INPUTS.some((field) => next[field] !== v[field]))) return next;
  if (next.totalTyped) {
    const price = computePrice(next, locale, pair);
    if (price !== null) next.price = formatNumberInput(price, locale);
  } else if (edit.amount === undefined) {
    const amount = computeAmount(next, locale, pair);
    if (amount !== null) next.amount = formatNumberInput(amount, locale, 2);
    // Computed with a rate that is gone.
    else if (rateMissing) next.amount = '';
  }
  return next;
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
    // PP stores 8 decimals; savings plans and coins use them.
    shares: formatNumberInput(d.shares, locale, 8),
    price: formatNumberInput(price === null ? null : round(price, 6), locale),
    fees: formatNumberInput(d.fees, locale, 2),
    taxes: formatNumberInput(d.taxes, locale, 2),
    amount: formatNumberInput(d.amount, locale, 2),
    fxRate: formatNumberInput(d.fxRate, locale),
    note: d.note ?? '',
    exDate: d.exDate ?? '',
    totalTyped: false,
  };
}

/** A depot transfer moves no money, so its amount may stay empty; everywhere else empty means forgotten. */
const bookingAmount = (v: BookingValues, locale: string) =>
  v.type === 'SECURITY_TRANSFER' && !v.amount.trim() ? 0 : parseNumber(v.amount, locale);

/** Deliveries and depot transfers may carry no value; everything else books an amount above 0 (#502). */
export const amountMayBeZero = (type: BookingType): boolean =>
  type === 'DELIVERY_INBOUND' || type === 'DELIVERY_OUTBOUND' || type === 'SECURITY_TRANSFER';

/** Field that blocks saving, or null when the form is complete (the server validates everything again). */
export function missingField(v: BookingValues, locale: string, pair: RatePair | null): keyof BookingValues | null {
  const f = fieldsOf(v.type);
  if (!v.date) return 'date';
  if (f.security && !v.securityUuid) return 'securityUuid';
  if (f.depot && !v.portfolioUuid) return 'portfolioUuid';
  if (f.toDepot && !v.toPortfolioUuid) return 'toPortfolioUuid';
  if (f.account && !v.accountUuid) return 'accountUuid';
  if (f.fromToAccount && !v.fromAccountUuid) return 'fromAccountUuid';
  if (f.fromToAccount && !v.toAccountUuid) return 'toAccountUuid';
  // Every visible number field must parse and not be negative: it would otherwise be dropped silently.
  for (const field of ['shares', 'price', 'fees', 'taxes', 'fxRate'] as const) {
    if ((field === 'fxRate' ? pair : f[field]) && numberProblem(v[field], locale)) return field;
  }
  if (f.shares && groupOf(v.type).id !== 'dividend' && !(parseNumber(v.shares, locale) ?? 0)) return 'shares';
  // Without a rate the total would be booked at 1:1 (#518).
  if (rateOf(v, locale, pair) === null) return 'fxRate';
  const amount = bookingAmount(v, locale);
  if (amount === null || amount < 0 || (amount === 0 && !amountMayBeZero(v.type))) return 'amount';
  return null;
}

/** The transactions.create item / transaction.update input for the current values. */
function toInput(v: BookingValues, locale: string, currencies: BookingCurrencies): Record<string, unknown> {
  const f = fieldsOf(v.type);
  const num = (text: string) => parseNumber(text, locale);
  const input: Record<string, unknown> = {
    type: v.type,
    date: v.date,
    time: v.time || '00:00',
    amount: bookingAmount(v, locale),
    currency: bookingCurrency(v, currencies),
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
  if (f.exDate) input.exDate = v.exDate;
  if (f.taxes) input.taxes = num(v.taxes) ?? 0;
  input.fxRate = ratePair(v, currencies) ? (num(v.fxRate) ?? 0) : 0;
  return input;
}

/** The changeset that saves the form: a new booking, or an update of `stored.uuid` whose form started as `stored.values`. */
export function toChanges(
  v: BookingValues,
  locale: string,
  currencies: BookingCurrencies,
  stored?: { uuid: string; values: BookingValues },
): Change[] {
  const input = toInput(v, locale, currencies);
  if (stored) {
    // Only what was changed: a form shows rounded numbers, so an untouched field would overwrite the stored one.
    const before = toInput(stored.values, locale, currencies);
    // The same number for other currencies is another rate.
    if (!samePair(ratePair(stored.values, currencies), ratePair(v, currencies))) delete before.fxRate;
    const changed = Object.entries(input).filter(([field, value]) => value !== before[field]);
    return [{ op: 'transaction.update', input: { uuid: stored.uuid, ...Object.fromEntries(changed) } }];
  }
  // A new booking has no note to clear, no rate unless one was typed and by default the currency the server takes.
  if (!input.note) delete input.note;
  if (!input.fxRate) delete input.fxRate;
  if (!input.exDate) delete input.exDate;
  if (input.currency === defaultCurrency(v, currencies)) delete input.currency;
  return [{ op: 'transactions.create', input: { skipDuplicates: false, transactions: [input] } }];
}
