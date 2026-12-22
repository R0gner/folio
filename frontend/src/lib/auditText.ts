import type { TFunction } from 'i18next';
import { parseIsoDate } from '@/lib/dates';
import { formatPlainNumber, formatPrice, type DisplayLocale } from '@/lib/format';
import { formatNumberInput } from '@/lib/numberInput';
import type { AuditChange, AuditEntry, IsoDate } from '@/api/types';

/** i18n key of an operation, e.g. `instrument.setPrices` -> `activity.ops.instrument_setPrices`. */
const opKey = (op: string) => `activity.ops.${op.replace(/\./g, '_')}`;

/** Operations whose `count` is a number of prices / transactions (shown in the detail sheet). */
const PRICE_OPS = new Set(['instrument.setPrices', 'instrument.deletePrices', 'instrument.refreshQuotes']);
const SECURITY_OPS = new Set(['quotes.refresh', 'taxonomy.assign']);
const BOOKING_OPS = new Set(['transactions.create', 'import.pdf', 'import.csv', 'plan.execute']);

/** Localized names of the changed fields, deduplicated (feed + feedUrl both read "quote source"). */
function fieldLabels(fields: string[], t: TFunction): string[] {
  return [...new Set(fields.map((f) => t(`activity.fields.${f}`, { defaultValue: f })))];
}

/** One operation (or a group of the same operation) as a short phrase: "Kursquelle von 13 Wertpapieren geändert". */
function opPhrase(op: string, items: AuditChange[], t: TFunction): string {
  // Count objects, not changes: bookings by their number, everything else (also an import or a plan) by distinct targets.
  const counts = items.map((c) => c.count);
  const count =
    op === 'transactions.create' && counts.every((n) => n != null)
      ? counts.reduce<number>((a, n) => a + (n ?? 0), 0)
      : new Set(items.map((c, i) => c.target ?? `#${i}`)).size;
  const label = t(opKey(op), { count, defaultValue: items[0]?.summary ?? op });
  if (!items.every((c) => c.fields.length > 0)) return label;
  const labels = fieldLabels(
    items.flatMap((c) => c.fields),
    t,
  );
  // Several securities read best by field ("Quote source of 13 securities changed").
  if (count > 1 && op === 'instrument.update' && labels.length <= 2) {
    return t('activity.fieldsChanged', { count, fields: labels.join(', ') });
  }
  // One change names the object kind and the fields: "Watchlist geändert: Spalten".
  return count === 1 ? t('activity.opWithFields', { op: label, fields: labels.join(', ') }) : label;
}

/**
 * Securities put on or taken off a watchlist read as what happened, not as changed fields:
 * "Bayer zur Watchlist „Tech“ hinzugefügt". Null for any other change.
 */
function watchlistMembership(c: AuditChange, t: TFunction): string | null {
  if (c.op !== 'watchlist.update' || c.values.length === 0) return null;
  if (!c.values.every((v) => v.field === 'added' || v.field === 'removed')) return null;
  const list = c.target ?? '';
  return c.values
    .map((v) =>
      t(v.field === 'added' ? 'activity.watchlistAdded' : 'activity.watchlistRemoved', { names: v.to ?? '', list }),
    )
    .join(' · ');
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
    const membership = watchlistMembership(c, t);
    if (membership) return membership;
    const phrase = opPhrase(c.op, [c], t);
    return c.target ? `${phrase} · ${t('activity.quoted', { name: c.target })}` : phrase;
  }
  const groups = new Map<string, AuditChange[]>();
  for (const c of changes) groups.set(c.op, [...(groups.get(c.op) ?? []), c]);
  // Several operations on one entity (update + delete prices + fetch prices) name it once.
  const target = changes[0].target;
  if (target && changes.every((c) => c.target === target)) {
    const line = [...groups].map(([op, items]) => opPhrase(op, items, t)).join(' · ');
    return `${line} · ${t('activity.quoted', { name: target })}`;
  }
  // Different entities: a group that touches one entity keeps its name.
  return [...groups]
    .map(([op, items]) => {
      const phrase = opPhrase(op, items, t);
      const only = items[0].target;
      return only && items.every((c) => c.target === only) ? `${phrase} ${t('activity.quoted', { name: only })}` : phrase;
    })
    .join(' · ');
}

