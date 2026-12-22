import { expect, test } from 'vitest';
import type { AuditEntry } from '@/api/types';
import de from '@/i18n/de.json';
import { auditSummary, changeAmount, changeLabel, valueLine } from '@/lib/auditText';
import { translator } from '@/lib/testI18n';

const entry = (changes: AuditEntry['changes'], summary = 'backend summary'): AuditEntry => ({
  timestamp: '2024-01-01T00:00:00Z',
  action: 'apply',
  summary,
  backupId: null,
  transactionUuids: [],
  source: null,
  operations: [],
  changes,
});
const change = (op: string, target: string | null, fields: string[] = [], count: number | null = null) => ({
  op,
  target,
  fields,
  count,
  summary: `${op} summary`,
  values: [],
  diff: null,
});

test('auditSummary groups changes by operation (de plurals)', async () => {
  const t = await translator('de');
  expect(auditSummary(entry([]), t)).toBe('backend summary');
  expect(auditSummary(entry([change('instrument.update', 'ACME', ['feed', 'feedUrl'])]), t)).toBe(
    'Wertpapier geändert: Kursquelle · „ACME“',
  );
  const nine = Array.from({ length: 9 }, (_, i) => change('instrument.update', `S${i}`, ['feed']));
  const deleted = Array.from({ length: 9 }, (_, i) => change('instrument.deletePrices', `S${i}`));
  expect(auditSummary(entry([...nine, ...deleted]), t)).toBe(
    'Kursquelle von 9 Wertpapieren geändert · Kurse von 9 Wertpapieren gelöscht',
  );
  expect(auditSummary(entry([change('instrument.update', 'X', ['name']), change('instrument.deletePrices', 'X')]), t)).toBe(
    'Wertpapier geändert: Name · Kurse gelöscht · „X“',
  );
  expect(auditSummary(entry([change('watchlist.update', 'Value', ['columns'])]), t)).toBe(
    'Watchlist geändert: Spalten · „Value“',
  );
  expect(auditSummary(entry([change('future.op', null)]), t)).toBe('future.op summary');
});

test('valueLine shows old → new in readable words', async () => {
  const t = await translator('de');
  expect(valueLine({ field: 'name', from: 'ADOBE SYST. INC.', to: 'Adobe' }, t)).toBe('Name: ADOBE SYST. INC. → Adobe');
  expect(valueLine({ field: 'retired', from: 'false', to: 'true' }, t)).toBe('Inaktiv: Nein → Ja');
  expect(valueLine({ field: 'added', from: null, to: 'Bayer' }, t)).toBe('Hinzugefügt: Bayer');
  expect(valueLine({ field: 'order', from: null, to: null }, t)).toBe('Reihenfolge');
});

test('changeAmount counts prices and bookings only', async () => {
  const t = await translator('en');
  expect(changeAmount(change('instrument.setPrices', 'X', [], 250), t)).toBe('250 prices');
  expect(changeAmount(change('import.pdf', null, [], 1), t)).toBe('1 transaction');
  expect(changeAmount(change('account.update', null, [], 3), t)).toBeNull();
  expect(changeAmount(change('import.pdf', null), t)).toBeNull();
});

test('watchlist membership reads as what happened', async () => {
  const de = await translator('de');
  const en = await translator('en');
  const added = { ...change('watchlist.update', 'Tech', ['added']), values: [{ field: 'added', from: null, to: 'Bayer' }] };
  expect(auditSummary(entry([added]), de)).toBe('Bayer zur Watchlist „Tech“ hinzugefügt');
  const removed = { ...change('watchlist.update', 'Value', ['removed']), values: [{ field: 'removed', from: null, to: 'SAP' }] };
  expect(auditSummary(entry([removed]), en)).toBe('SAP removed from watchlist “Value”');
});

/**
 * Every operation x every recorded field (ActivityLogTranslationsTest keeps both lists complete against the backend)
 * renders without raw keys, placeholders or operation ids, in the row, the sheet title and the value line.
 */
