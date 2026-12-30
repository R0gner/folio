#!/usr/bin/env node
/**
 * E2E smoke: every route at phone (390x844) and desktop (1440x900) in light and dark mode must render
 * without console errors, uncaught exceptions or failed API calls, and without serious/critical axe-core
 * violations beyond scripts/e2e-axe-allowlist.json (so the check guards regressions, not the backlog).
 *
 *   npm run e2e                                 # launches a disposable Folio on a fixtures scenario
 *   npm run e2e -- --url http://127.0.0.1:8931  # or checks a running instance (read-only)
 *   ./verify e2e --privacy                      # no amount leaks while amounts are hidden (e2e-privacy.mjs)
 *   npm run e2e -- --only /settings --write-allowlist
 *   npm run e2e -- --scenario multi-currency,unicode,empty --all-files   # every loaded file (nightly)
 *
 * Without --url it needs `frontend/dist` (npm run build) and the backend distribution
 * (`cd backend && ./gradlew installDist`); it starts Folio through control-folio with
 * `--scenario <presets>` (default multi-currency, generated data only) and stops it afterwards. It checks
 * the first file (or --file <id>, or --all-files). --read-only starts Folio read-only and also fails any
 * /data/* route that offers an enabled form control or New/Create/Save/Delete/Import button.
 * Chromium: CHROME_BIN, else the Playwright browser in /opt/pw-browsers, else Playwright's own.
 * --write-allowlist records the current violations (adds to the list; with --all-files it also drops
 * entries no scenario needs); review the diff.
 */
import fs from 'node:fs';
import { availableParallelism } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright-core';
import { BREAKPOINT_REM } from '../src/lib/breakpoints.ts';
import { BAYER, SILENT, WITHOUT_CURRENCY, mockSearch } from './search-fixtures.mjs';
import { api, change, createDashboard, createPlans, detailIds, executablePath, GROUPED_TRADES, groupTrades, launch, navRoutes, openShareImage, routes, settler, writeProtectedFile } from './e2e-shared.mjs';
import { limiter, waitUntil } from './wait.mjs';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const ALLOWLIST = fileURLToPath(new URL('e2e-axe-allowlist.json', import.meta.url));

/** Where two panes and the desktop layout start, at the browser's default font size. */
const DESKTOP_PX = BREAKPOINT_REM.desktop * 16;
const VIEWPORTS = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };
/** Mask detail single-header guard (below lg / 1024 px): phone and portrait tablet widths. */
const MASK_HEADER_VIEWPORTS = [
  { name: 'phone-375', width: 375, height: 812, isMobile: true },
  { name: 'tablet-768', width: 768, height: 1024, isMobile: false },
];
const THEMES = ['light', 'dark'];
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const BLOCKING = new Set(['serious', 'critical']);
// Reviewed exception (#489): the viewport meta intentionally locks pinch zoom for the app-like mobile PWA.
const AXE_DISABLED_RULES = ['meta-viewport'];
const READ_ONLY = flag('--read-only');
if (READ_ONLY && process.env.FOLIO_READ_ONLY !== 'true' && !arg('--url')) process.env.FOLIO_READ_ONLY = 'true';
/** Masks for something new behind these lists, see `checkNewDrafts`. */
const NEW_DRAFTS = ['/data/taxonomies', '/data/files', '/data/dashboards'];

/** Nav routes whose purpose is editing (`editing: true`): their New is a PrimaryAction. */
const { nav: NAV, editing: EDITING } = navRoutes();

/** Routes that share an image. Holdings has one in both views: the donut on the phone, the list on the desktop. */
const isShared = (route) => ['/', '/holdings', '/dividends', '/performance'].includes(route) || /^\/securities\/[^/?]+$/.test(route);
/** Shared images that have only prices or percentages, so there are no amounts to turn on. */
const NO_AMOUNTS = /^\/(performance$|securities\/)/;

/** True when a route opens a selected item inside a maintenance mask (single pane below lg). */
const isMaskDetailRoute = (route) =>
  /^\/data\/(?:accounts|securities|files|plans|transactions)\/[^/?]+/.test(route) ||
  (/^\/data\/taxonomies\/[^/?]+/.test(route) && /[?&]category=/.test(route));

/** Route with ids replaced, so allowlist entries survive a different seed. */
const routeKey = (route) => route.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':uuid').replace(/^\/data\/files\/[^/?]+/, '/data/files/:id');

/** Steps of a page answer within seconds; loading a page may take longer while all checks run at once. */
function setTimeouts(page) {
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(20_000);
}

/** Visits every route in one browser context; returns problems and axe violations per route. */
/**
 * The visible viewport-filling chart (`EChart fillViewport`): its height and how far the page's end misses
 * the window bottom. A chart held at its clamp bound (short or huge window) counts as filling.
 */
async function chartFill(page) {
  return page.evaluate(() => {
    const el = [...document.querySelectorAll('#folio-main [data-fill-viewport]')].find((e) => e.getClientRects().length);
    const main = document.querySelector('#folio-main');
    const content = main?.firstElementChild;
    if (!el || !content) return null;
    const height = el.getBoundingClientRect().height;
    const [min, max] = (el.style.height.match(/clamp\((\d+)px,.*,\s*(\d+)px\)/) ?? []).slice(1).map(Number);
    const end = content.getBoundingClientRect().bottom + window.scrollY + parseFloat(getComputedStyle(main).paddingBottom);
    const clamped = height <= min + 1 || height >= max - 1;
    return { height: Math.round(height), gap: clamped ? 0 : Math.round(Math.abs(end - window.innerHeight)) };
  });
}

/** The mask pattern (docs/design-system.md) as far as it can be measured; returns what breaks it. */
async function maskFaults(page, phone) {
  return page.evaluate((onPhone) => {
    const main = document.querySelector('#folio-main');
    const faults = [];
    const box = (el) => el.getBoundingClientRect();
    const visible = (el) => el.getClientRects().length > 0;
    for (const form of [...main.querySelectorAll('form')].filter((f) => f.id && visible(f))) {
      // A row ends with the control or hint of its tallest field: anything below is a gap the other rows do not have.
      const rows = new Map();
      for (const label of form.querySelectorAll('fieldset label[for]')) {
        const field = label.parentElement;
        const last = [...field.children].filter((c) => visible(c) && c.getAttribute('aria-hidden') !== 'true').at(-1);
        const row = field.closest('[data-field-row]') ?? field;
        const rest = box(row).bottom - box(last).bottom;
        if (!rows.has(row) || rest < rows.get(row).rest) rows.set(row, { rest, name: label.textContent });
      }
      for (const { rest, name } of rows.values()) if (Math.abs(rest) > 1) faults.push(`${Math.round(rest)}px below the field "${name}"`);
      const half = [...form.querySelectorAll('fieldset > .grid')].find((g) => g.children.length === 1 && box(g).width - box(g.firstElementChild).width > 1);
      if (half) faults.push(`a field alone in a part of its row: "${half.textContent.slice(0, 20)}"`);
      const start = (el) => parseFloat(getComputedStyle(el).paddingLeft);
      const input = form.querySelector('fieldset input:not([type="checkbox"]):not([type="radio"]):not([type="search"])');
      const select = form.querySelector('fieldset button[role="combobox"]');
      if (input && select && start(input) !== start(select)) faults.push(`text starts ${start(input)}px into an input, ${start(select)}px into a select`);
      const submit = document.querySelector(`button[type="submit"][form="${CSS.escape(form.id)}"]`);
      const footer = submit?.closest('[data-mask-footer]');
      if (!footer) {
        faults.push(`form "${form.id}" without a MaskFooter`);
        continue;
      }
      const heights = new Set([...footer.querySelectorAll('button')].map((b) => Math.round(box(b).height)));
      if (heights.size > 1) faults.push(`footer buttons of different height: ${[...heights].join(', ')}`);
      const shared = [...footer.querySelectorAll('button')].length;
      if (onPhone && shared > 2) faults.push(`${shared} buttons in one row on a phone`);
      const bin = footer.parentElement.querySelector('button .lucide-trash-2');
      const fields = form.querySelector('fieldset');
      const inBar = bin?.closest('[data-mask-footer]') ?? bin?.closest('div')?.nextElementSibling;
      if (bin && inBar && !fields.contains(bin) && Math.abs(box(bin).left - box(fields).left) > 1)
        faults.push(`Delete starts ${Math.round(box(bin).left - box(fields).left)}px off the fields`);
    }
    return faults;
  }, phone);
}

/** Amount to invest: text that is no number says so and keeps the chosen direction, a number applies and survives a reload. */
async function checkAmountToInvest(page) {
  const field = page.getByLabel(/^Amount to invest or withdraw/);
  if (!(await field.count())) return; // no target weights in this file
  const timeout = 5000;
  // The amounts per category say what they are, and without sub-categories the dots line up with the title.
  await page.getByText('Amount to target', { exact: true }).waitFor({ timeout });
  const offset = await page.getByRole('tree').evaluate((tree) => {
    if (tree.querySelector('[aria-expanded]')) return 0;
    const title = [...document.querySelectorAll('h2')].find((h) => h.textContent === 'Target and actual');
    const dot = tree.querySelector('[role="treeitem"] .rounded-full');
    return dot.getBoundingClientRect().left - title.getBoundingClientRect().left;
  });
  if (Math.abs(offset) > 1) throw new Error(`category dots start ${offset}px off the title`);
  await field.fill('abc');
  await page.getByText('Withdraw', { exact: true }).click({ timeout });
  await page.getByText('Not a valid number').waitFor({ timeout });
  const answer = page.waitForResponse((r) => r.url().includes('amountToInvest=-250'), { timeout });
  await field.fill('250');
  await field.press('Enter');
  await answer;
  await page.reload({ waitUntil: 'load' });
  await field.waitFor({ timeout });
  if ((await field.inputValue()) !== '250') throw new Error('lost on reload');
  await field.fill('');
  await field.press('Enter');
}

/**
 * Back and overlays (phone): with a sheet, dialog or the nav drawer open, Back closes the top-most one and
 * nothing else; closing it otherwise, or following a link inside it, leaves no history entry behind.
 * Each part runs only where the file has the data for it. Adds to `problems`; throws when a step is stuck.
 */
async function checkOverlayHistory(page, route, settle, problems) {
  const timeout = 3000;
  const position = () => page.evaluate(() => ({ path: location.pathname, idx: history.state?.idx, y: Math.round(scrollY) }));
  const at = (pathname, idx) =>
    page.waitForFunction(([p, i]) => location.pathname === p && history.state?.idx === i, [pathname, idx], { timeout });
  // Not tap(): Playwright would first scroll the button out from under the top bar.
  const press = (locator, times = 1) =>
    locator.evaluate((el, n) => Array.from({ length: n }, () => el.click()), times, { timeout });
  const dialog = (name) => page.getByRole('dialog', { name, exact: true });
  const gone = (locator) => locator.waitFor({ state: 'detached', timeout });
  const expectPosition = async (before, how) => {
    // The scroll position comes back once the list is loaded again.
    await page.waitForFunction((y) => Math.round(scrollY) === y, before.y, { timeout }).catch(() => {});
    // folio-allow fixed-wait: a wrong second history step arrives late and has no signal to wait for
    await page.waitForTimeout(200);
    const after = await position();
    if (JSON.stringify(after) === JSON.stringify(before)) return;
    problems.push(`${how}: ${JSON.stringify(before)} became ${JSON.stringify(after)}`);
  };

  if (route === '/') {
    // The button that explains the total gain lies on a card that is a link itself.
    const info = page.getByRole('button', { name: 'Explain: Total gain', exact: true });
    await info.waitFor({ timeout });
    const before = await position();
    const sheet = dialog('Total gain');
    await info.tap({ timeout });
    await sheet.getByText('What you gained or lost').waitFor({ timeout });
    await expectPosition({ ...before, idx: before.idx + 1 }, 'the info button of a linked card');
    await page.goBack();
    await gone(sheet);
    await expectPosition(before, 'Back with an explanation open');
    await page.getByRole('link', { name: /^Total Gain/ }).tap({ timeout });
    await at('/performance', before.idx + 1);
    await page.goBack();
    await at('/', before.idx);
  } else if (route === '/transactions') {
    // The touch ends the restoring of an earlier position, as with a real finger.
    await page.evaluate(() => {
      dispatchEvent(new Event('touchstart'));
      scrollTo(0, 60);
    });
    const before = await position();
    const rows = page.locator('#folio-main li [role="button"]');
    if (await rows.count()) {
      const button = page.getByRole('button', { name: 'Filter list' });
      const sheet = dialog('Filter');
      await press(button);
      await sheet.waitFor({ timeout });
      await page.goBack();
      await expectPosition(before, 'Back with the filter sheet open');
      await gone(sheet);
      await press(button);
      await press(sheet.getByRole('button', { name: 'Close' }), 2);
      await gone(sheet);
      await expectPosition(before, 'double tap on the close button of the filter sheet');
    }
    // These bookings always have a security to go to.
    const row = rows.filter({ hasText: /Buy|Dividend/ }).first();
    if (await row.count()) {
      await press(row);
      await press(page.getByRole('dialog').getByRole('button', { name: 'To security' }));
      await page.waitForFunction((i) => location.pathname.startsWith('/securities/') && history.state?.idx === i, before.idx + 1, { timeout });
      await page.goBack();
      await expectPosition(before, 'one Back from a security opened out of a booking sheet');
    }
    // A section picked in the open drawer still ends in the history [Overview, section].
    const menu = page.getByRole('button', { name: 'Open navigation menu' });
    const drawer = page.locator('#folio-mobile-nav-drawer[aria-modal="true"]');
    await press(menu);
    await drawer.waitFor({ timeout });
    await page.goBack();
    await gone(drawer);
    await expectPosition(before, 'Back with the nav drawer open');
    await press(menu);
    await press(drawer.getByRole('link', { name: 'Holdings' }));
    await at('/holdings', 1);
    await page.goBack();
    await at('/', 0);
    // Overview left at its top: Back shows it there, however far the section was scrolled, and Forward its place.
    // Its top is where a touch ended the restoring of an older position, before the page had moved.
    const overview = page.locator('[data-page-title]').filter({ hasText: 'Portfolio Overview' });
    await overview.waitFor({ state: 'attached', timeout });
    await page.evaluate(() => (dispatchEvent(new Event('touchstart')), scrollTo(0, 60)));
    await page.waitForFunction(() => sessionStorage.getItem('folio.scroll./') === '60', undefined, { timeout });
    await settle('[aria-busy="true"]');
    let release;
    const released = new Promise((done) => (release = done));
    // The position is restored once nothing is loading.
    await page.route(/\/api\/v1\/files\/[^/]+\//, async (r) => {
      await released;
      await r.continue();
    });
    try {
      await page.reload({ waitUntil: 'load' });
      await overview.waitFor({ state: 'attached', timeout });
      await page.evaluate(() => dispatchEvent(new Event('touchstart')));
      const { y } = await position();
      if (y) problems.push(`the overview is at ${y} before its data is there, so Back to its top proves nothing`);
    } finally {
      release();
      await page.unrouteAll({ behavior: 'wait' });
    }
    await press(menu);
    await press(drawer.getByRole('link', { name: 'Transactions' }));
    await at('/transactions', 1);
    await rows.first().waitFor({ timeout });
    await page.evaluate(() => (dispatchEvent(new Event('touchstart')), scrollTo(0, 60)));
    // The position is recorded in the frame after the scroll event.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
    const section = await position();
    if (!section.y) problems.push('the list does not scroll, so Back to the top of the overview proves nothing');
    await page.goBack();
    await at('/', 0);
    await expectPosition({ path: '/', idx: 0, y: 0 }, 'Back from a scrolled section to the top of the overview');
    await page.goForward();
    await at('/transactions', 1);
    await expectPosition(section, 'Forward to the scrolled section');
  } else if (route === '/settings') {
    const before = await position();
    const list = page.getByRole('listbox');
    await press(page.getByRole('combobox').first());
    await list.waitFor({ timeout });
    await page.goBack();
    await gone(list);
    await expectPosition(before, 'Back with a select open');
  } else {
    await press(page.getByRole('tab', { name: 'Patterns' }));
    const button = page.getByRole('button', { name: 'BottomSheet (body destructive)' });
    await button.evaluate((el) => el.scrollIntoView(), undefined, { timeout });
    const before = await position();
    const sheet = dialog('API Key (Option-B Body Destructive)');
    const confirm = dialog('Remove stored key?');
    await press(button);
    await press(sheet.getByRole('button', { name: 'Remove stored key' }));
    await confirm.waitFor({ timeout });
    await page.goBack();
    await gone(confirm);
    await expectPosition({ ...before, idx: before.idx + 1 }, 'Back with a dialog on top of a sheet');
    if (!(await sheet.count())) problems.push('Back closed the sheet together with the dialog on top of it');
    await page.goBack();
    await gone(sheet);
    await expectPosition(before, 'Back with the sheet left');
  }
}

/**
 * Scroll position (phone, /transactions): a security opened far down in the list, reloaded there, and Back
 * lead to the same place, although the list starts with its first page again.
 */
async function checkScrollAfterReload(page, settle, problems) {
  const rows = page.locator('#folio-main li [role="button"]');
  const firstPage = await rows.count();
  if (firstPage < 50) return;
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForFunction((n) => document.querySelectorAll('#folio-main li [role="button"]').length > n, firstPage, { timeout: 5000 });
  const row = rows.filter({ hasText: /Buy|Dividend/ }).last();
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  // The position is recorded in the frame after the scroll event.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
  const y = await page.evaluate(() => scrollY);
  await row.evaluate((el) => el.click());
  await page.getByRole('dialog').getByRole('button', { name: 'To security' }).evaluate((el) => el.click(), undefined, { timeout: 3000 });
  await page.waitForFunction(() => location.pathname.startsWith('/securities/'), undefined, { timeout: 3000 });
  await settle('[aria-busy="true"]');
  await page.reload({ waitUntil: 'load' });
  await settle('[aria-busy="true"]');
  await page.goBack();
  await page.waitForFunction((want) => location.pathname === '/transactions' && Math.abs(scrollY - want) <= 1, y, { timeout: 5000 }).catch(async () => {
    problems.push(`Back after a reload: the list is at ${await page.evaluate(() => scrollY)} instead of ${y}`);
  });
}

/** Scroll position (phone, /transactions): a mask opened from the list and scrolled leaves the list where it was. */
async function checkScrollAfterMask(page, settle, phone, problems) {
  for (const y of [0, 600]) {
    // The touch ends the restoring of an earlier position, as with a real finger.
    const top = await page.evaluate((to) => (dispatchEvent(new Event('touchstart')), scrollTo(0, to), scrollY), y);
    // The position is recorded in the frame after the scroll event.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
    if (phone) {
      await page.getByRole('button', { name: 'More', exact: true }).evaluate((el) => el.click());
      await page.getByRole('button', { name: 'New transaction' }).evaluate((el) => el.click(), undefined, { timeout: 3000 });
    } else {
      // The closing menu gives the focus back to its button, which must not scroll the list. With the mouse itself:
      // Playwright's own click scrolls the list to bring the button of the sticky bar into view.
      for (const target of [page.getByRole('button', { name: 'Actions', exact: true }), page.getByRole('menuitem', { name: 'New transaction' })]) {
        await target.waitFor({ timeout: 3000 });
        const box = await target.boundingBox();
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      }
    }
    await page.waitForFunction(() => location.pathname === '/data/transactions/new' && document.querySelector('form'), undefined, { timeout: 3000 });
    await settle('[aria-busy="true"]');
    const mask = await page.evaluate(() => (scrollTo(0, document.documentElement.scrollHeight), scrollY));
    if (phone && !mask) problems.push('the booking mask fits the screen, so this check proves nothing');
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
    await page.goBack();
    await page.waitForFunction(() => location.pathname === '/transactions' && document.querySelector('#folio-main li [role="button"], #folio-main tbody tr'), undefined, { timeout: 3000 });
    await settle('[aria-busy="true"]');
    await page.waitForFunction((want) => Math.abs(scrollY - want) <= 1, top, { timeout: 2000 }).catch(async () => {
      problems.push(`Back from a mask scrolled to ${mask}: the list is at ${await page.evaluate(() => scrollY)} instead of ${top}`);
    });
  }
}

