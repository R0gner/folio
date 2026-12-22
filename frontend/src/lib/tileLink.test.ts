import { describe, expect, it } from 'vitest';
import type { IsoDate } from '@/api/types';
import { linkedPeriod, withParams, withScope } from './tileLink';

const paramsOf = (link: string) => new URLSearchParams(link.split('?')[1]);

describe('links that hand over what a tile shows', () => {
  it('keeps the params of the path and leaves out what is not set', () => {
    expect(withParams('/taxonomies?tab=rebalancing', { taxonomy: 'a b' })).toBe('/taxonomies?tab=rebalancing&taxonomy=a+b');
    expect(withParams('/taxonomies', { taxonomy: undefined, view: null })).toBe('/taxonomies');
    expect(withScope('/holdings', {})).toBe('/holdings');
  });

  it('brings back presets, periods with dates of their own and the day', () => {
    expect(linkedPeriod(paramsOf(withScope('/performance', { timeframe: '1Y', filter: 'all' })))).toBe('1Y');
    const custom = { code: 'F2024-01-01_2024-12-31', from: '2024-01-01' as IsoDate, to: '2024-12-31' as IsoDate };
    const link = withScope('/dividends?tab=fees', { timeframe: custom, filter: 'depot+1,tax:cat' });
    expect(linkedPeriod(paramsOf(link))).toEqual(custom);
    expect(paramsOf(link).get('filter')).toBe('depot+1,tax:cat');
    expect(paramsOf(link).get('tab')).toBe('fees');
    expect(linkedPeriod(new URLSearchParams('period=1D'))).toBe('1D');
  });

  it('ignores a period nobody can show', () => {
    expect(linkedPeriod(new URLSearchParams('from=2024-01-01&to=2024-12-31'))).toBeNull();
    expect(linkedPeriod(new URLSearchParams('period=Y2024'))).toBeNull();
    expect(linkedPeriod(new URLSearchParams('period=Y2024&from=2024-12-31&to=2024-01-01'))).toBeNull();
    expect(linkedPeriod(new URLSearchParams('period=Y2024&from=x&to=2024-01-01'))).toBeNull();
  });
});
