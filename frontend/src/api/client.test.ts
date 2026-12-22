import { describe, expect, it } from 'vitest';
import { csvExportUrl } from './client';

describe('csvExportUrl', () => {
  it('encodes fileId and omits undefined/empty query params', () => {
    expect(
      csvExportUrl('my portfolio', {
        kind: 'transactions',
        filter: undefined,
        type: 'BUY,DIVIDENDS',
        search: '',
      }),
    ).toBe('/api/v1/files/my%20portfolio/export/csv?kind=transactions&type=BUY%2CDIVIDENDS');
  });

  it('builds account, securities, and prices export URLs', () => {
    expect(csvExportUrl('sample', { kind: 'account', uuid: 'acc-1' })).toBe(
      '/api/v1/files/sample/export/csv?kind=account&uuid=acc-1',
    );
    expect(csvExportUrl('sample', { kind: 'securities', includeRetired: true })).toBe(
      '/api/v1/files/sample/export/csv?kind=securities&includeRetired=true',
    );
    expect(csvExportUrl('sample', { kind: 'prices', uuid: 'sec-1' })).toBe(
      '/api/v1/files/sample/export/csv?kind=prices&uuid=sec-1',
    );
  });
});
