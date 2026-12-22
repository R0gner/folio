import { describe, expect, test } from 'vitest';
import type { TransactionDraft } from '@/api/types';
import {
  type BookingCurrencies,
  type BookingValues,
  EMPTY_BOOKING,
  bookingCurrency,
  computeAmount,
  computePrice,
  editBooking,
  fromDraft,
  missingField,
  parseNumber,
  ratePair,
  toChanges,
} from '@/lib/bookingForm';

const USD_EUR = { from: 'USD', to: 'EUR' };
const EUR_ONLY: BookingCurrencies = { security: () => 'EUR', account: () => 'EUR', depot: () => 'EUR', base: 'EUR', editing: false };

describe('parseNumber', () => {
  test('reads the locale format', () => {
    expect(parseNumber('1.234,56', 'de')).toBe(1234.56);
    expect(parseNumber('1,234.56', 'en')).toBe(1234.56);
    expect(parseNumber('12,5', 'de')).toBe(12.5);
    expect(parseNumber(' ', 'de')).toBeNull();
    expect(parseNumber('abc', 'de')).toBeNull();
    expect(parseNumber('1,2,3', 'de')).toBeNull();
  });

  test('rejects the other language format instead of misreading it', () => {
    expect(parseNumber('1.234,5', 'en')).toBeNull();
    expect(parseNumber('1,234.5', 'de')).toBeNull();
    expect(parseNumber('1.23', 'de')).toBeNull();
    expect(parseNumber('12.34', 'de')).toBeNull();
    expect(parseNumber('1.234', 'de')).toBe(1234);
    expect(parseNumber('-0,5', 'de')).toBe(-0.5);
    expect(parseNumber(',5', 'de')).toBe(0.5);
    expect(parseNumber('-', 'de')).toBeNull();
  });
});

test('an unreadable price, fee or rate blocks saving', () => {
  const buy = { ...EMPTY_BOOKING, type: 'BUY' as const, date: '2026-01-02', securityUuid: 's', portfolioUuid: 'p', accountUuid: 'a', shares: '2', price: '10', amount: '20' };
  expect(missingField(buy, 'en', null)).toBeNull();
  expect(missingField({ ...buy, fees: 'abc' }, 'en', null)).toBe('fees');
  expect(missingField({ ...buy, price: '1.234,5' }, 'en', null)).toBe('price');
  expect(missingField({ ...buy, fxRate: 'x' }, 'en', USD_EUR)).toBe('fxRate');
  expect(missingField(buy, 'en', USD_EUR)).toBe('fxRate');
  // Without a field for it nobody could correct it.
  expect(missingField({ ...buy, fxRate: 'x' }, 'en', null)).toBeNull();
});

describe('trade math like PP', () => {
  const buy = { ...EMPTY_BOOKING, type: 'BUY' as const, shares: '4', price: '250', fees: '2', taxes: '' };
  test('buy adds costs, sell subtracts them', () => {
    expect(computeAmount(buy, 'de', null)).toBe(1002);
    expect(computeAmount({ ...buy, type: 'SELL' }, 'de', null)).toBe(998);
  });
  test('the price follows a typed total', () => {
    expect(computePrice({ ...buy, amount: '1002' }, 'de', null)).toBe(250);
    expect(computePrice({ ...buy, type: 'SELL', amount: '998' }, 'de', null)).toBe(250);
  });
  test('a number that cannot be used leaves total and price alone', () => {
    for (const fees of ['-5', 'abc']) {
      expect(computeAmount({ ...buy, fees }, 'de', null)).toBeNull();
      expect(computePrice({ ...buy, fees, amount: '1002' }, 'de', null)).toBeNull();
    }
    expect(computePrice({ ...buy, amount: '-1002' }, 'de', null)).toBeNull();
  });
  test('foreign currency converts the gross value', () => {
    expect(computeAmount({ ...buy, fxRate: '0,9', fees: '' }, 'de', USD_EUR)).toBe(900);
    // No silent 1:1 while the rate is missing, and no leftover rate within one currency.
    expect(computeAmount(buy, 'de', USD_EUR)).toBeNull();
    expect(computePrice({ ...buy, amount: '1002' }, 'de', USD_EUR)).toBeNull();
    expect(computeAmount({ ...buy, fxRate: '0,9' }, 'de', null)).toBe(1002);
  });
});

