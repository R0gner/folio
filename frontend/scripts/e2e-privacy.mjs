#!/usr/bin/env node
/**
 * Privacy mode: proves that no amount and no share count reaches the screen while amounts are hidden.
 *
 *   ./verify e2e --privacy [--scenario multi-currency,plans]
 *
 * Starts Folio twice on the same scenario, once with every amount and share count times ten (prices, dates
 * and names equal), opens every route of both with amounts hidden and compares everything a reader or a
 * screen reader can get: text, names and values of controls, the document title and the text drawn on
 * canvases, also with everything unfolded and a row's sheet or a chart's popup open. Any difference is a leaked amount, whatever way
 * it took, so a new view needs no line here. Overview, Holdings, Performance and Earnings are compared with amounts shown first: they
 * must differ, else the check is blind.
 */
import { chromium } from 'playwright-core';
import { api, change, createDashboard, detailIds, executablePath, GROUPED_TRADES, groupTrades, launch, openShareImage, routes, settler } from './e2e-shared.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--scenario');
const scenario = at >= 0 ? args[at + 1] : 'multi-currency,plans';
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const FACTOR = 10;
const VIEWPORTS = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };
const BUSY = '#folio-main [aria-busy="true"]';

/** Runs in the page before the app: keeps every text drawn on a canvas (charts). */
function recordCanvasText() {
  window.__canvasText = new Set();
  for (const name of ['fillText', 'strokeText']) {
    const draw = CanvasRenderingContext2D.prototype[name];
    CanvasRenderingContext2D.prototype[name] = function record(text, ...rest) {
      window.__canvasText.add(String(text));
      return draw.call(this, text, ...rest);
    };
  }
}

/** Runs in the page: every text a reader or a screen reader can get, one entry each. */
function collectTexts() {
  const out = new Set([`title: ${document.title}`]);
  const add = (kind, text) => text?.trim() && out.add(`${kind}: ${text.trim().replace(/\s+/g, ' ')}`);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.parentElement?.closest('script, style')) add('text', node.data);
  }
  for (const el of document.body.querySelectorAll('*')) {
    for (const name of ['title', 'aria-label', 'aria-valuetext', 'aria-valuenow', 'aria-description', 'placeholder', 'alt']) add(name, el.getAttribute(name));
    if (el.matches('input, textarea, select')) add('value', el.value);
  }
  for (const text of window.__canvasText) add('canvas', text);
  return [...out];
}

/** What differs between two files for other reasons than amounts: size, time of day, backup id, data folder. */
const NOISE = [
  [/[\d.,]+\s?(?:B|KB|MB)\b/g, '<size>'],
  [/\b\d{8}T\d{9}Z-[0-9a-f]+/g, '<backup>'],
  [/\/\S*folio-verify-[^/\s]+/g, '<folder>'],
  [/\b\d{1,2}:\d{2}(?::\d{2})?(?:\s?[AP]M)?/g, '<time>'],
];
const comparable = (texts) => new Set(texts.map((s) => NOISE.reduce((text, [pattern, name]) => text.replace(pattern, name), s)));

const frames = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));

