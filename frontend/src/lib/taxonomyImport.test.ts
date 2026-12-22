import { describe, expect, test } from 'vitest';
import { AS_NEW, importChanges, newNames, readTaxonomyFile, SKIP } from '@/lib/taxonomyImport';

const existing = [{ id: 't1', name: 'Regions' }];
const file = (name: string) => ({ name, categories: [], instruments: [] });
const options = { keepNames: true, deleteMissing: false };

describe('readTaxonomyFile', () => {
  test('one classification goes to the existing one of the same name', () => {
    expect(readTaxonomyFile(JSON.stringify(file('regions')), existing)).toMatchObject([{ name: 'regions', target: 't1' }]);
  });

  test('a list of all, also with a byte order mark', () => {
    const entries = readTaxonomyFile(`\uFEFF${JSON.stringify([file('Regions'), file('Sectors')])}`, existing);
    expect(entries?.map((e) => e.target)).toEqual(['t1', AS_NEW]);
    expect(JSON.parse(entries![1].json)).toEqual(file('Sectors'));
  });

  test.each(['', 'text', '5', 'null', '[]', '{}', '{"categories":1}', '[{"categories":[]},3]'])('refuses %s', (text) => {
    expect(readTaxonomyFile(text, existing)).toBeNull();
  });
});

describe('importChanges', () => {
  test('new ones get a free name, existing ones the options, skipped ones nothing', () => {
    const entries = [
      { name: 'Regions', json: 'a', target: AS_NEW },
      { name: 'Regions', json: 'b', target: AS_NEW },
      { name: '', json: 'c', target: 't1' },
      { name: 'Left out', json: 'd', target: SKIP },
    ];
    const names = newNames(entries, existing, 'Classification');
    expect(names).toEqual(['Regions 2', 'Regions 3', 'Classification', 'Left out']);
    expect(importChanges(entries, names, options)).toEqual([
      { op: 'taxonomy.import', input: { json: 'a', name: 'Regions 2' } },
      { op: 'taxonomy.import', input: { json: 'b', name: 'Regions 3' } },
      { op: 'taxonomy.import', input: { json: 'c', taxonomyId: 't1', ...options } },
    ]);
  });
});
