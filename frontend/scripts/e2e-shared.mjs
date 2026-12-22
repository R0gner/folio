/** What the e2e scripts (`e2e-smoke.mjs`, `e2e-privacy.mjs`) share: the routes, a disposable Folio, waiting. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitUntil } from './wait.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const CTRL = path.join(root, '.agents/skills/verify-folio/scripts/control-folio.mjs');

/** NAV_ROUTES as written in lib/routes.ts (the single source); `editing` = pages whose purpose is editing. */
export function navRoutes() {
  const src = fs.readFileSync(path.join(root, 'frontend/src/lib/routes.ts'), 'utf8');
  const nav = [...src.matchAll(/\{ to: '([^']+)'/g)].map((m) => m[1]);
  if (nav.length < 5) throw new Error('Could not read NAV_ROUTES from lib/routes.ts');
  return { nav, editing: [...src.matchAll(/\{ to: '([^']+)'[^}\n]*editing: true/g)].map((m) => m[1]) };
}

/** The trades page once more; the query only tells the scripts to call `groupTrades` on it. */
export const GROUPED_TRADES = '/trades?grouped';

/** Nav routes straight from lib/routes.ts (the single source), plus detail views, tabs and the gallery. */
export function routes(ids) {
  const { nav } = navRoutes();
  return [
    ...nav,
    GROUPED_TRADES,
    '/dividends?tab=fees',
    '/dividends?tab=taxes',
    '/taxonomies?tab=rebalancing',
    '/settings?tab=quote-sources',
    '/settings?tab=rules',
    // Detail views only where the file has the entity (the `empty` preset has none).
    ...(ids.account ? [`/accounts/${ids.account}`] : []),
    ...(ids.depot ? [`/accounts/${ids.depot}`] : []),
    ...(ids.security ? [`/securities/${ids.security}`, `/securities/${ids.security}?tab=dividends`] : []),
    // Mask editors (#492): new and existing objects, so a broken or unguarded editor fails here.
    '/data/transactions/new',
    ...(ids.plan ? [`/plans/${encodeURIComponent(ids.plan)}`, `/data/plans/edit/${encodeURIComponent(ids.plan)}`] : []),
    '/data/plans',
    '/data/plans/new',
    '/data/accounts',
    '/data/accounts/new-account',
    // Fixed paths next to /data/accounts/:kind/:target.
    '/data/accounts/filters',
    '/data/accounts/filters/new',
    ...(ids.group ? [`/data/accounts/filters/${ids.group}`] : []),
    ...(ids.account ? [`/data/accounts/${ids.account}`] : []),
    ...(ids.security ? [`/data/securities/${ids.security}`] : []),
    '/data/securities/new',
    '/data/securities/manual',
    ...(ids.file ? [`/data/files/${encodeURIComponent(ids.file)}`] : []),
    '/data/dashboards/new',
    ...(ids.dashboard
      ? [`/dashboards/${ids.dashboard}`, ...['', '/add', '/settings', '/tile/allocation-6'].map((level) => `/data/dashboards/edit/${ids.dashboard}${level}`)]
      : []),
    '/data/taxonomies/new',
    '/data/taxonomies/import',
    ...(ids.taxonomy ? [`/data/taxonomies/${ids.taxonomy}`] : []),
    ...(ids.taxonomy && ids.category ? [`/data/taxonomies/${ids.taxonomy}?category=${ids.category}`] : []),
    '/dev/components',
  ];
}

/** Puts the trades list into groups by security, as a user does, and opens the first one. */
export async function groupTrades(page, settle, busy) {
  await page.locator('#folio-main').getByRole('button', { name: 'Group', exact: true }).click();
  await page.getByRole('option', { name: 'Security' }).click();
  await page.getByRole('dialog').waitFor({ state: 'detached', timeout: 3000 });
  await settle(busy);
  const groups = page.locator('#folio-main [role="button"][aria-expanded]');
  if (!(await groups.count())) return; // a file without trades
  if ((await groups.first().getAttribute('aria-expanded')) === 'false') await groups.first().click();
  await page.locator('#folio-main [role="button"][aria-expanded="true"]').first().waitFor({ timeout: 3000 });
  await page.mouse.move(1, 1); // no hover colours in the checks that follow
}

/** Starts a disposable Folio on generated scenarios; `extra` are further `control-folio launch` flags. */
export function launch(runId, scenario, extra = []) {
  const run = (cmd) => spawnSync('node', [CTRL, ...cmd], { encoding: 'utf8' });
  const res = run(['launch', '--run-id', runId, '--scenario', scenario, ...extra]);
  if (res.status !== 0) throw new Error(`control-folio launch failed:\n${res.stderr}${res.stdout}`);
  const { baseUrl, statePath, dataDir } = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
  return { baseUrl, dataDir, stop: () => run(['cleanup', '--state', statePath]) };
}

/** Opens "Share image" from the page's ⋯ menu and waits for the preview; null where the page shares nothing. */
export async function openShareImage(page, phone) {
  const menu = page.locator('header').getByRole('button', { name: phone ? 'More' : 'Actions', exact: true });
  if (!(await menu.count())) return null;
  await menu.click({ timeout: 3000 });
  const opened = phone ? page.getByRole('dialog', { name: 'More', exact: true }) : page.getByRole('menu');
  await opened.waitFor({ timeout: 3000 });
  const entry = opened.locator('[data-action="share-image"]');
  if (!(await entry.count())) {
    await page.keyboard.press('Escape');
    await opened.waitFor({ state: 'detached', timeout: 3000 });
    return null;
  }
  const menuNode = await opened.elementHandle();
  await entry.click({ timeout: 3000 });
  const sheet = page.getByRole('dialog', { name: 'Share image' });
  await sheet.locator('img').waitFor({ timeout: 5000 });
  // Closed, the menu stays in the page for a moment; a caller reading all texts would sometimes find its entries.
  await page.waitForFunction((node) => !node.isConnected, menuNode, { timeout: 3000 });
  return sheet;
}

/** Writes a small generated portfolio with a password into the data folder of an instance the script started. */
export function writeProtectedFile(file, password) {
  const bin = path.join(root, 'backend/build/install/folio-backend/bin/folio-fixtures');
  const res = spawnSync(bin, ['edge-basic', '--out', file, '--password', password], { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`folio-fixtures failed:\n${res.stderr}`);
}

export async function api(baseUrl, p) {
  const res = await fetch(`${baseUrl}/api/v1${p}`);
  if (!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
  return res.json();
}

/** Writes operations to a file of an instance the script started. */
export async function change(baseUrl, fileId, changes) {
  const res = await fetch(`${baseUrl}/api/v1/files/${fileId}/changes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ changes }),
  });
  if (!res.ok) throw new Error(`could not prepare ${fileId}: HTTP ${res.status} ${await res.text()}`);
}

/** Savings plans in every state (the presets end in the past, so theirs are all dormant); returns the first one's name. */
export async function createPlans(baseUrl, fileId, account) {
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
  const plan = (name, start, extra) => ({ op: 'plan.create', input: { name, type: 'DEPOSIT', accountUuid: account, start, amount: 250, ...extra } });
  await change(baseUrl, fileId, [
    plan('Smoke/test plan', day(10)),
    plan('Smoke test due', day(-3), { intervalWeeks: 2 }),
    plan('Smoke test dormant', '2024-01-02', { type: 'REMOVAL' }),
  ]);
  return 'Smoke/test plan';
}

async function put(baseUrl, path, body) {
  const res = await fetch(`${baseUrl}/api/v1${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`PUT ${path}: HTTP ${res.status} ${await res.text()}`);
  return res.json();
}

/** Fixed, so that two instances have the same page. */
const DASHBOARD_ID = '00000000-0000-4000-8000-000000000001';

/**
 * A dashboard with one tile of every kind, one of them with a period and filter of its own and one of a type
 * nobody knows. Only on an instance the script started: `--url` promises to read only.
 */
export async function createDashboard(baseUrl, fileId, depot) {
  const tile = (type, width, extra) => ({ id: `${type}-${width}`, type, width, ...extra });
  const widgets = [
    tile('kpi', 3),
    tile('kpi', 4, { options: { metric: 'ttwror' }, period: 'Y2024', filter: depot }),
    tile('kpi', 3, { id: 'kpi-risk', options: { metric: 'highestValue' } }),
    ...['absoluteChange', 'netTransfers', 'belowHighestValue'].map((metric) => tile('kpi', 3, { id: `kpi-${metric}`, options: { metric } })),
    tile('performance', 8),
    tile('allocation', 6),
    tile('holdings', 6),
    tile('heading', 12, { title: 'Earnings' }),
    ...[['earningsChart', 6], ['earningsList', 6], ['earningsCalendar', 12], ['costsChart', 12], ['monthly', 12], ['drawdown', 12], ['contributors', 12], ['calculation', 6], ['watchlist', 6], ['plans', 6], ['holdingGroups', 6], ['rebalancing', 6], ['allocationHistory', 12], ['dayMovers', 6], ['trades', 6], ['quoteStatus', 6]].map(([type, width]) => tile(type, width)),
    tile('performance', 12, { options: { mode: 'compare' } }),
    tile('earningsChart', 8, { options: { per: 'compare' } }),
    tile('trades', 4, { options: { status: 'open' } }),
    tile('note', 12, { options: { text: 'Two\nlines' } }),
    tile('from-the-future', 12),
  ];
  // What the comparing tile and the overview's chart show.
  const tax = (await api(baseUrl, `/files/${fileId}/taxonomy-structure`)).taxonomies?.find((t) => t.categories?.length > 0);
  await put(baseUrl, `/files/${fileId}/benchmarks`, { ids: ['all', ...(depot ? [depot] : []), ...(tax ? [`${tax.id}:${tax.categories[0].id}`] : [])] });
  const saved = await put(baseUrl, `/files/${fileId}/dashboards`, { dashboards: [{ id: DASHBOARD_ID, name: 'Smoke test', widgets }] });
  return saved.dashboards[0].id;
}

/** First account, depot, held security, and taxonomy category of a file, for the detail routes. */
export async function detailIds(baseUrl, fileId) {
  const [accounts, holdings, structure, groups, { plans }] = await Promise.all([
    api(baseUrl, `/files/${fileId}/accounts`),
    api(baseUrl, `/files/${fileId}/holdings`),
    api(baseUrl, `/files/${fileId}/taxonomy-structure`),
    api(baseUrl, `/files/${fileId}/client-filters`),
    api(baseUrl, `/files/${fileId}/plans`),
  ]);
  const tax = structure.taxonomies?.find((t) => t.categories?.length > 0);
  return {
    account: accounts.accounts[0]?.uuid,
    depot: accounts.portfolios[0]?.uuid,
    security: holdings.holdings[0]?.securityUuid,
    taxonomy: tax?.id,
    plan: plans[0]?.name,
    category: tax?.categories[0]?.id,
    group: groups.filters[0]?.uuid,
    file: fileId,
  };
}

export function executablePath() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  for (const candidate of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/opt/pw-browsers/chromium']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return undefined;
}

/**
 * `settle(busySelector?)` for a page: resolves once no API request is in flight and nothing matches the selector.
 * Own idle wait instead of `networkidle` (a fixed 500 ms per page).
 */
export function settler(page) {
  let pending = 0;
  page.on('request', (r) => r.url().includes('/api/') && (pending += 1));
  for (const done of ['requestfinished', 'requestfailed']) page.on(done, (r) => r.url().includes('/api/') && (pending -= 1));
  return async (busySelector) => {
    let quiet = 0;
    await waitUntil(
      async () => {
        quiet = pending === 0 && !(busySelector && (await page.locator(busySelector).count())) ? quiet + 1 : 0;
        return quiet >= 3;
      },
      { timeout: 10_000, interval: 50, label: 'the page to settle' },
    ).catch(() => {});
  };
}
