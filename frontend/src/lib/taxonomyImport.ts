import type { AuditChange, Change } from '@/api/types';
import { freeName } from '@/lib/dashboards';

/** Import as a new classification. */
export const AS_NEW = '__new';
/** Leave this classification of the file out. */
export const SKIP = '__skip';

export const MAX_TAXONOMY_NAME = 200;

/** One classification of a file, with where it goes: `AS_NEW`, `SKIP` or the id of an existing one. */
export interface ImportEntry {
  name: string;
  json: string;
  target: string;
}

export interface ImportOptions {
  keepNames: boolean;
  deleteMissing: boolean;
}

export interface ImportedChange {
  kind: 'CATEGORY' | 'ASSIGNMENT';
  action: 'CREATE' | 'UPDATE' | 'DELETE' | 'REORDER';
  path: string;
  values: AuditChange['values'];
  vehicle: string | null;
  /** 10000 = 100 %; null when the assignment is new (before) or removed (after). */
  weightBefore: number | null;
  weight: number | null;
}

/** Something PP left out; `message` is its English sentence, for codes without a translation. */
export interface ImportNote {
  code: string;
  message: string;
  params: Record<string, string>;
}

/** Result of the operation `taxonomy.import`. */
export interface ImportedTaxonomy {
  taxonomyId: string;
  name: string;
  created: boolean;
  changes: ImportedChange[];
  notes: ImportNote[];
}

interface Named {
  id: string;
  name: string;
}

/**
 * The classifications in a file of PP or Folio, which holds one or a list of all. Each goes to the existing one of
 * the same name. Null when the file holds something else.
 */
export function readTaxonomyFile(text: string, existing: readonly Named[]): ImportEntry[] | null {
  let parsed: unknown;
  try {
    // Files edited on Windows may start with a byte order mark.
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
  const items: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
  if (items.length === 0) return null;
  const entries: ImportEntry[] = [];
  for (const item of items) {
    if (typeof item !== 'object' || item === null || !('categories' in item) || !Array.isArray(item.categories)) return null;
    const name = 'name' in item && typeof item.name === 'string' ? item.name.trim() : '';
    const same = existing.find((x) => x.name.toLowerCase() === name.toLowerCase());
    entries.push({ name, json: JSON.stringify(item), target: same?.id ?? AS_NEW });
  }
  return entries;
}

/** Name each entry gets as a new classification: its own, or with a number when that is taken. */
export function newNames(entries: readonly ImportEntry[], existing: readonly Named[], fallback: string): string[] {
  const taken = existing.map((x) => x.name);
  return entries.map((entry) => {
    const name = freeName(entry.name || fallback, taken, MAX_TAXONOMY_NAME);
    if (entry.target === AS_NEW) taken.push(name);
    return name;
  });
}

export function importChanges(entries: readonly ImportEntry[], names: readonly string[], options: ImportOptions): Change[] {
  return entries.flatMap((entry, i) => {
    if (entry.target === SKIP) return [];
    const input =
      entry.target === AS_NEW ? { json: entry.json, name: names[i] } : { json: entry.json, taxonomyId: entry.target, ...options };
    return [{ op: 'taxonomy.import', input }];
  });
}