/** One browser window on one instance. */
async function openWindow(browser, baseUrl, fileId, viewportName, factor) {
  const phone = viewportName === 'phone';
  const context = await browser.newContext({ viewport: VIEWPORTS[viewportName], isMobile: phone, hasTouch: phone, locale: 'en-US', colorScheme: 'light', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  // Holdings grouped: with the category rows, the list has every figure of the plain one.
  const grouping = (await api(baseUrl, `/files/${fileId}/taxonomy-structure`)).taxonomies?.find((t) => t.categories?.length > 0);
  if (grouping) await context.addInitScript((id) => localStorage.setItem('folio.holdings.groupBy', JSON.stringify(id)), grouping.id);
  // An amount to invest on the Rebalancing tab, as if typed earlier.
  await context.addInitScript(([f, amount]) => localStorage.setItem(`folio.rebalancing.invest.${f}.EUR`, amount), [fileId, String(1234 * factor)]);
  await context.addInitScript(recordCanvasText);
  const page = await context.newPage();
  const settle = settler(page);
  const open = async (route) => {
    await page.goto(baseUrl + route, { waitUntil: 'load' });
    await settle(BUSY);
    await frames(page);
  };
  return { page, settle, open, phone, close: () => context.close() };
}

/** Hides amounts the way a user does and checks that a reload keeps them hidden. */
async function hideAmounts({ page, open, phone, settle }) {
  await open('/');
  if (phone) await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Hide amounts' }).click();
  await page.reload({ waitUntil: 'load' });
  await settle(BUSY);
  await page.locator('header').getByRole('button', { name: 'Show amounts' }).waitFor({ timeout: 5000 });
}

/**
 * The route's texts: as opened, with a popup on each chart, in every other view of the page (Treemap, Donut,
 * Annual, ...) and with the first row's sheet open.
 */
async function readRoute(win, route) {
  const { page, phone, settle } = win;
  await win.open(route);
  if (route === GROUPED_TRADES) await groupTrades(page, settle, BUSY);
  const texts = new Set();
  const more = async () => (await page.evaluate(collectTexts)).forEach((s) => texts.add(s));
  let popups = 0;
  let sheets = 0;
  // Its image starts without amounts, whatever the app shows.
  const shared = async () => {
    if (route.startsWith('/data/') || !(await openShareImage(page, phone))) return;
    await more();
    sheets += 1;
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 3000 });
  };
  const charts = async (spots) => {
    for (const canvas of await page.locator('#folio-main canvas:visible').all()) {
      await canvas.scrollIntoViewIfNeeded();
      const box = await canvas.boundingBox();
      if (!box) continue;
      for (const [fx, fy] of spots) {
        await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy);
        await page.mouse.move(box.x + box.width * fx + 1, box.y + box.height * fy);
        await frames(page);
        await more();
        popups += 1;
      }
      await page.mouse.move(1, 1);
    }
  };
  // Tiles of a dashboard load once they come near the screen.
  if (route.includes('/dashboards/')) {
    for (const tile of await page.locator('#folio-main section, #folio-main [data-widget]').all()) await tile.scrollIntoViewIfNeeded();
    await settle(BUSY);
    await frames(page);
  }
  await more();
  // Everything folded on the page: lines of the performance calculation, years of the calendar, "Show all".
  const folded = route.startsWith('/data/') || route.startsWith('/settings') ? null : page.locator('#folio-main :is(button, [role="button"])[aria-expanded="false"]:not([aria-haspopup]):not([role="combobox"]):visible');
  let unfolded = 0;
  for (; folded && unfolded < 40 && (await folded.count()) > 0; unfolded += 1) {
    await folded.first().click({ timeout: 3000 });
    await frames(page);
  }
  if (unfolded > 0) await more();
  // Several spots: a cashflow bar, a ring's slice and a tile are not all in the middle.
  await charts([[0.5, 0.5], [0.72, 0.5], [0.06, 0.96], [0.12, 0.96]]);
  await shared();
  const views = page.locator('#folio-main [role="group"]:not([aria-label="Timeframe"]) button[aria-pressed="false"]:visible:enabled');
  const names = route.startsWith('/data/') || route.startsWith('/settings') ? [] : [...new Set(await views.evaluateAll((els) => els.map((el) => el.getAttribute('aria-label') ?? el.textContent.trim())))];
  for (const name of names) {
    const view = views.filter({ hasText: name }).or(views.and(page.getByRole('button', { name, exact: true }))).first();
    if (!(await view.count())) continue;
    await view.click({ timeout: 3000 });
    await settle(BUSY);
    await frames(page);
    await more();
    await charts([[0.5, 0.5]]);
    await shared();
  }
  if (names.length > 0) await win.open(route);
  const row = page.locator(phone ? '#folio-main li [role="button"]:not([aria-expanded])' : '#folio-main tbody tr:not([aria-expanded])').first();
  // The bookings behind a line of the performance calculation, unfolded above.
  const bookings = page.locator('#folio-main li li button').filter({ hasText: /^(Deposits|Withdrawals)/ }).first();
  if (route === '/performance' && (await bookings.count())) {
    await bookings.click({ timeout: 3000 });
    await page.getByRole('dialog').waitFor({ timeout: 3000 });
    await frames(page);
    await more();
    sheets += 1;
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 3000 });
  }
  if (await row.count()) {
    await row.click({ timeout: 3000 }).catch(() => {});
    await settle(BUSY);
    await frames(page);
    sheets += await page.getByRole('dialog').count();
    // A row can also lead to another page, which is compared the same way.
    await more();
  }
  return { texts: comparable([...texts]), popups, sheets, views: names.length };
}

const difference = (a, b) => [...a].filter((s) => !b.has(s));

const PERCENT = /[+-]?[\d.,]+\s?%/g;
const percents = (s) => (s.match(PERCENT) ?? []).map((p) => ({ value: parseFloat(p.replace(/,/g, '')), step: 10 ** -(p.match(/\.(\d+)/)?.[1].length ?? 0) }));

/**
 * Texts of `a` that `b` lacks, apart from percentages one step off: amounts are kept in whole cents, so a return
 * computed from amounts ten times as large can round the other way. An amount never passes, it has no "%".
 */
