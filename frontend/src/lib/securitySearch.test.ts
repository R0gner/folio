import { describe, expect, test } from 'vitest';
import type { QuoteOffer, SecurityHit, SecurityListing, SecuritySearchReport } from '@/api/types';
import {
  MANUAL_QUOTES,
  createFromHit,
  currentOffer,
  listingsIn,
  mergeReport,
  preselectOffer,
  prefillFrom,
  prefillFromHit,
  withWatchlist,
  type PreviewResult,
} from '@/lib/securitySearch';

const listing = (ticker: string | null, currency: string | null = 'EUR', offers: QuoteOffer[] = []): SecurityListing => ({
  ticker,
  currency,
  exchange: null,
  exchangeName: null,
  offers,
});
const hit = (key: string, more: Partial<SecurityHit> = {}): SecurityHit => ({
  key,
  securityUuid: null,
  name: key,
  isin: null,
  wkn: null,
  type: 'SHARE',
  listings: [],
  ...more,
});
const report = (results: SecurityHit[], more: Partial<SecuritySearchReport> = {}): SecuritySearchReport => ({
  fileId: 'f',
  query: 'bayer',
  complete: false,
  answered: 1,
  sources: [],
  results,
  totalCount: results.length,
  ...more,
});
const keys = (hits: readonly SecurityHit[]) => hits.map((h) => h.key);

describe('mergeReport', () => {
  test('the first answer keeps the server order', () => {
    expect(keys(mergeReport(undefined, report([hit('b'), hit('a')])).hits)).toEqual(['b', 'a']);
  });

  test('rows on screen keep their place, new ones go to the end', () => {
    const first = mergeReport(undefined, report([hit('a'), hit('b')]));
    const next = mergeReport(first, report([hit('c'), hit('b', { name: 'B plc' }), hit('d'), hit('a')]));
    expect(keys(next.hits)).toEqual(['a', 'b', 'c', 'd']);
    expect(next.hits[1].name).toBe('B plc');
  });

  test('only a new exact ISIN, WKN or ticker match goes to the top, behind exact ones already there', () => {
    const query = 'bay001';
    const first = mergeReport(undefined, report([hit('exact', { wkn: 'BAY001' }), hit('a')], { query }));
    const next = mergeReport(first, report([hit('t', { listings: [listing('Bay001')] }), hit('x'), ...first.hits], { query }));
    expect(keys(next.hits)).toEqual(['exact', 't', 'a', 'x']);
    const isin = 'DE000BAY0017';
    const byIsin = mergeReport(mergeReport(undefined, report([hit('a')], { query: isin })), report([hit('a'), hit('i', { isin })], { query: isin.toLowerCase() }));
    expect(keys(byIsin.hits)).toEqual(['i', 'a']);
  });

  test('coins with the typed symbol do not go above the share, the coin of that name does', () => {
    const coin = (key: string, name: string, ticker: string) => hit(key, { name, type: 'CRYPTO', listings: [listing(ticker)] });
    const namesakes = [coin('c1', 'Apple xStock', 'AAPL'), coin('c2', 'Ape Apple', 'AAPL')];
    const apple = hit('apple', { name: 'Apple Inc.', listings: [listing('AAPL')] });
    const first = mergeReport(undefined, report(namesakes, { query: 'AAPL' }));
    expect(keys(mergeReport(first, report([apple, ...namesakes], { query: 'AAPL' })).hits)).toEqual(['apple', 'c1', 'c2']);

    const fund = hit('fund', { name: 'Bitcoin Trust' });
    const coins = [coin('btc', 'Bitcoin', 'BTC'), coin('potter', 'HarryPotterObamaSonic10Inu', 'BITCOIN')];
    const named = mergeReport(mergeReport(undefined, report([fund], { query: 'bitcoin' })), report([...coins, fund], { query: 'bitcoin' }));
    expect(keys(named.hits)).toEqual(['btc', 'fund', 'potter']);
  });

  test('a row whose key changed with its ISIN stays in place, and is dropped when it merged into another row', () => {
    const yahoo = hit('ticker:BAYN.DE', { listings: [listing('BAYN.DE', null)] });
    const merged = hit('isin:DE000BAY0017', { isin: 'DE000BAY0017', listings: [listing('BAYN.DE')] });
    const renamed = mergeReport(mergeReport(undefined, report([yahoo, hit('a')])), report([hit('a'), merged]));
    expect(keys(renamed.hits)).toEqual([merged.key, 'a']);

    const both = mergeReport(undefined, report([hit(merged.key, { isin: merged.isin }), hit('a'), yahoo]));
    expect(keys(mergeReport(both, report([merged, hit('a')])).hits)).toEqual([merged.key, 'a']);
  });

  test('a row the answer no longer has stays while sources are missing or the server cut the list', () => {
    const first = mergeReport(undefined, report([hit('a'), hit('b')]));
    expect(keys(mergeReport(first, report([hit('b')])).hits)).toEqual(['a', 'b']);
    expect(keys(mergeReport(first, report([hit('b')], { complete: true, totalCount: 9 })).hits)).toEqual(['a', 'b']);
    expect(keys(mergeReport(first, report([hit('b')], { complete: true })).hits)).toEqual(['b']);
  });

  test('all sources failed only when none of those asked answered', () => {
    const source = (state: 'DONE' | 'FAILED' | 'PAUSED' | 'SKIPPED') => ({ id: state, name: state, state, hits: 0 });
    const failed = (states: Parameters<typeof source>[0][], complete = true) =>
      mergeReport(undefined, report([], { complete, sources: states.map(source) })).allFailed;
    expect(failed(['FAILED', 'PAUSED', 'SKIPPED'])).toBe(true);
    expect(failed(['FAILED', 'DONE'])).toBe(false);
    expect(failed(['FAILED'], false)).toBe(false);
    expect(failed(['SKIPPED'])).toBe(false);
  });
});