const draft: TransactionDraft = {
  fileId: 'f', uuid: 'u', type: 'BUY', date: '2026-04-01' as TransactionDraft['date'], time: '09:31', amount: 1002,
  currency: 'EUR', shares: 4, fees: 2, taxes: null, fxRate: null, securityUuid: 's', portfolioUuid: 'p',
  toPortfolioUuid: null, accountUuid: 'a', fromAccountUuid: null, toAccountUuid: null, externalId: 'x', note: null, exDate: null,
};

test('a stored buy round-trips through the form', () => {
  const v = fromDraft(draft, 'de');
  expect(v.price).toBe('250');
  expect(v.amount).toBe('1002');
  expect(missingField(v, 'de', null)).toBeNull();
  const { transactions } = toChanges(v, 'de', EUR_ONLY)[0]?.input as { transactions: object[] };
  expect(transactions).toEqual([
    {
      type: 'BUY', date: '2026-04-01', time: '09:31', amount: 1002, securityUuid: 's', portfolioUuid: 'p', accountUuid: 'a',
      shares: 4, fees: 2, taxes: 0,
    },
  ]);
});

test('an update sends the changed fields only, so rounded numbers of the form never replace the stored ones', () => {
  const values = fromDraft({ ...draft, shares: 0.12345678, fxRate: 0.9239582371 }, 'de');
  expect(values.shares).toBe('0,12345678');
  const input = (v: typeof values) => toChanges(v, 'de', EUR_ONLY, { uuid: 'u', values })[0];
  expect(input({ ...values, note: 'Sparplan ' })).toEqual({ op: 'transaction.update', input: { uuid: 'u', note: 'Sparplan' } });
  expect(input({ ...values, fees: '', shares: '0,2' })?.input).toEqual({ uuid: 'u', fees: 0, shares: 0.2 });
});

test('the ex-date of a dividend is kept, cleared and left out when a new booking has none', () => {
  const v = fromDraft({ ...draft, type: 'DIVIDENDS', portfolioUuid: null, exDate: '2026-03-28' as TransactionDraft['date'] }, 'de');
  const stored = { uuid: 'u', values: v };
  expect(toChanges({ ...v, exDate: '2026-03-29' }, 'de', EUR_ONLY, stored)[0]?.input).toEqual({ uuid: 'u', exDate: '2026-03-29' });
  expect(toChanges({ ...v, exDate: '' }, 'de', EUR_ONLY, stored)[0]?.input).toEqual({ uuid: 'u', exDate: '' });
  const created = toChanges({ ...v, exDate: '' }, 'de', EUR_ONLY)[0]?.input as { transactions: object[] };
  expect(created.transactions[0]).not.toHaveProperty('exDate');
});

test('a new deposit needs account and amount only', () => {
  const v = { ...EMPTY_BOOKING, type: 'DEPOSIT' as const, date: '2026-05-01' };
  expect(missingField(v, 'en', null)).toBe('accountUuid');
  const ready = { ...v, accountUuid: 'a', amount: '500' };
  expect(missingField(ready, 'en', null)).toBeNull();
  expect(toChanges(ready, 'en', EUR_ONLY)).toEqual([
    {
      op: 'transactions.create',
      input: { skipDuplicates: false, transactions: [{ type: 'DEPOSIT', date: '2026-05-01', time: '00:00', amount: 500, accountUuid: 'a' }] },
    },
  ]);
});

describe('missingField amount', () => {
  test('refuses a zero or negative amount except for deliveries', () => {
    const base = { ...EMPTY_BOOKING, type: 'DEPOSIT' as const, date: '2026-01-01', accountUuid: 'a' };
    expect(missingField({ ...base, amount: '0' }, 'en', null)).toBe('amount');
    expect(missingField({ ...base, amount: '-0' }, 'en', null)).toBe('amount');
    expect(missingField({ ...base, amount: '5' }, 'en', null)).toBeNull();
  });

  test('a depot transfer needs no amount, a delivery does', () => {
    const v = { ...EMPTY_BOOKING, type: 'SECURITY_TRANSFER' as const, date: '2026-01-01', securityUuid: 's', portfolioUuid: 'p', toPortfolioUuid: 'q', shares: '1' };
    expect(missingField(v, 'en', null)).toBeNull();
    expect(toChanges(v, 'en', EUR_ONLY)[0].input).toMatchObject({ transactions: [{ amount: 0 }] });
    expect(missingField({ ...v, amount: 'x' }, 'en', null)).toBe('amount');
    expect(missingField({ ...v, type: 'DELIVERY_INBOUND' }, 'en', null)).toBe('amount');
  });
});