function leaks(a, b) {
  const others = difference(b, a);
  return difference(a, b).filter((s) => {
    const own = percents(s);
    const shape = s.replace(PERCENT, '%');
    return !own.length || !others.some((o) => o.replace(PERCENT, '%') === shape && percents(o).every((p, i) => Math.abs(p.value - own[i].value) <= p.step * 1.01));
  });
}

/**
 * Brings both copies of a file into the same state: plans no longer book by themselves (the service does so
 * half a minute after its start, at a different moment in each instance), and the log names an amount.
 */
async function prepare(baseUrl, fileId, factor) {
  const [{ plans }, { accounts }] = await Promise.all([api(baseUrl, `/files/${fileId}/plans`), api(baseUrl, `/files/${fileId}/accounts`)]);
  const automatic = plans.filter((p) => p.autoGenerate);
  if (automatic.length > 0) await change(baseUrl, fileId, automatic.map((p) => ({ op: 'plan.update', input: { name: p.name, autoGenerate: false } })));
  if (accounts.length === 0) return;
  const deposit = { type: 'DEPOSIT', date: '2025-06-02', accountUuid: accounts[0].uuid, amount: 123.45 * factor };
  await change(baseUrl, fileId, [{ op: 'transactions.create', input: { transactions: [deposit] } }]);
}

async function checkViewport(browser, instances, fileId, routeList, viewportName, failures) {
  const windows = await Promise.all(instances.map((i, n) => openWindow(browser, i.baseUrl, fileId, viewportName, n === 0 ? 1 : FACTOR)));
  const both = (fn) => Promise.all(windows.map(fn));
  const stats = { pages: 0, popups: 0, sheets: 0, views: 0 };
  try {
    for (const route of ['/', '/holdings', '/performance', '/dividends']) {
      const [one, ten] = await both((w) => readRoute(w, route));
      if (difference(one.texts, ten.texts).length === 0) failures.push(`${viewportName} ${route}: amounts are shown but nothing differs, so this check sees no amounts`);
    }
    await both(hideAmounts);
    for (const route of routeList) {
      const [one, ten] = await both((w) => readRoute(w, route));
      const leaked = [...leaks(one.texts, ten.texts).map((s) => `x1  ${s}`), ...leaks(ten.texts, one.texts).map((s) => `x${FACTOR} ${s}`)];
      if (leaked.length > 0) failures.push(`${viewportName} ${route}\n      ${leaked.slice(0, 8).map((s) => s.slice(0, 200)).join('\n      ')}${leaked.length > 8 ? `\n      … ${leaked.length - 8} more` : ''}`);
      stats.pages += 1;
      stats.popups += one.popups;
      stats.sheets += one.sheets;
      stats.views += one.views;
    }
  } finally {
    await both((w) => w.close());
  }
  return stats;
}

const started = Date.now();
const instances = [];
let browser;
const failures = [];
try {
  for (const factor of [1, FACTOR]) instances.push(launch(`privacy-${process.pid}-x${factor}`, scenario, ['--amount-factor', String(factor)]));
  browser = await chromium.launch({ executablePath: executablePath() });
  const { files } = await api(instances[0].baseUrl, '/files');
  for (const { id } of files) await Promise.all(instances.map((i, n) => prepare(i.baseUrl, id, n === 0 ? 1 : FACTOR)));
  for (const { id } of files) {
    const ids = await detailIds(instances[0].baseUrl, id);
    [ids.dashboard] = await Promise.all(instances.map((i) => createDashboard(i.baseUrl, id, ids.depot)));
    // Settings of a tile show it as a preview; `routes` has the allocation.
    const previews = ['kpi-3', 'performance-8', 'holdings-6'].map((tile) => `/data/dashboards/edit/${ids.dashboard}/tile/${tile}`);
    const routeList = [...routes(ids), ...previews].filter((r) => r !== '/dev/components' && (!only || r === only));
    const stats = await Promise.all(Object.keys(VIEWPORTS).map((v) => checkViewport(browser, instances, id, routeList, v, failures)));
    const sum = (key) => stats.reduce((n, s) => n + s[key], 0);
    console.log(`${id}: ${sum('pages')} pages, ${sum('views')} more views, ${sum('popups')} chart spots, ${sum('sheets')} sheets compared`);
    if (!only && (sum('popups') === 0 || sum('sheets') === 0)) failures.push(`${id}: no chart popup or no sheet was opened`);
  }
} finally {
  await browser?.close();
  for (const i of instances) i.stop();
}
if (failures.length > 0) {
  console.error(`\nAmounts or share counts visible while hidden:\n  ${failures.join('\n  ')}`);
  console.error('\nFormat amounts with formatCurrency, share counts with formatShares / shareCountText (lib/format).');
  process.exit(1);
}
console.log(`privacy ok (${Math.round((Date.now() - started) / 1000)} s)`);
