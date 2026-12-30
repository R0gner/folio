import type { Change, InstrumentMetadata, QuoteOffer, QuotePreview, SearchSource, SecurityHit, SecurityListing, SecuritySearchReport } from '@/api/types';

/** Shorter texts are not sent: they match half of every source. */
export const MIN_SEARCH_LENGTH = 2;

/** The online search as the list shows it: rows keep their place while sources are still answering. */
export interface SearchView {
  hits: SecurityHit[];
  complete: boolean;
  /** Hits on the server; more than `hits` when it cut the list. */
  totalCount: number;
  /** Every source that was asked failed (one that needs a missing key was not asked). */
  allFailed: boolean;
}

/** The source was asked but gave no answer, so what it knows is missing. */
export const isSilent = (source: SearchSource) => source.state === 'FAILED' || source.state === 'PAUSED';

const same = (a: string | null, b: string) => a?.toUpperCase() === b;

/**
 * The text is this security's ISIN, WKN or one of its tickers. Dozens of coins share a symbol, so it
 * identifies none of them (as on the server); a coin goes by its name.
 */
function isExactMatch(hit: SecurityHit, query: string): boolean {
  const q = query.trim().toUpperCase();
  if (same(hit.isin, q) || same(hit.wkn, q)) return true;
  return hit.type === 'CRYPTO' ? same(hit.name, q) : hit.listings.some((l) => same(l.ticker, q));
}

/** Recognizes a row whose key changed because a later source added its ISIN. */
function isSameSecurity(a: SecurityHit, b: SecurityHit): boolean {
  if (a.key === b.key) return true;
  if (a.isin && b.isin) return a.isin === b.isin;
  return a.listings.some((l) => l.ticker !== null && b.listings.some((m) => m.ticker === l.ticker));
}

/**
 * Lays the next answer over the rows on screen. Rows keep their place and take the newer data, new ones go
 * to the end; only a new exact ISIN/WKN/ticker match goes to the top. A row the answer no longer has stays
 * until the search is complete (or for good when the server cut the list), unless it was merged into another.
 */
export function mergeReport(view: SearchView | undefined, report: SecuritySearchReport): SearchView {
  const { results, complete, totalCount, sources } = report;
  const asked = sources.filter((s) => s.state !== 'SKIPPED');
  const allFailed = complete && asked.length > 0 && asked.every(isSilent);
  const next = { complete, totalCount, allFailed };
  if (!view || view.hits.length === 0) return { ...next, hits: results };

  const byKey = new Map(results.map((h) => [h.key, h]));
  // Rows found by key first, so a renamed row never takes the place of another one's data.
  const placed = new Set(view.hits.flatMap((h) => byKey.get(h.key) ?? []));
  const keepMissing = !complete || totalCount > results.length;
  const rows: SecurityHit[] = [];
  for (const row of view.hits) {
    const now = byKey.get(row.key);
    if (now) {
      rows.push(now);
      continue;
    }
    const renamed = results.filter((h) => isSameSecurity(row, h));
    const free = renamed.find((h) => !placed.has(h));
    if (free) {
      placed.add(free);
      rows.push(free);
    } else if (renamed.length === 0 && keepMissing) {
      rows.push(row);
    }
  }
  const added = results.filter((h) => !placed.has(h));
  const exact = added.filter((h) => isExactMatch(h, report.query));
  const top = rows.findIndex((h) => !isExactMatch(h, report.query));
  const at = top === -1 ? rows.length : top;
  return {
    ...next,
    hits: [...rows.slice(0, at), ...exact, ...rows.slice(at), ...added.filter((h) => !exact.includes(h))],
  };
}

/** Stands for "no quote source, prices are entered by hand" where an offer id goes. */
export const MANUAL_QUOTES = 'manual';

/** How far a quote preview got; `data` is there once the feed answered. */
export interface PreviewResult {
  isPending: boolean;
  data?: QuotePreview;
}

/**
 * The quote source to start with: the first usable one with prices. One that is still loading counts until it
 * turns out empty, so the choice does not wait for the slowest feed. Without any usable source only entering
 * prices by hand is left; `null` when the user has to decide: every usable one came back empty, or some search
 * source stayed `silent` and may know a usable one.
 */