/** The × of a notice and of a sheet (in the gallery) sits on the centre line of the first line of text beside it. */
async function checkCloseButtons(page, baseUrl, problems) {
  const measure = async (what, button, text) => {
    await button.waitFor({ timeout: 3000 });
    const line = await text.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const { top, height } = range.getClientRects()[0];
      return top + height / 2;
    });
    const off = await button.evaluate((el, y) => el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2 - y, line);
    if (Math.abs(off) > 1.5) problems.push(`${what}: × is ${off.toFixed(1)} px off the centre of the first line`);
  };
  await page.goto(`${baseUrl}/dev/components?tab=primitives`, { waitUntil: 'load' });
  const notice = page.getByRole('status').filter({ has: page.locator(':scope > button') }).first();
  await measure('notice', notice.locator(':scope > button'), notice.locator(':scope > div'));
  await page.goto(`${baseUrl}/dev/components?tab=patterns`, { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Columns', exact: true }).click({ timeout: 3000 });
  const sheet = page.getByRole('dialog', { name: 'Columns' });
  await sheet.waitFor({ timeout: 3000 });
  await sheet.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
  await measure('sheet', sheet.getByRole('button', { name: 'Close', exact: true }), sheet.getByRole('heading', { name: 'Columns' }));
}

/**
 * Reordering by touch (phone, the gallery's column sheet): dragging the first handle past the second row
 * moves that row. The sheet has to stay: its swipe down to close must leave the handle alone.
 */
async function checkReorder(page, baseUrl) {
  await page.goto(`${baseUrl}/dev/components?tab=patterns`, { waitUntil: 'load' });
  await page.getByRole('button', { name: 'Columns', exact: true }).click({ timeout: 3000 });
  const rows = page.getByRole('dialog', { name: 'Columns' }).getByRole('list', { name: 'Shown columns' }).getByRole('listitem');
  await rows.first().waitFor({ timeout: 3000 });
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'), undefined, { timeout: 3000 });
  const [first, ...others] = await rows.allInnerTexts();
  const grip = await rows.first().getByRole('button', { name: /^Move / }).boundingBox();
  const cdp = await page.context().newCDPSession(page);
  const finger = (type, dy) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: dy === undefined ? [] : [{ x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 + dy }] });
  await finger('touchStart', 0);
  for (const dy of [20, 60, 100]) await finger('touchMove', dy);
  await finger('touchEnd');
  const expected = [...others, first].join();
  await waitUntil(async () => (await rows.allInnerTexts()).join() === expected, { timeout: 3000, interval: 50, label: `the column order ${expected}` });
}

