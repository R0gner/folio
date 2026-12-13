import type { TFunction } from 'i18next';
import type { AuditChange, AuditEntry } from '@/api/types';

/** i18n key of an operation, e.g. `instrument.setPrices` -> `activity.ops.instrument_setPrices`. */
const opKey = (op: string) => `activity.ops.${op.replace(/\./g, '_')}`;

/** Operations whose `count` is a number of prices / transactions (shown in the detail sheet). */
const PRICE_OPS = new Set(['instrument.setPrices', 'instrument.deletePrices', 'instrument.refreshQuotes']);
const SECURITY_OPS = new Set(['quotes.refresh']);
const BOOKING_OPS = new Set(['transactions.create', 'import.pdf', 'import.csv', 'plan.execute']);

/** Localized names of the changed fields, deduplicated (feed + feedUrl both read "quote source"). */
function fieldLabels(fields: string[], t: TFunction): string[] {
  return [...new Set(fields.map((f) => t(`activity.fields.${f}`, { defaultValue: f })))];
}

/** One operation (or a group of the same operation) as a short phrase: "Kursquelle von 13 Wertpapieren geändert". */
function opPhrase(op: string, items: AuditChange[], t: TFunction): string {
  const count = items.length;
  // Several changes only read well for securities ("Quote source of 13 securities changed").
  if ((count === 1 || op === 'instrument.update') && items.every((c) => c.fields.length > 0)) {
    const labels = fieldLabels(
      items.flatMap((c) => c.fields),
      t,
    );
    if (labels.length <= 2) return t('activity.fieldsChanged', { count, fields: labels.join(', ') });
  }
  return t(opKey(op), { count, defaultValue: items[0]?.summary ?? op });
}

/**
 * One line for an activity row: the changes grouped by operation in their order,
 * e.g. "Kursquelle von 9 Wertpapieren geändert · Kurse von 9 Wertpapieren gelöscht".
 * Changes of a single entity name it. Entries without details keep the backend summary.
 */
export function auditSummary(entry: AuditEntry, t: TFunction): string {
  const changes = entry.changes ?? [];
  if (changes.length === 0) return entry.summary;
  if (changes.length === 1) {
    const c = changes[0];
    const phrase = opPhrase(c.op, [c], t);
    return c.target ? `${phrase} · ${c.target}` : phrase;
  }
  const groups = new Map<string, AuditChange[]>();
  for (const c of changes) groups.set(c.op, [...(groups.get(c.op) ?? []), c]);
  const line = [...groups].map(([op, items]) => opPhrase(op, items, t)).join(' · ');
  // Several operations on one entity (update + delete prices + fetch prices) name it once.
  const target = changes[0].target;
  return target && changes.every((c) => c.target === target) ? `${line} · ${target}` : line;
}

/** The detail line of one change in the sheet: what changed and how much. */
export function changeLabel(change: AuditChange, t: TFunction): string {
  return opPhrase(change.op, [change], t);
}

export function changeAmount(change: AuditChange, t: TFunction): string | null {
  if (change.count == null) return null;
  if (PRICE_OPS.has(change.op)) return t('activity.priceCount', { count: change.count });
  if (BOOKING_OPS.has(change.op)) return t('activity.bookingCount', { count: change.count });
  if (SECURITY_OPS.has(change.op)) return t('activity.securityCount', { count: change.count });
  return null;
}
