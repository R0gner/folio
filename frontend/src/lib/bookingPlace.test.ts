import { expect, test } from 'vitest';
import { bookingPlace } from '@/lib/bookingPlace';

test('a buy names depot and account once', () => {
  const buy = { type: 'BUY', portfolioName: 'Depot', accountName: 'Cash', counterpartyName: 'Cash' };
  expect(bookingPlace(buy)).toBe('Depot · Cash');
  expect(bookingPlace({ type: 'BUY' })).toBe('');
});

test('a transfer names both sides, from left to right', () => {
  expect(bookingPlace({ type: 'TRANSFER_OUT', accountName: 'Cash A', counterpartyName: 'Cash B' })).toBe('Cash A → Cash B');
  expect(bookingPlace({ type: 'TRANSFER_IN', portfolioName: 'Depot B', counterpartyName: 'Depot A' })).toBe('Depot A → Depot B');
  expect(bookingPlace({ type: 'TRANSFER_OUT', accountName: 'Cash A', counterpartyName: null })).toBe('Cash A');
});
