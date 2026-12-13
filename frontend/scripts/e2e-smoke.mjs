#!/usr/bin/env node
/**
 * E2E smoke: every route at phone (390x844) and desktop (1440x900) in light and dark mode must render
 * without console errors, uncaught exceptions or failed API calls, and without serious/critical axe-core
 * violations beyond scripts/e2e-axe-allowlist.json (so the check guards regressions, not the backlog).
 *
 *   npm run e2e                                 # launches a disposable Folio on a fixtures scenario
 *   npm run e2e -- --url http://127.0.0.1:8931  # or checks a running instance (read-only)
 *   npm run e2e -- --only /settings --write-allowlist
 *   npm run e2e -- --scenario multi-currency,unicode,empty --all-files   # every loaded file (nightly)
 *
 * Without --url it needs `frontend/dist` (npm run build) and the backend distribution
 * (`cd backend && ./gradlew installDist`); it starts Folio through control-folio with
 * `--scenario <presets>` (default multi-currency, generated data only) and stops it afterwards. It checks
 * the first file (or --file <id>, or --all-files).
 * Chromium: CHROME_BIN, else the Playwright browser in /opt/pw-browsers, else Playwright's own.
 * --write-allowlist records the current violations (adds to the list; with --all-files it also drops
 * entries no scenario needs); review the diff.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const root = fileURLToPath(new URL('../..', import.meta.url));
const ALLOWLIST = fileURLToPath(new URL('e2e-axe-allowlist.json', import.meta.url));
const CTRL = path.join(root, '.agents/skills/verify-folio/scripts/control-folio.mjs');

const VIEWPORTS = { phone: { width: 390, height: 844 }, desktop: { width: 1440, height: 900 } };
const THEMES = ['light', 'dark'];
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const BLOCKING = new Set(['serious', 'critical']);

/** Nav routes straight from lib/routes.ts (the single source), plus detail views, tabs and the gallery. */
function routes(ids) {
  const src = fs.readFileSync(path.join(root, 'frontend/src/lib/routes.ts'), 'utf8');
  const nav = [...src.matchAll(/\{ to: '([^']+)'/g)].map((m) => m[1]);
  if (nav.length < 5) throw new Error('Could not read NAV_ROUTES from lib/routes.ts');
  return [
    ...nav,
    '/settings?tab=quote-sources',
    '/settings?tab=rules',
    // Detail views only where the file has the entity (the `empty` preset has none).
    ...(ids.account ? [`/accounts/${ids.account}`] : []),
    ...(ids.depot ? [`/accounts/${ids.depot}`] : []),
    ...(ids.security ? [`/securities/${ids.security}`, `/securities/${ids.security}?tab=dividends`] : []),
    '/dev/components',
  ];
}

/** Route with ids replaced, so allowlist entries survive a different seed. */
const routeKey = (route) => route.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':uuid');

function launch() {
  const run = (cmd) => spawnSync('node', [CTRL, ...cmd], { encoding: 'utf8' });
  const res = run(['launch', '--run-id', `e2e-${process.pid}`, '--scenario', arg('--scenario', 'multi-currency'), ...(arg('--port') ? ['--port', arg('--port')] : [])]);
  if (res.status !== 0) throw new Error(`control-folio launch failed:\n${res.stderr}${res.stdout}`);
  const { baseUrl, statePath } = JSON.parse(res.stdout.slice(res.stdout.indexOf('{')));
  return { baseUrl, stop: () => run(['cleanup', '--state', statePath]) };
}

async function api(baseUrl, p) {
  const res = await fetch(`${baseUrl}/api/v1${p}`);
  if (!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
  return res.json();
}

/** First account, depot and held security of a file, for the detail routes. */
async function detailIds(baseUrl, fileId) {
  const [accounts, holdings] = await Promise.all([api(baseUrl, `/files/${fileId}/accounts`), api(baseUrl, `/files/${fileId}/holdings`)]);
  return { account: accounts.accounts[0]?.uuid, depot: accounts.portfolios[0]?.uuid, security: holdings.holdings[0]?.securityUuid };
}

function executablePath() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  return fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined;
}

/** Visits every route in one browser context; returns problems and axe violations per route. */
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
  // Own idle wait instead of `networkidle` (a fixed 500 ms per page): API requests in flight, then skeletons.
  let pending = 0;
  page.on('request', (r) => r.url().includes('/api/') && (pending += 1));
  for (const done of ['requestfinished', 'requestfailed']) page.on(done, (r) => r.url().includes('/api/') && (pending -= 1));
  const settle = async (busySelector) => {
    for (let quiet = 0, waited = 0; quiet < 3 && waited < 10_000; waited += 50) {
      quiet = pending === 0 && !(busySelector && (await page.locator(busySelector).count())) ? quiet + 1 : 0;
      await page.waitForTimeout(50);
    }
  };

  const results = [];
  for (const route of routeList) {
    problems = [];
    await page.goto(baseUrl + route, { waitUntil: 'load' });
    // The gallery shows busy buttons on purpose.
    await settle(route === '/dev/components' ? null : '[aria-busy="true"]');
    // The app shell's main (not the welcome/login screen); the gallery renders standalone.
    const shell = route === '/dev/components' ? 'main' : '#folio-main';
    if (!(await page.locator(shell).count())) problems.push(`${shell} not rendered`);
    const axe = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
    const violations = axe.violations
      .filter((v) => BLOCKING.has(v.impact))
      .map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: v.nodes[0]?.target.join(' ') }));
    results.push({ route, combo: `${viewportName}/${theme}`, problems, violations });
  }
  await context.close();
  return results;
}

const started = performance.now();
const launched = arg('--url') ? null : launch();
const baseUrl = (arg('--url') ?? launched.baseUrl).replace(/\/+$/, '');
let exitCode = 0;
try {
  const { files } = await api(baseUrl, '/files');
  if (!files.length) throw new Error('No portfolio file loaded');
  const fileIds = flag('--all-files') ? files.map((f) => f.id) : [arg('--file', files[0].id)];
  const only = arg('--only');
  const combos = Object.keys(VIEWPORTS).flatMap((v) => THEMES.map((t) => [v, t]));
  const browser = await chromium.launch({ executablePath: executablePath() });
  const results = [];
  for (const fileId of fileIds) {
    const routeList = routes(await detailIds(baseUrl, fileId)).filter((r) => !only || r.startsWith(only));
    const perCombo = await Promise.all(combos.map(([v, t]) => checkCombo(browser, baseUrl, fileId, routeList, v, t)));
    results.push(...perCombo.flat().map((r) => ({ ...r, combo: fileIds.length > 1 ? `${fileId} ${r.combo}` : r.combo })));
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
