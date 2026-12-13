#!/usr/bin/env node
/**
 * folio-page.mjs: token-cheap page helpers for swarm agents (playwright-core, no `playwright install`).
 *
 *   digest        [--state S | --url BASE] [--path /holdings] [--viewport 375x812] [--theme dark] [--locale de-DE]
 *                 Compact text of the page: headings, tabs, buttons, visible numbers with their row label, form
 *                 fields, alerts/errors, raw i18n keys, horizontal overflow, console errors. Use it instead of a
 *                 screenshot whenever the question is about content.
 *   wait-for      [--state S | --url BASE] [--path P] (--text T | --role R --name N | --gone T | --url-has X | --idle)
 *                 [--timeout 8000]   Waits robustly; on timeout exits 1 and prints what IS on the page.
 *   contact-sheet --out sheet.png [--cols 4] [--width 360] a.png b.png ...   Many screenshots in one image.
 *
 * With --state (a control-folio state.json) and a running `control-folio browser`, digest/wait-for attach to that
 * Chrome over CDP and read its current page (so they see what `browser click` left behind); --path navigates it.
 * Otherwise they launch their own headless Chromium: CHROME_BIN, else /opt/pw-browsers/chromium.
 * playwright-core comes from frontend/node_modules (npm ci in frontend/) or NODE_PATH.
 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

function parse(argv) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) {
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) flags[argv[i].slice(2)] = argv[++i];
      else flags[argv[i].slice(2)] = true;
    } else rest.push(argv[i]);
  }
  return { flags, rest };
}

function playwright() {
  const req = createRequire(path.join(ROOT, 'frontend/package.json'));
  try {
    return req('playwright-core');
  } catch {
    throw new Error('playwright-core not found: run `npm ci` in frontend/ or set NODE_PATH');
  }
}

function executablePath() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  return fs.existsSync('/opt/pw-browsers/chromium') ? '/opt/pw-browsers/chromium' : undefined;
}

function viewportOf(flags) {
  const [width, height] = String(flags.viewport || '1440x900').split('x').map(Number);
  return { width, height };
}

/** Returns { page, consoleErrors, done } either attached to control-folio's Chrome or on a fresh browser. */
async function openPage(flags) {
  const { chromium } = playwright();
  const state = flags.state ? JSON.parse(fs.readFileSync(flags.state, 'utf8')) : {};
  const base = flags.url || state.baseUrl;
  const consoleErrors = [];
  let page;
  let browser;
  let attached = false;
  if (state.cdpPort && !flags.fresh) {
    try {
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${state.cdpPort}`);
      attached = true;
      const ctx = browser.contexts()[0] || (await browser.newContext());
      page = ctx.pages()[0] || (await ctx.newPage());
      if (flags.viewport) await page.setViewportSize(viewportOf(flags));
    } catch {
      attached = false;
    }
  }
  if (!attached) {
    browser = await chromium.launch({ executablePath: executablePath(), args: ['--no-sandbox'] });
    const viewport = viewportOf(flags);
    const phone = viewport.width <= 430;
    const ctx = await browser.newContext({
      viewport,
      isMobile: phone,
      hasTouch: phone,
      deviceScaleFactor: 1,
      locale: flags.locale || 'en-US',
      colorScheme: flags.theme === 'dark' ? 'dark' : 'light',
    });
    page = await ctx.newPage();
  }
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  const target = flags.path ? (/^[a-z]+:/.test(flags.path) ? flags.path : `${base}${flags.path}`) : !attached ? base : null;
  if (target) {
    await page.goto(target, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
  }
  const done = async () => {
    if (!attached) await browser.close();
    process.exit(process.exitCode || 0);
  };
  return { page, consoleErrors, done };
}

/** Runs in the page: everything a tester needs to judge content, in a few hundred tokens. */
function pageDigest(limit) {
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    const s = getComputedStyle(el);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0;
  };
  const text = (el) => (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
  // Leaf texts joined, so "ACME Corp | 1.234,56 € | +3,2 %" instead of run-together innerText.
  const cells = (el) =>
    [...el.querySelectorAll('*')].filter((c) => !c.children.length && visible(c)).map(text).filter(Boolean).join(' | ') || text(el);
  const nameOf = (el) =>
    el.getAttribute('aria-label') ||
    (el.labels && el.labels[0] && text(el.labels[0])) ||
    el.getAttribute('placeholder') ||
    text(el).slice(0, 60);
  const all = (sel) => [...document.querySelectorAll(sel)].filter(visible);
  const uniq = (xs) => [...new Set(xs.filter(Boolean))];
  const out = {};
  out.url = location.pathname + location.search;
  out.title = document.title;
  out.headings = uniq(all('h1,h2,h3,[role=heading]').map(text)).slice(0, limit);
  out.tabs = all('[role=tab]').map((t) => (t.getAttribute('aria-selected') === 'true' ? `[${text(t)}]` : text(t)));
  out.buttons = uniq(all('button,[role=button],a[href]').map(nameOf)).slice(0, limit);
  const numRe = /[-+−]?\d[\d.,  ]*\s?(%|[A-Z]{3}|€|\$|£|¥)?/;
  const rows = [];
  for (const el of all('body *')) {
    if (el.children.length || !numRe.test(el.textContent || '')) continue;
    const own = text(el);
    if (!own || own.length > 40) continue;
    const ctx = el.closest('[role=row],tr,li,dl>div,[role=listitem],button,a') || el.parentElement;
    const label = ctx ? cells(ctx).slice(0, 120) : own;
    rows.push(label.includes(own) ? label : `${label} :: ${own}`);
  }
  out.numbers = uniq(rows).slice(0, limit * 2);
  out.fields = all('input,select,textarea,[role=combobox],[role=switch],[role=checkbox],[role=radio]').map((f) => {
    const v = f.type === 'checkbox' || f.getAttribute('role') === 'switch' || f.getAttribute('role') === 'checkbox'
      ? (f.checked ?? f.getAttribute('aria-checked'))
      : f.value ?? text(f);
    return `${nameOf(f)} (${f.getAttribute('role') || f.type || f.tagName.toLowerCase()}) = ${String(v).slice(0, 40)}${f.getAttribute('aria-invalid') === 'true' ? ' INVALID' : ''}`;
  });
  out.alerts = uniq(all('[role=alert],[role=status],[aria-live=assertive]').map(text)).slice(0, limit);
  const keyRe = /^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+){1,4}$/;
  out.rawI18nKeys = uniq(all('body *').filter((e) => !e.children.length && keyRe.test(text(e))).map(text)).slice(0, limit);
  out.overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
  out.harnessErrors = window.__folioVerifyErrors || [];
  return out;
}

function printDigest(d, consoleErrors) {
  const lines = [`url: ${d.url}  title: ${d.title}${d.overflowX ? '  HORIZONTAL OVERFLOW' : ''}`];
  const section = (name, xs) => xs && xs.length && lines.push(`${name}:`, ...xs.map((x) => `  ${x}`));
  section('headings', d.headings);
  if (d.tabs.length) lines.push(`tabs: ${d.tabs.join(' | ')}`);
  section('numbers', d.numbers);
  section('fields', d.fields);
  if (d.buttons.length) lines.push(`buttons/links: ${d.buttons.join(' | ')}`);
  section('alerts', d.alerts);
  section('RAW I18N KEYS', d.rawI18nKeys);
  section('CONSOLE ERRORS', [...consoleErrors, ...d.harnessErrors]);
  console.log(lines.join('\n'));
}

async function digest(flags) {
  const { page, consoleErrors, done } = await openPage(flags);
  printDigest(await page.evaluate(pageDigest, Number(flags.limit || 40)), consoleErrors);
  await done();
}

async function waitFor(flags) {
  const { page, consoleErrors, done } = await openPage(flags);
  const timeout = Number(flags.timeout || 8000);
  let what;
  try {
    if (flags.text) {
      what = `text "${flags.text}"`;
      await page.getByText(String(flags.text), { exact: false }).first().waitFor({ state: 'visible', timeout });
    } else if (flags.role) {
      what = `${flags.role} "${flags.name || ''}"`;
      const opts = flags.name ? { name: String(flags.name) } : {};
      await page.getByRole(String(flags.role), opts).first().waitFor({ state: 'visible', timeout });
    } else if (flags.gone) {
      what = `"${flags.gone}" to disappear`;
      await page.getByText(String(flags.gone)).first().waitFor({ state: 'hidden', timeout });
    } else if (flags['url-has']) {
      what = `url containing ${flags['url-has']}`;
      await page.waitForURL((u) => u.href.includes(String(flags['url-has'])), { timeout });
    } else {
      what = 'network idle';
      await page.waitForLoadState('networkidle', { timeout });
    }
    console.log(`ok: ${what}`);
  } catch {
    process.exitCode = 1;
    console.log(`TIMEOUT after ${timeout} ms waiting for ${what}. The page shows:`);
    printDigest(await page.evaluate(pageDigest, 15), consoleErrors);
  }
  await done();
}

async function contactSheet(flags, files) {
  if (!flags.out || !files.length) throw new Error('usage: contact-sheet --out sheet.png a.png b.png ...');
  const { chromium } = playwright();
  const cols = Number(flags.cols || 4);
  const width = Number(flags.width || 360);
  const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const tiles = files
    .map((f) => {
      const data = fs.readFileSync(f).toString('base64');
      return `<figure><img src="data:image/png;base64,${data}"><figcaption>${esc(path.basename(f))}</figcaption></figure>`;
    })
    .join('');
  const html = `<style>body{margin:0;font:12px sans-serif;background:#fff}
    main{display:grid;grid-template-columns:repeat(${cols},${width}px);gap:8px;padding:8px}
    figure{margin:0;border:1px solid #ccc}img{width:${width}px;display:block}figcaption{padding:2px 4px}</style><main>${tiles}</main>`;
  const browser = await chromium.launch({ executablePath: executablePath(), args: ['--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: cols * (width + 8) + 8, height: 600 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.screenshot({ path: String(flags.out), fullPage: true });
  await browser.close();
  console.log(`ok: ${files.length} screenshots -> ${flags.out}`);
}

const [cmd, ...argv] = process.argv.slice(2);
const { flags, rest } = parse(argv);
const run = { digest: () => digest(flags), 'wait-for': () => waitFor(flags), 'contact-sheet': () => contactSheet(flags, rest) }[cmd];
if (!run) {
  console.error('usage: folio-page.mjs digest|wait-for|contact-sheet [options] (see header)');
  process.exit(2);
}
run().catch((e) => {
  console.error(`folio-page: ${e.message}`);
  process.exit(1);
});
