/**
 * Portfolio Performance transaction types the Transactions filter offers (none selected = all). Like PP
 * desktop's list, a transfer shows once, as its outbound leg, so there is no TRANSFER_IN chip.
 */
export const TRANSACTION_TYPE_FILTERS = [
  'BUY',
  'SELL',
  'DIVIDENDS',
  'DEPOSIT',
  'REMOVAL',
  'INTEREST',
  'INTEREST_CHARGE',
  'TAXES',
  'TAX_REFUND',
  'FEES',
  'FEES_REFUND',
  'DELIVERY_INBOUND',
  'DELIVERY_OUTBOUND',
  'TRANSFER_OUT',
] as const;

/** Types that add shares to a position (chart buy markers). */
export const INBOUND_TYPES: ReadonlySet<string> = new Set(['BUY', 'DELIVERY_INBOUND']);
/** Types that remove shares from a position (chart sell markers). */
export const OUTBOUND_TYPES: ReadonlySet<string> = new Set(['SELL', 'DELIVERY_OUTBOUND']);