export function preselectOffer(
  offers: readonly QuoteOffer[],
  silent: boolean,
  previewOf: (offerId: string) => PreviewResult | undefined,
): string | null {
  const ready = offers.filter((o) => o.state === 'READY');
  if (ready.length === 0) return silent ? null : MANUAL_QUOTES;
  const usable = ready.find((o) => {
    const preview = previewOf(o.id);
    return !preview || preview.isPending || (preview.data?.prices.length ?? 0) > 0;
  });
  return usable?.id ?? null;
}

/** Identifies a trading venue within its security, to remember the choice. */
export function listingId(listing: SecurityListing): string {
  return [listing.exchange, listing.ticker, listing.currency, listing.offers[0]?.id].join('|');
}

/** Key of the hit that stands for a security of the file, in the form the server gives it. */
export const fileHitKey = (uuid: string) => `s~${uuid}`;

/** Unsaved edits of the quote sources of a security (`useDraft`). */
export const feedDraftKey = (fileId: string | null | undefined, uuid: string) => `folio.draft.${fileId}.feed.${uuid}`;

type Quoted = Pick<InstrumentMetadata, 'ticker' | 'currency' | 'feed'>;

/**
 * The venues whose quotes can continue the prices of a security of the file: same currency, or none stated
 * (the quotes tell). The venue it has now comes first.
 */
export function listingsIn(listings: readonly SecurityListing[], security: Quoted): SecurityListing[] {
  const fitting = listings.filter((l) => !security.currency || !l.currency || l.currency === security.currency);
  const now = (l: SecurityListing) => Number(l.ticker !== null && l.ticker === security.ticker);
  return fitting.sort((a, b) => now(b) - now(a));
}

/** The offer of a venue that is the security's quote source already. */
export function currentOffer(listing: SecurityListing, security: Quoted): string | undefined {
  return listing.ticker === security.ticker ? listing.offers.find((o) => o.feed === security.feed)?.id : undefined;
}

const REF = '$security';

/** Puts the security `change` creates on a watchlist too, in the same changeset. */
export function withWatchlist(change: Change, watchlist: string | undefined): Change[] {
  if (!watchlist) return [change];
  return [
    { ...change, ref: REF },
    { op: 'watchlist.update', input: { name: watchlist, add: [REF] } },
  ];
}

/**
 * Creates a search hit on the chosen venue; `offer` is an offer id of the listing or `MANUAL_QUOTES`. Where the
 * venue states a currency the server settles it with the unit of the quotes, so `currency` counts only without one.
 */
export function createFromHit(hit: SecurityHit, listing: SecurityListing, offer: string, currency: string): Change {
  const known = { name: hit.name, isin: hit.isin ?? undefined, wkn: hit.wkn ?? undefined };
  const manual = offer === MANUAL_QUOTES;
  // The offer also says which listing is meant, so it is sent even when its quotes are not wanted.
  const source = manual ? listing.offers[0]?.id : offer;
  if (!source) return { op: 'instrument.create', input: { ...known, currency, ticker: listing.ticker ?? undefined } };
  return {
    op: 'instrument.createFromSearch',
    input: { offer: source, ...known, ...(listing.currency ? {} : { currency }), ...(manual ? { manualQuotes: true } : {}) },
  };
}

export interface SecurityPrefill {
  name?: string;
  isin?: string;
  wkn?: string;
  ticker?: string;
}

/** Everything a hit says about the security; a ticker belongs to a venue, so it counts only when there is just one. */
export function prefillFromHit({ name, isin, wkn, listings }: SecurityHit): SecurityPrefill {
  const ticker = listings.length === 1 ? listings[0].ticker : null;
  return { name, isin: isin ?? undefined, wkn: wkn ?? undefined, ticker: ticker ?? undefined };
}

/** Puts a search text into the field of the empty form it belongs to; anything unclear is a name. */
export function prefillFrom(text: string | undefined): SecurityPrefill {
  const value = text?.trim() ?? '';
  const code = value.toUpperCase();
  if (!value) return {};
  if (/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(code)) return { isin: code };
  if (/^(?=.*\d)[A-Z0-9]{6}$/.test(code)) return { wkn: code };
  if (/^[A-Z0-9-]+\.[A-Z]{1,4}$/.test(value)) return { ticker: value };
  return { name: value };
}