test('no summary or detail shows raw keys, in any language', async () => {
  const ops = [...new Set(Object.keys(de.activity.ops).map((k) => k.replace(/_(one|other)$/, '').replace(/_/g, '.')))];
  const fields = Object.keys(de.activity.fields);
  for (const lng of ['de', 'en'] as const) {
    const t = await translator(lng);
    for (const op of ops) {
      for (const field of fields) {
        const c = { ...change(op, 'Obj', [field]), values: [{ field, from: 'Alt', to: 'Neu' }] };
        const fresh = { ...c, values: [{ field, from: null, to: 'Neu' }] };
        const texts = [
          auditSummary(entry([c]), t),
          auditSummary(entry([fresh]), t),
          auditSummary(entry([c, { ...c, target: 'Obj2' }]), t),
          changeLabel(c, t),
          valueLine(c.values[0], t),
          valueLine(fresh.values[0], t),
        ];
        const label = t(`activity.fields.${field}`);
        for (const text of texts) {
          const where = `${lng} ${op} ${field}: "${text}"`;
          expect(text, where).not.toMatch(/\{\{|activity\.|summary/);
          expect(text.includes(op), where).toBe(false);
          if (!label.toLowerCase().split(/\W+/).includes(field.toLowerCase())) expect(new RegExp(`\\b${field}\\b`).test(text), where).toBe(false);
        }
      }
    }
  }
});

test('counts objects, names each entity, formats values for the language', async () => {
  const t = await translator('de');
  // Two changes on one watchlist are one watchlist; one booking is singular.
  const wl = { ...change('watchlist.update', 'Tech', ['name']), values: [] };
  expect(auditSummary(entry([wl, change('instrument.delete', 'Tech')]), t)).not.toMatch(/2 Watchlists/);
  expect(auditSummary(entry([change('transactions.create', null, [], 1), change('instrument.delete', 'X')]), t)).toMatch(
    /^Buchung angelegt/,
  );
  // Different entities keep their names per phrase.
  expect(auditSummary(entry([change('attributeType.create', 'Rating'), change('attributes.set', 'SAP')]), t)).toBe(
    'Attribut angelegt „Rating“ · Attributwerte gesetzt „SAP“',
  );
  expect(valueLine({ field: 'start', from: '2025-01-15', to: '2025-02-01' }, t, 'de')).toBe(
    'Start: 15.1.2025 → 1.2.2025',
  );
  expect(valueLine({ field: 'amount', from: '100.5', to: '250.0' }, t, 'de')).toBe('Betrag: 100,5 → 250');
  expect(valueLine({ field: 'weight', from: '40.0 %', to: '12.5 %' }, t, 'de')).toBe('Gewichtung: 40 % → 12,5 %');
});

test('ids and machine values read as the rest of the UI names them', async () => {
  const t = await translator('de');
  expect(valueLine({ field: 'type', from: null, to: 'BUY' }, t)).toBe('Buchungsart: Kauf');
  expect(valueLine({ field: 'eventType', from: null, to: 'STOCK_SPLIT' }, t)).toBe('Art: Split');
  expect(valueLine({ field: 'columns', from: 'price', to: 'price, change:1D' }, t)).not.toMatch(/price|change:/);
  expect(valueLine({ field: 'interval', from: '1 m', to: '2 w' }, t)).toBe('Intervall: monatlich → alle 2 Wochen');
  expect(valueLine({ field: 'parent', from: 'Tech', to: '' }, t)).toBe('Übergeordnet: Tech → oberste Ebene');
  expect(valueLine({ field: 'amount', from: null, to: '1000.5 EUR' }, t, 'de')).toBe('Betrag: 1.000,5 EUR');
});

test('limit prices read like prices, and imports and plans count as what was run', async () => {
  const t = await translator('de');
  expect(valueLine({ field: 'attribute', from: 'Limit = >= 120.5', to: 'Limit = >= 1300.5' }, t, 'de')).toMatch(
    /: Limit = >= 120,50 → Limit = >= 1\.300,50$/,
  );
  expect(auditSummary(entry([change('import.csv', null, [], 5)]), t)).toBe('CSV importiert');
  expect(auditSummary(entry([change('import.csv', null, [], 5), change('import.csv', null, [], 2)]), t)).toBe('2 CSV-Importe');
  expect(auditSummary(entry([change('plan.execute', 'World', [], 11)]), t)).toBe('Sparplan ausgeführt · „World“');
});

test('valueLine hides amounts and share counts in privacy mode, not percentages and dates', async () => {
  const t = await translator('de');
  expect(valueLine({ field: 'amount', from: '1234.5 EUR', to: '99 EUR' }, t, 'de-x-private')).toBe('Betrag: ••• EUR → ••• EUR');
  expect(valueLine({ field: 'shares', from: null, to: '12.5' }, t, 'de-x-private')).toBe('Stück: •••');
  expect(valueLine({ field: 'weight', from: '40.0 %', to: '12.5 %' }, t, 'de-x-private')).toBe('Gewichtung: 40 % → 12,5 %');
});