describe('preselectOffer', () => {
  const offer = (id: string, state: QuoteOffer['state'] = 'READY'): QuoteOffer => ({ id, feed: id, feedName: id, state, live: true });
  const loading: PreviewResult = { isPending: true };
  const answered = (count: number): PreviewResult => ({
    isPending: false,
    data: {
      offer: 'x',
      feed: 'x',
      currency: null,
      priceCount: count,
      firstDate: null,
      lastDate: null,
      prices: Array.from({ length: count }, () => ({ date: '2026-12-18' as never, close: 1 })),
      errors: [],
    },
  });
  const pick = (offers: QuoteOffer[], previews: Record<string, PreviewResult>, silent = false) =>
    preselectOffer(offers, silent, (id) => previews[id]);

  test('the first usable source with prices', () => {
    const offers = [offer('login', 'NEEDS_LOGIN'), offer('empty'), offer('good'), offer('other')];
    expect(pick(offers, { empty: answered(0), good: answered(3), other: answered(3) })).toBe('good');
  });
  test('one that is still loading counts until it turns out empty or fails', () => {
    const offers = [offer('slow'), offer('good')];
    expect(pick(offers, { slow: loading, good: answered(3) })).toBe('slow');
    expect(pick(offers, { slow: { isPending: false }, good: answered(3) })).toBe('good');
  });
  test('nothing when every usable one is empty, by hand when none is usable', () => {
    expect(pick([offer('a')], { a: answered(0) })).toBeNull();
    expect(pick([offer('a', 'NEEDS_KEY')], {})).toBe(MANUAL_QUOTES);
    expect(pick([], {})).toBe(MANUAL_QUOTES);
  });
  test('never by hand on its own while a source did not answer', () => {
    expect(pick([offer('a', 'NEEDS_LOGIN')], {}, true)).toBeNull();
    expect(pick([offer('a')], { a: answered(3) }, true)).toBe('a');
  });
});

