#!/usr/bin/env node
/**
 * Interaction latency budget (AGENTS.md "Performance"). Not part of `npm run check`: it needs a
 * running Folio and takes ~30 s. Run it after UI changes to lists, sheets or tabs:
 *
 *   npm run perf -- --url http://127.0.0.1:8811 [--throttle 4] [--chrome /usr/bin/google-chrome]
 *
 * Point it at a disposable instance (control-folio launch, or a copy of a real file); it only reads.
 * Phone viewport, touch, CPU throttled (default 4x, roughly a mid-range phone). Each probe measures
 * tap → first frame that shows the result (MutationObserver + two animation frames), median of 5.
 * Zero dependencies: Chrome DevTools Protocol over Node's built-in WebSocket.
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitUntil } from './wait.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), []),
);
const BASE = (args.url ?? 'http://127.0.0.1:8811').replace(/\/$/, '');
const THROTTLE = Number(args.throttle ?? 4);
const CHROME = args.chrome ?? process.env.CHROME_BIN ?? '/usr/bin/google-chrome';

/** Budgets in ms at the given throttle. Raise one only with a reason in the commit message. */
const PROBES = [
  { name: 'trade sheet', path: '/trades', tap: 'li [role=button]', expect: '[role=dialog][data-state=open]', budget: 250 },
  { name: 'booking sheet', path: '/transactions', tap: 'li [role=button]', expect: '[role=dialog][data-state=open]', budget: 200 },
  { name: 'holding → security page', path: '/holdings', tap: 'li [role=link]', expect: '[role=tablist]', budget: 600, navigates: true },
  { name: 'page tab switch', path: '/activity', tap: '[role=tab]:not([aria-selected=true])', expect: '[role=tabpanel]', budget: 200, first: true },
];
const RUNS = 5;

async function startChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'folio-perf-'));
  const port = 9300 + Math.floor(Math.random() * 500);
  const proc = spawn(CHROME, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    'about:blank',
  ]);
  try {
    const page = await waitUntil(
      async () => {
        try {
          const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
          return targets.find((t) => t.type === 'page') ?? null;
        } catch {
          return null;
        }
      },
      { timeout: 5000, interval: 100, label: `Chrome DevTools endpoint (${CHROME})` },
    );
    return { proc, profile, wsUrl: page.webSocketDebuggerUrl };
  } catch (e) {
    proc.kill();
    throw e;
  }
}

function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++id;
      pending.set(n, { resolve, reject });
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  return new Promise((resolve) => (ws.onopen = () => resolve({ send, close: () => ws.close() })));
}

async function evaluate(cdp, expression) {
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
}

async function load(cdp, path, readySelector) {
  await cdp.send('Page.navigate', { url: BASE + path });
  // Wait until the routed page rendered its data (ready = the row or tab about to be tapped).
  await waitUntil(
    async () => {
      try {
        return await evaluate(
          cdp,
          `(() => {
            if (document.readyState !== 'complete') return false;
            if (document.querySelector('[aria-busy="true"], .animate-pulse')) return false;
            const el = document.querySelector(${JSON.stringify(readySelector)});
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          })()`,
        );
      } catch {
        return false;
      }
    },
    { timeout: 10_000, interval: 50, label: `${path} to render ${readySelector}` },
  );
}

async function waitForSheetClosed(cdp) {
  await waitUntil(
    async () => {
      try {
        return await evaluate(
          cdp,
          `(() => {
            const visible = (el) => {
              const r = el.getBoundingClientRect();
              const s = getComputedStyle(el);
              return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && Number(s.opacity) > 0;
            };
            return ![...document.querySelectorAll('[role=dialog][data-state], [role=alertdialog][data-state]')].some(visible);
          })()`,
        );
      } catch {
        return false;
      }
    },
    { timeout: 3000, interval: 50, label: 'the sheet to close' },
  );
}

/** In-page: tap the n-th match, resolve with ms until `expect` is in the DOM and painted. */
const measure = (tap, expect, n) => `new Promise((resolve, reject) => {
  const el = document.querySelectorAll(${JSON.stringify(tap)})[${n}];
  if (!el) return reject(new Error('nothing to tap: ' + ${JSON.stringify(tap)}));
  const before = document.querySelector(${JSON.stringify(expect)});
  const t0 = performance.now();
  const done = () => requestAnimationFrame(() => requestAnimationFrame(() => resolve(Math.round(performance.now() - t0))));
  const mo = new MutationObserver(() => {
    const now = document.querySelector(${JSON.stringify(expect)});
    if (now && now !== before) { mo.disconnect(); done(); }
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true });
  setTimeout(() => { mo.disconnect(); reject(new Error('timeout')); }, 5000);
  el.click();
})`;

const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

const chrome = await startChrome();
let failed = 0;
try {
  const cdp = await connect(chrome.wsUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });

  console.log(`Folio interaction budget · ${BASE} · CPU ${THROTTLE}x · median of ${RUNS}`);
  for (const p of PROBES) {
    const times = [];
    try {
      for (let i = 0; i < RUNS; i++) {
        if (i === 0 || p.navigates) await load(cdp, p.path, p.tap);
        const pressedAt = Date.now();
        times.push(await evaluate(cdp, measure(p.tap, p.expect, p.navigates || p.first ? 0 : i)));
        if (!p.navigates && !p.first) {
          // Close sheets (Escape), wait for their exit animation, then for the row repeat guard (500 ms).
          await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
          await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
          await waitForSheetClosed(cdp);
          await waitUntil(() => Date.now() - pressedAt >= 550, {
            timeout: 2000,
            interval: 25,
            label: 'the row repeat guard window',
          });
        }
      }
      const m = median(times);
      const ok = m <= p.budget;
      if (!ok) failed++;
      console.log(`${ok ? '✓' : '✗'} ${p.name.padEnd(26)} ${String(m).padStart(4)} ms  (budget ${p.budget}, runs ${times.join('/')})`);
    } catch (e) {
      failed++;
      console.log(`✗ ${p.name.padEnd(26)} ${e.message}`);
    }
  }
  cdp.close();
} finally {
  chrome.proc.kill();
  await waitUntil(() => chrome.proc.exitCode !== null || chrome.proc.signalCode !== null, {
    timeout: 2000,
    interval: 50,
    label: 'Chrome to exit',
  }).catch(() => {});
  rmSync(chrome.profile, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