async function checkCombo(browser, baseUrl, fileId, routeList, viewportName, theme) {
  const viewport = VIEWPORTS[viewportName];
  const phone = viewportName === 'phone';
  const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, locale: 'en-US', colorScheme: theme, reducedMotion: 'reduce' });
  await context.addInitScript(
    ([t, f]) => {
      localStorage.setItem('folio.theme', t);
      localStorage.setItem('folio.fileId', f);
    },
    [theme, fileId],
  );
  // Deterministic and offline: the UI must not depend on any other host.
  await context.route((url) => url.origin !== new URL(baseUrl).origin && url.protocol.startsWith('http'), (r) => {
    problems.push(`external request: ${r.request().url()}`);
    return r.abort();
  });
  const page = await context.newPage();
  let problems = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
  page.on('requestfailed', (r) => r.url().includes('/api/') && problems.push(`request failed: ${r.method()} ${r.url()} (${r.failure()?.errorText})`));
  page.on('response', (r) => r.url().includes('/api/') && r.status() >= 400 && problems.push(`HTTP ${r.status()}: ${r.request().method()} ${r.url()}`));
  const settle = settler(page);

  const results = [];
  for (const route of routeList) {
    problems = [];
    await page.goto(baseUrl + route, { waitUntil: 'load' });
    // The gallery shows busy buttons on purpose.
    await settle(route === '/dev/components' ? null : '[aria-busy="true"]');
    // The app shell's main (not the welcome/login screen); the gallery renders standalone.
    const shell = route === '/dev/components' ? 'main' : '#folio-main';
    if (!(await page.locator(shell).count())) problems.push(`${shell} not rendered`);
    if (route === GROUPED_TRADES) await groupTrades(page, settle, '[aria-busy="true"]');
    // Guard against stuck modal/portal inert state blocking every tap & click in the app (v0.3.1 regression).
    const rootInert = await page.evaluate(() => Boolean(document.getElementById('root')?.inert));
    if (rootInert) problems.push('#root is inert while no modal/select is open');
    // --read-only (instance started with FOLIO_READ_ONLY=true): no mask may offer an enabled control (#479, #483, #508, #535).
    if (READ_ONLY && route.startsWith('/data/')) {
      const enabled = await page.locator('#folio-main form :is(input, textarea, select, button):enabled').count();
      if (enabled) problems.push(`read-only: ${enabled} enabled form control(s)`);
      const writes = await page.locator('#folio-main button:enabled').filter({ hasText: /^(New|Create|Save|Delete|Import)\b/ }).count();
      if (writes) problems.push(`read-only: ${writes} enabled write button(s)`);
    }
    // Button concept (AGENTS.md §3.15): editing pages show their New as a filled button (desktop) or FAB
    // (phone); analysis pages never float a button. Only nav routes, only with write access.
    if (!READ_ONLY && NAV.includes(route)) {
      const editing = EDITING.includes(route);
      const primary = await page.locator(phone ? '[data-fab]:visible' : '[data-primary-action]:visible').count();
      if (editing && !primary) problems.push(`editing page without its ${phone ? 'FAB' : 'filled primary action'}`);
      if (!editing && primary) problems.push(`analysis page floats a ${phone ? 'FAB' : 'primary action'}: use the top bar actions`);
    }
    if (route.startsWith('/data/')) problems.push(...(await maskFaults(page, phone)));
    // Every page belongs to one entry of the sidebar, also a mask that is opened from a menu.
    if (viewport.width >= DESKTOP_PX && route !== '/dev/components') {
      const current = await page.locator('aside :is(nav, div) > a[aria-current="page"]').allInnerTexts();
      // Without write access the "Manage" entries are gone, so their pages have none.
      const none = READ_ONLY && !current.length && route.startsWith('/data/');
      if (current.length !== 1 && !none) problems.push(`${current.length} highlighted sidebar entries, expected 1: ${current.join(', ')}`);
    }
    // Mask detail views below lg (phones and portrait tablets) must show exactly one page title:
    // the parent collection header must unmount while an editor pane is open.
    if (viewport.width < DESKTOP_PX && isMaskDetailRoute(route)) {
      const totalTitles = await page.locator('#folio-main [data-page-title]').count();
      const visibleTitles = await page.locator('#folio-main [data-page-title]:visible').count();
      if (visibleTitles !== 1 || totalTitles !== 1) {
        problems.push(
          `mask detail header below lg: found ${visibleTitles} visible (${totalTitles} total) [data-page-title] element(s), expected exactly 1`,
        );
      }
    }
    // A name is cut only where its column ends, never at a width of its own.
    const capped = await page.evaluate(() =>
      [...document.querySelectorAll('#folio-main td.max-w-0 *')].filter((el) => getComputedStyle(el).maxWidth.endsWith('px')).length,
    );
    if (capped) problems.push(`${capped} element(s) with a fixed maximum width in the name column`);
    // The hidden name of a row is read out: a type in it is a word, never PP's code (DEPOSIT, FEES_REFUND).
    const codes = await page.locator('#folio-main .sr-only').evaluateAll((els) =>
      els.map((el) => el.textContent ?? '').filter((name) => /^(DEPOSIT|REMOVAL|INTEREST|FEES|TAX|TRANSFER|DIVIDEND|BUY|SELL|DELIVERY)[A-Z_]* /.test(name)),
    );
    if (codes.length) problems.push(`row named by a raw type code: ${codes[0]}`);
    // The placeholder says what can be searched for, so it has to fit.
    const cutPlaceholders = await page.locator('#folio-main input[type="search"]:visible').evaluateAll((inputs) =>
      inputs
        .filter((input) => {
          const style = getComputedStyle(input);
          const text = document.createElement('canvas').getContext('2d');
          text.font = style.font;
          return text.measureText(input.placeholder).width > input.offsetWidth - 2 - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) + 1;
        })
        .map((input) => input.placeholder),
    );
    if (cutPlaceholders.length) problems.push(`search placeholder cut off: ${cutPlaceholders.join(', ')}`);
    // Phones: a list that sorts by its column heads on wider screens has a sort control, and renaming keeps the row.
    if (phone && theme === 'dark' && route === '/watchlists' && !READ_ONLY) {
      try {
        const rows = page.locator('#folio-main [role="link"]:visible');
        if ((await rows.count()) > 1) {
          await page.getByRole('button', { name: /^Sort: Own order/ }).click({ timeout: 3000 });
          await page.getByRole('dialog', { name: 'Sort' }).getByText('Security', { exact: true }).click({ timeout: 3000 });
          await page.getByRole('button', { name: /^Sort: Security/ }).waitFor({ timeout: 3000 });
          const names = await rows.locator('.sr-only').allInnerTexts();
          if (names.join() !== [...names].sort((a, b) => a.localeCompare(b)).join()) problems.push(`not sorted by name: ${names.join(', ')}`);
          await page.getByRole('button', { name: 'More', exact: true }).click({ timeout: 3000 });
          await page.locator('[data-action="rename"]').click({ timeout: 3000 });
          const field = page.getByRole('textbox', { name: 'Name', exact: true });
          await waitUntil(() => field.evaluate((el) => el === document.activeElement), { timeout: 3000, interval: 50, label: 'the focus in the name field' });
          await page.keyboard.press('Escape');
          await field.waitFor({ state: 'detached', timeout: 3000 });
        }
      } catch (e) {
        problems.push(`watchlist on a phone failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // Phones: securities have no order of the user's own, so the sort control names the one by name.
    // The sheet stays open, axe looks at it below.
    if (phone && theme === 'dark' && route === '/data/securities') {
      try {
        await page.evaluate(() => localStorage.setItem('folio.data.securities.columns', '["wkn"]'));
        await page.reload({ waitUntil: 'load' });
        await page.getByRole('button', { name: /^Sort: / }).click({ timeout: 3000 });
        const sheet = page.getByRole('dialog', { name: 'Sort' });
        await sheet.getByText('WKN', { exact: true }).waitFor({ timeout: 3000 });
        if (await sheet.getByText('Own order').count()) problems.push('the securities offer an order of their own');
      } catch (e) {
        problems.push(`sorting the securities on a phone failed: ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        await page.evaluate(() => localStorage.removeItem('folio.data.securities.columns'));
      }
    }
    // Phones: down to the deepest category the open level stays readable in the breadcrumb.
    if (phone && theme === 'dark' && route === '/taxonomies') {
      const open = page.getByRole('navigation', { name: 'Breadcrumb' }).locator(':scope > span:last-child > span:last-child');
      const deeper = page.locator('#folio-main ul button:has(svg.lucide-chevron-right)').first();
      for (let level = 1; level < 8 && (await deeper.count()) && new URL(page.url()).pathname === route; level += 1) {
        const before = (await open.count()) ? await open.innerText() : '';
        await deeper.click({ timeout: 3000 });
        const moved = await waitUntil(async () => new URL(page.url()).pathname !== route || ((await open.count()) && (await open.innerText()) !== before), { timeout: 1500, interval: 50, label: 'the next level' }).then(() => true, () => false);
        if (!moved || new URL(page.url()).pathname !== route) break;
        const cut = await open.evaluate((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().right > innerWidth);
        if (cut) problems.push(`breadcrumb: level ${level} "${await open.innerText()}" is cut off`);
      }
      await settle('[aria-busy="true"]');
      await page.goto(baseUrl + route, { waitUntil: 'load' });
      await settle('[aria-busy="true"]');
    }
    // The browser tab names the page, so pages open side by side can be told apart.
    if (route !== '/dev/components' && !/^.+ · Folio$/.test(await page.title())) problems.push(`browser tab title "${await page.title()}" does not name the page`);
    if (route === '/dev/components') {
      await checkCloseButtons(page, baseUrl, problems).catch((e) => problems.push(`close button check stuck: ${e.message}`));
      await page.goto(baseUrl + route, { waitUntil: 'load' });
      await settle(null);
    }
    // Desktop: once the page title has scrolled under the top bar, the bar shows it (overview and detail pages alike).
    if (!phone && route !== '/dev/components') {
      // A master/detail page may hand over its open pane's title instead of the page title.
      const titles = (await page.locator('#folio-main [data-page-title]:visible').allInnerTexts()).map((t) => t.trim());
      const title = titles[0];
      if (title) {
        // A spacer makes every page scrollable, however little data the scenario has.
        await page.evaluate(() => {
          const spacer = Object.assign(document.createElement('div'), { id: 'e2e-spacer' });
          spacer.style.height = '200vh';
          document.querySelector('#folio-main')?.append(spacer);
          // To the point where only the empty bottom of the title's line is left below the 56 px bar; beside an
          // open pane with a title of its own, to the end.
          const headings = [...document.querySelectorAll('#folio-main [data-page-title]')].filter((el) => el.getClientRects().length);
          window.scrollTo(0, headings.length > 1 ? document.documentElement.scrollHeight : scrollY + headings[0].getBoundingClientRect().bottom - 59);
        });
        // The top bar picks the title up through IntersectionObserver once the large title scrolls out.
        await page
          .waitForFunction(
            () => {
              const el = document.querySelector('header [data-compact-title]');
              return Boolean(el && el.getAttribute('aria-hidden') !== 'true' && el.textContent?.trim());
            },
            undefined,
            { timeout: 3000 },
          )
          .catch(() => {});
        const bar = page.locator('header [data-compact-title]');
        const shown = (await bar.count()) && (await bar.getAttribute('aria-hidden')) !== 'true' ? (await bar.innerText()).trim() : '';
        if (!titles.includes(shown)) problems.push(`top bar title after scrolling: "${shown}", expected one of ${JSON.stringify(titles)}`);
        await page.evaluate(() => {
          document.querySelector('#e2e-spacer')?.remove();
          window.scrollTo(0, 0);
        });
      }
    }
    // Desktop: a page's main chart fills the window down to the bottom (within its clamp) instead of a fixed
    // height. The taxonomy views History and Treemap are such charts; they are reached via the chart type switch.
    if (!phone && route === '/taxonomies') {
      const types = page.getByRole('group', { name: 'Chart type' });
      if (await types.count()) {
        for (const view of ['Over Time', 'Treemap']) {
          await types.getByRole('button', { name: view }).click();
          await settle('[aria-busy="true"]');
          // The switched view mounts its chart (and, for history, loads its query) before the fill check.
          await page
            .waitForFunction(
              () => {
                const el = [...document.querySelectorAll('#folio-main [data-fill-viewport]')].find((e) => e.getClientRects().length);
                return Boolean(el && el.style.height.startsWith('clamp(') && el.querySelector('canvas'));
              },
              undefined,
              { timeout: 3000 },
            )
            .catch(() => {});
          const fill = await chartFill(page);
          if (!fill) problems.push(`taxonomies ${view}: no viewport-filling chart ([data-fill-viewport])`);
          else if (fill.gap > 2) problems.push(`taxonomies ${view}: chart ${fill.height}px leaves the page ${fill.gap}px off the window bottom`);
        }
        await types.getByRole('button', { name: 'Donut' }).click();
      }
    }
    // Interactive touch navigation check (phone dark on '/'): proves hamburger tap opens the mobile drawer,
    // navigates to Holdings, and closes the drawer cleanly under real touch emulation (hasTouch: true).
    if (phone && theme === 'dark' && route === '/taxonomies?tab=rebalancing') {
      await checkAmountToInvest(page).catch((e) => problems.push(`amount to invest: ${e.message}`));
    }
    if (phone && theme === 'dark' && route === '/') {
      const menuBtn = page.getByRole('button', { name: 'Open navigation menu' });
      const drawer = page.locator('#folio-mobile-nav-drawer');
      try {
        await menuBtn.tap({ timeout: 3000 });
        await waitUntil(async () => (await drawer.getAttribute('aria-modal')) === 'true', {
          timeout: 3000,
          interval: 50,
          label: 'mobile nav drawer to open',
        });
        // Verify Log lives in Manage (not the sticky footer) and all sections fit compactly when expanded.
        const footerLinks = await drawer.locator(':scope > div:last-child a').allInnerTexts();
        if (footerLinks.some((txt) => /log/i.test(txt))) {
          problems.push(`mobile drawer footer still contains Log: ${JSON.stringify(footerLinks)}`);
        }
        await drawer.getByRole('button', { name: 'Manage' }).tap({ timeout: 3000 });
        await waitUntil(async () => (await drawer.getByRole('link', { name: 'Log' }).count()) === 1, {
          timeout: 3000,
          interval: 50,
          label: 'Log link to appear under Manage',
        });
        // The user's own dashboards may be any number, so they may scroll; Folio's own entries must fit.
        const drawerOverflow = await drawer
          .locator('nav')
          .evaluate((el) => el.scrollHeight - el.clientHeight - (el.querySelector('[data-section="dashboards"]')?.offsetHeight ?? 0));
        if (drawerOverflow > 4) {
          problems.push(`mobile drawer nav overflows by ${drawerOverflow}px with all sections expanded`);
        }
        await drawer.getByRole('button', { name: 'Manage' }).tap({ timeout: 3000 });
        // The second tap of a double tap must not reach the page behind the drawer (`lib/repeatTap`). Taps further apart
        // than its 500 ms (a busy machine) are two taps, so they prove nothing and the step runs again.
        for (let attempt = 0, proven = false; !proven && attempt < 3; attempt += 1) {
          if (attempt > 0) {
            await page.goto(baseUrl + route, { waitUntil: 'load' });
            await menuBtn.tap({ timeout: 3000 });
            await waitUntil(async () => (await drawer.getAttribute('aria-modal')) === 'true', { timeout: 3000, interval: 50, label: 'the drawer to open again' });
          }
          const entry = await drawer.getByRole('link', { name: 'Holdings' }).boundingBox();
          const spot = [entry.x + entry.width / 2, entry.y + entry.height / 2];
          await page.evaluate(() => {
            window.__taps = [];
            window.__clicks = 0;
            window.addEventListener('touchend', (e) => window.__taps.push(e.timeStamp), true);
            window.addEventListener('click', () => (window.__clicks += 1), true);
          });
          await page.touchscreen.tap(...spot);
          await page.waitForFunction(() => location.pathname === '/holdings' && document.querySelector('#folio-mobile-nav-drawer').getAttribute('aria-modal') === 'false');
          await page.touchscreen.tap(...spot);
          const { taps, clicks } = await page.evaluate(() => ({ taps: window.__taps, clicks: window.__clicks }));
          proven = taps[1] - taps[0] < 450;
          if (proven && clicks !== 1) problems.push('the second tap on a drawer entry hits the page behind the drawer');
        }
        await waitUntil(
          async () => new URL(page.url()).pathname === '/holdings' && (await drawer.getAttribute('aria-modal')) === 'false',
          { timeout: 4000, interval: 50, label: 'mobile nav drawer to navigate to /holdings and close' },
        );
        await page.goto(baseUrl + route, { waitUntil: 'load' });
        await settle('[aria-busy="true"]');
      } catch (e) {
        problems.push(`mobile touch nav drawer failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // Fullscreen chart and history (phone dark on '/' and a security page): Back closes it and stays on the
    // page at the same scroll position, the close button leaves no entry behind, even when tapped twice.
    if (phone && theme === 'dark' && (route === '/' || /^\/securities\/[^/?]+$/.test(route))) {
      const expand = page.getByRole('button', { name: 'Fullscreen chart' });
      const close = page.getByRole('button', { name: 'Close fullscreen' });
      const position = () => page.evaluate(() => ({ path: location.pathname, idx: history.state?.idx, y: Math.round(scrollY) }));
      const openChart = async () => {
        // Not tap(): Playwright would first scroll the button out from under the top bar.
        await expand.evaluate((el) => el.click());
        await close.waitFor({ timeout: 3000 });
      };
      try {
        if (await expand.count()) {
          await page.evaluate(() => scrollTo(0, 60));
          const before = await position();
          const unchanged = async (how) => {
            await close.waitFor({ state: 'detached', timeout: 3000 });
            // folio-allow fixed-wait: a wrong second history step arrives late and has no signal to wait for
            await page.waitForTimeout(200);
            const after = await position();
            if (JSON.stringify(after) !== JSON.stringify(before)) {
              problems.push(`fullscreen chart closed by ${how}: ${JSON.stringify(before)} became ${JSON.stringify(after)}`);
            }
          };
          await openChart();
          if (route === '/') {
            // Long-press scrub: the value popup must be on top of the fullscreen chart, not behind it.
            const box = await page.locator('[role="dialog"] canvas').first().boundingBox();
            const cdp = await context.newCDPSession(page);
            const at = (dx) => ({ touchPoints: [{ x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 }] });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', ...at(0) });
            const popup = page.locator('body > div:not(#root):not([role="dialog"])').filter({ hasText: 'Invested' });
            let dx = 0;
            const onTop = async () => {
              dx = (dx + 4) % 40;
              await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', ...at(dx) });
              if (!(await popup.count())) return false;
              const [popupZ, chartZ] = await Promise.all(
                [popup.first(), page.locator('[role="dialog"]:has(canvas)').first()].map((l) => l.evaluate((el) => Number(getComputedStyle(el).zIndex))),
              );
              return popupZ > chartZ;
            };
            await page.evaluate(() => new Promise(requestAnimationFrame));
            await waitUntil(onTop, { timeout: 3000, interval: 60, label: 'the scrub popup on top of the fullscreen chart' });
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          }
          await page.evaluate(() => history.back());
          await unchanged('Back');
          await openChart();
          await close.evaluate((el) => {
            el.click();
            el.click();
          });
          await unchanged('a double tap on the close button');
        }
      } catch (e) {
        problems.push(`fullscreen chart history check failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // Chart options: the choice survives a reload.
    if (!phone && theme === 'dark' && /^\/securities\/[^/?]+$/.test(route)) {
      try {
        await page.addInitScript(() => {
          window.__purchaseLabel = false;
          const draw = CanvasRenderingContext2D.prototype.fillText;
          CanvasRenderingContext2D.prototype.fillText = function record(text, ...rest) {
            if (String(text).startsWith('Ø')) window.__purchaseLabel = true;
            return draw.call(this, text, ...rest);
          };
        });
        const option = page.getByRole('switch', { name: 'Avg. purchase price' });
        const toggle = async (expected) => {
          await page.getByRole('button', { name: 'Chart options' }).click({ timeout: 3000 });
          if ((await option.getAttribute('aria-checked', { timeout: 3000 })) !== String(expected)) problems.push(`chart option "purchase price" is not ${expected} when opened`);
          await option.click({ timeout: 3000 });
          await page.keyboard.press('Escape');
          await option.waitFor({ state: 'detached', timeout: 3000 });
        };
        await toggle(false);
        await page.reload({ waitUntil: 'load' });
        await page.waitForFunction(() => window.__purchaseLabel, undefined, { timeout: 5000 });
        await toggle(true);
      } catch (e) {
        problems.push(`chart options check failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (!phone && theme === 'dark' && route === '/') {
      try {
        await page.getByRole('button', { name: 'Collapse sidebar' }).click({ timeout: 3000 });
        await page.reload({ waitUntil: 'load' });
        // On a slow machine the click waits for the page to finish drawing.
        await settle('[aria-busy="true"]');
        await page.getByRole('button', { name: 'Expand sidebar' }).click({ timeout: 3000 });
        await settle('[aria-busy="true"]');
      } catch (e) {
        problems.push(`the collapsed sidebar is not remembered: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (theme === 'dark' && route === '/transactions') {
      if (!READ_ONLY) await checkScrollAfterMask(page, settle, phone, problems).catch((e) => problems.push(`scroll position check stuck: ${e.message}`));
      if (phone) await checkScrollAfterReload(page, settle, problems).catch((e) => problems.push(`scroll position check stuck: ${e.message}`));
      await page.goto(baseUrl + route, { waitUntil: 'load' });
      await settle('[aria-busy="true"]');
    }
    if (phone && theme === 'dark' && ['/', '/transactions', '/settings', '/dev/components'].includes(route)) {
      const busy = route === '/dev/components' ? null : '[aria-busy="true"]';
      await checkOverlayHistory(page, route, settle, problems).catch((e) => problems.push(`overlay history check stuck: ${e.message}`));
      if (route === '/dev/components') await checkReorder(page, baseUrl).catch((e) => problems.push(`reordering by touch failed: ${e.message}`));
      await settle(busy);
      await page.goto(baseUrl + route, { waitUntil: 'load' });
      await settle(busy);
    }
    // Hierarchical Back (desktop dark on '/'): switching sections never piles up history, not even from a
    // detail page, an open fullscreen chart or with a double click: Back goes to the Overview, then leaves.
    if (!phone && theme === 'dark' && route === '/') {
      const nav = page.locator('aside nav');
      const at = async (pathname, idx) =>
        waitUntil(
          async () => {
            const now = await page.evaluate(() => ({ path: location.pathname, idx: history.state?.idx }));
            return now.path === pathname && now.idx === idx;
          },
          { timeout: 3000, interval: 30, label: `${pathname} at history position ${idx}` },
        );
      const section = (name) => nav.getByRole('link', { name, exact: true });
      try {
        for (const [name, pathname] of [['Transactions', '/transactions'], ['Overview', '/'], ['Transactions', '/transactions'], ['Holdings', '/holdings']]) {
          await section(name).click({ timeout: 3000 });
          await at(pathname, pathname === '/' ? 0 : 1);
        }
        await page.goBack();
        await at('/', 0);
        await page.getByRole('button', { name: 'Fullscreen chart' }).click({ timeout: 3000 });
        await at('/', 1);
        await section('Income & costs').evaluate((el) => {
          el.click();
          el.click();
        });
        await at('/dividends', 1);
        const security = page.locator('#folio-main a[href*="/securities/"]').first();
        await section('Overview').click();
        await at('/', 0);
        if (await security.count()) {
          await security.click({ timeout: 3000 });
          await waitUntil(() => page.evaluate(() => history.state?.idx === 1), { timeout: 3000, interval: 30, label: 'the security page' });
          await page.getByRole('button', { name: 'Fullscreen chart' }).click({ timeout: 3000 });
          await waitUntil(() => page.evaluate(() => history.state?.idx === 2), { timeout: 3000, interval: 30, label: 'its fullscreen chart' });
          await section('Trades').click();
          await at('/trades', 1);
          await page.goBack();
          await at('/', 0);
        }
        await settle('[aria-busy="true"]');
        await page.goto(baseUrl + route, { waitUntil: 'load' });
        await settle('[aria-busy="true"]');
      } catch (e) {
        problems.push(`hierarchical Back failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // Interactive touch EditableTitle check (phone dark on /data/taxonomies/:id): tapping either the
    // pencil button or the title heading must open and keep open the inline rename input.
    if (phone && theme === 'dark' && !READ_ONLY && /^\/data\/taxonomies\/(?!(?:new|import)$)[^/?]+$/.test(route)) {
      const renameInput = page.getByRole('textbox', { name: 'Rename classification' });
      const pencilBtn = page.getByRole('button', { name: 'Rename classification' });
      const cancelBtn = page.getByRole('button', { name: 'Cancel' });
      const heading = page.locator('#folio-main h1[data-page-title]');
      try {
        await pencilBtn.tap({ timeout: 3000 });
        await waitUntil(async () => (await renameInput.count()) === 1 && (await renameInput.isVisible()), {
          timeout: 3000,
          interval: 50,
          label: 'EditableTitle input to open on pencil tap',
        });
        await cancelBtn.tap({ timeout: 3000 });
        await waitUntil(async () => (await heading.count()) === 1 && (await heading.isVisible()), {
          timeout: 3000,
          interval: 50,
          label: 'EditableTitle heading to return after cancel',
        });
        await heading.tap({ timeout: 3000 });
        await waitUntil(async () => (await renameInput.count()) === 1 && (await renameInput.isVisible()), {
          timeout: 3000,
          interval: 50,
          label: 'EditableTitle input to open on heading tap',
        });
        await cancelBtn.tap({ timeout: 3000 });
        await waitUntil(async () => (await heading.count()) === 1 && (await heading.isVisible()), {
          timeout: 3000,
          interval: 50,
          label: 'EditableTitle heading to return after second cancel',
        });
      } catch (e) {
        problems.push(`mobile EditableTitle touch check failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // Interactive horizontal swipe tab check (phone dark on security detail & security maintenance):
    // swiping left/right on the tab panel switches PageTabs consistently across all tabbed pages.
    if (
      phone &&
      theme === 'dark' &&
      (/^\/securities\/[^/?]+$/.test(route) || /^\/data\/securities\/(?!new$)[^/?]+$/.test(route))
    ) {
      const tabs = page.locator('#folio-main [role="tab"]');
      const panel = page.locator('#folio-main [role="tabpanel"]').first();
      if ((await tabs.count()) >= 2 && (await panel.count()) === 1) {
        try {
          const initialTab = (await page.locator('#folio-main [role="tab"][aria-selected="true"]').first().innerText()).trim();
          const expectedNext = (await tabs.nth(1).innerText()).trim();
          const swipePanel = (fromX, toX) =>
            panel.evaluate((el, [x1, x2]) => {
              const rect = el.getBoundingClientRect();
              const y = Math.min(window.innerHeight - 40, Math.max(rect.top + 20, 200));
              const tStart = new Touch({ identifier: 1, target: el, clientX: x1, clientY: y, pageX: x1, pageY: y });
              const tEnd = new Touch({ identifier: 1, target: el, clientX: x2, clientY: y, pageX: x2, pageY: y });
              el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [tStart], changedTouches: [tStart] }));
              el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], changedTouches: [tEnd] }));
            }, [fromX, toX]);
          await swipePanel(290, 80);
          await waitUntil(
            async () => (await page.locator('#folio-main [role="tab"][aria-selected="true"]').first().innerText()).trim() === expectedNext,
            { timeout: 3000, interval: 50, label: `swipe left to select tab "${expectedNext}"` },
          );
          await swipePanel(80, 290);
          await waitUntil(
            async () => (await page.locator('#folio-main [role="tab"][aria-selected="true"]').first().innerText()).trim() === initialTab,
            { timeout: 3000, interval: 50, label: `swipe right to return to tab "${initialTab}"` },
          );
          // On /securities/:uuid, scrolling deep into the list must keep PageTabs stuck at top=48px
          // and ListHeader stuck directly underneath (~93px), and swiping to the last tab (Dividends)
          // must keep PageTabs pinned at top=48px without jumping back up to the chart.
          if (/^\/securities\/[^/?]+$/.test(route)) {
            // The end of the list, not of the page: the tabs leave with their section when the master data below is
            // long. A list shorter than the screen still has to move under the tabs.
            await page.evaluate(() => {
              const panel = document.querySelector('#folio-main [role="tabpanel"]').getBoundingClientRect();
              const tabs = document.querySelector('#folio-main .folio-sticky-tabs').getBoundingClientRect();
              window.scrollTo(0, scrollY + Math.max(panel.bottom - innerHeight, panel.top - 48 - tabs.height + 20));
            });
            await page.waitForFunction(() => {
              const tabsEl = document.querySelector('#folio-main .folio-sticky-tabs');
              return Boolean(tabsEl && Math.abs(tabsEl.getBoundingClientRect().top - 48) <= 2);
            }, undefined, { timeout: 3000 });
            const stickyCheck = await page.evaluate(() => {
              const tabsRect = document.querySelector('#folio-main .folio-sticky-tabs')?.getBoundingClientRect();
              const lhEl = document.querySelector('#folio-main [role="tabpanel"] > div');
              const lhRect = lhEl?.getBoundingClientRect();
              const panel = document.querySelector('#folio-main [role="tabpanel"]');
              const gap = Math.round(panel.getBoundingClientRect().bottom - panel.lastElementChild.getBoundingClientRect().bottom);
              return { tabsTop: tabsRect?.top ?? -1, tabsBottom: tabsRect?.bottom ?? -1, lhTop: lhRect?.top ?? -1, gap };
            });
            if (stickyCheck.gap > 24) {
              problems.push(`security detail leaves ${stickyCheck.gap}px empty between the list and the master data`);
            }
            if (Math.abs(stickyCheck.tabsTop - 48) > 2) {
              problems.push(`security detail PageTabs not sticky under top bar: top=${stickyCheck.tabsTop}`);
            }
            if (Math.abs(stickyCheck.lhTop - stickyCheck.tabsBottom) > 2) {
              problems.push(`security detail ListHeader not sticky under PageTabs: lhTop=${stickyCheck.lhTop}, tabsBottom=${stickyCheck.tabsBottom}`);
            }
            await swipePanel(290, 80);
            await waitUntil(
              async () => (await page.locator('#folio-main [role="tab"][aria-selected="true"]').first().innerText()).trim() === expectedNext,
              { timeout: 3000, interval: 50, label: `scrolled swipe left to "${expectedNext}"` },
            );
            const afterSwipeTop = await page.evaluate(() => document.querySelector('#folio-main .folio-sticky-tabs')?.getBoundingClientRect().top ?? -1);
            if (Math.abs(afterSwipeTop - 48) > 2) {
              problems.push(`security detail PageTabs jumped after swipe: top=${afterSwipeTop}`);
            }
            await swipePanel(80, 290);
            await waitUntil(
              async () => (await page.locator('#folio-main [role="tab"][aria-selected="true"]').first().innerText()).trim() === initialTab,
              { timeout: 3000, interval: 50, label: `scrolled swipe right back to "${initialTab}"` },
            );
            await page.evaluate(() => window.scrollTo(0, 0));
          }
          await settle('[aria-busy="true"]');
        } catch (e) {
          problems.push(`mobile PageTabs swipe check failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    // Sticky ListHeader check on mobile list pages (phone dark on /transactions): scrolling down must keep
    // ListHeader pinned right below the 48px top bar.
    if (phone && theme === 'dark' && route === '/transactions') {
      try {
        await page.evaluate(() => window.scrollTo(0, 400));
        const lhTop = await page.evaluate(() => {
          const lh = document.querySelector('#folio-main .max-md\\:sticky');
          return lh ? lh.getBoundingClientRect().top : -1;
        });
        if (Math.abs(lhTop - 48) > 2) {
          problems.push(`/transactions mobile ListHeader not sticky under top bar: top=${lhTop}`);
        }
        await page.evaluate(() => window.scrollTo(0, 0));
      } catch (e) {
        problems.push(`mobile sticky ListHeader check failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    // Interactive Select inert & WCAG aria-hidden-focus check (desktop dark on '/'): #root must become inert
    // ONLY while the Select menu is open (preventing aria-hidden-focus) and immediately revert to non-inert on close.
    if (!phone && theme === 'dark' && route === '/') {
      const trigger = page.getByRole('combobox', { name: 'Accounts & depots' });
      if (await trigger.count()) {
        try {
          await trigger.click({ timeout: 3000 });
          await waitUntil(async () => (await page.locator('.folio-select[data-state="open"]').count()) > 0, {
            timeout: 3000,
            interval: 50,
            label: 'Select popup to open',
          });
          const openInert = await page.evaluate(() => Boolean(document.getElementById('root')?.inert));
          if (!openInert) problems.push('open Select did not mark #root inert');
          const cutOff = await page.locator('.folio-select').evaluate((el) => {
            const viewport = el.querySelector('[data-radix-select-viewport]');
            return viewport.scrollHeight > viewport.clientHeight + 1 && viewport.nextElementSibling === null;
          });
          if (cutOff) problems.push('the open Select has more options below and does not show it');
          if (!READ_ONLY) {
            const openAxe = await new AxeBuilder({ page }).withRules(['aria-hidden-focus']).analyze();
            if (openAxe.violations.length > 0) {
              problems.push(`open Select triggered aria-hidden-focus (${openAxe.violations[0].nodes.length} node(s))`);
            }
          }
          await page.keyboard.press('Escape');
          await waitUntil(async () => (await page.locator('.folio-select[data-state="open"]').count()) === 0, {
            timeout: 3000,
            interval: 50,
            label: 'Select popup to close',
          });
          const closedInert = await page.evaluate(() => Boolean(document.getElementById('root')?.inert));
          if (closedInert) problems.push('#root stayed inert after closing Select');
        } catch (e) {
          problems.push(`interactive Select check failed: ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    }
    // The read-only pass checks write guards only; axe runs in the normal pass (the read-only notice badge differs).
    const axe = READ_ONLY ? { violations: [] } : await new AxeBuilder({ page }).withTags(AXE_TAGS).disableRules(AXE_DISABLED_RULES).analyze();
    const violations = axe.violations
      .filter((v) => BLOCKING.has(v.impact))
      .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: v.nodes[0]?.target.join(' ') }));
    results.push({ route, combo: `${viewportName}/${theme}`, problems, violations });
  }
  await context.close();
  return results;
}

/** Fast focused check on mask detail routes at 375x812 (phone) and 768x1024 (portrait tablet). */
async function checkMaskDetailHeaders(browser, baseUrl, fileId, maskRoutes) {
  if (!maskRoutes.length) return [];
  const results = [];
  for (const vp of MASK_HEADER_VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      isMobile: vp.isMobile,
      hasTouch: vp.isMobile,
      locale: 'en-US',
      colorScheme: 'light',
      reducedMotion: 'reduce',
    });
    await context.addInitScript(
      ([f]) => {
        localStorage.setItem('folio.theme', 'light');
        localStorage.setItem('folio.fileId', f);
      },
      [fileId],
    );
    const page = await context.newPage();
    let problems = [];
    page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
    const settle = settler(page);
    for (const route of maskRoutes) {
      problems = [];
      await page.goto(baseUrl + route, { waitUntil: 'load' });
      // No request is pending either while the page's own chunk still loads, so wait for its title first.
      await page.locator('#folio-main [data-page-title]').first().waitFor({ state: 'attached', timeout: 10_000 }).catch(() => {});
      await settle('[aria-busy="true"]');
      const totalTitles = await page.locator('#folio-main [data-page-title]').count();
      const visibleTitles = await page.locator('#folio-main [data-page-title]:visible').count();
      if (visibleTitles !== 1 || totalTitles !== 1) {
        problems.push(
          `mask detail header (${vp.name}): found ${visibleTitles} visible (${totalTitles} total) [data-page-title] element(s), expected exactly 1`,
        );
      }
      // On a low screen (a phone or tablet held sideways) the Save bar is in view without scrolling.
      const save = page.locator('#folio-main button[type="submit"][form]').last();
      if (await save.count()) {
        await page.setViewportSize({ width: vp.width, height: 480 });
        const bottom = await save.evaluate((el) => el.getBoundingClientRect().bottom);
        if (bottom > 480) problems.push(`save bar (${vp.name}): below the screen by ${Math.round(bottom - 480)}px`);
        await page.setViewportSize({ width: vp.width, height: vp.height });
      }
      results.push({ route, combo: vp.name, problems, violations: [] });
    }
    await context.close();
  }
  return results;
}

/**
 * "Share image" on phone and desktop: the image is there and not empty, starts without amounts at every opening,
 * can be saved and (desktop) copied, and Back only closes the sheet.
 */
async function checkShareImage(browser, baseUrl, fileId, shareRoutes) {
  const combo = async (name, viewport) => {
    const phone = name === 'phone';
    const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, locale: 'en-US', reducedMotion: 'reduce', permissions: ['clipboard-read', 'clipboard-write'] });
    await context.addInitScript(([f, view]) => {
      localStorage.setItem('folio.fileId', f);
      sessionStorage.setItem('folio.holdings.view', JSON.stringify(view));
    }, [fileId, phone ? 'donut' : 'list']);
    const page = await context.newPage();
    setTimeouts(page);
    const settle = settler(page);
    const results = [];
    for (const route of shareRoutes) {
      const problems = [];
      try {
        await page.goto(baseUrl + route, { waitUntil: 'load' });
        await settle('#folio-main [aria-busy="true"]');
        const sheet = await openShareImage(page, phone);
        if (!sheet) throw new Error('no "Share image" in the ⋯ menu');
        const preview = sheet.locator('img');
        const decoded = () =>
          preview.evaluate(async (img) => {
            await img.decode();
            const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
            const colors = new Set();
            for (let i = 0; i < data.length; i += 4 * 97) colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
            return { width: img.naturalWidth, colors: colors.size, src: img.src };
          });
        // New data draws the image again and revokes the address of the one before, so decoding can hit a gone one.
        const read = () =>
          waitUntil(
            () =>
              decoded().catch((e) => {
                if (!/EncodingError/.test(e.message)) throw e;
              }),
            { timeout: 3000, label: 'shared image to be readable' },
          );
        const hidden = await read();
        if (hidden.width !== 1080 || hidden.colors < 5) problems.push(`the image is empty or has the wrong size: ${JSON.stringify(hidden)}`);
        const amounts = sheet.getByRole('switch', { name: 'Show amounts' });
        const hasAmounts = !NO_AMOUNTS.test(route);
        if (hasAmounts) {
          if ((await amounts.getAttribute('aria-checked')) !== 'false') problems.push('amounts are not left out at first');
          await amounts.click();
          await waitUntil(async () => (await read()).src !== hidden.src, { timeout: 3000, interval: 50, label: 'the image with amounts' });
        } else if (await amounts.count()) problems.push('"Show amounts" although the image has none');
        const [download] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: 'Save' }).click()]);
        if (!/^[\p{L}\p{N}-]+-\d{4}-\d\d-\d\d\.png$/u.test(download.suggestedFilename())) problems.push(`file name: ${download.suggestedFilename()}`);
        if (!phone) {
          await sheet.getByRole('button', { name: 'Copy' }).click();
          await sheet.getByRole('button', { name: 'Copied' }).waitFor();
          const types = await page.evaluate(async () => (await navigator.clipboard.read()).flatMap((item) => item.types));
          if (!types.includes('image/png')) problems.push(`clipboard has ${types.join(', ') || 'nothing'}`);
        }
        await page.goBack();
        await sheet.waitFor({ state: 'detached' });
        if (new URL(page.url()).pathname !== new URL(baseUrl + route).pathname) problems.push(`Back left the page for ${page.url()}`);
        // Every opening starts without amounts again.
        const again = hasAmounts && (await openShareImage(page, phone));
        if (again && (await again.getByRole('switch').getAttribute('aria-checked')) !== 'false') problems.push('amounts stay shown when opened again');
      } catch (e) {
        problems.push(`share image: ${e instanceof Error ? e.message : String(e)}`);
      }
      results.push({ route, combo: `${name} share image`, problems, violations: [] });
    }
    await context.close();
    return results;
  };
  return (await Promise.all([combo('phone', { width: 390, height: 844 }), combo('desktop', { width: 1440, height: 900 })])).flat();
}

/** Phone: a search kept from the last visit does not take the focus, and the New period form names what is wrong. Nothing is written. */
async function checkPhoneInputs(browser, baseUrl, fileId) {
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const page = await context.newPage();
  setTimeouts(page);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
  try {
    await page.goto(`${baseUrl}/trades`, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Search', exact: true }).tap();
    const search = page.getByRole('searchbox');
    if (!(await search.evaluate((el) => el === document.activeElement))) problems.push('opening the search does not focus it');
    await search.fill('e');
    await page.reload({ waitUntil: 'load' });
    await search.waitFor();
    if (await search.evaluate((el) => el === document.activeElement)) problems.push('a kept search takes the focus');

    await page.goto(`${baseUrl}/performance`, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Custom period' }).tap();
    await page.getByRole('button', { name: 'New period' }).tap();
    const years = page.getByLabel('Years', { exact: true });
    await years.fill('');
    if ((await years.inputValue()) !== '') problems.push('Years cannot be emptied');
    const choose = async (type) => {
      await page.getByRole('combobox', { name: 'Type' }).tap();
      await page.getByRole('option', { name: type, exact: true }).tap();
    };
    await choose('Calendar year');
    await page.getByLabel('Year', { exact: true }).fill('20245');
    await page.getByText('Enter a year from 1901 to 9999').waitFor();
    await choose('From – to');
    await page.getByLabel('From', { exact: true }).fill('2025-06-30');
    await page.getByLabel('To', { exact: true }).fill('2025-01-01');
    await page.getByText('The end is before the start').waitFor();
    await page.goBack();
    await page.getByRole('dialog', { name: 'Period', exact: true }).waitFor().catch(() => problems.push('Back in the New period form does not lead to the list of periods'));

    // Filtering a list that is scrolled down starts at the first row of the new list.
    await page.goto(`${baseUrl}/transactions`, { waitUntil: 'load' });
    await page.locator('#folio-main li [role="button"]').first().waitFor();
    if (!(await page.evaluate(() => (scrollTo(0, 1500), scrollY)))) problems.push('the transactions fit the screen, so this check proves nothing');
    await page.getByRole('button', { name: 'Filter list' }).tap();
    await page.getByRole('dialog').getByRole('button', { name: 'Buy', exact: true }).tap();
    await page.waitForFunction(() => scrollY === 0, undefined, { timeout: 3000 }).catch(() => problems.push('a filter set further down a list does not lead to its first row'));
  } catch (e) {
    problems.push(`phone inputs: ${e.message}`);
  }
  await context.close();
  return { route: '/trades', combo: 'kept search and period form, phone', problems, violations: [] };
}

/** Earnings split by year and by month and the comparison of the years: the totals agree, and nothing scrolls sideways. */
async function checkEarningsMatrix(browser, baseUrl, fileId) {
  const { calendar } = await api(baseUrl, `/files/${encodeURIComponent(fileId)}/dividends`);
  if (calendar.years.length < 2) return [];
  const combo = async (name, viewport) => {
    const phone = name === 'phone';
    const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: name !== 'desktop', locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
    const page = await context.newPage();
    setTimeouts(page);
    const problems = [];
    let violations = [];
    page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
    const main = page.locator('#folio-main');
    const total = (value) => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
    // The calendar above shows the same totals.
    const breakdown = async () => (await main.innerText()).split('Breakdown by Security')[1]?.split('Breakdown by Account')[0] ?? '';
    const split = async (option, value) => {
      await main.getByRole('combobox', { name: 'Columns' }).click();
      await page.getByRole('option', { name: option, exact: true }).click();
      await waitUntil(async () => (await breakdown()).includes(total(value)), { timeout: 3000, interval: 50, label: `the total of "${option}"` });
      const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.folio-table-scroll')].some((el) => el.scrollWidth > el.clientWidth + 1));
      if (wide) problems.push(`"${option}" scrolls sideways`);
    };
    try {
      await page.goto(`${baseUrl}/dividends`, { waitUntil: 'load' });
      await settler(page)('[aria-busy="true"]');
      await split('By year', calendar.grandGross);
      await split(`Months ${calendar.years[1].year}`, calendar.years[1].gross);
      violations = (await new AxeBuilder({ page }).withTags(AXE_TAGS).disableRules(AXE_DISABLED_RULES).analyze()).violations
        .filter((v) => ['serious', 'critical'].includes(v.impact))
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: String(v.nodes[0].target) }));
      await main.getByRole('button', { name: 'Compare', exact: true }).click();
      await main.getByRole('img', { name: 'Years compared' }).waitFor();
    } catch (e) {
      problems.push(`earnings matrix: ${e instanceof Error ? e.message : String(e)}`);
    }
    await context.close();
    return { route: '/dividends', combo: `${name} matrix`, problems, violations };
  };
  return Promise.all([
    combo('phone', { width: 375, height: 812 }),
    combo('tablet', { width: 768, height: 1024 }),
    combo('desktop', { width: 1280, height: 900 }),
  ]);
}

/**
 * The theme follows the device until the user chooses one: right before the app's code runs (no flash), live on
 * an open page with its charts and an open shared image, and a choice from the ⋯ menu wins and survives a reload.
 */
async function checkTheme(browser, baseUrl, fileId, security) {
  const combo = async (name, viewport) => {
    const phone = name === 'phone';
    const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: phone, locale: 'en-US', colorScheme: 'dark', reducedMotion: 'reduce' });
    await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
    const page = await context.newPage();
    setTimeouts(page);
    const settle = settler(page);
    const problems = [];
    const BAR = { dark: '#0b0c0f', light: '#fbfbfa' };
    const shown = () =>
      page.evaluate(() => ({ theme: document.documentElement.className, bar: document.querySelector('meta[name="theme-color"]').content }));
    const expectTheme = (theme, when) =>
      waitUntil(async () => JSON.stringify(await shown()) === JSON.stringify({ theme, bar: BAR[theme] }), { timeout: 3000, interval: 30, label: `${theme} ${when}` });
    // Without the app's code only the inline script in index.html can set the theme.
    const expectFirstPaint = async (theme, when) => {
      await page.route('**/assets/*.js', (r) => r.abort());
      await page.reload({ waitUntil: 'load' });
      await expectTheme(theme, `before the first paint, ${when}`);
      await page.unroute('**/assets/*.js');
      await page.reload({ waitUntil: 'load' });
      await settle('[aria-busy="true"]');
      await expectTheme(theme, `after loading, ${when}`);
    };
    try {
      await page.goto(baseUrl + (security ? `/securities/${security}` : '/'), { waitUntil: 'load' });
      await expectFirstPaint('dark', 'new user on a dark device');
      await page.emulateMedia({ colorScheme: 'light' });
      await expectTheme('light', 'when the device turns light');
      await expectFirstPaint('light', 'new user on a light device');

      const sheet = security ? await openShareImage(page, phone) : null;
      if (sheet) {
        const pixels = () =>
          page.evaluate(() => [...document.querySelectorAll('#folio-main canvas')].map((c) => c.toDataURL()).join());
        const [chart, image] = [await pixels(), await sheet.locator('img').getAttribute('src')];
        await page.emulateMedia({ colorScheme: 'dark' });
        await waitUntil(async () => (await pixels()) !== chart, { timeout: 3000, interval: 50, label: 'the chart in the new theme' });
        await waitUntil(async () => (await sheet.locator('img').getAttribute('src')) !== image, { timeout: 3000, interval: 50, label: 'the shared image in the new theme' });
        await page.keyboard.press('Escape');
        await sheet.waitFor({ state: 'detached' });
        await page.emulateMedia({ colorScheme: 'light' });
      }

      await page.locator('header').getByRole('button', { name: phone ? 'More' : 'Actions', exact: true }).click();
      await page.locator('[data-action="theme"]').click();
      await page.getByRole('radio', { name: 'Dark' }).check();
      await expectTheme('dark', 'chosen on a light device');
      if (!phone) {
        // The menu entry that opened the sheet is gone by now: the keyboard goes on at the button of the menu.
        await page.keyboard.press('Escape');
        const onMenuButton = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Actions');
        await waitUntil(onMenuButton, { timeout: 3000, interval: 50, label: 'the focus back on the ⋯ button' });
      }
      await expectFirstPaint('dark', 'chosen on a light device');
    } catch (e) {
      problems.push(`theme: ${e instanceof Error ? e.message : String(e)}`);
    }
    await context.close();
    return { route: '/settings', combo: `${name} theme`, problems, violations: [] };
  };
  return Promise.all([combo('phone', VIEWPORTS.phone), combo('desktop', VIEWPORTS.desktop)]);
}

/**
 * Holdings grouped by a classification, chosen like a user does, on all three layouts: a category folds and keeps
 * its subtotal, the choice survives a reload, a search opens a folded category, nothing scrolls sideways. On desktop a row also opens in a new tab, as a link does.
 */
/**
 * The narrowest window with two panes: the divider leaves the statement or editor its minimum, and a wider
 * remembered width stays for wider windows. An unknown account says so and leads to the list.
 */
async function checkPanes(browser, baseUrl, fileId, route, storageKey) {
  const context = await browser.newContext({ viewport: { width: DESKTOP_PX, height: 768 }, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const page = await context.newPage();
  const problems = [];
  const divider = page.getByRole('separator', { name: 'Adjust width' });
  const main = () => divider.evaluate((el) => el.parentElement.nextElementSibling.offsetWidth);
  const remembered = () => page.evaluate((key) => localStorage.getItem(key), storageKey);
  try {
    await page.goto(baseUrl + route, { waitUntil: 'load' });
    await divider.focus();
    for (let i = 0; i < 20; i++) await page.keyboard.press('ArrowRight');
    if ((await main()) < 360) problems.push(`the divider leaves the main pane only ${await main()}px`);
    await page.evaluate((key) => localStorage.setItem(key, '640'), storageKey);
    await page.reload({ waitUntil: 'load' });
    await divider.focus();
    await page.keyboard.press('ArrowRight');
    if ((await main()) < 360) problems.push(`a remembered width leaves the main pane only ${await main()}px`);
    if ((await remembered()) !== '640') problems.push(`the remembered width 640 became ${await remembered()}`);
    await page.setViewportSize({ width: 1440, height: 900 });
    await waitUntil(async () => (await divider.getAttribute('aria-valuenow')) === '640', { timeout: 3000, interval: 50, label: 'the remembered width in a wide window' });
    if (route === '/accounts') {
      await page.goto(`${baseUrl}/accounts/unknown`, { waitUntil: 'load' });
      await page.getByText('This account or depot no longer exists').waitFor({ timeout: 5000 });
      await page.getByRole('button', { name: 'To the list' }).click();
      await page.waitForURL((url) => !url.pathname.endsWith('/unknown'), { timeout: 3000 });
    }
  } catch (error) {
    problems.push(`stuck: ${String(error.message ?? error).split('\n')[0]}`);
  }
  await context.close();
  return [{ route, combo: 'panes', problems, violations: [] }];
}

async function checkGroupedHoldings(browser, baseUrl, fileId) {
  const combo = async (name, viewport) => {
    const phone = name === 'phone';
    const context = await browser.newContext({ viewport, isMobile: phone, hasTouch: name !== 'desktop', locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
    const page = await context.newPage();
    setTimeouts(page);
    const settle = settler(page);
    const problems = [];
    let violations = [];
    page.on('console', (m) => m.type() === 'error' && problems.push(`console: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
    const main = page.locator('#folio-main');
    const groups = main.locator('[role="button"][aria-expanded]');
    const positions = main.locator('[role="link"]');
    try {
      await page.goto(`${baseUrl}/holdings`, { waitUntil: 'load' });
      await settle('[aria-busy="true"]');
      await main.getByRole('button', { name: 'Group', exact: true }).click();
      await page.getByRole('option').nth(1).click();
      await groups.first().waitFor();
      const all = await positions.count();
      const title = await groups.first().innerText();
      const first = (await positions.first().innerText()).split('\n').find((line) => line.trim().length > 3).trim();
      await groups.first().click();
      await waitUntil(async () => (await positions.count()) < all, { timeout: 3000, interval: 50, label: 'the category to fold' });
      if ((await groups.first().innerText()) !== title) problems.push('a folded category shows other figures');
      await page.reload({ waitUntil: 'load' });
      await groups.first().waitFor();
      if ((await groups.first().getAttribute('aria-expanded')) !== 'false') problems.push('the folded category is open after a reload');
      violations = (await new AxeBuilder({ page }).withTags(AXE_TAGS).disableRules(AXE_DISABLED_RULES).analyze()).violations
        .filter((v) => ['serious', 'critical'].includes(v.impact))
        .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: String(v.nodes[0].target) }));
      const wide = await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.folio-table-scroll')].some((el) => el.scrollWidth > el.clientWidth + 1));
      if (wide) problems.push('scrolls sideways');
      if (phone) await main.getByRole('button', { name: 'Search', exact: true }).click();
      await main.getByRole('searchbox').fill(first);
      const row = positions.filter({ hasText: first }).first();
      await row.waitFor();
      if (name === 'desktop') {
        const ways = {
          'Ctrl+click': () => row.click({ modifiers: ['Control'] }),
          'middle click': () => row.click({ button: 'middle' }),
          'Ctrl+Enter': () => row.press('Control+Enter'),
        };
        for (const [way, act] of Object.entries(ways)) {
          const [tab] = await Promise.all([context.waitForEvent('page', { timeout: 5000 }), act()]);
          await tab.waitForURL(/\/(securities|accounts)\/[^/]+$/, { waitUntil: 'commit' });
          await tab.close();
          if (new URL(page.url()).pathname !== '/holdings') problems.push(`${way} on a row leaves the list`);
        }
      }
    } catch (e) {
      problems.push(`grouped holdings: ${e instanceof Error ? e.message : String(e)}`);
    }
    await context.close();
    return { route: '/holdings', combo: `${name} grouped`, problems, violations };
  };
  return Promise.all([
    combo('phone', { width: 375, height: 812 }),
    combo('tablet', { width: 768, height: 1024 }),
    combo('desktop', { width: 1280, height: 900 }),
  ]);
}

/**
 * Tablet shell (768 px, the narrowest table layout): navigation through the drawer instead of a sidebar, no
 * table or page wider than the screen, the fullscreen chart over the whole window. At 1024 px the sidebar is
 * back and an open drawer is closed.
 */
async function checkTabletShell(browser, baseUrl, fileId, navRoutes) {
  if (!navRoutes.length) return [];
  const results = [];
  const width = BREAKPOINT_REM.tablet * 16;
  const context = await browser.newContext({ viewport: { width, height: 1024 }, hasTouch: true, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript(([f]) => {
    localStorage.setItem('folio.fileId', f);
    localStorage.setItem('folio.amounts-hidden', 'true');
  }, [fileId]);
  // Two files, for the switcher: with it and the eye of hidden amounts the top bar is at its fullest.
  await context.route(/\/api\/v1\/files$/, async (route) => {
    const response = await route.fetch();
    const { files, locked } = await response.json();
    await route.fulfill({ response, json: { files: [...files, { ...files[0], id: 'second' }], locked } });
  });
  const page = await context.newPage();
  const sidebar = page.locator('aside:has(nav)');
  const menu = page.getByRole('button', { name: 'Open navigation menu' });
  const drawer = page.locator('#folio-mobile-nav-drawer');
  const drawerIs = (open) =>
    waitUntil(async () => (await drawer.getAttribute('aria-modal')) === String(open), { timeout: 3000, interval: 50, label: `the drawer to ${open ? 'open' : 'close'}` });
  const sheet = page.locator('.folio-sheet');
  for (const route of navRoutes) {
    const problems = [];
    try {
      await page.goto(baseUrl + route, { waitUntil: 'networkidle' });
      await page.waitForFunction(() => document.querySelector('#folio-main') && !document.querySelector('[aria-busy="true"]'), undefined, { timeout: 10_000 });
      if (await sidebar.isVisible()) problems.push('permanent sidebar below the desktop width');
      const wide = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll('.folio-table-scroll')]
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => `${el.className || 'page'} by ${el.scrollWidth - el.clientWidth}px`),
      );
      if (wide.length) problems.push(`scrolls sideways: ${wide.join(', ')}`);
      // Long names of the chosen file, account and category must not push the buttons after them out of the bar.
      const outside = await page.locator('header').evaluate((bar) => {
        for (const name of bar.querySelectorAll('[role="combobox"] > span:first-child, [aria-haspopup="dialog"] > .truncate')) name.textContent = 'A name that is far too long for this bar';
        const room = bar.clientWidth - parseFloat(getComputedStyle(bar).paddingRight) + 1;
        return [...bar.querySelectorAll('button, a')].filter((el) => el.offsetWidth && el.getBoundingClientRect().right > room).map((el) => el.getAttribute('aria-label') ?? el.textContent);
      });
      if (outside.length) problems.push(`top bar buttons beyond its right end: ${outside.join(', ')}`);
      const bare = await page.locator('tr[role="link"]').evaluateAll((rows) => rows.filter((row) => !row.closest('table.table-fixed') && !row.querySelector('.lucide-chevron-right')).length);
      if (bare) problems.push(`${bare} row(s) that open a page have no chevron`);
      if (route === '/activity') {
        // A count that loads in the first tab moves the second one; the line below it moves along.
        await page.getByRole('tab').nth(1).click();
        const lineOffset = () =>
          page.getByRole('tablist').evaluate((list) => {
            const [line, tab] = ['.folio-tabs-indicator', '[aria-selected="true"]'].map((s) => list.querySelector(s).getBoundingClientRect());
            return Math.max(Math.abs(line.left - tab.left), Math.abs(line.right - tab.right));
          });
        await page.getByRole('tab').first().evaluate((tab) => tab.append(' 12345'));
        await waitUntil(async () => (await lineOffset()) <= 1, { timeout: 2000, interval: 50, label: 'x' }).catch(async () =>
          problems.push(`line below the tab is ${Math.round(await lineOffset())}px off after the tab before it grew`),
        );
      }
      if (route === '/activity' && !READ_ONLY) {
        // A low window with every group of the sidebar open: the entry of the open page shows, and scrolling away stays possible.
        const low = await context.newPage();
        await low.addInitScript(() => localStorage.setItem('folio.nav.closedSections', '[]'));
        await low.setViewportSize({ width: 1280, height: 600 });
        await low.goto(baseUrl + '/data/files', { waitUntil: 'networkidle' });
        const nav = low.locator('aside nav');
        const shows = () =>
          nav.evaluate((el) => {
            const [box, entry] = [el, el.querySelector('a[aria-current="page"]')].map((x) => x.getBoundingClientRect());
            return entry.top >= box.top - 1 && entry.bottom <= box.bottom + 1;
          });
        if (!(await shows())) problems.push('the sidebar entry of the open page is scrolled out of view on a low window');
        await nav.evaluate((el) => el.scrollTo(0, 0));
        await low.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
        if (await nav.evaluate((el) => el.scrollTop)) problems.push('the sidebar scrolls back by itself');
        await low.getByRole('link', { name: 'Overview' }).first().click();
        await low.waitForURL(baseUrl + '/');
        // The address changes a moment before the page does.
        await waitUntil(shows, { timeout: 2000, interval: 50, label: 'x' }).catch(() => problems.push('the sidebar entry is out of view after changing the page'));
        if (await low.evaluate(() => scrollY)) problems.push('showing the sidebar entry scrolled the page');
        await low.close();
      }
      if (route === '/performance') {
        // The legend of the wealth chart switches its lines; the choice survives a reload.
        const legend = page.getByRole('group', { name: 'Lines in the chart' });
        const pressed = () => legend.locator('button[aria-pressed="true"]').allTextContents().then((names) => names.join(', '));
        const isOn = (name) => legend.getByRole('button', { name, pressed: true }).waitFor({ timeout: 5000 });
        // A file without holdings has no chart.
        if (await legend.count()) {
          await isOn('Gain');
          if ((await pressed()) !== 'Total value, Invested capital, Gain') problems.push(`the wealth chart starts with: ${await pressed()}`);
          await legend.getByRole('button', { name: 'Taxes' }).click();
          await legend.getByRole('button', { name: 'Invested capital' }).click();
          await isOn('Taxes');
          await page.reload({ waitUntil: 'networkidle' });
          await isOn('Taxes');
          if ((await pressed()) !== 'Total value, Gain, Taxes') problems.push(`the wealth chart forgot its lines on a reload: ${await pressed()}`);
        }
        const line = page.locator('#folio-main li > button[aria-expanded]').first();
        if (await line.count()) {
          if ((await line.getAttribute('aria-expanded')) === 'false') await line.click();
          const ends = await line.evaluate((button) => [button, ...button.parentElement.querySelectorAll(':scope > ul > li > *')].map((row) => Math.round([...row.children].findLast((c) => c.textContent).getBoundingClientRect().right)));
          if (new Set(ends).size > 1) problems.push(`amounts of an unfolded line end at different edges: ${ends.join(', ')}`);
        }
      }
      if (route === '/' && !READ_ONLY) {
        await page.getByRole('button', { name: 'Import' }).first().click();
        const dialog = page.getByRole('dialog');
        await dialog.waitFor({ timeout: 5000 });
        const left = await dialog.evaluate((el) => el.getBoundingClientRect().left);
        if (left < 12) problems.push(`the import dialog starts ${Math.round(left)}px from the edge of the screen`);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'detached', timeout: 5000 });
      }
      if (route === '/watchlists') {
        // Phones have the title in the top bar: a page without any watchlist starts right below it.
        const phone = await context.newPage();
        await phone.setViewportSize({ width: 390, height: 800 });
        await phone.route(/\/watchlists(\?|$)/, (r) => (r.request().resourceType() === 'document' ? r.continue() : r.fulfill({ json: { watchlists: [] } })));
        await phone.goto(baseUrl + route, { waitUntil: 'networkidle' });
        const empty = phone.getByText('No watchlist yet');
        await empty.waitFor({ timeout: 5000 });
        const gap = await empty.evaluate((el) => {
          let card = el;
          while (!card.className.includes?.('overflow-clip')) card = card.parentElement;
          return card.getBoundingClientRect().top - document.querySelector('header').getBoundingClientRect().bottom;
        });
        if (gap > 1) problems.push(`${Math.round(gap)}px of empty strip above the empty watchlist on phones`);
        await phone.close();
      }
      if (route === '/') {
        const expand = page.getByRole('button', { name: 'Fullscreen chart' });
        if (await expand.count()) {
          await expand.click({ timeout: 3000 });
          const box = await page.getByRole('dialog').filter({ has: page.locator('canvas') }).boundingBox({ timeout: 3000 });
          if (box.x !== 0 || box.y !== 0 || box.width < width || box.height < 1024) problems.push(`fullscreen chart does not cover the window: ${JSON.stringify(box)}`);
          // Escape closes the top-most overlay only.
          const close = page.getByRole('button', { name: 'Close fullscreen' });
          await page.getByRole('dialog').getByRole('button', { name: 'Custom period' }).click({ timeout: 3000 });
          await sheet.waitFor({ timeout: 3000 });
          await page.keyboard.press('Escape');
          await sheet.waitFor({ state: 'detached', timeout: 3000 });
          if (!(await close.count())) problems.push('Escape closed the fullscreen chart together with the sheet on top of it');
          else await page.keyboard.press('Escape');
          await close.waitFor({ state: 'detached', timeout: 3000 });
        }
        await menu.click({ timeout: 3000 });
        await drawerIs(true);
        const low = await drawer.locator('[data-section] > :is(button, a)').evaluateAll((l) => l.map((b) => b.offsetHeight).filter((h) => h < 44));
        if (low.length) problems.push(`buttons and links in the drawer lower than 44px: ${low.join(', ')}`);
        await drawer.getByRole('link', { name: 'Holdings' }).click({ timeout: 3000 });
        await drawerIs(false);
        await page.waitForURL('**/holdings', { timeout: 3000 });
        await menu.click({ timeout: 3000 });
        await drawerIs(true);
        await page.setViewportSize({ width: DESKTOP_PX, height: 768 });
        await drawerIs(false);
        if (!(await sidebar.isVisible())) problems.push('no sidebar at the desktop width');
        if (await menu.isVisible()) problems.push('menu button next to the permanent sidebar');
        await page.setViewportSize({ width, height: 1024 });
      }
      if (route === '/watchlists') {
        const switcher = page.getByRole('button', { name: 'Switch watchlist' });
        if (await switcher.count()) {
          await switcher.click({ timeout: 3000 });
          await sheet.getByRole('listitem').first().waitFor({ timeout: 3000 });
        }
      }
    } catch (e) {
      problems.push(`tablet shell check failed: ${e instanceof Error ? e.message : String(e)}`);
    }
    results.push({ route, combo: `tablet-${width}`, problems, violations: [] });
  }
  await context.close();
  return results;
}

/**
 * "New security" on a phone, with a mocked search and nothing written: from a watchlist through venue and
 * quote source back to that watchlist, from a booking mask and from an import and back, and a security whose
 * currency nobody states.
 */
/**
 * Arranging tiles under real input: a finger on the handle of the phone's list and of the tablet's grid, the
 * mouse anywhere on a tile, the arrow keys; then Undo after removing one, Discard, and a figure found by the
 * search. Nothing is saved.
 */
async function checkDashboardEditor(browser, baseUrl, fileId, id) {
  const combo = async (name, viewport, touch) => {
    const context = await browser.newContext({ viewport, isMobile: name === 'phone', hasTouch: touch, locale: 'en-US', reducedMotion: 'reduce' });
    await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
    const page = await context.newPage();
    setTimeouts(page);
    const problems = [];
    let conflict = false;
    page.on('console', (m) => m.type() === 'error' && !(conflict && m.text().includes('409')) && problems.push(`console: ${m.text()}`));
    page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
    const items = page.getByRole('list', { name: 'Tiles' }).getByRole('listitem');
    const handle = (i) => items.nth(i).getByRole('button').first();
    const order = () => items.getByRole('button', { name: /^Move / }).evaluateAll((l) => l.map((b) => b.getAttribute('aria-label')));
    const expectOrder = async (what, expected) => {
      const actual = await order();
      if (JSON.stringify(actual) !== JSON.stringify(expected)) problems.push(`${what}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    };
    const drag = async (from, to) => {
      if (!touch) {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 8 });
        await page.mouse.up();
        return;
      }
      const cdp = await context.newCDPSession(page);
      const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
      await send('touchStart', [from]);
      for (let i = 1; i <= 8; i++) await send('touchMove', [{ x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 }]);
      await send('touchEnd', []);
    };
    const middle = async (locator) => {
      const box = await locator.boundingBox();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    try {
      await page.goto(`${baseUrl}/data/dashboards/edit/${id}`, { waitUntil: 'load' });
      await items.first().waitFor();
      const start = await order();
      const first = await items.first().boundingBox();
      await drag(await middle(touch ? handle(3) : items.nth(3).getByRole('button').last()), { x: first.x + 5, y: first.y + 5 });
      const dragged = [start[3], ...start.slice(0, 3), ...start.slice(4)];
      await expectOrder('dragged the fourth tile to the front', dragged);
      if (touch) {
        // A real tap: a mouse click would hide a drag by finger that swallows the presses after it.
        // More than once: Chrome itself may take the first one for the end of the drag.
        const opens = async () => {
          if (/\/tile\//.test(page.url())) return true;
          await items.first().getByRole('button').last().tap({ timeout: 1000 }).catch(() => undefined);
          return false;
        };
        await waitUntil(opens, { timeout: 3000, interval: 300, label: 'the settings of a tile tapped after a drag' });
        await page.getByRole('button', { name: 'Done' }).click();
        await items.first().waitFor();
      }
      await handle(0).press('ArrowDown');
      await expectOrder('moved it back one place by keyboard', [dragged[1], dragged[0], ...dragged.slice(2)]);
      await items.first().getByRole('button').last().click();
      await page.getByRole('button', { name: 'Remove tile' }).click();
      await expectOrder('removed the first tile', [dragged[0], ...dragged.slice(2)]);
      await page.getByRole('button', { name: 'Undo' }).click();
      await expectOrder('brought it back', [dragged[1], dragged[0], ...dragged.slice(2)]);
      await page.getByRole('button', { name: 'Discard' }).click();
      await expectOrder('discarded', start);
      // The search finds a single figure and adds the tile set up with it.
      await page.getByRole('button', { name: 'Add tile' }).click();
      await page.getByRole('searchbox', { name: 'Search tiles and figures…' }).fill('sharpe');
      await page.getByRole('button', { name: /^Sharpe ratio/ }).click();
      if (name !== 'desktop') await page.getByRole('button', { name: 'Done' }).click();
      await expectOrder('added a figure found by its name', [...start, 'Move Sharpe ratio (arrow keys)']);
      await page.getByRole('button', { name: 'Discard' }).click();
      if (name === 'desktop') {
        // A tile's settings become a page of their own when the window gets narrow: Back leads to the arrangement.
        await items.first().getByRole('button').last().click();
        await page.waitForURL('**/tile/*');
        await page.setViewportSize({ width: 900, height: 1100 });
        await page.getByRole('button', { name: 'Done' }).waitFor();
        await page.goBack();
        await page.waitForURL(`**/data/dashboards/edit/${id}`);
        // Deleted elsewhere: the unsaved work stays, and saving creates the dashboard again. Answered here, nothing is written.
        let stored = null;
        await context.route(/\/files\/[^/]+\/dashboards$/, async (route) => {
          if (route.request().method() === 'PUT') {
            if (!conflict) {
              conflict = true;
              return route.fulfill({ status: 409, contentType: 'application/problem+json', json: { status: 409, title: 'Conflict', detail: 'changed', code: 'dashboards-changed' } });
            }
            stored = { fileId, version: 'e2e', periods: [], dashboards: route.request().postDataJSON().dashboards };
            return route.fulfill({ json: stored });
          }
          const response = await route.fetch();
          const list = await response.json();
          return route.fulfill({ response, json: stored ?? { ...list, dashboards: list.dashboards.filter((d) => d.id !== id) } });
        });
        await handle(0).press('ArrowDown');
        await page.getByRole('button', { name: 'Save' }).click();
        await page.getByRole('button', { name: 'Reload' }).click();
        await page.getByText('This dashboard has been deleted in the meantime.').waitFor();
        // Until it takes: a second press right after the first one counts as a double click.
        const saved = async () => {
          if (new URL(page.url()).pathname === `/dashboards/${id}`) return true;
          await page.getByRole('button', { name: 'Save' }).click({ timeout: 1000 }).catch(() => undefined);
          return false;
        };
        await waitUntil(saved, { interval: 300, label: 'the dashboard created again' });
        if (!stored?.dashboards.some((d) => d.id === id)) problems.push('saving a dashboard deleted elsewhere did not send it');
      }
    } catch (e) {
      problems.push(`dashboard editor: ${e.message}`);
    }
    await context.close();
    return { route: '/data/dashboards/edit/:id', combo: `${name} arranging`, problems, violations: [] };
  };
  return Promise.all([
    combo('phone', { width: 375, height: 812 }, true),
    combo('tablet', { width: 768, height: 1024 }, true),
    combo('desktop', { width: 1280, height: 900 }, false),
  ]);
}

/**
 * The arrow of a tile opens the page on what the tile shows, not on what the app was left at: classification,
 * tab, filter and period. The dashboard is mocked, nothing is written.
 */
async function checkTileLinks(browser, baseUrl, fileId, depot) {
  const { taxonomies } = await api(baseUrl, `/files/${fileId}/taxonomies`);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const page = await context.newPage();
  setTimeouts(page);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
  const tile = (type, more) => ({ id: type, type, width: 6, title: type, period: null, filter: null, options: {}, ...more });
  const dashboard = (widgets) => ({ id: 'links', name: 'Links', period: null, filter: null, widgets });
  const classification = page.getByRole('combobox', { name: 'Taxonomy', exact: true });
  let widgets = [];
  await context.route(/\/files\/[^/]+\/dashboards$/, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), dashboards: [dashboard(widgets)] } });
  });
  const follow = async (name) => {
    await page.goto(`${baseUrl}/dashboards/links`, { waitUntil: 'load' });
    await page.getByRole('link', { name: `Open the page for ${name}`, exact: true }).click();
    // The params are taken over, then gone.
    await page.waitForURL((url) => !url.pathname.startsWith('/dashboards') && !/taxonomy=|period=|filter=/.test(url.search));
  };
  try {
    for (const { id, name } of taxonomies) {
      widgets = [tile('rebalancing', { options: { taxonomy: id } }), tile('allocation', { options: { taxonomy: id } })];
      for (const type of ['rebalancing', 'allocation']) {
        await follow(type);
        await classification.filter({ hasText: name }).waitFor();
        if ((new URL(page.url()).searchParams.get('tab') === 'rebalancing') !== (type === 'rebalancing')) problems.push(`${type}: opened ${page.url()}`);
      }
    }
    widgets = [tile('calculation', { period: '3Y', filter: depot })];
    const loaded = page.waitForRequest((r) => {
      const url = new URL(r.url());
      return url.pathname.endsWith('/performance/securities') && url.searchParams.get('filter') === depot && url.searchParams.has('from');
    });
    await follow('calculation');
    await loaded;
    await page.getByRole('button', { name: '3Y', exact: true, pressed: true }).waitFor();
    // Figures of the last day only: a period of their own, stored earlier, neither shows nor counts.
    widgets = [tile('holdingGroups', { period: '1M' }), tile('kpi', { period: 'Y2024', options: { metric: 'dayChange' } }), tile('calculation', { period: '1M' })];
    const overviews = [];
    page.on('request', (r) => r.url().includes('/overview?') && overviews.push(new URL(r.url()).searchParams.get('to')));
    await page.goto(`${baseUrl}/dashboards/links`, { waitUntil: 'load' });
    const badges = (name) => page.getByRole('region', { name, exact: true }).getByText(/^(1M|2024)$/);
    await badges('calculation').waitFor();
    for (const name of ['holdingGroups', 'kpi']) {
      await page.getByRole('region', { name, exact: true }).locator('[data-value], button, a, p').first().waitFor();
      if ((await badges(name).count()) > 0) problems.push(`${name}: shows the badge of a period it does not offer`);
    }
    if (overviews.some((to) => to?.startsWith('2024'))) problems.push('Last change follows a period it does not offer');
  } catch (e) {
    problems.push(`tile links: ${e.message}`);
  }
  await context.close();
  return { route: '/dashboards/:id', combo: 'tile links, desktop', problems, violations: [] };
}

/** The search and the choice step on a wide screen, where the mask is sticky next to a list that can be longer. */
async function checkNewSecurityDesktop(browser, baseUrl, fileId, created) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 640 }, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  await mockSearch(context, { created });
  const page = await context.newPage();
  setTimeouts(page);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
  const main = page.locator('#folio-main');
  const rows = main.getByRole('link').filter({ hasText: BAYER.isin });
  const box = main.getByRole('searchbox', { name: 'Name, ISIN, ticker' });
  /** Holds back the first request that matches; the returned function lets it through. */
  const hold = async (matches) => {
    let open;
    const gate = new Promise((resolve) => (open = resolve));
    let used = false;
    await context.route(/\/search\/securities\?/, async (route) => {
      if (!used && matches(new URL(route.request().url()).searchParams)) {
        used = true;
        await gate;
      }
      // The page may have cancelled the request by now.
      await route.fallback().catch(() => {});
    });
    return open;
  };
  try {
    const moreAnswers = await hold((q) => q.get('q') === 'bayer' && q.get('answered') === '2');
    await page.goto(`${baseUrl}/data/securities/new`, { waitUntil: 'load' });
    await box.fill('bayer');
    await rows.first().click();
    const create = page.getByRole('button', { name: 'Create', exact: true });
    await create.waitFor();
    const files = page.getByRole('combobox', { name: 'Portfolio file' });
    if ((await files.count()) && (await files.isDisabled())) problems.push('file switcher locked although nothing was entered');
    await page.goBack();
    moreAnswers();
    await main.getByText('2 results', { exact: true }).waitFor();

    const firstAnswer = await hold((q) => q.get('q') === 'yahoo');
    await box.fill('yahoo');
    await rows.first().waitFor({ state: 'detached' });
    if (!(await main.getByText(BAYER.name, { exact: true }).first().isVisible())) problems.push('the hits of the last search are gone before the next ones are there');
    firstAnswer();
    await main.getByRole('link').filter({ hasText: WITHOUT_CURRENCY.name }).waitFor();

    await page.goto(`${baseUrl}/data/securities/new/${BAYER.key}?q=bayer`, { waitUntil: 'load' });
    await page.getByRole('button', { name: '7 more venues' }).click();
    // As in a file with many securities.
    await page.addStyleTag({ content: '#folio-main div:has(> .lg\\:sticky) { min-height: 4000px }' });
    await context.route(/\/api\/v1\/files\/[^/]+\/changes(\?|$)/, (route) => route.abort(), { times: 1 });
    await create.click();
    const alert = main.getByRole('alert');
    await alert.waitFor();
    const error = await alert.boundingBox();
    const bar = await create.boundingBox();
    if (error.y < 0 || error.y + error.height > bar.y) problems.push(`error of a failed Create is hidden: ${error.y} to ${error.y + error.height}, buttons at ${bar.y}`);

    await page.getByRole('button', { name: 'Create by hand' }).click();
    const name = await page.getByRole('textbox', { name: 'Name', exact: true }).inputValue();
    const isin = await page.getByRole('textbox', { name: 'ISIN', exact: true }).inputValue();
    if (name !== BAYER.name || isin !== BAYER.isin) problems.push(`by hand starts with "${name}" and "${isin}"`);
  } catch (e) {
    problems.push(`new security, desktop: ${e.message}`);
  }
  await context.close();
  return { route: '/data/securities/new', combo: 'mocked search, desktop', problems, violations: [] };
}

/** A draft never overwrites a newer value unasked: a plan is changed behind the open mask, then saved there. */
async function checkStaleDraft(browser, baseUrl, fileId, plan) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const page = await context.newPage();
  setTimeouts(page);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
  const note = page.getByLabel('Note');
  const notice = page.getByText('This was changed elsewhere since you began editing.');
  const press = (name) => page.getByRole('button', { name, exact: true }).click();
  const elsewhere = (input) => change(baseUrl, fileId, [{ op: 'plan.update', input: { name: plan, ...input } }]);
  const expectStored = async (what, expected) => {
    const { note: actual } = (await api(baseUrl, `/files/${fileId}/plans`)).plans.find((p) => p.name === plan);
    if (actual !== expected) problems.push(`${what}: the stored note is ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  };
  // Opened anew for each step: a button drops a second press right after the first.
  const edit = async (text) => {
    await page.goto(`${baseUrl}/data/plans/edit/${encodeURIComponent(plan)}`, { waitUntil: 'load' });
    await note.fill(text);
  };
  const saved = () => page.getByRole('button', { name: 'Discard', exact: true }).waitFor({ state: 'detached' });
  let step;
  try {
    step = 'Save over a newer note';
    await edit('mine');
    await elsewhere({ note: 'theirs' });
    await press('Save');
    await notice.waitFor();
    await expectStored('saved over a newer note', 'theirs');
    step = 'Reload';
    await press('Reload');
    await saved();
    if ((await note.inputValue()) !== 'theirs') problems.push('Reload did not show the stored note');
    step = 'Save after another field was changed';
    await edit('mine');
    await elsewhere({ amount: 251 });
    await press('Save');
    await saved();
    await expectStored('saved after another field was changed', 'mine');
    step = 'Save anyway';
    await edit('mine again');
    await elsewhere({ note: 'theirs again' });
    await press('Save');
    await press('Save anyway');
    await saved();
    await expectStored('Save anyway', 'mine again');
  } catch (e) {
    problems.push(`stale draft check stuck at "${step}": ${e.message}`);
  }
  await context.close();
  return { route: '/data/plans/edit/:id', combo: 'changed elsewhere', problems, violations: [] };
}

/** What was typed into a mask for something new is there after Back and Forward, and gone after Cancel, also without a page before it. */
async function checkNewDrafts(browser, baseUrl, fileId, lists) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const page = await context.newPage();
  setTimeouts(page);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
  const name = page.getByLabel('Name', { exact: true });
  for (const list of lists) {
    let step = 'type a name';
    try {
      // Some lists replace their history entry, so Back leaves them: a page has to come before.
      await page.goto(`${baseUrl}/settings`, { waitUntil: 'load' });
      await page.goto(`${baseUrl}${list}`, { waitUntil: 'load' });
      await page.getByRole('button', { name: /^New / }).first().click();
      const original = await name.inputValue();
      await name.fill('Half typed');
      step = 'Back and Forward';
      await page.goBack();
      await name.waitFor({ state: 'detached' });
      await page.goForward();
      await name.waitFor();
      if ((await name.inputValue()) !== 'Half typed') problems.push(`${list}: Back lost what was typed`);
      step = 'Cancel after opening the mask by its address';
      const mask = await context.newPage();
      setTimeouts(mask);
      await mask.goto(`${baseUrl}${list}/new`, { waitUntil: 'load' });
      await mask.getByLabel('Name', { exact: true }).fill('Half typed');
      await mask.getByRole('button', { name: 'Cancel', exact: true }).click();
      await mask.waitForURL((url) => url.pathname === list);
      await mask.getByRole('button', { name: /^New / }).first().click();
      if ((await mask.getByLabel('Name', { exact: true }).inputValue()) !== original) problems.push(`${list}: Cancel kept what was typed`);
      await mask.close();
    } catch (e) {
      problems.push(`${list}: stuck at "${step}": ${e.message}`);
    }
  }
  await context.close();
  return { route: '/data/*/new', combo: 'draft of something new', problems, violations: [] };
}

/**
 * Lists with many columns: the name stays in view while they scroll sideways. A security opened from the wide list
 * leaves one value beside it, and Back returns to the list; Back closes an open account before it leaves the page.
 */
async function checkWideLists(browser, baseUrl, fileId) {
  const problems = [];
  for (const [width, height, split] of [[1280, 900, true], [820, 1100, false]]) {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'en-US', reducedMotion: 'reduce' });
    context.setDefaultTimeout(5000);
    await context.addInitScript((f) => {
      localStorage.setItem('folio.fileId', f);
      const columns = ['price', 'allTimeHigh', 'limit', 'limitDistance', 'change:1D', 'change:1W', 'change:1M', 'change:3M', 'change:6M', 'change:YTD', 'change:1Y', 'change:3Y', 'wkn', 'currency'];
      for (const list of ['holdings', 'data.securities']) localStorage.setItem(`folio.${list}.columns`, JSON.stringify(columns));
    }, fileId);
    const page = await context.newPage();
    const report = (problem) => problems.push(`${width} px: ${problem}`);
    page.on('pageerror', (e) => report(`exception: ${e.message}`));
    const rows = page.locator('#folio-main tbody tr[tabindex="0"]');
    const heads = page.locator('#folio-main thead th');
    let step;
    try {
      for (const route of ['/holdings', '/data/securities']) {
        step = `scroll ${route}`;
        await page.goto(baseUrl + route, { waitUntil: 'load' });
        await rows.first().waitFor();
        const scroller = page.locator('.folio-table-scroll').filter({ has: page.locator('tbody tr[tabindex="0"]') }).first();
        // It gets wide once the prices have arrived.
        await waitUntil(() => scroller.evaluate((el) => { el.scrollLeft = 200; return el.scrollLeft > 100; }), { label: 'more columns than fit' });
        await waitUntil(() => rows.first().locator('td').first().evaluate((td) => getComputedStyle(td, '::after').width === '1px'), { label: 'the edge of the name column' });
        const name = await rows.first().locator('td').first().evaluate((td) => {
          const table = td.closest('.folio-table-scroll');
          return { offset: td.getBoundingClientRect().left - table.getBoundingClientRect().left, background: getComputedStyle(td).backgroundColor };
        });
        if (Math.abs(name.offset) > 1) report(`${route}: the name column scrolls away (${name.offset} px)`);
        if (/rgba|transparent/.test(name.background)) report(`${route}: the name column lets the others show through (${name.background})`);
      }
      step = 'open a security and go back';
      await rows.first().click();
      await page.getByLabel('ISIN', { exact: true }).waitFor();
      if (split && (await heads.count()) > 3) report(`${await heads.count()} columns beside an open security`);
      await page.goBack();
      await waitUntil(async () => (await heads.count()) > 5, { label: 'the wide list' });
      step = 'open an account and go back';
      await page.goto(`${baseUrl}/data/accounts`, { waitUntil: 'load' });
      await page.locator('#folio-main button[aria-expanded="false"]').first().click();
      await page.waitForURL(/\/data\/accounts\/./);
      await page.goBack();
      await page.waitForURL(`${baseUrl}/data/accounts`);
      await page.goForward();
      await page.locator('#folio-main button[aria-expanded="true"]').first().click();
      await page.waitForURL(`${baseUrl}/data/accounts`);
      await page.goBack();
      await page.waitForURL(`${baseUrl}/data/securities`);
    } catch (e) {
      report(`stuck at "${step}": ${e.message}`);
    }
    await context.close();
  }
  return { route: '/data/securities', combo: 'many columns, Back', problems, violations: [] };
}

/**
 * A password protected file: locked in the switcher, opened with its password there, locked again once its password
 * changes outside Folio: then, and after a new start, Folio asks for it and shows no other file unasked. Locked, it can
 * be downloaded and deleted. The browser keeps no password.
 */
async function checkLockedFile(browser, baseUrl, fileId, dataDir) {
  const file = path.join(dataDir, 'protected.portfolio');
  const locked = async () => (await api(baseUrl, '/files')).locked.some((f) => f.id === 'protected');
  const problems = [];
  for (const [viewport, password] of [['desktop', 'first secret'], ['phone', 'second secret']]) {
    const phone = viewport === 'phone';
    const context = await browser.newContext({ viewport: VIEWPORTS[viewport], locale: 'en-US', reducedMotion: 'reduce' });
    context.setDefaultTimeout(5000);
    await context.addInitScript((f) => localStorage.getItem('folio.fileId') ?? localStorage.setItem('folio.fileId', f), fileId);
    const page = await context.newPage();
    let step = 'the file shows as locked';
    try {
      writeProtectedFile(file, password);
      await waitUntil(locked, { label: 'the locked file' });
      await page.goto(baseUrl, { waitUntil: 'load' });
      step = 'choose the locked file';
      if (phone) {
        await page.getByRole('button', { name: /^Filters/ }).click();
        await page.getByRole('button', { name: /^Portfolio file/ }).click();
        await page.getByRole('radio', { name: 'protected.portfolio' }).click();
        await page.getByRole('button', { name: 'Apply', exact: true }).click();
      } else {
        await page.getByRole('combobox', { name: 'Portfolio file' }).click();
        await page.getByRole('option', { name: 'protected.portfolio' }).click();
      }
      const dialog = page.getByRole('dialog', { name: 'protected.portfolio' });
      const field = dialog.getByLabel('Password of the file');
      step = 'wrong password';
      await field.waitFor();
      await waitUntil(() => field.evaluate((e) => e === document.activeElement), { label: 'the focus in the password field' });
      await page.keyboard.type('nope');
      await page.keyboard.press('Enter');
      await dialog.getByText('The password is not correct.').waitFor();
      step = 'right password';
      await field.fill(password);
      // A button drops a press right after the last one, and this script is faster than any hand.
      const press = () => dialog.getByRole('button', { name: 'Open', exact: true }).click({ timeout: 500 }).catch(() => {});
      await waitUntil(async () => !(await field.count()) || (await press(), false), { interval: 600, label: 'the file to open' });
      if (await locked()) problems.push(`${viewport}: the file is still locked`);
      const stored = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]));
      if (!stored.includes('"folio.fileId":"protected"')) problems.push(`${viewport}: the opened file is not the active one`);
      if (/secret|nope/.test(stored)) problems.push(`${viewport}: the browser stored the password`);
      step = 'locked again while it is shown';
      writeProtectedFile(file, `${password} changed`);
      await waitUntil(locked, { label: 'the file locked again' });
      await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
      const screen = page.getByRole('main').filter({ has: page.getByRole('heading', { name: 'protected.portfolio' }) });
      const askedAgain = screen.getByLabel('Password of the file');
      await askedAgain.waitFor({ timeout: 20_000 });
      step = 'a new start asks for the password of the file used last';
      await page.goto(`${baseUrl}/holdings`, { waitUntil: 'load' });
      await askedAgain.waitFor();
      if (await page.locator('#folio-main').count()) problems.push(`${viewport}: another file is shown in place of the locked one`);
      step = 'use another file';
      await screen.getByRole('button').filter({ hasNotText: 'Open' }).first().click();
      await page.locator('#folio-main').waitFor();
      if (!phone) continue;
      step = 'download and delete the locked file';
      await page.goto(`${baseUrl}/data/files/protected`, { waitUntil: 'load' });
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download' }).click()]);
      if (!fs.readFileSync(await download.path()).equals(fs.readFileSync(file))) problems.push('the download is not the file on disk');
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      const confirm = page.getByRole('dialog');
      await confirm.getByRole('textbox').fill('protected.portfolio');
      await confirm.getByRole('button', { name: /^Delete/ }).click();
      await confirm.waitFor({ state: 'detached' });
      if (fs.existsSync(file) || (await locked())) problems.push('the locked file was not deleted');
    } catch (e) {
      problems.push(`${viewport}: stuck at "${step}": ${e.message}`);
    }
    await context.close();
  }
  fs.rmSync(file, { force: true });
  await waitUntil(async () => !(await api(baseUrl, '/files')).files.some((f) => f.id === 'protected'), { label: 'the file to go' });
  return { route: '/data/files', combo: 'locked file', problems, violations: [] };
}