/** The detail line of one change in the sheet: what changed and how much. */
export function changeLabel(change: AuditChange, t: TFunction): string {
  return watchlistMembership(change, t) ?? opPhrase(change.op, [change], t);
}

/** A watchlist column id ("price", "change:1D") as the Watchlists page names it. */
function columnName(id: string, t: TFunction): string {
  if (id === 'price') return t('watchlists.price');
  if (id === 'allTimeHigh') return t('priceRange.fromHigh');
  if (id === 'limit') return t('priceColumns.limit');
  if (id === 'limitDistance') return t('priceColumns.limitDistance');
  const change = /^change:(.+)$/.exec(id);
  if (change) return t('watchlists.changeLong', { period: t(`watchlists.periodLong.${change[1]}`) });
  return id;
}

/** One recorded field as "Name: old → new", "Hinzugefügt: Bayer" (no old value) or just the label. */
export function valueLine(v: AuditChange['values'][number], t: TFunction, locale: DisplayLocale = 'de'): string {
  const label = t(`activity.fields.${v.field}`, { defaultValue: v.field });
  const show = (s: string | null): string => {
    if (s === 'true') return t('activity.yes');
    if (s === 'false') return t('activity.no');
    if (v.field === 'parent' && s === '') return t('activity.topLevel');
    if (!s) return '—';
    // "Name = value": the value reads (and hides) like any other.
    if (v.field === 'attribute') {
      const at = s.lastIndexOf(' = ') + 3;
      if (at > 2) return s.slice(0, at) + show(s.slice(at));
    }
    // Ids the backend records as PP stores them: show the names the rest of the UI uses.
    if (v.field === 'type') return t(`transactions.types.${s}`, { defaultValue: s });
    if (v.field === 'eventType') return t(`activity.eventTypes.${s}`, { defaultValue: s });
    if (v.field === 'columns') return s.split(', ').map((id) => columnName(id, t)).join(', ');
    const interval = /^(\d+) (m|w)$/.exec(s);
    if (v.field === 'interval' && interval) {
      return t(interval[2] === 'm' ? 'activity.intervalMonths' : 'activity.intervalWeeks', { count: Number(interval[1]) });
    }
    // Dates and plain numbers come as ISO / Java strings; show them in the UI language.
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return parseIsoDate(s as IsoDate).toLocaleDateString(locale);
    const limit = /^([<>]=?) (\d+(?:\.\d+)?)$/.exec(s);
    if (v.field === 'attribute' && limit) return `${limit[1]} ${formatPrice(Number(limit[2]), null, locale)}`;
    const n = /^(-?\d+(?:\.\d+)?)( %| [A-Z]{3})?$/.exec(s);
    if (n?.[2] === ' %') return `${formatNumberInput(Number(n[1]), locale)} %`;
    if (n) return formatPlainNumber(Number(n[1]), locale) + (n[2] ?? '');
    return s;
  };
  if (v.from == null && v.to == null) return label;
  if (v.from == null) return `${label}: ${show(v.to)}`;
  return `${label}: ${show(v.from)} → ${show(v.to)}`;
}

export function changeAmount(change: AuditChange, t: TFunction): string | null {
  if (change.count == null) return null;
  if (PRICE_OPS.has(change.op)) return t('activity.priceCount', { count: change.count });
  if (BOOKING_OPS.has(change.op)) return t('activity.bookingCount', { count: change.count });
  if (SECURITY_OPS.has(change.op)) return t('activity.securityCount', { count: change.count });
  return null;
}
