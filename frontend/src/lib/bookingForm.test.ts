import { describe, expect, test } from 'vitest';
import type { TransactionDraft } from '@/api/types';
import { EMPTY_BOOKING, computeAmount, computePrice, fromDraft, missingField, parseNumber, toChanges } from '@/lib/bookingForm';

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
  expect(missingField(buy, 'en')).toBeNull();
  expect(missingField({ ...buy, fees: 'abc' }, 'en')).toBe('fees');
  expect(missingField({ ...buy, price: '1.234,5' }, 'en')).toBe('price');
  expect(missingField({ ...buy, fxRate: 'x' }, 'en')).toBe('fxRate');
});

describe('trade math like PP', () => {
  const buy = { ...EMPTY_BOOKING, type: 'BUY' as const, shares: '4', price: '250', fees: '2', taxes: '' };
  test('buy adds costs, sell subtracts them', () => {
    expect(computeAmount(buy, 'de')).toBe(1002);
    expect(computeAmount({ ...buy, type: 'SELL' }, 'de')).toBe(998);
  });
  test('the price follows a typed total', () => {
    expect(computePrice({ ...buy, amount: '1002' }, 'de')).toBe(250);
    expect(computePrice({ ...buy, type: 'SELL', amount: '998' }, 'de')).toBe(250);
  });
  test('a number that cannot be used leaves total and price alone', () => {
    for (const fees of ['-5', 'abc']) {
      expect(computeAmount({ ...buy, fees }, 'de')).toBeNull();
      expect(computePrice({ ...buy, fees, amount: '1002' }, 'de')).toBeNull();
    }
    expect(computePrice({ ...buy, amount: '-1002' }, 'de')).toBeNull();
  });
  test('foreign currency converts the gross value', () => {
    expect(computeAmount({ ...buy, fxRate: '0,9', fees: '' }, 'de')).toBe(900);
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
  expect(missingField(v, 'de')).toBeNull();
  const [change] = toChanges(v, 'de', 'u');
  expect(change).toEqual({
    op: 'transaction.update',
    input: {
      uuid: 'u', type: 'BUY', date: '2026-04-01', time: '09:31', amount: 1002, note: '', securityUuid: 's',
      portfolioUuid: 'p', accountUuid: 'a', shares: 4, fees: 2, taxes: 0, fxRate: 0,
    },
  });
});

test('the ex-date of a dividend is kept, cleared and left out when a new booking has none', () => {
  const v = fromDraft({ ...draft, type: 'DIVIDENDS', portfolioUuid: null, exDate: '2026-03-28' as TransactionDraft['date'] }, 'de');
  expect(toChanges(v, 'de', 'u')[0]?.input).toMatchObject({ exDate: '2026-03-28' });
  expect(toChanges({ ...v, exDate: '' }, 'de', 'u')[0]?.input).toMatchObject({ exDate: '' });
  const created = toChanges({ ...v, exDate: '' }, 'de')[0]?.input as { transactions: object[] };
  expect(created.transactions[0]).not.toHaveProperty('exDate');
});

test('a new deposit needs account and amount only', () => {
  const v = { ...EMPTY_BOOKING, type: 'DEPOSIT' as const, date: '2026-05-01' };
  expect(missingField(v, 'en')).toBe('accountUuid');
  const ready = { ...v, accountUuid: 'a', amount: '500' };
  expect(missingField(ready, 'en')).toBeNull();
  expect(toChanges(ready, 'en')).toEqual([
    {
      op: 'transactions.create',
      input: { skipDuplicates: false, transactions: [{ type: 'DEPOSIT', date: '2026-05-01', time: '00:00', amount: 500, accountUuid: 'a' }] },
    },
  ]);
});

describe('missingField amount', () => {
  test('refuses a zero or negative amount except for deliveries', () => {
    const base = { ...EMPTY_BOOKING, type: 'DEPOSIT' as const, date: '2026-01-01', accountUuid: 'a' };
    expect(missingField({ ...base, amount: '0' }, 'en')).toBe('amount');
    expect(missingField({ ...base, amount: '-0' }, 'en')).toBe('amount');
    expect(missingField({ ...base, amount: '5' }, 'en')).toBeNull();
  });

  test('a depot transfer needs no amount, a delivery does', () => {
    const v = { ...EMPTY_BOOKING, type: 'SECURITY_TRANSFER' as const, date: '2026-01-01', securityUuid: 's', portfolioUuid: 'p', toPortfolioUuid: 'q', shares: '1' };
    expect(missingField(v, 'en')).toBeNull();
    expect(toChanges(v, 'en')[0].input).toMatchObject({ transactions: [{ amount: 0 }] });
    expect(missingField({ ...v, amount: 'x' }, 'en')).toBe('amount');
    expect(missingField({ ...v, type: 'DELIVERY_INBOUND' }, 'en')).toBe('amount');
  });
});
