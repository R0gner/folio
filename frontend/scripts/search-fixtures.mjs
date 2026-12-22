/**
 * Answers for the online security search, so a browser check never asks a real source: search report (source by
 * source, as the long poll delivers it), one hit, quote previews. The texts below lead to the cases.
 *
 *   bayer       (or its ISIN) 12 venues in EUR/USD/HUF/PLN, two usable quote sources and two blocked ones on XETRA
 *   world       a fund whose third source answers late, with an exact ticker match on top for `VWCE.DE`
 *   bitcoin     one venue, no ISIN
 *   yahoo       a US share whose currency no source states
 *   broken      its feed answers with an error
 *   silent      Yahoo Finance does not answer the first time its details are asked for
 *   offline     every source fails
 *   anything else finds nothing
 */

const venue = (exchange, exchangeName, ticker, currency, offers) => ({ exchange, exchangeName, ticker, currency, offers });
const offer = (feed, feedName, ticker, state = 'READY') => ({ id: `${feed}~${ticker}`, feed, feedName, state, live: feed === 'YAHOO' });
const yahoo = (ticker) => offer('YAHOO', 'Yahoo Finance', ticker);
const quoteService = (ticker, state) => offer('PORTFOLIO-REPORT', 'Portfolio Performance', ticker, state);

export const BAYER = {
  key: 'DE000BAY0017',
  securityUuid: null,
  name: 'Bayer AG',
  isin: 'DE000BAY0017',
  wkn: 'BAY001',
  type: 'SHARE',
  listings: [
    venue('XETR', 'XETRA', 'BAYN.DE', 'EUR', [
      yahoo('BAYN.DE'),
      quoteService('BAYN.DE'),
      offer('EODHD', 'EOD Historical Data', 'BAYN.DE', 'NEEDS_KEY'),
      offer('LEEWAY', 'Leeway', 'BAYN.DE', 'NEEDS_LOGIN'),
    ]),
    venue('XFRA', 'Frankfurt', 'BAYN.F', 'EUR', [yahoo('BAYN.F')]),
    venue('XSTU', 'Stuttgart', 'BAYN.SG', 'EUR', [yahoo('BAYN.SG')]),
    venue('XMUN', 'München', 'BAYN.MU', 'EUR', [yahoo('BAYN.MU')]),
    venue('XDUS', 'Düsseldorf', 'BAYN.DU', 'EUR', [yahoo('BAYN.DU')]),
    venue('XHAM', 'Hamburg', 'BAYN.HM', 'EUR', [yahoo('BAYN.HM')]),
    venue('MTAA', 'Borsa Italiana', '1BAY.MI', 'EUR', [yahoo('1BAY.MI')]),
    venue('XWBO', 'Wiener Börse', 'BAYN.VI', 'EUR', [yahoo('BAYN.VI')]),
    venue('OTCM', 'OTC Markets', 'BAYZF', 'USD', [yahoo('BAYZF')]),
    venue('OTCM', 'OTC Markets (ADR)', 'BAYRY', 'USD', [yahoo('BAYRY')]),
    venue('XBUD', 'Budapest', 'BAYER.BD', 'HUF', [yahoo('BAYER.BD')]),
    venue('XWAR', 'Warszawa', 'BAY.WA', 'PLN', [yahoo('BAY.WA')]),
  ],
};
const BAYER_LEVERKUSEN_BOND = {
  key: 'XS2281343413',
  securityUuid: null,
  name: 'Bayer AG 0.625% 2021-2031 senior unsecured notes with a very long name',
  isin: 'XS2281343413',
  wkn: 'A3H3H5',
  type: 'BOND',
  listings: [venue('XFRA', 'Frankfurt', null, 'EUR', [quoteService('XS2281343413')])],
};
const ALL_WORLD = {
  key: 'IE00BK5BQT80',
  securityUuid: null,
  name: 'Vanguard FTSE All-World UCITS ETF USD Accumulation',
  isin: 'IE00BK5BQT80',
  wkn: 'A2PKXG',
  type: 'ETF',
  listings: [
    venue('XETR', 'XETRA', 'VWCE.DE', 'EUR', [quoteService('VWCE.DE'), yahoo('VWCE.DE')]),
    venue('XLON', 'London', 'VWRA.L', 'USD', [yahoo('VWRA.L')]),
  ],
};
const DEVELOPED_WORLD = {
  key: 'IE00BKX55T58',
  securityUuid: null,
  name: 'Vanguard FTSE Developed World UCITS ETF',
  isin: 'IE00BKX55T58',
  wkn: 'A12CX1',
  type: 'ETF',
  listings: [venue('XETR', 'XETRA', 'VGVF.DE', 'EUR', [yahoo('VGVF.DE')])],
};
const WORLD_FUND = {
  key: 't~0P0000WRLD.F',
  securityUuid: null,
  name: 'World Equity Fund',
  isin: null,
  wkn: null,
  type: 'FUND',
  listings: [venue(null, null, '0P0000WRLD.F', null, [yahoo('0P0000WRLD.F')])],
};
const BITCOIN = {
  key: 'c~bitcoin',
  securityUuid: null,
  name: 'Bitcoin',
  isin: null,
  wkn: null,
  type: 'CRYPTO',
  listings: [venue(null, 'CoinGecko', 'BTC', 'EUR', [offer('COINGECKO', 'CoinGecko', 'BTC')])],
};
export const WITHOUT_CURRENCY = {
  key: 't~EXMP',
  securityUuid: null,
  name: 'Example Robotics Inc.',
  isin: null,
  wkn: null,
  type: 'SHARE',
  listings: [venue('NMS', 'NASDAQ', 'EXMP', null, [yahoo('EXMP')])],
};
const BROKEN = {
  key: 't~BRKN.DE',
  securityUuid: null,
  name: 'Broken Feed SE',
  isin: null,
  wkn: null,
  type: 'SHARE',
  listings: [venue('XETR', 'XETRA', 'BRKN.DE', 'EUR', [yahoo('BRKN.DE'), quoteService('BRKN.DE')])],
};
export const SILENT = {
  key: 'IE00B4L5Y983',
  securityUuid: null,
  name: 'Silent Source ETF',
  isin: 'IE00B4L5Y983',
  wkn: null,
  type: 'ETF',
  listings: [venue('XETR', 'XETRA', 'SLNT.DE', 'EUR', [yahoo('SLNT.DE'), quoteService('SLNT.DE', 'NEEDS_LOGIN')])],
};
const HITS = [SILENT, BAYER, BAYER_LEVERKUSEN_BOND, ALL_WORLD, DEVELOPED_WORLD, WORLD_FUND, BITCOIN, WITHOUT_CURRENCY, BROKEN];
const LISTINGS = HITS.flatMap((h) => h.listings);