/**
 * Two files and two tabs: a link opens the file of the tab it is in, not the one another tab chose last, and that
 * stays over a reload. A plain click stays in the tab, without a reload.
 */
async function checkLinksKeepTheFile(browser, baseUrl, fileId) {
  const empty = 'new-tab-check';
  const created = await fetch(`${baseUrl}/api/v1/files`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: empty, baseCurrency: 'EUR' }),
  });
  if (!created.ok) throw new Error(`second file: HTTP ${created.status}`);
  const problems = [];
  const context = await browser.newContext({ viewport: VIEWPORTS.desktop, locale: 'en-US', reducedMotion: 'reduce' });
  context.setDefaultTimeout(5000);
  const page = await context.newPage();
  const switcher = (tab) => tab.getByRole('combobox', { name: 'Portfolio file' });
  let step = 'choose a file in each tab';
  const choose = async (tab, name) => {
    await tab.goto(`${baseUrl}/holdings`, { waitUntil: 'load' });
    await switcher(tab).click();
    await tab.getByRole('option', { name }).click();
    await switcher(tab).filter({ hasText: name }).waitFor();
  };
  try {
    await choose(page, fileId);
    const plain = await context.newPage();
    await plain.goto(`${baseUrl}/holdings`, { waitUntil: 'load' });
    await switcher(plain).filter({ hasText: fileId }).waitFor();
    const other = await context.newPage();
    await choose(other, empty);
    await other.close();
    step = 'reload a tab that never chose a file';
    await plain.reload();
    await switcher(plain).filter({ hasText: fileId }).waitFor();
    await plain.close();
    const row = page.locator('#folio-main tbody tr[tabindex="0"]').first();
    const link = page.getByRole('link', { name: 'Accounts & Depots' });
    const ways = {
      'Ctrl+click on a row': () => row.click({ modifiers: ['Control'] }),
      'middle click on a row': () => row.click({ button: 'middle' }),
      'Ctrl+click on a link': () => link.click({ modifiers: ['Control'] }),
      'middle click on a link': () => link.click({ button: 'middle' }),
    };
    for (const [way, act] of Object.entries(ways)) {
      step = way;
      const [tab] = await Promise.all([context.waitForEvent('page'), act()]);
      await switcher(tab).filter({ hasText: fileId }).waitFor();
      if (new URL(tab.url()).searchParams.has('file')) problems.push(`${way}: the file stays in the address`);
      await tab.reload();
      await switcher(tab).filter({ hasText: fileId }).waitFor();
      await tab.close();
    }
    step = 'a plain click after that';
    await page.evaluate(() => (window.sameDocument = true));
    await link.click();
    await page.waitForURL(`${baseUrl}/accounts`);
    if (!(await page.evaluate(() => window.sameDocument))) problems.push('a plain click on a link reloads the page');
    step = 'a file nobody has';
    await page.goto(`${baseUrl}/holdings?file=nobody`, { waitUntil: 'load' });
    await switcher(page).filter({ hasText: empty }).waitFor(); // the last choice of any tab
  } catch (e) {
    problems.push(`stuck at "${step}": ${e.message}`);
  }
  await context.close();
  await fetch(`${baseUrl}/api/v1/files/${empty}?deleteBackups=true`, { method: 'DELETE' });
  return { route: '/holdings', combo: 'new tab with two files', problems, violations: [] };
}