describe('exchange rate and currencies (swarm finding E15)', () => {
  const byName = (uuid: string) => ({ us: 'USD', uk: 'GBP', eu: 'EUR', usd: 'USD', eur: 'EUR', eur2: 'EUR' })[uuid];
  const currencies: BookingCurrencies = {
    security: byName,
    account: byName,
    depot: (uuid) => ({ p: 'EUR', pUsd: 'USD' })[uuid],
    base: 'EUR',
    editing: false,
  };
  const start: BookingValues = { ...EMPTY_BOOKING, date: '2026-01-02', securityUuid: 'us', portfolioUuid: 'p', accountUuid: 'eur' };
  const type = (v: BookingValues, ...edits: Partial<BookingValues>[]) => edits.reduce<BookingValues>((now, edit) => editBooking(now, edit, 'de', currencies), v);
  const missing = (v: BookingValues, c = currencies) => missingField(v, 'de', ratePair(v, c));
  const buy = type(start, { shares: '4' }, { price: '150,25' }, { fxRate: '0,92' });

  test('the rate goes with its currencies and the total is computed anew', () => {
    expect(buy.amount).toBe('552,92');
    const euro = type(buy, { securityUuid: 'eu' });
    expect(euro).toMatchObject({ fxRate: '', amount: '601', price: '150,25' });
    expect(missing(euro)).toBeNull();
    expect(type(buy, { accountUuid: 'usd' })).toMatchObject({ fxRate: '', amount: '601' });
    // Another foreign currency needs its own rate; the converted total of the old one goes too.
    const pound = type(buy, { securityUuid: 'uk' });
    expect(pound).toMatchObject({ fxRate: '', amount: '' });
    expect(missing(pound)).toBe('fxRate');
    expect(type(buy, { accountUuid: 'eur2' })).toMatchObject({ fxRate: '0,92', amount: '552,92' });
  });

  test('an invalid rate goes too and blocks nothing', () => {
    const v = type(buy, { fxRate: '0,9x' });
    expect(missing(v)).toBe('fxRate');
    expect(missing(type(v, { securityUuid: 'eu' }))).toBeNull();
  });

  test('nothing is computed across currencies while the rate is missing', () => {
    const v = type(start, { shares: '4' }, { price: '150,25' });
    expect(v.amount).toBe('');
    expect(type(buy, { fxRate: '' }).amount).toBe('');
    expect(type(buy, { fxRate: '' }, { fxRate: '0,5' }).amount).toBe('300,5');
  });

  test('a typed total stays and the price follows, whatever is typed afterwards', () => {
    const total = type(start, { shares: '4' }, { price: '150,25' }, { amount: '557,92' });
    expect(total).toMatchObject({ price: '150,25', amount: '557,92' });
    // Keystroke by keystroke
    const rated = type(total, { fxRate: '0' }, { fxRate: '0,' }, { fxRate: '0,9' }, { fxRate: '0,92' });
    expect(rated).toMatchObject({ price: '151,608696', amount: '557,92' });
    expect(type(rated, { fees: '5' })).toMatchObject({ price: '150,25', amount: '557,92' });
    expect(type(rated, { shares: '8' })).toMatchObject({ price: '75,804348', amount: '557,92' });
    expect(type(rated, { securityUuid: 'eu' })).toMatchObject({ price: '139,48', amount: '557,92', fxRate: '' });
    // A price typed now leads again; while it cannot be converted the typed total stays.
    expect(type(rated, { price: '100' }).amount).toBe('368');
    expect(type(total, { price: '100' }).amount).toBe('557,92');
  });

  test('the type decides which account counts', () => {
    expect(type(buy, { type: 'DIVIDENDS' })).toMatchObject({ fxRate: '0,92', amount: '552,92' });
    expect(type(buy, { type: 'DELIVERY_INBOUND' })).toMatchObject({ fxRate: '0,92' });
    // The delivery books in the currency of the depot's reference account.
    expect(type({ ...buy, portfolioUuid: 'pUsd' }, { type: 'DELIVERY_INBOUND' })).toMatchObject({ fxRate: '', amount: '601' });
    const deposit = type(buy, { type: 'DEPOSIT' });
    expect(deposit.fxRate).toBe('');
    expect(missing(deposit)).toBeNull();
    const dividend = type({ ...start, type: 'DIVIDENDS' }, { amount: '20' });
    expect(missing(dividend)).toBe('fxRate');
    expect(missing(type(dividend, { securityUuid: 'eu' }))).toBeNull();
    expect(type(dividend, { fxRate: '0,8' }, { securityUuid: 'uk' })).toMatchObject({ fxRate: '', amount: '20' });
  });

  test('a transfer needs a rate between two currencies only', () => {
    const v = type({ ...EMPTY_BOOKING, type: 'TRANSFER', date: '2026-01-02' }, { fromAccountUuid: 'eur' }, { toAccountUuid: 'usd' }, { amount: '100' });
    expect(ratePair(v, currencies)).toEqual({ from: 'EUR', to: 'USD' });
    expect(missing(v)).toBe('fxRate');
    const same = type(v, { fxRate: '1,1' }, { toAccountUuid: 'eur2' });
    expect(same).toMatchObject({ fxRate: '', amount: '100' });
    expect(missing(same)).toBeNull();
    expect(type(v, { fxRate: '1,1' }, { fromAccountUuid: 'eur2' }).fxRate).toBe('1,1');
  });

  describe('a stored booking', () => {
    const stored = fromDraft({ ...draft, amount: 552.92, fees: null, fxRate: 0.92, securityUuid: 'us', accountUuid: 'eur' }, 'de');
    const editing = { ...currencies, editing: true, origin: { values: stored, currency: 'EUR' } };
    const save = (...edits: Partial<BookingValues>[]) => {
      const v = edits.reduce<BookingValues>((now, edit) => editBooking(now, edit, 'de', editing), stored);
      return toChanges(v, 'de', editing, { uuid: 'u', values: stored })[0]?.input;
    };

    test('keeps its rate while the currencies stay', () => {
      expect(save({ accountUuid: 'eur2' })).toEqual({ uuid: 'u', accountUuid: 'eur2' });
      expect(save({ securityUuid: 'eu' })).toEqual({ uuid: 'u', securityUuid: 'eu', fxRate: 0, amount: 601 });
      expect(save({ accountUuid: 'usd' })).toEqual({ uuid: 'u', accountUuid: 'usd', currency: 'USD', fxRate: 0, amount: 601 });
      // The same number for another pair is sent: the server drops the stored one.
      expect(save({ securityUuid: 'uk' }, { fxRate: '0,92' })).toEqual({ uuid: 'u', securityUuid: 'uk', fxRate: 0.92 });
    });

    test('keeps a currency of its own, and the security it has no field for', () => {
      const delivery = { ...stored, type: 'DELIVERY_INBOUND' as const, fxRate: '' };
      const c = { ...editing, origin: { values: delivery, currency: 'USD' } };
      expect(bookingCurrency(delivery, c)).toBe('USD');
      expect(ratePair(delivery, c)).toBeNull();
      const [copy] = toChanges(delivery, 'de', { ...c, editing: false });
      expect(copy?.input).toMatchObject({ transactions: [{ currency: 'USD' }] });
      const fee = { ...stored, type: 'FEES' as const };
      expect(ratePair(fee, { ...editing, origin: { values: fee, currency: 'EUR' } })).toEqual(USD_EUR);
      // A copy is a new booking without the security, so without a rate.
      const [feeCopy] = toChanges(fee, 'de', { ...currencies, origin: { values: fee, currency: 'EUR' } });
      expect((feeCopy?.input as { transactions: object[] }).transactions[0]).not.toHaveProperty('fxRate');
    });
  });
});