/** What the sources find, one step per answering source; `inFile` stands in for a security of the file. */
function steps(text, inFile) {
  const known = inFile && { ...BAYER, key: inFile.isin ?? `s~${inFile.uuid}`, securityUuid: inFile.uuid, name: inFile.name, isin: inFile.isin, wkn: null };
  switch (text.toLowerCase()) {
    case 'bayer':
    case 'de000bay0017':
      return [[known].filter(Boolean), [known, BAYER].filter(Boolean), [known, BAYER_LEVERKUSEN_BOND, BAYER].filter(Boolean)];
    case 'world':
      return [[DEVELOPED_WORLD], [DEVELOPED_WORLD, WORLD_FUND], [ALL_WORLD, DEVELOPED_WORLD, WORLD_FUND]];
    case 'vwce.de':
      return [[DEVELOPED_WORLD], [DEVELOPED_WORLD], [ALL_WORLD, DEVELOPED_WORLD]];
    case 'bitcoin':
      return [[], [BITCOIN], [BITCOIN]];
    case 'yahoo':
      return [[WITHOUT_CURRENCY], [WITHOUT_CURRENCY], [WITHOUT_CURRENCY]];
    case 'silent':
      return [[SILENT], [SILENT], [SILENT]];
    case 'broken':
      return [[BROKEN], [BROKEN], [BROKEN]];
    default:
      return [[], [], []];
  }
}
const SOURCES = ['Portfolio Performance', 'Yahoo Finance', 'CoinGecko'];

const sources = (stateOf) => SOURCES.map((name, i) => ({ id: name, name, state: stateOf(name, i), hits: 0 }));

/** A hit as its page gets it; without `complete` Yahoo's part is missing. */
function hitReport(fileId, hit, complete) {
  const listings = hit.listings.map((l) => ({ ...l, offers: l.offers.filter((o) => complete || o.feed !== 'YAHOO') }));
  return { fileId, hit: { ...hit, listings }, sources: sources((name) => (complete || name !== 'Yahoo Finance' ? 'DONE' : 'FAILED')) };
}