/** A period without data says so and leads to the whole time; it never looks as if there were no data at all. */
async function checkEmptyPeriod(browser, baseUrl, fileId) {
  const { payments } = await api(baseUrl, `/files/${encodeURIComponent(fileId)}/dividends`);
  const uuid = payments.find((p) => p.type === 'DIVIDENDS' && p.securityUuid)?.securityUuid;
  if (!uuid) return [];
  const visit = async (route, steps) => {
    const problems = [];
    const context = await browser.newContext({ viewport: VIEWPORTS.phone, locale: 'en-US', reducedMotion: 'reduce' });
    context.setDefaultTimeout(5000);
    await context.addInitScript((f) => {
      localStorage.setItem('folio.fileId', f);
      if (!localStorage.getItem('folio.timeframe')) {
        localStorage.setItem('folio.timeframe', JSON.stringify({ code: 'F1980-01-01_1980-12-31', from: '1980-01-01', to: '1980-12-31' }));
      }
    }, fileId);
    const page = await context.newPage();
    try {
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'load' });
      await steps(page);
      await page.getByRole('button', { name: 'Show Max' }).first().click();
      await page.getByRole('button', { name: 'Show Max' }).first().waitFor({ state: 'detached' });
    } catch (e) {
      problems.push(`period without data: ${e.message}`);
    }
    await context.close();
    return { route, combo: 'phone, period without data', problems, violations: [] };
  };
  return Promise.all([
    visit('/dividends', async (page) => {
      await page.getByRole('combobox', { name: 'Columns' }).click();
      await page.getByRole('option', { name: 'By year', exact: true }).click();
      // Chart, calendar, securities and accounts: none of them shows a table without rows.
      const empty = page.getByText('No dividend payments found for the selected period');
      await waitUntil(async () => (await empty.count()) === 4, { label: 'four sections that say the period is empty' });
    }),
    visit(`/securities/${uuid}`, (page) => page.getByText('No transactions in this period').waitFor()),
  ]);
}