describe('the changeset', () => {
  const offers: QuoteOffer[] = [{ id: 'o1', feed: 'YAHOO', feedName: 'Yahoo', state: 'READY', live: true }];
  const bayer = hit('k', { name: 'Bayer AG', isin: 'DE000BAY0017' });

  test('creates from the offer; the currency is the server\'s matter unless the venue states none', () => {
    expect(createFromHit(bayer, listing('BAYN.DE', 'EUR', offers), 'o1', 'EUR')).toEqual({
      op: 'instrument.createFromSearch',
      input: { offer: 'o1', name: 'Bayer AG', isin: 'DE000BAY0017', wkn: undefined },
    });
    expect(createFromHit(bayer, listing('BAYN.DE', null, offers), 'o1', 'EUR').input).toMatchObject({ currency: 'EUR' });
  });
  test('by hand still names the listing by its offer; without any offer it is a plain security', () => {
    expect(createFromHit(bayer, listing('BAYN.DE', 'EUR', offers), MANUAL_QUOTES, 'EUR').input).toMatchObject({ offer: 'o1', manualQuotes: true });
    expect(createFromHit(bayer, listing('BAYN.DE'), MANUAL_QUOTES, 'EUR')).toMatchObject({
      op: 'instrument.create',
      input: { ticker: 'BAYN.DE', currency: 'EUR' },
    });
  });
  test('the watchlist joins the same changeset through a ref', () => {
    const change = { op: 'instrument.create', input: {} };
    expect(withWatchlist(change, undefined)).toEqual([change]);
    expect(withWatchlist(change, 'Ideas')).toEqual([
      { ...change, ref: '$security' },
      { op: 'watchlist.update', input: { name: 'Ideas', add: ['$security'] } },
    ]);
  });
});

test('prefillFrom puts codes into their field and everything else into the name', () => {
  expect(prefillFrom(' de000bay0017 ')).toEqual({ isin: 'DE000BAY0017' });
  expect(prefillFrom('BAY001')).toEqual({ wkn: 'BAY001' });
  expect(prefillFrom('BAYN.DE')).toEqual({ ticker: 'BAYN.DE' });
  expect(prefillFrom('Airbus')).toEqual({ name: 'Airbus' });
  expect(prefillFrom('Vanguard FTSE')).toEqual({ name: 'Vanguard FTSE' });
  expect(prefillFrom('')).toEqual({});
  expect(prefillFrom(undefined)).toEqual({});
});

test('prefillFromHit takes all a hit knows, but no ticker while it has several venues', () => {
  const hit = { key: 'k', name: 'Bayer AG', isin: 'DE000BAY0017', wkn: null, type: 'SHARE', listings: [listing('BAYN.DE')], securityUuid: null } as unknown as SecurityHit;
  expect(prefillFromHit(hit)).toEqual({ name: 'Bayer AG', isin: 'DE000BAY0017', ticker: 'BAYN.DE' });
  expect(prefillFromHit({ ...hit, listings: [listing('BAYN.DE'), listing('BAYN.F')] }).ticker).toBeUndefined();
});

describe('a new source for a security of the file', () => {
  const offers: QuoteOffer[] = [{ id: 'o1', feed: 'YAHOO', feedName: 'Yahoo', state: 'READY', live: true }];
  const listings = [listing('BAYZF', 'USD', offers), listing('BAYN.F', 'EUR', offers), listing('BAYN.XX', null, offers), listing('BAYN.DE', 'EUR', offers)];
  const bayer = { ticker: 'BAYN.DE', currency: 'EUR', feed: 'YAHOO' };

  test('only venues in its currency or without one, its own first', () => {
    expect(listingsIn(listings, bayer).map((l) => l.ticker)).toEqual(['BAYN.DE', 'BAYN.F', 'BAYN.XX']);
    expect(listingsIn(listings, { ...bayer, currency: null })).toHaveLength(4);
  });
  test('knows the source it has now', () => {
    expect(currentOffer(listings[3], bayer)).toBe('o1');
    expect(currentOffer(listings[1], bayer)).toBeUndefined();
    expect(currentOffer(listings[3], { ...bayer, feed: 'PP' })).toBeUndefined();
  });
});