function report(fileId, query, answered, inFile) {
  const failed = query.toLowerCase() === 'offline';
  const results = steps(query, inFile)[answered - 1];
  return {
    fileId,
    query,
    complete: answered === SOURCES.length,
    answered,
    sources: sources((_, i) => (i >= answered ? 'PENDING' : failed ? 'FAILED' : 'DONE')),
    results,
    totalCount: results.length,
  };
}

/** A calm price line ending on a fixed day, so screenshots do not change. */
function preview(offerId) {
  const [feed, ticker] = offerId.split('~');
  const seed = [...ticker].reduce((sum, c) => sum + c.charCodeAt(0), 0);
  const failing = ticker === 'BRKN.DE' && feed === 'YAHOO';
  const prices = failing
    ? []
    : Array.from({ length: 90 }, (_, i) => ({
        date: new Date(Date.UTC(2026, 8, 20 + i)).toISOString().slice(0, 10),
        close: Math.round((seed / 20 + Math.sin(i / 9 + seed) * 2 + i / 30) * 100) / 100,
      }));
  return {
    offer: offerId,
    feed,
    currency: LISTINGS.find((l) => l.offers.some((o) => o.id === offerId))?.currency ?? null,
    priceCount: prices.length,
    firstDate: prices[0]?.date ?? null,
    lastDate: prices.at(-1)?.date ?? null,
    prices,
    errors: failing ? ['The feed answered with HTTP 503'] : [],
  };
}

const isCreate = (change) => change.op === 'instrument.createFromSearch';
const isFromSearch = (change) => isCreate(change) || change.op === 'instrument.setQuoteSource';

/**
 * Serves the search in a Playwright context. Returns the change sets that used an offer of the search (a new
 * security, a new quote source): they are answered with `created` and never reach the server, or, with `write`, reach it as a plain
 * `instrument.create` (a disposable instance only).
 */
export async function mockSearch(context, { inFile, created, write = false, delay = 0 } = {}) {
  const sent = [];
  let silentOnce = true;
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await context.route(/\/api\/v1\/files\/[^/]+\/search\//, async (route) => {
    const url = new URL(route.request().url());
    const [, fileId, rest] = url.pathname.match(/\/files\/([^/]+)\/search\/(.+)$/);
    // folio-allow fixed-wait: plays a source that takes this long to answer
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (rest === 'quote-preview') return json(route, preview(url.searchParams.get('offer')));
    if (rest === 'securities') {
      const answered = Number(url.searchParams.get('answered') ?? 0);
      return json(route, report(fileId, url.searchParams.get('q'), Math.min(answered + 1, SOURCES.length), inFile));
    }
    const key = decodeURIComponent(rest.replace(/^securities\//, ''));
    // A security of the file, asked for by its uuid, is Bayer here.
    const hit = key.startsWith('s~') ? { ...BAYER, securityUuid: key.slice(2) } : HITS.find((h) => h.key === key);
    const complete = hit !== SILENT || !silentOnce;
    if (hit === SILENT) silentOnce = false;
    return hit ? json(route, hitReport(fileId, hit, complete)) : json(route, { status: 404, title: 'Not found', detail: 'No source knows this security', code: 'search-hit-not-found' }, 404);
  });
  await context.route(/\/api\/v1\/files\/[^/]+\/changes(\?|$)/, async (route) => {
    const body = route.request().postDataJSON();
    if (!body?.changes?.some(isFromSearch)) return route.fallback();
    sent.push(body);
    if (!write) {
      const results = body.changes.map((c, index) => ({ index, op: c.op, ref: c.ref ?? null, uuid: isCreate(c) ? created : null, changed: true, result: null }));
      return json(route, { fileId: 'mock', dryRun: false, revision: 1, backupId: null, changed: true, results });
    }
    const changes = body.changes.map((change) => {
      if (!isCreate(change)) return change;
      const { offer: id, manualQuotes: _, ...input } = change.input;
      return { ...change, op: 'instrument.create', input: { ...input, ticker: id.split('~')[1] } };
    });
    return route.continue({ postData: JSON.stringify({ ...body, changes }) });
  });
  return sent;
}