/** Dividends of a security: the total is that of the rows shown, whatever the period. */
async function checkDividendTotal(browser, baseUrl, fileId) {
  const { payments } = await api(baseUrl, `/files/${encodeURIComponent(fileId)}/dividends`);
  const counts = new Map();
  for (const p of payments) if (p.type === 'DIVIDENDS' && p.securityUuid) counts.set(p.securityUuid, (counts.get(p.securityUuid) ?? 0) + 1);
  // A short list shows all its rows at once.
  const [uuid] = [...counts].filter(([, n]) => n > 1).sort((x, y) => x[1] - y[1])[0] ?? [];
  if (!uuid) return [];
  const problems = [];
  const context = await browser.newContext({ viewport: VIEWPORTS.phone, locale: 'en-US', reducedMotion: 'reduce' });
  context.setDefaultTimeout(5000);
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const page = await context.newPage();
  const amount = (text) => Number(text.replace(/[^\d.-]/g, ''));
  const seen = new Set();
  try {
    await page.goto(`${baseUrl}/securities/${uuid}?tab=dividends`, { waitUntil: 'load' });
    for (const period of ['Max', '3Y']) {
      await page.getByRole('button', { name: period, exact: true }).click();
      await page.locator('#folio-main [aria-busy="true"]').waitFor({ state: 'detached' });
      const total = page.locator('#folio-main span.font-semibold.text-positive').first();
      const rows = page.locator('#folio-main [role="button"][tabindex="0"] .font-semibold.text-positive');
      await waitUntil(async () => {
        const sum = (await rows.allInnerTexts()).reduce((s, x) => s + amount(x), 0);
        return sum > 0 && Math.abs(sum - amount(await total.innerText())) < 0.005;
      }, { label: `the total of the rows with ${period}` });
      seen.add(await total.innerText());
    }
    if (seen.size < 2) problems.push(`the total is ${[...seen][0]} for Max and for 3Y`);
  } catch (e) {
    problems.push(`dividend total: ${e.message}`);
  }
  await context.close();
  return { route: '/securities/:uuid?tab=dividends', combo: 'phone', problems, violations: [] };
}

