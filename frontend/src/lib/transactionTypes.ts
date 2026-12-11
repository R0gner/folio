/** Portfolio Performance transaction types the Transactions filter offers (`ALL` = no filter). */
export const TRANSACTION_TYPE_FILTERS = [
  'ALL',
  'BUY',
  'SELL',
  'DIVIDENDS',
  'DEPOSIT',
  'REMOVAL',
  'INTEREST',
  'TAXES',
  'FEES',
  'DELIVERY_INBOUND',
  'DELIVERY_OUTBOUND',
  'TRANSFER_IN',
  'TRANSFER_OUT',
] as const;

/** Types that add shares to a position (chart buy markers). */
export const INBOUND_TYPES: ReadonlySet<string> = new Set(['BUY', 'DELIVERY_INBOUND']);
/** Types that remove shares from a position (chart sell markers). */
export const OUTBOUND_TYPES: ReadonlySet<string> = new Set(['SELL', 'DELIVERY_OUTBOUND']);
