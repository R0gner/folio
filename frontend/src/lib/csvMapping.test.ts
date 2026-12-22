import { describe, expect, it } from 'vitest';
import type { CsvColumn, CsvLayout } from '@/api/types';
import { isDateOpen, mappingOf, templateNameFor, templateOf, withField, withFileFormat, withFormat, withType } from './csvMapping';

const column = (index: number, name: string, field: string | null, more: Partial<CsvColumn> = {}): CsvColumn => ({
  index, name, field, format: null, formatChosen: false, guessed: false, formats: [], samples: [], ...more,
});

const layout: CsvLayout = {
  template: null,
  kind: 'account-transaction',
  delimiter: ';',
  skipLines: 2,
  header: true,
  columns: [
    column(0, 'Day', 'date', { format: 'dd/MM/yyyy', formats: ['dd/MM/yyyy', 'MM/dd/yyyy'] }),
    column(1, 'Sum', 'value', { format: '0.000,00' }),
    column(2, 'Fee', 'fees', { format: '0.000,00' }),
    column(3, 'What', 'type'),
    column(4, 'Balance', null),
  ],
  types: [
    { value: 'Purchase', count: 3, type: 'BUY', guessed: true },
    { value: 'Odd', count: 1, type: null, guessed: true },
  ],
  fields: [],
  missing: [],
  complete: false,
};
const byField = (mapping: ReturnType<typeof mappingOf>) => Object.fromEntries((mapping.columns ?? []).map((c) => [c.field, c]));

describe('csvMapping', () => {
  it('keeps ambiguous days open until somebody chooses', () => {
    const mapping = mappingOf(layout, null);
    expect(byField(mapping).date.format).toBeUndefined();
    expect(isDateOpen(layout.columns[0])).toBe(true);
    const chosen = withFormat(layout, mapping, 'MM/dd/yyyy', (c) => c.index === 0);
    expect(byField(chosen).date.format).toBe('MM/dd/yyyy');
    const decided = { ...layout, columns: [{ ...layout.columns[0], format: 'MM/dd/yyyy', formatChosen: true }] };
    expect(isDateOpen(decided.columns[0])).toBe(false);
    expect(byField(mappingOf(decided, null)).date.format).toBe('MM/dd/yyyy');
  });

  it('moves a field from one column to the other', () => {
    const mapping = withField(layout, null, layout.columns[4], 'value');
    expect(byField(mapping).value).toEqual({ index: 4, name: 'Balance', field: 'value' });
    expect(mapping.columns).toHaveLength(4);
    expect(withField(layout, mapping, layout.columns[4], null).columns).toHaveLength(3);
  });

  it('forgets the types when another column has them', () => {
    const typed = withType(layout, null, 'Odd', 'FEES');
    expect(withField(layout, typed, layout.columns[2], 'taxes').types).toHaveLength(1);
    expect(withField(layout, typed, layout.columns[4], 'type').types).toEqual([]);
  });

  it('finds the columns again after the file format changed', () => {
    const typed = withType(layout, null, 'Odd', 'FEES');
    expect(withFileFormat(layout, typed, { delimiter: ',' })).toEqual({ kind: 'account-transaction', delimiter: ',' });
    expect(withFileFormat(layout, null, { skipLines: 4 })).toEqual({ kind: undefined, delimiter: ';', skipLines: 4, header: true });
  });

  it('remembers proposals the user went on with, but no unknown type', () => {
    expect(templateOf(layout, null).types).toEqual([{ value: 'Purchase', type: 'BUY' }]);
    expect(templateOf(layout, withType(layout, null, 'Odd', null)).types).toContainEqual({ value: 'Odd', type: undefined });
  });

  it('names a template after the file', () => {
    expect(templateNameFor('my-bank_2025-01-31 (2).csv', [])).toBe('my bank');
    expect(templateNameFor('my-bank_2025.csv', ['My Bank', 'my bank 2'])).toBe('my bank 3');
    expect(templateNameFor('20250131.CSV', [])).toBe('20250131');
  });
});