async function checkNewSecurity(browser, baseUrl, fileId, created) {
  const { watchlists } = await api(baseUrl, `/files/${fileId}/watchlists`);
  const context = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const sent = await mockSearch(context, { created });
  const page = await context.newPage();
  setTimeouts(page);
  const problems = [];
  const violations = [];
  // The browser logs the refused empty import file itself; the check below asks for its message.
  page.on('console', (m) => m.type() === 'error' && !m.location().url.includes('/import/csv') && problems.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
  const expect = (what, actual, expected) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      problems.push(`${what}: ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
    }
  };
  const axe = async () => {
    const found = await new AxeBuilder({ page }).withTags(AXE_TAGS).disableRules(AXE_DISABLED_RULES).analyze();
    for (const v of found.violations) {
      if (BLOCKING.has(v.impact)) violations.push({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: v.nodes[0]?.target.join(' ') });
    }
  };
  const main = page.locator('#folio-main');
  const hit = (text) => main.locator('[role="link"]:visible').filter({ hasText: text });
  const create = page.getByRole('button', { name: 'Create', exact: true });
  const chosenSource = () => page.getByRole('radiogroup', { name: 'Quote source' }).locator('input:checked').inputValue();
  const position = () => page.evaluate(() => ({ path: location.pathname, idx: history.state?.idx }));
  try {
    if (watchlists.length) {
      const watchlist = watchlists[0].name;
      await page.goto(`${baseUrl}/watchlists`, { waitUntil: 'load' });
      const start = await position();
      await page.getByRole('button', { name: 'Add security' }).first().click();
      await page.getByRole('dialog').getByRole('searchbox').fill('bayer');
      await page.getByRole('button', { name: 'Search online for “bayer”' }).click();
      await hit(BAYER.isin).waitFor();
      await main.getByText('2 results', { exact: true }).waitFor();
      await axe();
      await hit(BAYER.isin).click();
      await page.getByRole('button', { name: '7 more venues' }).click();
      await axe();
      expect('preselected quote source', await chosenSource(), 'YAHOO~BAYN.DE');
      await page.getByRole('radio', { name: /^Budapest/ }).check();
      expect('quote source of another venue', await chosenSource(), 'YAHOO~BAYER.BD');
      await create.click();
      await page.waitForURL(`${baseUrl}/watchlists`);
      expect('back at the watchlist', await position(), start);
      expect('changes of the new security', sent.at(-1)?.changes, [
        {
          op: 'instrument.createFromSearch',
          input: { offer: 'YAHOO~BAYER.BD', name: BAYER.name, isin: BAYER.isin, wkn: BAYER.wkn },
          ref: '$security',
        },
        { op: 'watchlist.update', input: { name: watchlist, add: ['$security'] } },
      ]);
    }

    const { name: createdName } = (await api(baseUrl, `/files/${fileId}/instruments?limit=500`)).instruments.find((i) => i.uuid === created);
    const createBayer = async () => {
      await hit(BAYER.isin).click();
      await create.click();
    };

    await page.goto(`${baseUrl}/transactions`, { waitUntil: 'load' });
    const before = await position();
    await page.goto(`${baseUrl}/data/transactions/new?type=SELL`, { waitUntil: 'load' });
    const mask = await position();
    const securityField = page.getByRole('combobox', { name: 'Security' });
    await page.getByLabel('Shares').fill('3');
    await securityField.click();
    await page.getByRole('dialog').getByRole('searchbox').fill('bayer');
    await axe();
    await page.getByRole('button', { name: 'Search online for “bayer”' }).click();
    await createBayer();
    await securityField.filter({ hasText: createdName }).waitFor();
    expect('back at the booking mask', await position(), mask);
    expect('typed shares after the search', await page.getByLabel('Shares').inputValue(), '3');
    await page.goBack();
    await page.waitForURL(`${baseUrl}/transactions`);
    expect('Back from the booking mask', await position(), before);

    // Left while the save is still running: the next new booking starts empty.
    let answer;
    const answered = new Promise((resolve) => (answer = resolve));
    await context.route(/\/api\/v1\/files\/[^/]+\/changes(\?|$)/, async (route) => {
      await answered;
      await route.fulfill({ json: { fileId, dryRun: false, revision: 1, backupId: null, changed: true, warnings: [], results: [{ index: 0, op: 'transactions.create', ref: null, uuid: 'saved', changed: true, result: null }] } });
    }, { times: 1 });
    // Inside the app: a reload would end the request.
    const newBooking = async () => {
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await page.getByRole('button', { name: 'New transaction' }).click();
    };
    await newBooking();
    await page.getByRole('combobox', { name: 'Type' }).click();
    await page.getByRole('option', { name: 'Fees', exact: true }).click();
    await page.getByText('Missing: Amount').waitFor();
    await page.getByLabel(/^Amount/).fill('4.91');
    await page.getByLabel('Note').fill('Saved already');
    await create.click();
    await page.goBack();
    await page.waitForURL(`${baseUrl}/transactions`);
    await newBooking();
    expect('note of a new booking while the last one is saved', await page.getByLabel('Note').inputValue(), '');
    const saved = page.waitForResponse(/\/changes(\?|$)/);
    answer();
    await saved;
    await page.goBack();
    await page.waitForURL(`${baseUrl}/transactions`);
    await newBooking();
    expect('note of a new booking after the last one was saved', await page.getByLabel('Note').inputValue(), '');
    await page.goBack();
    await page.waitForURL(`${baseUrl}/transactions`);

    // The import knows the security from the second preview on.
    let previews = 0;
    let imported;
    let assigned;
    const cash = (await api(baseUrl, `/files/${fileId}/accounts`)).accounts.find((a) => a.currency === 'EUR' && !a.retired);
    const inEuro = { portfolioUuid: null, accounts: [{ currency: 'EUR', accountUuid: cash?.uuid ?? null }] };
    const field = (route, name) => new RegExp(`name="${name}"\\s+(\\S.*)`).exec(route.request().postData())?.[1].trim();
    const leftOut = { code: 'missing-field', line: 3, field: 'value', value: null, message: 'Line 3: Missing required field: Value' };
    await context.route(/\/api\/v1\/files\/[^/]+\/import\/csv/, (route) => {
      if (route.request().postData()?.includes('filename="bank.csv"')) return route.continue();
      if (route.request().postData()?.includes('filename="empty.csv"')) {
        return route.fulfill({ status: 422, json: { type: 'about:blank', title: 'Validation failed', status: 422, detail: 'A non-empty CSV file is required.', code: 'csv-empty' } });
      }
      const commit = /name="dryRun"\s+false/.test(route.request().postData());
      if (commit) imported = [field(route, 'items'), field(route, 'convertToDelivery'), field(route, 'importNotes')];
      else previews++;
      assigned = JSON.parse(field(route, 'securities')).find((x) => x.key === 'isin:X')?.securityUuid ?? null;
      const newSecurities = [{ key: 'isin:X', name: 'BAYER AG NA', isin: BAYER.isin, wkn: null, ticker: null, currency: 'EUR', securityUuid: assigned }];
      const item = { id: 'a-1', index: 0, filename: 'a.csv', type: 'BUY', date: '2026-03-02', securityName: 'BAYER AG NA', isin: BAYER.isin, ticker: null, newSecurity: !assigned, newSecurityKey: 'isin:X', shares: 2, amount: 50, fees: 0, taxes: 0, currency: 'EUR', importable: true, duplicate: false, duplicateReason: null, duplicateOf: null, sameDocumentAs: null, warnings: [], portfolioUuid: null, accountUuid: inEuro.accounts[0].accountUuid, missingTarget: null };
      const deposit = { ...item, type: 'DEPOSIT', securityName: null, isin: null, newSecurity: false, newSecurityKey: null, shares: 0 };
      const items = [item, { ...deposit, id: 'a-2', index: 1, duplicate: true, duplicateOf: { ownerUuid: 'd', ownerName: 'Other depot', date: '2026-03-02' } }, { ...deposit, id: 'a-3', index: 2, importable: false, warnings: ['Wrong currency'] }];
      return route.fulfill({ json: { fileId, dryRun: !commit, revision: 1, backupId: null, importedCount: commit ? 2 : 0, skippedDuplicates: 0, files: [{ document: 'a', ...inEuro, filename: 'a.csv', extractorLabel: 'Account Transactions', csvType: 'account-transaction', itemCount: 3, errors: [leftOut.message], problems: [leftOut] }], items, newSecurities } });
    });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: /^Import/ }).click();
    const dialog = page.getByRole('dialog', { name: 'Import PDF / CSV' });
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.from('') });
    const refused = dialog.getByText('The CSV file is empty.');
    await refused.waitFor();
    const footerTop = (await dialog.getByRole('button', { name: 'Cancel' }).boundingBox()).y;
    const refusedBox = await refused.boundingBox();
    expect('import error visible without scrolling', refusedBox.y > 0 && refusedBox.y + refusedBox.height < footerTop, true);
    await dialog.getByRole('button', { name: 'Remove empty.csv' }).click();
    const csv = (content) => dialog.locator('input[type="file"]').setInputFiles({ name: 'a.csv', mimeType: 'text/csv', buffer: Buffer.from(content) });
    await csv('Date;Valeu');
    const missing = dialog.getByRole('button', { name: 'Choose a security for BAYER AG NA' });
    const picker = page.getByRole('dialog', { name: 'BAYER AG NA' });
    // Again if it did not open: a tap right after the last one counts as its repeat.
    const pick = () => waitUntil(async () => (await picker.isVisible()) || (await missing.click(), picker.isVisible()), { label: 'the security picker of the import' });
    await missing.waitFor();
    await dialog.getByText('Line 3: Value is missing').waitFor();
    // A repaired file of the same name and size replaces the listed one.
    await csv('Date;Value');
    await waitUntil(() => previews === 2, { label: 'the preview of the repaired file' });
    expect('files listed after picking the repaired one', await dialog.getByRole('button', { name: 'Remove a.csv' }).count(), 1);
    await missing.waitFor();
    await axe();
    const ticked = () => dialog.locator('[role="checkbox"]').evaluateAll((rows) => rows.map((row) => row.getAttribute('aria-checked')).join());
    expect('import ticks what is new, offers the duplicate and not the error', await ticked(), 'true,true,false');
    await dialog.getByText('Wrong currency').waitFor();
    await dialog.getByText('Already booked: Other depot, Mar 2, 2026').waitFor();
    await dialog.getByRole('checkbox', { name: /Duplicate/ }).click();
    expect('import with the duplicate ticked by hand', await ticked(), 'true,true,true');
    await pick();
    const inFile = picker.getByRole('list').getByRole('button').first();
    const inFileName = (await inFile.locator('span span').first().textContent()).trim();
    await axe();
    await inFile.click();
    await missing.filter({ hasText: inFileName }).waitFor();
    expect('import books on the security of the file', typeof assigned, 'string');
    await pick();
    await picker.getByRole('button', { name: 'Create it from the document instead' }).click();
    await missing.filter({ hasText: 'will be created' }).waitFor();
    await pick();
    await picker.getByRole('button', { name: 'Search online' }).click();
    await createBayer();
    await dialog.getByText('a.csv').waitFor();
    await waitUntil(() => previews === 5, { label: 'the import preview after the search' });
    await missing.filter({ hasText: createdName }).waitFor();
    expect('import back on its page', (await position()).path, before.path);
    expect('what was ticked is kept over the search', await ticked(), 'true,true,true');
    await dialog.getByText('Options', { exact: true }).click();
    await dialog.getByRole('switch', { name: 'Book purchases and sales as deliveries' }).click();
    await waitUntil(() => previews === 6, { label: 'the preview with deliveries' });
    await dialog.getByRole('button', { name: /^Import 2 / }).click();
    await dialog.getByText('2 transactions imported · 1 left out').waitFor();
    expect('imported items and options', imported, ['a-1,a-2', 'true', 'true']);
    await dialog.getByRole('button', { name: 'Done' }).click();
    await dialog.waitFor({ state: 'detached' });

    // A file with column names nobody knows: the columns are proposed, and what is open is asked for.
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: /^Import/ }).click();
    const bank = ['Alpha;Beta;Gamma;Delta', '01/02/2025;Einzahlung;100,00;5,00', '03/02/2025;Sonstiges;7,00;5,00'].join('\n');
    await dialog.locator('input[type="file"]').setInputFiles({ name: 'bank.csv', mimeType: 'text/csv', buffer: Buffer.from(bank) });
    const choose = async (name, option) => {
      await dialog.getByRole('combobox', { name, exact: true }).click();
      const read = page.waitForResponse(/\/import\/csv/);
      await page.getByRole('option', { name: option, exact: true }).click();
      return (await (await read).json()).files[0].csv;
    };
    await dialog.getByRole('list', { name: 'Columns' }).waitFor();
    await choose('Beta', 'Type');
    const amounts = await choose('Gamma', 'Value');
    expect('CSV columns after choosing them', amounts.columns.map((c) => c.field).join(), 'date,type,value,');
    await axe();
    await dialog.getByRole('button', { name: 'Choose the date format' }).click();
    await waitUntil(() => dialog.getByRole('combobox', { name: 'Date format' }).evaluate((el) => el === document.activeElement), { label: 'the focus on the open date format' });
    await choose('Date format', 'DD/MM/YYYY');
    expect('CSV is read once its types are decided', (await choose('Sonstiges', 'Leave out')).types.map((x) => x.type).sort().join(), 'DEPOSIT,');
    await dialog.getByRole('textbox', { name: 'Name' }).waitFor();
    await dialog.getByRole('button', { name: /^Import 1 / }).waitFor();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await dialog.waitFor({ state: 'detached' });

    // Two banks in one import: a target each, and one more for a single file of the first.
    let targets;
    const known = (await api(baseUrl, `/files/${fileId}/instruments`)).instruments[0].uuid;
    await context.route(/\/api\/v1\/files\/[^/]+\/import\/pdf/, (route) => {
      const commit = /name="dryRun"\s+false/.test(route.request().postData());
      targets = JSON.parse(field(route, 'targets')).map((t) => t.document ?? t.bank);
      const files = [['b', 'Bank B'], ['c', 'Bank B'], ['d', 'Bank D']].map(([document, extractorLabel]) => ({ document, ...inEuro, filename: `${document}.pdf`, extractorLabel, csvType: null, itemCount: 1, errors: [], problems: [] }));
      const newSecurities = [{ key: 'isin:N', name: 'New one', isin: null, wkn: null, ticker: null, currency: 'EUR', securityUuid: commit ? known : null }];
      const boughtNew = { id: 'b-1', index: 0, filename: 'b.pdf', type: 'BUY', date: '2026-03-02', securityName: 'New one', isin: null, ticker: null, newSecurity: true, newSecurityKey: 'isin:N', shares: 2, amount: 50, fees: 0, taxes: 0, currency: 'EUR', importable: true, duplicate: false, duplicateReason: null, duplicateOf: null, sameDocumentAs: null, warnings: [], portfolioUuid: null, accountUuid: null, missingTarget: null };
      const response = { fileId, dryRun: true, revision: 1, backupId: null, importedCount: commit ? 1 : 0, skippedDuplicates: 0, files, items: [boughtNew], newSecurities };
      if (commit) return route.fulfill({ json: { ...response, dryRun: false } });
      return route.fulfill({ contentType: 'application/x-ndjson', body: `${JSON.stringify({ type: 'result', response })}\n` });
    });
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: /^Import/ }).click();
    await dialog.locator('input[type="file"]').setInputFiles(['b', 'c', 'd'].map((n) => ({ name: `${n}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(n) })));
    await dialog.getByRole('region', { name: 'Bank D' }).waitFor();
    await dialog.getByRole('combobox', { name: 'Separate target for a file' }).click();
    await page.getByRole('option', { name: 'c.pdf' }).click();
    await dialog.getByRole('region', { name: 'c.pdf' }).waitFor();
    await waitUntil(() => targets?.includes('c'), { label: 'the preview with a target for one file' });
    await axe();
    await dialog.getByRole('button', { name: 'Shared target' }).click();
    await dialog.getByRole('region', { name: 'c.pdf' }).waitFor({ state: 'detached' });
    expect('import on after "Shared target" sends no target for the file', targets.includes('c'), false);
    // The security it creates is remembered for the next import, which must not start over this one.
    await dialog.getByRole('button', { name: /^Import 1 / }).click();
    await dialog.getByText('1 transaction imported').waitFor();
    await page.waitForLoadState('networkidle');
    await dialog.getByText('1 transaction imported').waitFor();
    await dialog.getByRole('button', { name: 'Done' }).click();
    await dialog.waitFor({ state: 'detached' });

    await page.goto(`${baseUrl}/data/securities`, { waitUntil: 'load' });
    const start = await position();
    await page.locator('[data-fab]:visible').click();
    await page.getByRole('searchbox', { name: 'Name, ISIN, ticker' }).fill('yahoo');
    await hit(WITHOUT_CURRENCY.name).click();
    await main.getByText('Choose a currency', { exact: true }).waitFor();
    expect('Create without a currency is disabled', await create.isDisabled(), true);
    await page.getByRole('combobox', { name: 'Currency' }).click();
    await page.getByRole('option', { name: 'USD', exact: true }).click();
    await page.getByRole('radio', { name: /^No quote source/ }).check();
    await create.click();
    await page.waitForURL(`${baseUrl}/data/securities/${created}`);
    expect('changes without quotes', sent.at(-1)?.changes, [
      { op: 'instrument.createFromSearch', input: { offer: 'YAHOO~EXMP', name: WITHOUT_CURRENCY.name, currency: 'USD', manualQuotes: true } },
    ]);
    await page.goBack();
    await page.waitForURL(`${baseUrl}/data/securities`);
    expect('Back from the new security', await position(), start);

    await page.goto(`${baseUrl}/data/securities/new/${SILENT.key}`, { waitUntil: 'load' });
    await main.getByText('No answer from Yahoo Finance').waitFor();
    await axe();
    expect('Create without a quote source while one is silent is disabled', await create.isDisabled(), true);
    await page.getByRole('button', { name: 'Retry' }).click();
    await main.getByText('No answer from Yahoo Finance').waitFor({ state: 'detached' });
    expect('quote source once all answered', await chosenSource(), 'YAHOO~SLNT.DE');

    await page.goto(`${baseUrl}/data/securities`, { waitUntil: 'load' });
    await main.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByPlaceholder('Name, ISIN, WKN, ticker').fill('no such security');
    await main.getByText('No matching security found').waitFor();
    await page.getByPlaceholder('Name, ISIN, WKN, ticker').fill('');

    // A new source for a security of the file: only venues in its currency, then back to its quotes.
    const { currency, priceCount } = (await api(baseUrl, `/files/${fileId}/instruments?limit=500`)).instruments.find((i) => i.uuid === created);
    const venues = BAYER.listings.filter((l) => l.currency === currency);
    if (venues.length > 1) {
      const quotesTab = `${baseUrl}/data/securities/${created}?tab=quotes`;
      // The table lists every stored price (its first 50 rows), whatever period the charts show.
      await page.evaluate(() => [localStorage, sessionStorage].forEach((s) => s.setItem('folio.timeframe', JSON.stringify('1M'))));
      await page.goto(quotesTab, { waitUntil: 'load' });
      const prices = page.getByRole('button', { name: /^Edit price of/ });
      await prices.first().waitFor();
      expect('stored prices listed', await prices.count(), Math.min(50, priceCount));
      const tab = await position();
      await page.getByRole('button', { name: 'Find a matching source' }).click();
      await page.getByRole('radiogroup', { name: 'Trading venue' }).waitFor();
      await page.getByRole('heading', { name: 'Find a matching source' }).first().waitFor();
      await axe();
      expect('venues in another currency', await page.getByRole('radio', { name: /HUF/ }).count(), 0);
      await page.getByRole('radio', { name: new RegExp(venues[1].ticker) }).check();
      await page.getByRole('button', { name: 'Use this source' }).click();
      await page.waitForURL(quotesTab);
      expect('back at the quotes', await position(), tab);
      expect('the change of the quote source', sent.at(-1)?.changes, [
        { op: 'instrument.setQuoteSource', input: { uuid: created, offer: venues[1].offers[0].id } },
      ]);
    }
  } catch (e) {
    problems.push(`new security failed at ${page.url()}: ${e instanceof Error ? e.message : String(e)}`);
  }
  await context.close();
  return [{ route: '/data/securities/new', combo: 'mocked search, phone', problems, violations }];
}

