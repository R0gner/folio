const COMMON = ['EUR', 'USD', 'CHF', 'GBP', 'JPY', 'CAD', 'AUD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HKD', 'SGD', 'CNY'];
/** Units some exchanges quote in (London in pence); PP knows them, browsers do not list them. */
const MINOR_UNITS = ['GBX', 'ILA', 'ZAC'];

/**
 * ISO 4217 codes for currency pickers: the ones in use first (file and its accounts), then the common
 * ones, then every other code PP or the browser knows.
 */
export function currencyOptions(inUse: readonly string[]): string[] {
  let all: string[] = [];
  try {
    all = Intl.supportedValuesOf('currency');
  } catch {
    // older engines: the common list is enough
  }
  return [...new Set([...inUse, ...COMMON, ...MINOR_UNITS, ...all])];
}
