#!/usr/bin/env node
/**
 * Regenerates the README screenshots and the hero collage in docs/images/ from a running Folio.
 * Run it per minor release against a disposable instance with the bundled sample portfolio:
 *
 *   CTRL=.agents/skills/verify-folio/scripts/control-folio.mjs
 *   node $CTRL launch --run-id shots            # prints baseUrl; uses a copy of fixtures/
 *   node frontend/scripts/screenshots.mjs --url http://127.0.0.1:<port> [--refresh-quotes]
 *   node $CTRL cleanup
 *
 * --refresh-quotes asks the instance to fetch current prices first (needs internet; only ever
 * against the disposable copy). Needs Playwright with Chromium (`require('playwright')`), which
 * is not a project dependency: preinstalled in Claude cloud sessions, elsewhere
 * `npm i -g playwright && npx playwright install chromium` (set NODE_PATH to the global modules).
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { waitUntil } from './wait.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(name);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};
const baseUrl = arg('--url', 'http://127.0.0.1:8080').replace(/\/+$/, '');
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const outDir = path.resolve(arg('--out', path.join(root, 'docs/images')));
const executablePath = process.env.CHROME_BIN || undefined;

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };

async function api(p, init) {
  const res = await fetch(`${baseUrl}/api/v1${p}`, init);
  if (!res.ok) throw new Error(`${p}: HTTP ${res.status}`);
  return res.json();
}

/**
 * The held security with the most price history (then most bookings), so its page looks alive.
 * The sample file carries almost no prices; without --refresh-quotes the shot scrolls to the
 * bookings instead of an empty chart.
 */
async function pickSecurity(fileId) {
  const { holdings } = await api(`/files/${fileId}/holdings`);
  const details = await Promise.all(
    holdings.map(async (h) => {
      const d = await api(`/files/${fileId}/instruments/${h.securityUuid}?from=2000-01-01`);
      return { uuid: h.securityUuid, prices: d.prices.length, bookings: d.transactions.length };
    }),
  );
  details.sort((a, b) => b.prices - a.prices || b.bookings - a.bookings);
  return details[0];
}

/** Waits for fonts, skeletons and chart canvas animations to settle before the screenshot. */
async function waitForVisuals(page) {
  await page.evaluate(() => document.fonts?.ready);
  let previous = null;
  let stable = 0;
  await waitUntil(
    async () => {
      const state = await page.evaluate(() => ({
        busy: Boolean(document.querySelector('[aria-busy="true"], .animate-pulse')),
        canvases: [...document.querySelectorAll('canvas')]
          .filter((c) => {
            const r = c.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })
          .map((c) => c.toDataURL()),
      }));
      if (state.busy) {
        previous = null;
        stable = 0;
        return false;
      }
      const current = state.canvases.join('\n');
      if (current === previous) stable += 1;
      else {
        previous = current;
        stable = 0;
      }
      return stable >= 2;
    },
    { timeout: 10_000, interval: 100, label: 'charts to finish rendering' },
  );
}

async function shoot(browser, { name, viewport, url, prepare }) {
  const phone = viewport === PHONE;
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone });
  await context.addInitScript(() => {
    localStorage.setItem('folio.theme', 'dark');
    localStorage.setItem('folio.language', 'en');
    for (const store of [localStorage, sessionStorage]) store.setItem('folio.timeframe', JSON.stringify('MAX'));
  });
  const page = await context.newPage();
  await page.goto(`${baseUrl}${url}`, { waitUntil: 'networkidle' });
  if (prepare) await prepare(page);
  await page.waitForLoadState('networkidle');
  await waitForVisuals(page);
  const file = path.join(outDir, `${name}.png`);
  await page.screenshot({ path: file });
  await context.close();
  console.log(`✓ ${path.relative(root, file)}`);
  return file;
}

const donut = async (page) => page.getByRole('button', { name: 'Donut' }).first().click();

