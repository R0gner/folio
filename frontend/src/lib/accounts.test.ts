import { describe, expect, test } from 'vitest';
import { partitionAccounts, sortAccounts } from '@/lib/accounts';

describe('sortAccounts', () => {
  test('always places active items before retired items, sorted alphabetically within each group', () => {
    const items = [
      { name: 'Alt-Konto', retired: true },
      { name: 'USD-Konto', retired: false },
      { name: 'Z-Inaktiv', retired: true },
      { name: 'Tagesgeld', retired: false },
      { name: 'b-konto', retired: false },
    ];
    expect(sortAccounts(items, 'de-DE').map((x) => x.name)).toEqual([
      'b-konto',
      'Tagesgeld',
      'USD-Konto',
      'Alt-Konto',
      'Z-Inaktiv',
    ]);
  });

  test('does not mutate the input array', () => {
    const items = [
      { name: 'Z', retired: true },
      { name: 'A', retired: false },
    ];
    const sorted = sortAccounts(items, 'en-US');
    expect(sorted).not.toBe(items);
    expect(items[0].name).toBe('Z');
  });
});

describe('partitionAccounts', () => {
  test('partitions into active and inactive sorted lists', () => {
    const items = [
      { name: 'Old', retired: true },
      { name: 'Savings', retired: false },
      { name: 'Broker Cash', retired: false },
      { name: 'Closed', retired: true },
    ];
    const { active, inactive } = partitionAccounts(items, 'en-US');
    expect(active.map((x) => x.name)).toEqual(['Broker Cash', 'Savings']);
    expect(inactive.map((x) => x.name)).toEqual(['Closed', 'Old']);
  });
});
