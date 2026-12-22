import type { CsvColumn, CsvLayout, CsvMapping } from '@/api/types';

/**
 * What the user changes about how a CSV file is read. The server describes the file (`CsvLayout`) and proposes
 * what it found; the first change turns that into a mapping, which from then on says what every column is.
 */

export const CSV_DELIMITERS = [';', ',', '\t', '|'] as const;

/** How amounts are written: PP's codes for a decimal comma and a decimal point. */
export const CSV_NUMBER_FORMATS = ['0.000,00', '0,000.00'] as const;

const BOOKING_TYPES: Record<string, readonly string[]> = {
  'account-transaction': [
    'BUY', 'SELL', 'DIVIDENDS', 'DEPOSIT', 'REMOVAL', 'INTEREST', 'INTEREST_CHARGE', 'FEES', 'FEES_REFUND', 'TAXES', 'TAX_REFUND',
    'TRANSFER_IN', 'TRANSFER_OUT',
  ],
  'portfolio-transaction': ['BUY', 'SELL', 'DELIVERY_INBOUND', 'DELIVERY_OUTBOUND', 'TRANSFER_IN', 'TRANSFER_OUT'],
};

export const CSV_KINDS = Object.keys(BOOKING_TYPES);

export function bookingTypes(kind: string): readonly string[] {
  return BOOKING_TYPES[kind] ?? [];
}

export function isAmount(column: CsvColumn): boolean {
  return CSV_NUMBER_FORMATS.some((format) => format === column.format);
}

/** The days of this column can be read in two ways (01/02/2025), and nobody has said which. */
export function isDateOpen(column: CsvColumn): boolean {
  return column.formats.length > 1 && !column.formatChosen;
}

/** The layout as a mapping. What is still open stays open, so nothing becomes certain just by being sent. */
export function mappingOf(layout: CsvLayout, mapping: CsvMapping | null): CsvMapping {
  return {
    kind: layout.kind as CsvMapping['kind'],
    delimiter: layout.delimiter,
    skipLines: layout.skipLines,
    header: layout.header,
    columns:
      mapping?.columns ??
      layout.columns.flatMap(({ index, name, field, format, formats, formatChosen }) =>
        field ? [{ index, name, field, format: formatChosen || formats.length === 1 ? (format ?? undefined) : undefined }] : [],
      ),
    types: mapping?.types ?? [],
  };
}

/** Another field for a column, or none. A field belongs to one column, so the one that had it loses it. */
export function withField(layout: CsvLayout, mapping: CsvMapping | null, column: CsvColumn, field: string | null): CsvMapping {
  const base = mappingOf(layout, mapping);
  const others = (base.columns ?? []).filter((c) => c.index !== column.index && c.field !== field);
  const typeMoved = field === 'type' || column.field === 'type';
  return {
    ...base,
    columns: field ? [...others, { index: column.index, name: column.name, field }] : others,
    types: typeMoved ? [] : base.types,
  };
}

/** The format of the columns `of` picks: the date, or every amount. */
export function withFormat(layout: CsvLayout, mapping: CsvMapping | null, format: string, of: (column: CsvColumn) => boolean): CsvMapping {
  const base = mappingOf(layout, mapping);
  const changed = new Set(layout.columns.filter(of).map((c) => c.index));
  return { ...base, columns: base.columns?.map((c) => (changed.has(c.index ?? -1) ? { ...c, format } : c)) };
}

/** What a value of the type column means; `null` leaves its rows out. */
export function withType(layout: CsvLayout, mapping: CsvMapping | null, value: string, type: string | null): CsvMapping {
  const base = mappingOf(layout, mapping);
  return { ...base, types: [...(base.types ?? []).filter((t) => t.value !== value), { value, type: type ?? undefined }] };
}

export type CsvFileFormat = Pick<CsvMapping, 'kind' | 'delimiter' | 'skipLines' | 'header'>;

/** The file is built differently: its columns are found out again, and so is the header line of another separator. */
export function withFileFormat(layout: CsvLayout, mapping: CsvMapping | null, change: CsvFileFormat): CsvMapping {
  const { delimiter, skipLines, header } = layout;
  const read = 'kind' in change || 'skipLines' in change ? { delimiter, skipLines, header } : 'header' in change ? { delimiter } : {};
  return { kind: mapping?.kind, ...read, ...change };
}

/** What is remembered for the next file: also what was proposed and the user went on with. */
export function templateOf(layout: CsvLayout, mapping: CsvMapping | null): CsvMapping {
  const base = mappingOf(layout, mapping);
  const decided = new Map((base.types ?? []).map((t) => [t.value, t]));
  for (const { value, type } of layout.types) {
    // An unknown value nobody decided on stays unknown, so the next file asks again.
    if (type && !decided.has(value)) decided.set(value, { value, type });
  }
  return { ...base, types: [...decided.values()] };
}

/** A name for a new template: the file's without dates and numbers (`depot_2025-01.csv` → `depot`), and no other template's. */
export function templateNameFor(filename: string, taken: readonly string[]): string {
  const stem = filename.replace(/\.csv$/i, '');
  const base = stem.replace(/\d+/g, ' ').replace(/[\s_.()-]+/g, ' ').trim().slice(0, 60) || stem.slice(0, 60);
  const used = new Set(taken.map((name) => name.toLowerCase()));
  let name = base;
  for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} ${n}`;
  return name;
}