const started = performance.now();
/** Plans are addressed by name: Back to the page of a plan renamed or deleted meanwhile leads on, never to "not found". */
async function checkMovedPlan(browser, baseUrl, fileId, account) {
  const context = await browser.newContext({ viewport: VIEWPORTS.phone, isMobile: true, hasTouch: true, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const page = await context.newPage();
  setTimeouts(page);
  const problems = [];
  page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
  const [name, renamed] = ['Smoke before', 'Smoke after'];
  const at = (path) => page.waitForURL(baseUrl + path);
  const press = (label, within = page) => within.getByRole('button', { name: label, exact: true }).tap();
  const edit = async (plan) => {
    await press('More');
    await press('Edit savings plan');
    await at(`/data/plans/edit/${encodeURIComponent(plan)}`);
  };
  let step = 'the plan';
  try {
    await change(baseUrl, fileId, [{ op: 'plan.create', input: { name, type: 'DEPOSIT', accountUuid: account, start: '2030-01-01', amount: 10 } }]);
    await page.goto(`${baseUrl}/plans`, { waitUntil: 'load' });
    await page.getByText(name).first().tap();
    await at(`/plans/${encodeURIComponent(name)}`);
    await edit(name);
    step = 'Back after a rename';
    await page.getByLabel('Name', { exact: true }).fill(renamed);
    await press('Save');
    await at(`/data/plans/edit/${encodeURIComponent(renamed)}`);
    await press('Back');
    await at(`/plans/${encodeURIComponent(renamed)}`);
    step = 'Back after a delete';
    await edit(renamed);
    await press('Delete');
    await press('Delete', page.getByRole('dialog'));
    await at('/data/plans');
    await press('Back');
    await at('/plans');
    step = 'Back once more';
    await page.goBack();
    await at('/');
  } catch (e) {
    problems.push(`stuck at "${step}" on ${new URL(page.url()).pathname}: ${e.message}`);
  }
  await context.close();
  return { route: '/plans/:name', combo: 'renamed and deleted', problems, violations: [] };
}

/** The price list shows and deletes what is stored, whatever period is chosen, and the security mask never drops or hides input. */
async function checkSecurityMask(browser, baseUrl, fileId) {
  const { instruments } = await api(baseUrl, `/files/${fileId}/instruments`);
  const { uuid, priceCount } = instruments.reduce((a, b) => (b.priceCount > a.priceCount ? b : a));
  const { prices } = await api(baseUrl, `/files/${fileId}/instruments/${uuid}?from=1900-01-01`);
  const day = (date) => new Date(`${date}T00:00Z`).toLocaleDateString('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
  const note = `A letter of the bank about ${'a long matter '.repeat(8)}`;
  await change(baseUrl, fileId, [{ op: 'instrument.addEvent', input: { uuid, date: '2026-01-05', type: 'NOTE', details: note } }]);
  const problems = [];
  const expect = (what, actual, wanted) => {
    if (actual !== wanted) problems.push(`${what}: ${JSON.stringify(actual)} instead of ${JSON.stringify(wanted)}`);
  };
  for (const phone of [false, true]) {
    const context = await browser.newContext({
      ...(phone ? { viewport: VIEWPORTS.phone, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 640 } }),
      locale: 'en-US',
      reducedMotion: 'reduce',
    });
    await context.addInitScript((f) => {
      localStorage.setItem('folio.fileId', f);
      for (const s of [localStorage, sessionStorage]) s.setItem('folio.timeframe', JSON.stringify('1M'));
    }, fileId);
    const page = await context.newPage();
    setTimeouts(page);
    page.on('pageerror', (e) => problems.push(`exception: ${e.message}`));
    const main = page.locator('#folio-main');
    const open = (tab) => page.goto(`${baseUrl}/data/securities/${uuid}${tab ? `?tab=${tab}` : ''}`, { waitUntil: 'load' });
    const date = main.getByLabel('Date', { exact: true });
    let step = 'the stored quotes';
    try {
      await open('quotes');
      const edit = main.getByRole('button', { name: /^Edit price of/ });
      await edit.first().waitFor();
      expect('stored prices listed', await edit.count(), Math.min(50, priceCount));
      await main.getByText(`${priceCount.toLocaleString('en-US')} quotes`, { exact: true }).waitFor();
      const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
      const remove = main.getByRole('button', { name: 'Delete', exact: true });
      await remove.click();
      await dialog
        .getByText(`All ${priceCount.toLocaleString('en-US')} quotes from ${day(prices[0].date)} to ${day(prices[priceCount - 1].date)} are deleted.`)
        .waitFor();
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await main.getByLabel('to', { exact: true }).fill(prices[0].date);
      await remove.click();
      await dialog.getByText(`1 quote from ${day(prices[0].date)} is deleted.`).waitFor();
      await dialog.getByRole('button', { name: 'Cancel' }).click();

      step = 'a wrong correction';
      await edit.first().click();
      const cell = main.getByRole('textbox', { name: /^Edit price of/ });
      await cell.fill('125.x');
      await cell.press('Enter');
      await main.getByRole('alert').waitFor();
      expect('the wrong correction', await cell.inputValue(), '125.x');
      await cell.press('Escape');
      await cell.waitFor({ state: 'detached' });

      step = 'a new price';
      await date.fill(prices[0].date);
      const close = main.getByLabel(/^Close \(/);
      await close.fill('123,456.78');
      await main.getByText('This date already has a price').waitFor();
      const [a, b] = [await date.boundingBox(), await close.boundingBox()];
      if (Math.abs(a.y - b.y) > 1) problems.push(`date and price are not on one line: ${a.y} and ${b.y}`);
      if (await close.evaluate((el) => el.scrollWidth > el.clientWidth)) problems.push('the price field cuts the number');
      await page.reload({ waitUntil: 'load' });
      await close.waitFor();
      expect('the typed price after a reload', await close.inputValue(), '123,456.78');

      step = 'the events';
      await open('events');
      const text = main.getByText(note.trim());
      await text.waitFor();
      const [words, bin] = [await text.boundingBox(), await main.getByRole('button', { name: /^Remove/ }).first().boundingBox()];
      if (words.x + words.width > bin.x + 1) problems.push(`the note runs under the bin: ${words.x + words.width} and ${bin.x}`);
      await date.fill('2026-01-06');
      await main.getByLabel('Text', { exact: true }).fill('Draft');
      await page.reload({ waitUntil: 'load' });
      await date.waitFor();
      expect('the typed note after a reload', await main.getByLabel('Text', { exact: true }).inputValue(), 'Draft');

      step = 'a share above 100 %';
      await open('classification');
      const share = main.getByLabel('Share', { exact: true }).first();
      if (!(await share.count())) await main.getByRole('button', { name: 'Assign category' }).first().click();
      await share.fill('140');
      await main.getByText('The shares add up to more than 100 %.').waitFor();

      if (!phone) {
        step = 'the focus above the bar';
        await open();
        await main.getByLabel('Name', { exact: true }).focus();
        const bar = main.locator('[data-mask-footer]');
        for (let i = 0; i < 40; i++) {
          await page.keyboard.press('Tab');
          const hidden = await bar.evaluate((el) => {
            const field = document.activeElement;
            if (!field?.closest('form')) return null;
            // Its middle: the browser brings the line with the cursor of a text area into view, not the whole area.
            const { top, bottom } = field.getBoundingClientRect();
            return (top + bottom) / 2 > el.getBoundingClientRect().top ? field.id || field.tagName : false;
          });
          if (hidden === null) break;
          if (hidden) problems.push(`the focused field ${i} (${hidden}) is behind the bar`);
        }
      }
    } catch (e) {
      problems.push(`${phone ? 'phone' : 'desktop'}, stuck at "${step}": ${e.message}`);
    }
    await context.close();
  }
  return { route: '/data/securities/:uuid', combo: 'stored quotes, input', problems, violations: [] };
}

/** Save stays where it is once there is something to discard, so a tap meant for it never hits Discard. */
async function checkRulesBar(browser, baseUrl, fileId) {
  const context = await browser.newContext({ viewport: VIEWPORTS.phone, isMobile: true, hasTouch: true, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const page = await context.newPage();
  setTimeouts(page);
  const problems = [];
  const button = (name) => page.locator('[data-mask-footer]').getByRole('button', { name, exact: true });
  const text = page.getByRole('textbox', { name: 'Rules' });
  try {
    await page.goto(`${baseUrl}/settings?tab=rules`, { waitUntil: 'load' });
    await page.getByRole('button', { name: 'Edit', exact: true }).tap();
    const before = await button('Save').boundingBox();
    await text.fill('# My rule');
    await button('Discard').waitFor();
    const after = await button('Save').boundingBox();
    if (Math.abs(before.x - after.x) > 1 || Math.abs(before.y - after.y) > 1)
      problems.push(`Save moved from ${before.x},${before.y} to ${after.x},${after.y} when something was typed`);
    await page.reload({ waitUntil: 'load' });
    await button('Discard').waitFor();
    if ((await text.inputValue()) !== '# My rule') problems.push('the draft of the rules is gone after a reload');
  } catch (e) {
    problems.push(`rules bar: ${e.message}`);
  }
  await context.close();
  return { route: '/settings?tab=rules', combo: 'action bar', problems, violations: [] };
}

/** Removing a period of the file and restoring a backup ask first, with a red button; Cancel changes nothing. */
async function checkAsksFirst(browser, baseUrl, fileId) {
  const context = await browser.newContext({ viewport: VIEWPORTS.phone, isMobile: true, hasTouch: true, locale: 'en-US', reducedMotion: 'reduce' });
  await context.addInitScript((f) => localStorage.setItem('folio.fileId', f), fileId);
  const page = await context.newPage();
  setTimeouts(page);
  const problems = [];
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const isRed = async (dialog, name) => {
    if (!(await button(dialog, name).getAttribute('class')).includes('bg-negative-solid')) problems.push(`"${name}" is not the red button`);
  };
  try {
    // Two periods, so that one is left; the writes also leave the backup restored below.
    const changes = ['Y2023', 'Y2024'].map((code) => ({ op: 'reportingPeriod.add', input: { code } }));
    const added = await fetch(`${baseUrl}/api/v1/files/${fileId}/changes`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ changes }),
    });
    if (!added.ok) throw new Error(`adding periods: ${added.status} ${await added.text()}`);
    await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
    await button(page, 'Custom period').first().tap();
    const sheet = page.getByRole('dialog', { name: 'Period' });
    await button(sheet, 'Edit').tap();
    const bin = button(sheet, 'Remove 2023');
    const ask = page.getByRole('dialog', { name: 'Remove 2023?' });
    await bin.tap();
    await isRed(ask, 'Remove');
    await button(ask, 'Cancel').tap();
    await ask.waitFor({ state: 'detached' });
    if (!(await bin.isVisible())) problems.push('Cancel removed the period');
    await bin.tap();
    await button(ask, 'Remove').tap();
    await ask.waitFor({ state: 'detached' });
    await bin.waitFor({ state: 'detached' });
    await button(sheet, 'Remove 2024').waitFor();

    await page.goto(`${baseUrl}/activity`, { waitUntil: 'load' });
    await page.getByRole('tab', { name: /^Backups/ }).tap();
    await page.getByRole('button', { name: /^Backup / }).first().tap();
    await button(page.getByRole('dialog'), 'Restore').tap();
    await isRed(page.getByRole('dialog', { name: 'Restore snapshot backup?' }), 'Restore backup');
  } catch (e) {
    problems.push(`asks first: ${e.message}`);
  }
  await context.close();
  return { route: '/activity', combo: 'asks first', problems, violations: [] };
}

const launched = arg('--url') ? null : launch(`e2e-${process.pid}`, arg('--scenario', 'multi-currency'), arg('--port') ? ['--port', arg('--port')] : []);
const baseUrl = (arg('--url') ?? launched.baseUrl).replace(/\/+$/, '');
let exitCode = 0;
try {
  const { files } = await api(baseUrl, '/files');
  if (!files.length) throw new Error('No portfolio file loaded');
  const fileIds = flag('--all-files') ? files.map((f) => f.id) : [arg('--file', files[0].id)];
  const only = arg('--only');
  const plans = [];
  for (const fileId of fileIds) {
    const ids = await detailIds(baseUrl, fileId);
    if (!arg('--url') && !READ_ONLY) {
      ids.dashboard = await createDashboard(baseUrl, fileId, ids.depot);
      if (ids.account) ids.plan = await createPlans(baseUrl, fileId, ids.account);
    }
    const routeList = routes(ids).filter((r) => !only || (only === '/' ? r === only : r.startsWith(only)));
    if (!routeList.length) {
      throw new Error(`No routes matched${only ? ` --only ${only}` : ''}${fileIds.length > 1 ? ` for file ${fileId}` : ''}; refusing to run zero page checks`);
    }
    plans.push({ fileId, routeList, security: ids.security, category: ids.category, dashboard: ids.dashboard, depot: ids.depot, account: ids.account, plan: ids.plan });
  }
  const combos = Object.keys(VIEWPORTS).flatMap((v) => THEMES.map((t) => [v, t]));
  const browser = await chromium.launch({ executablePath: executablePath() });
  const results = [];
  for (const { fileId, routeList, security, category, dashboard, depot, account, plan } of plans) {
    const maskRoutes = routeList.filter(isMaskDetailRoute);
    const wizard = !READ_ONLY && security && routeList.includes('/data/securities/new');
    // Side by side, but not all at once: two dozen pages on a CI runner's four cores stall each other into timeouts.
    const atOnce = limiter(Math.max(6, availableParallelism()));
    const [perCombo, ...others] = await Promise.all([
      Promise.all(combos.map(([v, t]) => atOnce(() => checkCombo(browser, baseUrl, fileId, routeList, v, t)))),
      atOnce(() => checkMaskDetailHeaders(browser, baseUrl, fileId, maskRoutes)),
      atOnce(() => checkShareImage(browser, baseUrl, fileId, security ? routeList.filter(isShared) : [])),
      atOnce(() => checkTabletShell(browser, baseUrl, fileId, routeList.filter((r) => NAV.includes(r)))),
      security && category && routeList.includes('/holdings') ? atOnce(() => checkGroupedHoldings(browser, baseUrl, fileId)) : [],
      routeList.includes('/accounts') ? atOnce(() => checkPanes(browser, baseUrl, fileId, '/accounts', 'folio.split.accounts')) : [],
      security && routeList.includes('/data/securities') ? atOnce(() => checkPanes(browser, baseUrl, fileId, `/data/securities/${security}`, 'folio.mask.listWidth')) : [],
      routeList.includes('/settings') ? atOnce(() => checkTheme(browser, baseUrl, fileId, security)) : [],
      !READ_ONLY && routeList.includes('/settings') ? atOnce(() => checkRulesBar(browser, baseUrl, fileId)) : [],
      security && !READ_ONLY && routeList.includes('/trades') ? atOnce(() => checkPhoneInputs(browser, baseUrl, fileId)) : [],
      routeList.includes('/dividends') ? atOnce(() => checkEarningsMatrix(browser, baseUrl, fileId)) : [],
      routeList.includes('/dividends') ? atOnce(() => checkEmptyPeriod(browser, baseUrl, fileId)) : [],
      launched && routeList.includes('/dividends') ? atOnce(() => checkDividendTotal(browser, baseUrl, fileId)) : [],
      security && routeList.includes('/data/securities') ? atOnce(() => checkWideLists(browser, baseUrl, fileId)) : [],
      READ_ONLY ? [] : atOnce(() => checkNewDrafts(browser, baseUrl, fileId, NEW_DRAFTS.filter((list) => routeList.includes(list)))),
      wizard ? atOnce(() => checkNewSecurity(browser, baseUrl, fileId, security)) : [],
      wizard ? atOnce(() => checkNewSecurityDesktop(browser, baseUrl, fileId, security)) : [],
      dashboard && routeList.includes(`/data/dashboards/edit/${dashboard}`) ? atOnce(() => checkDashboardEditor(browser, baseUrl, fileId, dashboard)) : [],
      depot && dashboard && routeList.includes(`/dashboards/${dashboard}`) ? atOnce(() => checkTileLinks(browser, baseUrl, fileId, depot)) : [],
    ]);
    // On its own: its writes would reload what the other checks look at.
    if (plan && routeList.some((r) => r.startsWith('/data/plans/edit/'))) others.push(await checkStaleDraft(browser, baseUrl, fileId, plan));
    if (!arg('--url') && !READ_ONLY && routeList.includes('/data/securities')) others.push(await checkSecurityMask(browser, baseUrl, fileId));
    if (plan && routeList.includes('/plans')) others.push(await checkMovedPlan(browser, baseUrl, fileId, account));
    if (launched && !READ_ONLY && routeList.includes('/activity')) others.push(await checkAsksFirst(browser, baseUrl, fileId));
    if (launched && fileId === fileIds[0] && routeList.includes('/data/files')) others.push(await checkLockedFile(browser, baseUrl, fileId, launched.dataDir));
    if (launched && !READ_ONLY && fileId === fileIds[0] && routeList.includes('/holdings')) others.push(await checkLinksKeepTheFile(browser, baseUrl, fileId));
    const combined = [...perCombo.flat(), ...others.flat()];
    results.push(...combined.map((r) => ({ ...r, combo: fileIds.length > 1 ? `${fileId} ${r.combo}` : r.combo })));
  }
  await browser.close();

  // Allowlist: { "<rule id>": ["<route key>", ...] }; a rule allowed on a route is allowed in every combo.
  const current = {};
  for (const r of results) for (const v of r.violations) (current[v.id] ??= new Set()).add(routeKey(r.route));
  if (flag('--write-allowlist')) {
    // A partial run (one scenario, --only) adds to the list; only a full --all-files run may drop entries.
    if (only || !flag('--all-files')) {
      for (const [id, rs] of Object.entries(JSON.parse(fs.readFileSync(ALLOWLIST, 'utf8')))) for (const r of rs) (current[id] ??= new Set()).add(r);
    }
    const sorted = Object.fromEntries(Object.keys(current).sort().map((id) => [id, [...current[id]].sort()]));
    fs.writeFileSync(ALLOWLIST, `${JSON.stringify(sorted, null, 2)}\n`);
    console.log(`wrote ${path.relative(process.cwd(), ALLOWLIST)}`);
  }
  const allowed = JSON.parse(fs.readFileSync(ALLOWLIST, 'utf8'));
  const isAllowed = (id, route) => allowed[id]?.includes(routeKey(route));

  let failures = 0;
  for (const r of results) {
    const blocking = r.violations.filter((v) => !isAllowed(v.id, r.route));
    if (!r.problems.length && !blocking.length) continue;
    failures += 1;
    console.log(`✗ ${r.route} [${r.combo}]`);
    for (const p of r.problems) console.log(`    ${p}`);
    for (const v of blocking) console.log(`    axe ${v.impact} ${v.id} (${v.nodes}x, e.g. ${v.target})`);
  }
  const stale = Object.entries(allowed).flatMap(([id, rs]) => rs.filter((r) => !current[id]?.has(r)).map((r) => `${id} on ${r}`));
  if (stale.length && !only && flag('--all-files')) console.log(`allowlist entries no scenario needed (remove them): ${stale.join(', ')}`);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`${failures ? 'FAILED' : 'ok'}: ${results.length} page checks (${fileIds.length} file(s), ${combos.length} viewport/theme combos) in ${seconds}s`);
  exitCode = failures ? 1 : 0;
} finally {
  launched?.stop();
}
process.exit(exitCode);
