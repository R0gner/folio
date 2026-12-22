import { describe, expect, it } from 'vitest';
import type { InstrumentTransaction, IsoDate, PricePoint, SecurityEventInfo } from '@/api/types';
import { buildPriceAxis } from './priceAxis';

const d = (s: string) => s as IsoDate;

function tx(overrides: Partial<InstrumentTransaction> & Pick<InstrumentTransaction, 'date' | 'type'>): InstrumentTransaction {
  return {
    uuid: 'u',
    dateTime: `${overrides.date}T00:00:00Z`,
    amount: 100,
    currency: 'EUR',
    shares: 1,
    price: 100,
    paidPrice: 100,
    paidPriceCurrency: 'EUR',
    fxRate: null,
    grossPricePerShare: 100,
    fees: 0,
    taxes: 0,
    portfolioName: 'Depot',
    accountName: 'Cash',
    counterpartyName: null,
    note: null, exDate: null, bookingSource: null,
    ...overrides,
  };
}

describe('buildPriceAxis', () => {
  const prices: PricePoint[] = [
    { date: d('2024-01-02'), close: 100 },
    { date: d('2024-01-05'), close: 110 },
    { date: d('2024-01-10'), close: 120 },
  ];

  it('puts trades, dividends, splits and notes on the nearest quote day', () => {
    const transactions: InstrumentTransaction[] = [
      tx({ uuid: 'b1', date: d('2024-01-02'), type: 'BUY', grossPricePerShare: 101 }),
      tx({ uuid: 's1', date: d('2024-01-10'), type: 'SELL', grossPricePerShare: 119 }),
      // Weekend dividend snaps to nearest quote (2024-01-05)
      tx({ uuid: 'div1', date: d('2024-01-06'), type: 'DIVIDENDS', amount: 15, grossPricePerShare: null }),
      // Out-of-window dividend is skipped
      tx({ uuid: 'div2', date: d('2023-12-01'), type: 'DIVIDENDS', amount: 10, grossPricePerShare: null }),
    ];
    const events: SecurityEventInfo[] = [
      { date: d('2024-01-05'), type: 'STOCK_SPLIT', details: '2:1' },
      { date: d('2024-01-09'), type: 'NOTE', details: 'Earnings beat' },
      { date: d('2024-01-05'), type: 'DIVIDEND_PAYMENT', details: 'Ignored' },
      { date: d('2023-06-01'), type: 'NOTE', details: 'Outside range' },
    ];

    const axis = buildPriceAxis(prices, transactions, events);

    expect(axis.dates).toEqual(['2024-01-02', '2024-01-05', '2024-01-10']);
    expect(axis.markers.map((m) => [m.kind, m.priceDate, m.markerY])).toEqual([
      ['buy', '2024-01-02', 101],
      ['sell', '2024-01-10', 119],
      ['dividend', '2024-01-05', 110],
      ['event', '2024-01-05', 110],
      ['event', '2024-01-10', 120],
    ]);
  });

  it('gives a trade outside the quotes its own day, but no dividend or event', () => {
    const late = d('2024-03-01');
    const axis = buildPriceAxis(prices, [tx({ date: late, type: 'BUY' }), tx({ date: late, type: 'DIVIDENDS' })], [{ date: late, type: 'NOTE', details: null }]);
    expect(axis.dates).toEqual(['2024-01-02', '2024-01-05', '2024-01-10', late]);
    expect(axis.markers.map((m) => [m.kind, m.priceDate])).toEqual([['buy', late]]);
  });

  it('has no curve for dividends and events without quotes', () => {
    expect(buildPriceAxis([], [tx({ date: d('2024-01-02'), type: 'DIVIDENDS' })], [{ date: d('2024-01-02'), type: 'NOTE', details: 'x' }])).toEqual({
      dates: [],
      closes: [],
      markers: [],
    });
  });
});