function collageHtml(img) {
  const src = (f) => `data:image/png;base64,${fs.readFileSync(f).toString('base64')}`;
  const phone = (f, style) =>
    `<div class="phone" style="${style}"><img src="${src(f)}"></div>`;
  return `<!doctype html><html><head><style>
    html,body{margin:0;width:1600px;height:900px;overflow:hidden;font-family:system-ui,sans-serif}
    body{background:radial-gradient(1200px 700px at 30% 20%,#1e2240 0%,#0d0f1a 60%,#0a0b12 100%)}
    .window{position:absolute;left:48px;top:56px;width:1120px;height:735px;border-radius:14px;overflow:hidden;
      background:#121318;border:1px solid #2a2c36;box-shadow:0 30px 80px rgba(0,0,0,.55)}
    .bar{height:34px;display:flex;align-items:center;gap:8px;padding:0 14px;background:#16171d;border-bottom:1px solid #24262e}
    .dot{width:12px;height:12px;border-radius:50%}
    .url{margin-left:18px;font-size:12px;color:#9aa0ae;background:#1d1f27;border:1px solid #2a2c36;border-radius:6px;padding:3px 12px}
    .window img{display:block;width:1120px;height:auto}
    .phone{position:absolute;width:236px;height:510px;border-radius:30px;padding:8px;background:#1a1b22;
      border:1px solid #33353f;box-shadow:0 30px 70px rgba(0,0,0,.6)}
    .phone img{width:236px;height:510px;border-radius:23px;display:block;object-fit:cover;object-position:top}
  </style></head><body>
    <div class="window"><div class="bar"><span class="dot" style="background:#ff5f57"></span><span class="dot" style="background:#febc2e"></span><span class="dot" style="background:#28c840"></span><span class="url">folio.local — Hosted Portfolio Performance</span></div><img src="${src(img.desktop)}"></div>
    ${phone(img.mobileHoldings, 'left:1182px;top:104px;transform:rotate(1.5deg)')}
    ${phone(img.mobileOverview, 'left:1020px;top:356px;transform:rotate(-1.5deg)')}
    ${phone(img.mobileSecurity, 'left:1318px;top:346px;transform:rotate(2.5deg)')}
  </body></html>`;
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  const { files } = await api('/files');
  if (!files?.length) throw new Error('no portfolio file loaded');
  const fileId = files[0].id;
  if (args.includes('--refresh-quotes')) {
    await api(`/files/${fileId}/quotes/refresh`, { method: 'POST' }).catch((e) => console.warn(`! quote refresh: ${e.message}`));
  }
  const security = await pickSecurity(fileId);
  const scrollToBookings = async (page) => {
    if (security.prices >= 30) return;
    await page.getByRole('tablist').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await page.mouse.move(195, 400);
    await page.mouse.wheel(0, -60);
  };

  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  try {
    const img = {
      desktop: await shoot(browser, { name: 'desktop-overview', viewport: DESKTOP, url: '/' }),
      desktopHoldings: await shoot(browser, { name: 'desktop-holdings-donut', viewport: DESKTOP, url: '/holdings', prepare: donut }),
      mobileOverview: await shoot(browser, { name: 'mobile-overview', viewport: PHONE, url: '/' }),
      mobileHoldings: await shoot(browser, { name: 'mobile-holdings-donut', viewport: PHONE, url: '/holdings', prepare: donut }),
      mobileSecurity: await shoot(browser, { name: 'mobile-security', viewport: PHONE, url: `/securities/${security.uuid}`, prepare: scrollToBookings }),
    };
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.5 });
    const page = await context.newPage();
    await page.setContent(collageHtml(img), { waitUntil: 'load' });
    const hero = path.join(outDir, 'hero-collage.png');
    await page.screenshot({ path: hero });
    console.log(`✓ ${path.relative(root, hero)}`);
  } finally {
    await browser.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
