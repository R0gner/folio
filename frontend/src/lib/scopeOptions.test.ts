import { describe, expect, it } from 'vitest';
import type { CashAccountSummary, ClientFiltersResponse, PortfolioAccountSummary } from '@/api/types';
import { hasPartialShare, scopeGroups, scopeName } from './scopeOptions';

const depot = (uuid: string, name: string, referenceAccountUuid: string | null, retired = false) =>
  ({ uuid, name, referenceAccountUuid, retired }) as PortfolioAccountSummary;
const account = (uuid: string, name: string, retired = false) => ({ uuid, name, currency: 'EUR', retired }) as CashAccountSummary;
const group = (uuid: string, name: string, shares: [string, number][], usable = true): ClientFiltersResponse['filters'][number] => ({
  uuid,
  name,
  usable,
  unknownElements: 0,
  elements: shares.map(([id, sharePercent]) => ({ uuid: id, kind: 'PORTFOLIO', name: id, sharePercent })),
});

const file = {
  portfolios: [depot('d1', 'Depot', 'a1'), depot('d2', 'No account', null), depot('d3', 'Old', 'a1', true)],
  accounts: [account('a1', 'Cash'), account('a2', 'Old cash', true)],
};
const groups = {
  filters: [group('g1', 'Half', [['d1', 50], ['a1', 100]]), group('g2', 'Full', [['d1', 100]]), group('g3', 'Gone', [], false)],
};

describe('scopeGroups', () => {
  it('offers depots alone and with their account, usable groups, then accounts', () => {
    expect(scopeGroups(file, groups)).toEqual([
      {
        id: 'depots',
        options: [
          { value: 'd1', label: 'Depot' },
          { value: 'd1,a1', label: 'Depot + Cash' },
          { value: 'd2', label: 'No account' },
        ],
      },
      { id: 'grouped', options: [{ value: 'g1', label: 'Half' }, { value: 'g2', label: 'Full' }] },
      { id: 'accounts', options: [{ value: 'a1', label: 'Cash (EUR)' }] },
    ]);
  });
  it('leaves out empty groups', () => {
    expect(scopeGroups({ portfolios: [], accounts: [] }, { filters: [] })).toEqual([]);
  });
});

describe('scopeName', () => {
  it('names every part, also what the list does not offer', () => {
    expect(scopeName('d1,a1', file, groups)).toBe('Depot + Cash');
    expect(scopeName('d3,g2', file, groups)).toBe('Old + Full');
  });
  it('is null when a part is gone', () => {
    expect(scopeName('d1,x', file, groups)).toBeNull();
    expect(scopeName('g3', file, groups)).toBeNull();
  });
});

describe('hasPartialShare', () => {
  it('is about groups with a share below 100 %', () => {
    expect(hasPartialShare('g1', groups)).toBe(true);
    expect(hasPartialShare('g2', groups)).toBe(false);
    expect(hasPartialShare('d1', groups)).toBe(false);
    expect(hasPartialShare('g1,d1', groups)).toBe(false);
  });
});
