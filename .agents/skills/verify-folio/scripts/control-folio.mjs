#!/usr/bin/env node
/**
 * control-folio.mjs — Self-contained verification harness for Folio.
 * Zero external npm dependencies (uses Node 22 native fetch + WebSocket + CDP).
 *
 * Subcommands:
 *   launch [--run-id ID] [--port PORT] [--auth-mode none|password] [--password PW] [--api-tokens TOK] [--multi-file]
 *          [--scenario PRESET[,PRESET...]] [--seed N]   (folio-fixtures presets instead of copying fixtures/)
 *          [--amount-factor N]                          (with --scenario: all amounts and share counts times N)
 *   doctor [--state FILE]
 *   api <METHOD> <PATH> [--state FILE] [--token TOK] [--body JSON]
 *   browser start [--state FILE] [--cdp-port PORT]
 *   browser open <PATH> [--state FILE] [--viewport WxH] [--touch on|off] [--wait-ms MS]   (--touch: touch screen, `pointer: coarse`)
 *   browser click [--role ROLE] [--name NAME] [--text TEXT] [--state FILE]
 *   browser select --name COMBOBOX --option TEXT [--state FILE]   (opens a Radix select and picks an option in one step)
 *   browser fill [--role ROLE] [--name NAME (aria-label, name, id or <label>)] [--placeholder PH] --value VAL [--state FILE]
 *   browser snapshot --aria --path OUT [--state FILE]
 *   browser screenshot --path OUT [--full-page] [--state FILE]
 *   browser audit [--state FILE]
 *   browser audit-ui [--min-touch 44] [--state FILE]
 *   audit-ui [--min-touch 44] [--state FILE]
 *   browser eval <JS_EXPR> [--state FILE]
 *   cleanup [--state FILE]
 */

import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitUntil } from '../../../../frontend/scripts/wait.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '../../../..');
const REPO_KEY = crypto.createHash('sha256').update(REPO_ROOT).digest('hex').slice(0, 12);
// Scoped per checkout: parallel worktrees must not share their "latest instance" pointer.
const DEFAULT_STATE_POINTER = path.join(os.tmpdir(), `folio-verify-latest-${REPO_KEY}.state`);

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i++;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

function resolveStatePath(flags) {
  if (flags.state) return path.resolve(flags.state);
  if (process.env.FOLIO_VERIFY_STATE) return path.resolve(process.env.FOLIO_VERIFY_STATE);
  if (fs.existsSync(DEFAULT_STATE_POINTER)) {
    return fs.readFileSync(DEFAULT_STATE_POINTER, 'utf8').trim();
  }
  throw new Error('No state file found. Run `launch` first or pass --state <path>.');
}

function loadState(flags) {
  const statePath = resolveStatePath(flags);
  if (!fs.existsSync(statePath)) {
    throw new Error(`State file does not exist: ${statePath}`);
  }
  return { statePath, state: JSON.parse(fs.readFileSync(statePath, 'utf8')) };
}

function saveState(statePath, state) {
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

function isPidAlive(pid) {
  if (!pid || typeof pid !== 'number') return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function findJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin/java'))) {
    return process.env.JAVA_HOME;
  }
  const localJdk = path.join(os.homedir(), '.local/jdks/jdk-21');
  if (fs.existsSync(path.join(localJdk, 'bin/java'))) {
    return localJdk;
  }
  return undefined;
}

function findBrowserExecutable() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  for (const candidate of ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/opt/pw-browsers/chromium']) {
    if (fs.existsSync(candidate)) return candidate;
  }
  const playwrightCache = path.join(os.homedir(), '.cache/ms-playwright');
  if (fs.existsSync(playwrightCache)) {
    const versions = fs.readdirSync(playwrightCache).filter((name) => name.startsWith('chromium-')).sort().reverse();
    for (const version of versions) {
      for (const subpath of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
        const candidate = path.join(playwrightCache, version, subpath);
        if (fs.existsSync(candidate)) return candidate;
      }
    }
  }
  return null;
}

async function waitForHttp(url, timeoutMs = 15000) {
  return waitUntil(
    async () => {
      try {
        const res = await fetch(url);
        return res.ok ? res : null;
      } catch {
        return null;
      }
    },
    { timeout: timeoutMs, interval: 250, label: `HTTP ${url}` },
  );
}

/** Waits until the routed page's API requests, busy controls and skeletons settle. */
async function settlePage(cdp, timeoutMs = 5000) {
  let quiet = 0;
  await waitUntil(
    async () => {
      try {
        const state = await cdp.evalJs(`({
          ready: document.readyState === 'complete',
          pending: window.__folioVerifyPendingRequests || 0,
          busy: Boolean(document.querySelector('[aria-busy="true"], .animate-pulse')),
        })`);
        quiet = state.ready && state.pending === 0 && !state.busy ? quiet + 1 : 0;
      } catch {
        quiet = 0; // navigation replaced the execution context
      }
      return quiet >= 3;
    },
    { timeout: timeoutMs, interval: 50, label: 'page to settle' },
  ).catch(() => {});
}

function copyFixtures(dataDir, multiFile) {
  const fixturesDir = path.join(REPO_ROOT, 'fixtures');
  const fixtureFiles = fs
    .readdirSync(fixturesDir)
    .filter((f) => f.endsWith('.xml') || f.endsWith('.portfolio'));
  if (fixtureFiles.length === 0) {
    throw new Error(`No fixture files found in ${fixturesDir}`);
  }
  for (const f of fixtureFiles) {
    fs.copyFileSync(path.join(fixturesDir, f), path.join(dataDir, f));
  }
  if (multiFile) {
    fs.copyFileSync(path.join(fixturesDir, fixtureFiles[0]), path.join(dataDir, 'second-portfolio.xml'));
  }
}

/** Writes the named folio-fixtures presets (comma-separated) into the data dir, one <preset>.xml each. */
function generateScenarios(scenarios, dataDir, seed, amountFactor) {
  const bin = path.join(REPO_ROOT, 'backend/build/install/folio-backend/bin/folio-fixtures');
  if (!fs.existsSync(bin)) {
    throw new Error(`folio-fixtures not found at ${bin}. Run \`./gradlew installDist\` in backend/ first.`);
  }
  const args = [scenarios, '--out-dir', dataDir];
  if (seed !== undefined) args.push('--seed', String(seed));
  if (amountFactor !== undefined) args.push('--amount-factor', String(amountFactor));
  const javaHome = findJavaHome();
  const env = javaHome ? { ...process.env, JAVA_HOME: javaHome } : process.env;
  const res = spawnSync(bin, args, { env, encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`folio-fixtures failed (${res.status}):\n${res.stderr}${res.stdout}`);
  }
  process.stderr.write(res.stdout);
}

async function cmdLaunch(flags) {
  const runId = flags['run-id'] || `${Date.now()}-${process.pid}`;
  const port = flags.port ? Number(flags.port) : await getFreePort();
  const runDir = path.join(os.tmpdir(), `folio-verify-${runId}`);
  const dataDir = path.join(runDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const backendBin = path.join(
    REPO_ROOT,
    'backend/build/install/folio-backend/bin/folio-backend',
  );
  if (!fs.existsSync(backendBin)) {
    throw new Error(
      `Backend distribution not found at ${backendBin}. Run \`./gradlew installDist\` in backend/ first.`,
    );
  }

  if (flags.scenario) {
    if (flags['multi-file']) throw new Error('--scenario and --multi-file exclude each other (list two presets instead)');
    generateScenarios(String(flags.scenario), dataDir, flags.seed, flags['amount-factor']);
  } else {
    copyFixtures(dataDir, Boolean(flags['multi-file']));
  }

  const staticDir = path.join(REPO_ROOT, 'frontend/dist');
  const logFile = path.join(runDir, 'folio.log');
  const logFd = fs.openSync(logFile, 'a');

  const env = {
    ...process.env,
    FOLIO_PORT: String(port),
    FOLIO_DATA_DIR: dataDir,
    FOLIO_STATIC_DIR: staticDir,
    AUTH_MODE: flags['auth-mode'] || 'none',
    FOLIO_QUOTE_REFRESH_ENABLED: 'false',
  };
  if (flags.password) env.FOLIO_PASSWORD = String(flags.password);
  if (flags['api-tokens']) env.FOLIO_API_TOKENS = String(flags['api-tokens']);
  const javaHome = findJavaHome();
  if (javaHome) {
    env.JAVA_HOME = javaHome;
    env.PATH = `${path.join(javaHome, 'bin')}:${env.PATH || ''}`;
  }

  const child = spawn(backendBin, [], {
    env,
    detached: true,
    stdio: ['ignore', logFd, logFd],
  });
  child.unref();
  fs.closeSync(logFd);

  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const res = await waitForHttp(`${baseUrl}/api/v1/health`, 20000);
    const health = await res.json();
    const statePath = path.join(runDir, 'state.json');
    const state = {
      runId,
      runDir,
      dataDir,
      logFile,
      baseUrl,
      port,
      authMode: env.AUTH_MODE,
      folioPid: child.pid,
      chromePid: null,
      cdpPort: null,
      startedAt: new Date().toISOString(),
      health,
    };
    saveState(statePath, state);
    fs.writeFileSync(DEFAULT_STATE_POINTER, statePath, 'utf8');
    console.log(JSON.stringify({ ok: true, statePath, baseUrl, dataDir, folioPid: child.pid, health }, null, 2));
  } catch (err) {
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch {
      try {
        process.kill(child.pid, 'SIGTERM');
      } catch {
        // ignore
      }
    }
    const logTail = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').slice(-2000) : '';
    throw new Error(`Failed to launch Folio: ${err.message}\nLog:\n${logTail}`);
  }
}

async function cmdDoctor(flags) {
  const { statePath, state } = loadState(flags);
  const alive = isPidAlive(state.folioPid);
  if (!alive) {
    console.error(JSON.stringify({ ok: false, error: `Folio PID ${state.folioPid} is not running`, statePath }, null, 2));
    process.exit(1);
  }
  const healthRes = await fetch(`${state.baseUrl}/api/v1/health`);
  const health = await healthRes.json();
  const uiRes = await fetch(`${state.baseUrl}/`);
  const uiHtml = await uiRes.text();
  const uiServed = uiRes.ok && uiHtml.includes('<div id="root">');

  let filesCount = null;
  if (state.authMode === 'none') {
    const filesRes = await fetch(`${state.baseUrl}/api/v1/files`);
    if (filesRes.ok) {
      const filesBody = await filesRes.json();
      filesCount = Array.isArray(filesBody.files) ? filesBody.files.length : 0;
    }
  }

  const report = {
    ok: healthRes.ok && health.status === 'ok' && uiServed,
    statePath,
    baseUrl: state.baseUrl,
    dataDir: state.dataDir,
    folioPid: state.folioPid,
    chromePid: state.chromePid,
    chromeAlive: state.chromePid ? isPidAlive(state.chromePid) : false,
    health,
    uiServed,
    filesCount,
  };
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) process.exit(1);
}

async function cmdApi(positional, flags) {
  const { state } = loadState(flags);
  const method = (positional[0] || 'GET').toUpperCase();
  const reqPath = positional[1];
  if (!reqPath) throw new Error('Usage: api <METHOD> <PATH>');
  const url = reqPath.startsWith('http') ? reqPath : `${state.baseUrl}${reqPath}`;
  const headers = {};
  if (flags.token) headers['Authorization'] = `Bearer ${flags.token}`;
  if (flags.cookie) headers['Cookie'] = flags.cookie;
  let body;
  if (flags.body) {
    headers['Content-Type'] = 'application/json';
    body = flags.body;
  }
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  let parsed = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // keep raw text
  }
  const out = {
    status: res.status,
    contentType: res.headers.get('content-type'),
    setCookie: res.headers.get('set-cookie'),
    body: parsed,
  };
  console.log(JSON.stringify(out, null, 2));
}

// --- Minimal CDP Client using Node 22 native WebSocket ---

class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.nextId = 1;
    this.pending = new Map();
    this.events = [];
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', reject, { once: true });
    });
    this.ws.addEventListener('message', (evt) => {
      const msg = JSON.parse(evt.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJs(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `JS exception: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`,
      );
    }
    return res.result?.value;
  }

  close() {
    if (this.ws) this.ws.close();
  }
}

async function getPageCdp(state) {
  if (!state.cdpPort) throw new Error('Browser not started. Run `browser start` first.');
  const listRes = await fetch(`http://127.0.0.1:${state.cdpPort}/json/list`);
  const targets = await listRes.json();
  const page = targets.find((t) => t.type === 'page');
  if (!page || !page.webSocketDebuggerUrl) {
    throw new Error('No Chrome page target found.');
  }
  const cdp = new CdpClient(page.webSocketDebuggerUrl);
  await cdp.connect();
  if (state.viewport) {
    const [w, h] = String(state.viewport).split('x').map(Number);
    if (w > 0 && h > 0) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: w,
        height: h,
        deviceScaleFactor: w <= 430 ? 2 : 1,
        mobile: w <= 430,
      });
    }
  }
  if (state.touch) await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  return cdp;
}

/**
 * Gives the window itself the viewport's size. The metrics override ends with each command's connection; with a
 * 1440 px window behind it the page would turn into the desktop layout between two commands, which closes every
 * phone sheet (`onlyBelow`).
 */
async function resizeWindow(cdp, width, height) {
  await cdp.send('Emulation.clearDeviceMetricsOverride');
  const { windowId } = await cdp.send('Browser.getWindowForTarget');
  await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width, height } });
  const chromeHeight = height - (await cdp.evalJs('window.innerHeight'));
  if (chromeHeight > 0) {
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { width, height: height + chromeHeight } });
  }
}

async function cmdBrowser(positional, flags) {
  const sub = positional[0];
  const { statePath, state } = loadState(flags);

  if (sub === 'start') {
    if (state.chromePid && isPidAlive(state.chromePid)) {
      console.log(JSON.stringify({ ok: true, reused: true, chromePid: state.chromePid, cdpPort: state.cdpPort }));
      return;
    }
    const cdpPort = flags['cdp-port'] ? Number(flags['cdp-port']) : await getFreePort();
    const profileDir = path.join(state.runDir, 'chrome-profile');
    fs.mkdirSync(profileDir, { recursive: true });
    const chromeLog = path.join(state.runDir, 'chrome.log');
    const logFd = fs.openSync(chromeLog, 'a');

    const chromeBin = findBrowserExecutable();
    if (!chromeBin) throw new Error('No Chrome/Chromium found. Set CHROME_BIN to a Chromium executable.');
    const child = spawn(
      chromeBin,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--disable-dev-shm-usage',
        `--remote-debugging-port=${cdpPort}`,
        `--user-data-dir=${profileDir}`,
        '--window-size=1440,900',
        'about:blank',
      ],
      { detached: true, stdio: ['ignore', logFd, logFd] },
    );
    child.unref();
    fs.closeSync(logFd);

    await waitForHttp(`http://127.0.0.1:${cdpPort}/json/version`, 15000);
    state.chromePid = child.pid;
    state.cdpPort = cdpPort;
    saveState(statePath, state);
    console.log(JSON.stringify({ ok: true, chromePid: child.pid, cdpPort }, null, 2));
    return;
  }

  const cdp = await getPageCdp(state);
  try {
    if (sub === 'open') {
      const targetPath = positional[1] || '/';
      const url = targetPath.startsWith('http') ? targetPath : `${state.baseUrl}${targetPath}`;
      await cdp.send('Page.enable');
      await cdp.send('Runtime.enable');
      await cdp.send('Console.enable');
      await cdp.send('Network.enable');

      if (flags.touch !== undefined) {
        // Touch tablet / touch laptop: `pointer: coarse` matches at any width (44 px tap targets).
        state.touch = flags.touch !== 'off' && flags.touch !== 'false';
        saveState(statePath, state);
        await cdp.send('Emulation.setTouchEmulationEnabled', state.touch ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
      }
      if (flags.viewport) {
        state.viewport = String(flags.viewport);
        saveState(statePath, state);
        const [w, h] = String(flags.viewport).split('x').map(Number);
        await resizeWindow(cdp, w, h);
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width: w,
          height: h,
          deviceScaleFactor: w <= 430 ? 2 : 1,
          mobile: w <= 430,
        });
      }

      // Install error capture hook before navigation
      await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `
          window.__folioVerifyErrors = [];
          window.__folioVerifyFailedRequests = [];
          window.__folioVerifyPendingRequests = 0;
          const folioOrigFetch = window.fetch.bind(window);
          window.fetch = (...args) => {
            window.__folioVerifyPendingRequests += 1;
            let response;
            try {
              response = folioOrigFetch(...args);
            } catch (e) {
              window.__folioVerifyPendingRequests = Math.max(0, window.__folioVerifyPendingRequests - 1);
              throw e;
            }
            const done = () => {
              window.__folioVerifyPendingRequests = Math.max(0, window.__folioVerifyPendingRequests - 1);
            };
            response.then((res) => {
              try {
                // Keep the request counted until its body arrived, so the page settles after rendering.
                const clone = typeof res.clone === 'function' ? res.clone() : null;
                if (clone) clone.arrayBuffer().then(done, done);
                else done();
              } catch {
                done();
              }
              return res;
            }, () => {
              done();
            });
            return response;
          };
          window.addEventListener('error', (e) => {
            window.__folioVerifyErrors.push('error: ' + (e.message || String(e)));
          });
          window.addEventListener('unhandledrejection', (e) => {
            window.__folioVerifyErrors.push('unhandledrejection: ' + String(e.reason));
          });
          const origErr = console.error.bind(console);
          console.error = (...args) => {
            window.__folioVerifyErrors.push('console.error: ' + args.map(String).join(' '));
            origErr(...args);
          };
        `,
      });

      let previousOrigin = null;
      try {
        previousOrigin = await cdp.evalJs('performance.timeOrigin');
      } catch {
        // starting from a blank target
      }
      await cdp.send('Page.navigate', { url });
      if (flags['wait-ms']) {
        // folio-allow fixed-wait: explicit --wait-ms manual override for exploratory browser open
        await new Promise((r) => setTimeout(r, Number(flags['wait-ms'])));
      } else {
        await waitUntil(
          async () => {
            try {
              return await cdp.evalJs(
                `performance.timeOrigin !== ${JSON.stringify(previousOrigin)} && document.readyState === 'complete'`,
              );
            } catch {
              return false;
            }
          },
          { timeout: 15_000, interval: 50, label: `page ${url} to load` },
        );
        await settlePage(cdp);
      }
      const title = await cdp.evalJs('document.title');
      const currentUrl = await cdp.evalJs('window.location.href');
      console.log(JSON.stringify({ ok: true, url: currentUrl, title }, null, 2));
      return;
    }

    if (sub === 'click') {
      const role = flags.role || '';
      const name = flags.name || '';
      const text = flags.text || '';
      const result = await cdp.evalJs(`(() => {
        const role = ${JSON.stringify(role)};
        const name = ${JSON.stringify(name)};
        const text = ${JSON.stringify(text)};
        const getAccName = (el) => {
          const aria = el.getAttribute('aria-label');
          if (aria) return aria.trim();
          const title = el.getAttribute('title');
          if (title) return title.trim();
          // Fields named by their <label> (e.g. a checkbox inside it) have no text of their own.
          const own = el.innerText || el.textContent || '';
          const label = own.trim() ? own : [...(el.labels || [])].map((l) => l.textContent || '').join(' ');
          return label.replace(/\\s+/g, ' ').trim();
        };
        const roleSelector = {
          button: 'button, [role="button"]',
          link: 'a, [role="link"]',
          tab: '[role="tab"]',
          combobox: 'select, [role="combobox"]',
          textbox: 'input, textarea, [role="textbox"]',
          row: 'tr, [role="row"]',
          switch: '[role="switch"]',
          radio: 'input[type="radio"], [role="radio"]',
          option: 'option, [role="option"]',
          treeitem: '[role="treeitem"]',
          checkbox: 'input[type="checkbox"], [role="checkbox"]',
        }[role] || '*';
        const candidates = [...document.querySelectorAll(roleSelector)].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        let target = null;
        if (name) {
          target = candidates.find((el) => getAccName(el).toLowerCase() === name.toLowerCase())
            || candidates.find((el) => getAccName(el).toLowerCase().includes(name.toLowerCase()));
        } else if (text) {
          target = candidates.find((el) => (el.innerText || '').toLowerCase().includes(text.toLowerCase()));
        }
        if (!target) {
          return { ok: false, error: 'Element not found', role, name, text, sample: candidates.slice(0, 15).map(getAccName) };
        }
        target.scrollIntoView({ block: 'center', inline: 'center' });
        // Radix menu triggers (e.g. the top bar's "Actions" ⋯ menu) open on pointerdown and
        // ignore a bare click(): send a primary-button pointerdown first, and click only when
        // that did not open the menu (triggers that open on click).
        if (target.getAttribute('aria-haspopup') === 'menu' && target.getAttribute('aria-expanded') !== 'true') {
          target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerType: 'mouse', isPrimary: true }));
          if (target.getAttribute('aria-expanded') !== 'true') target.click();
        } else {
          target.click();
        }
        return { ok: true, matched: getAccName(target), tag: target.tagName };
      })()`);
      if (!result.ok) {
        console.error(JSON.stringify(result, null, 2));
        process.exit(1);
      }
      await settlePage(cdp);
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (sub === 'select') {
      // Radix selects close when a new CDP session attaches, so opening and
      // picking must happen inside one evaluation.
      const name = flags.name || '';
      const option = flags.option || '';
      if (!name || !option) throw new Error('Usage: browser select --name <combobox> --option <text>');
      const result = await cdp.evalJs(`(async () => {
        const name = ${JSON.stringify(name)}.toLowerCase();
        const option = ${JSON.stringify(option)}.toLowerCase();
        const frame = () => new Promise((r) => requestAnimationFrame(r));
        const waitFor = async (check, ms) => {
          const deadline = performance.now() + ms;
          while (performance.now() < deadline) {
            const value = check();
            if (value) return value;
            await frame();
          }
          return check();
        };
        const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
        const accName = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim();
        // A form field is named by its <label>, not by the value it shows.
        const boxName = (el) => el.getAttribute('aria-label') || [...(el.labels || [])].map((l) => l.textContent || '').join(' ').replace(/\\s+/g, ' ').trim() || accName(el);
        const boxes = [...document.querySelectorAll('select, [role="combobox"]')].filter(visible);
        const box = boxes.find((el) => boxName(el).toLowerCase() === name)
          || boxes.find((el) => boxName(el).toLowerCase().includes(name))
          || boxes.find((el) => accName(el).toLowerCase().includes(name));
        if (!box) return { ok: false, error: 'Combobox not found', sample: boxes.map(boxName) };
        if (box.tagName === 'SELECT') {
          const opt = [...box.options].find((o) => o.text.trim().toLowerCase() === option)
            || [...box.options].find((o) => o.text.toLowerCase().includes(option));
          if (!opt) return { ok: false, error: 'Option not found', options: [...box.options].map((o) => o.text) };
          box.value = opt.value;
          box.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: true, combobox: boxName(box), selected: opt.text.trim() };
        }
        box.scrollIntoView({ block: 'center' });
        let opts = [];
        // A select that just closed ignores the next click for a moment; retry.
        for (let attempt = 0; attempt < 4 && opts.length === 0; attempt++) {
          box.click();
          opts = (await waitFor(() => {
            const list = [...document.querySelectorAll('[role="option"]')];
            return list.length ? list : null;
          }, 1000)) || [];
        }
        const text = (el) => el.textContent.replace(/\\s+/g, ' ').trim();
        const opt = opts.find((el) => text(el).toLowerCase() === option)
          || opts.find((el) => text(el).toLowerCase().includes(option));
        if (!opt) {
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return { ok: false, error: 'Option not found', options: opts.map(text) };
        }
        const before = text(box);
        opt.click();
        await waitFor(() => text(box) !== before, 1000);
        return { ok: true, combobox: boxName(box), selected: text(opt), value: text(box) };
      })()`);
      if (!result.ok) {
        console.error(JSON.stringify(result, null, 2));
        process.exit(1);
      }
      await settlePage(cdp);
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (sub === 'fill') {
      const name = flags.name || '';
      const placeholder = flags.placeholder || '';
      const value = flags.value ?? '';
      const result = await cdp.evalJs(`(() => {
        const name = ${JSON.stringify(name)};
        const placeholder = ${JSON.stringify(placeholder)};
        const value = ${JSON.stringify(String(value))};
        const inputs = [...document.querySelectorAll('input, textarea, select')].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        const target = inputs.find((el) => {
          const aria = (el.getAttribute('aria-label') || '').toLowerCase();
          const ph = (el.getAttribute('placeholder') || '').toLowerCase();
          const nm = (el.getAttribute('name') || '').toLowerCase();
          const id = (el.getAttribute('id') || '').toLowerCase();
          const label = [...(el.labels || [])].map((l) => l.textContent || '').join(' ').trim().toLowerCase();
          if (name && (aria.includes(name.toLowerCase()) || nm.includes(name.toLowerCase()) || id.includes(name.toLowerCase()) || label.includes(name.toLowerCase()))) return true;
          if (placeholder && ph.includes(placeholder.toLowerCase())) return true;
          return false;
        });
        if (!target) return { ok: false, error: 'Input not found', name, placeholder };
        const proto = target.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : target.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
        if (setter) setter.call(target, value);
        else target.value = value;
        target.dispatchEvent(new Event('input', { bubbles: true }));
        target.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, tag: target.tagName, value: target.value };
      })()`);
      if (!result.ok) {
        console.error(JSON.stringify(result, null, 2));
        process.exit(1);
      }
      await settlePage(cdp);
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    if (sub === 'snapshot') {
      const outPath = flags.path;
      if (!outPath) throw new Error('Usage: browser snapshot --aria --path <file>');
      await cdp.send('Accessibility.enable');
      const { nodes } = await cdp.send('Accessibility.getFullAXTree');
      const lines = [];
      for (const n of nodes) {
        if (n.ignored) continue;
        const role = n.role?.value || '';
        const name = n.name?.value || '';
        if (!name && !['main', 'navigation', 'banner', 'region', 'table', 'list'].includes(role)) continue;
        if (role === 'StaticText' || role === 'InlineTextBox' || role === 'none' || role === 'generic') continue;
        lines.push(`${role}${name ? `: "${name}"` : ''}`);
      }
      fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
      fs.writeFileSync(outPath, lines.join('\n') + '\n', 'utf8');
      console.log(JSON.stringify({ ok: true, path: path.resolve(outPath), lines: lines.length }, null, 2));
      return;
    }

    if (sub === 'screenshot') {
      const outPath = flags.path;
      if (!outPath) throw new Error('Usage: browser screenshot --path <file> [--full-page]');
      const params = { format: 'png' };
      if (flags['full-page']) {
        params.captureBeyondViewport = true;
      }
      const { data } = await cdp.send('Page.captureScreenshot', params);
      fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
      fs.writeFileSync(outPath, Buffer.from(data, 'base64'));
      console.log(JSON.stringify({ ok: true, path: path.resolve(outPath) }, null, 2));
      return;
    }

    if (sub === 'audit') {
      const report = await cdp.evalJs(`(() => {
        const canvases = [...document.querySelectorAll('canvas')].map((c) => {
          const r = c.getBoundingClientRect();
          return { width: Math.round(r.width), height: Math.round(r.height), attrW: c.width, attrH: c.height };
        });
        const brokenCanvases = canvases.filter((c) => c.width === 0 || c.height === 0);
        const scrollWidth = document.documentElement.scrollWidth;
        const innerWidth = window.innerWidth;
        return {
          url: window.location.href,
          title: document.title,
          themeClass: document.documentElement.className,
          viewport: { width: innerWidth, height: window.innerHeight },
          horizontalOverflow: scrollWidth > innerWidth + 1,
          scrollWidth,
          innerWidth,
          canvasCount: canvases.length,
          brokenCanvasCount: brokenCanvases.length,
          canvases,
          errors: window.__folioVerifyErrors || [],
          heading: [...document.querySelectorAll('h1, h2')].find((h) => h.getClientRects().length > 0)?.textContent?.trim() || null,
        };
      })()`);
      console.log(JSON.stringify(report, null, 2));
      return;
    }

    if (sub === 'audit-ui') {
      const minTouch = flags['min-touch'] ? Number(flags['min-touch']) : 44;
      const report = await cdp.evalJs(`((minTouch) => {
        const de = document.documentElement;
        const VW = window.innerWidth;
        const VH = window.innerHeight;
        // Touch input needs 44 px targets: phones, and touch screens at any width (\`pointer: coarse\`, \`browser open --touch on\`).
        const isMobile = VW <= 480 || matchMedia('(pointer: coarse)').matches;
        const findings = [];
        const warnings = [];

        const visible = (el) => {
          if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        };
        const snippet = (el) => (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 48);
        const selOf = (el) => {
          const tag = el.tagName.toLowerCase();
          const role = el.getAttribute('role');
          const id = el.id ? '#' + el.id : '';
          return tag + id + (role ? '[role=' + role + ']' : '');
        };

        // 1. Horizontal overflow + culprit detection
        if (de.scrollWidth > VW + 1) {
          let culprit = 'html';
          for (const el of document.querySelectorAll('body *')) {
            if (!visible(el)) continue;
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.right > VW + 1) {
              culprit = selOf(el) + ' ("' + snippet(el) + '")';
              break;
            }
          }
          findings.push({
            rule: 'horizontal-overflow',
            text: 'Page scrollWidth ' + de.scrollWidth + 'px > innerWidth ' + VW + 'px',
            culprit,
          });
        }

        // 2. Broken canvases (ECharts)
        const canvases = [...document.querySelectorAll('canvas')].map((c) => {
          const r = c.getBoundingClientRect();
          return { width: Math.round(r.width), height: Math.round(r.height) };
        });
        const brokenCanvases = canvases.filter((c) => c.width === 0 || c.height === 0);
        if (brokenCanvases.length > 0) {
          findings.push({
            rule: 'broken-canvas',
            text: brokenCanvases.length + ' canvas element(s) rendered with 0 width or height',
          });
        }

        // 3. Console / runtime errors
        const errors = window.__folioVerifyErrors || [];
        for (const err of errors) {
          findings.push({ rule: 'console-error', text: err });
        }

        // 4. Tooltip z-index / drawer & bottom-nav non-overlap
        const navEl = document.querySelector('nav[aria-label], nav.fixed');
        const navZ = navEl ? (parseInt(getComputedStyle(navEl).zIndex, 10) || 40) : 40;
        const drawers = [...document.querySelectorAll('[role="dialog"], [data-radix-dialog-content]')].filter(visible);
        const tooltips = [...document.querySelectorAll('div')].filter((el) => {
          const s = getComputedStyle(el);
          return s.pointerEvents === 'none' && s.position === 'absolute' && (el.style.zIndex || parseInt(s.zIndex, 10) > 0) && el.closest('[_echarts_instance_], .echarts-for-react, canvas')?.parentElement;
        });
        // Check any fixed/absolute tooltip element with zIndex > navZ (40)
        for (const el of document.querySelectorAll('body > div')) {
          const s = getComputedStyle(el);
          const z = parseInt(s.zIndex, 10);
          if (!Number.isNaN(z) && z > navZ && s.pointerEvents === 'none' && visible(el) && el.textContent.trim()) {
            findings.push({
              rule: 'tooltip-z-index',
              text: 'Floating tooltip z-index ' + z + ' exceeds bottom-nav/drawer layer (' + navZ + ')',
              snippet: snippet(el),
            });
          }
        }
        if (drawers.length > 0 && tooltips.some(visible)) {
          findings.push({
            rule: 'tooltip-drawer-overlap',
            text: 'Chart tooltip remained visible while a modal/drawer is open',
          });
        }

        // 5. Touch target sizes on phones and touch screens (>= minTouch px)
        const undersizedTargets = [];
        if (isMobile) {
          const INTERACTIVE = 'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=link], [role=tab]';
          for (const el of document.querySelectorAll(INTERACTIVE)) {
            if (!visible(el) || el.matches(':disabled')) continue;
            if (el.parentElement?.closest(INTERACTIVE)) continue;
            const r = el.getBoundingClientRect();
            if (r.width <= 2 || r.height <= 2) continue;
            if (r.width < minTouch - 0.5 || r.height < minTouch - 0.5) {
              undersizedTargets.push({
                sel: selOf(el),
                name: snippet(el),
                width: Math.round(r.width),
                height: Math.round(r.height),
              });
            }
          }
          for (const t of undersizedTargets) {
            warnings.push({
              rule: 'touch-target',
              text: 'Tap target ' + t.width + 'x' + t.height + 'px < ' + minTouch + 'px ("' + t.name + '")',
              ...t,
            });
          }
        }

        // 6. WCAG AA text contrast (alpha-composited via 1x1 canvas, Tarn-inspired)
        const cv = document.createElement('canvas');
        cv.width = cv.height = 1;
        const g = cv.getContext('2d', { willReadFrequently: true });
        const paint = (list) => {
          g.globalCompositeOperation = 'copy';
          g.fillStyle = '#000';
          g.fillRect(0, 0, 1, 1);
          g.globalCompositeOperation = 'source-over';
          for (const c of list) {
            g.fillStyle = c;
            g.fillRect(0, 0, 1, 1);
          }
          const d = g.getImageData(0, 0, 1, 1).data;
          return [d[0], d[1], d[2]];
        };
        const lum = ([r, gg, b]) => {
          const f = (v) => {
            v /= 255;
            return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
          };
          return 0.2126 * f(r) + 0.7152 * f(gg) + 0.0722 * f(b);
        };
        const rootBg = getComputedStyle(document.body).backgroundColor || getComputedStyle(de).backgroundColor;
        const bgLayers = (el) => {
          const list = [rootBg];
          const chain = [];
          for (let cur = el; cur && cur !== de; cur = cur.parentElement) chain.push(cur);
          chain.reverse();
          for (const cur of chain) {
            const s = getComputedStyle(cur);
            if (s.backgroundImage && s.backgroundImage !== 'none') return null;
            if (s.backgroundColor && !/^rgba\\(0, 0, 0, 0\\)$|transparent/.test(s.backgroundColor)) {
              list.push(s.backgroundColor);
            }
          }
          return list;
        };

        const contrastChecked = new Set();
        const contrastIssues = [];
        const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = tw.nextNode(); n; n = tw.nextNode()) {
          if (!n.nodeValue || !n.nodeValue.trim()) continue;
          const el = n.parentElement;
          if (!el || contrastChecked.has(el) || !visible(el)) continue;
          if (el.closest(':disabled, [aria-disabled="true"], [aria-hidden="true"], svg, script, style')) continue;
          contrastChecked.add(el);
          const layers = bgLayers(el);
          if (!layers) continue;
          const s = getComputedStyle(el);
          const bg = paint(layers);
          const fg = paint([...layers, s.color]);
          const l1 = lum(bg), l2 = lum(fg);
          const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
          const fs = parseFloat(s.fontSize) || 14;
          const fw = parseInt(s.fontWeight, 10) || 400;
          const need = fs >= 24 || (fs >= 18.66 && fw >= 700) ? 3.0 : 4.5;
          if (ratio < need) {
            contrastIssues.push({
              rule: 'contrast',
              ratio: Math.round(ratio * 100) / 100,
              need,
              text: n.nodeValue.trim().slice(0, 32),
              sel: selOf(el),
              fontSize: fs,
            });
          }
        }
        for (const c of contrastIssues.slice(0, 30)) {
          warnings.push(c);
        }

        return {
          ok: findings.length === 0,
          url: window.location.href,
          themeClass: de.className,
          viewport: { width: VW, height: VH },
          canvasCount: canvases.length,
          findingsCount: findings.length,
          warningsCount: warnings.length,
          undersizedTouchCount: undersizedTargets.length,
          contrastIssueCount: contrastIssues.length,
          findings,
          warnings,
        };
      })(${minTouch})`);
      console.log(JSON.stringify(report, null, 2));
      if (!report.ok) process.exit(1);
      return;
    }

    if (sub === 'eval') {
      const expr = positional.slice(1).join(' ');
      const val = await cdp.evalJs(expr);
      console.log(JSON.stringify({ ok: true, value: val }, null, 2));
      return;
    }

    throw new Error(`Unknown browser subcommand: ${sub}`);
  } finally {
    cdp.close();
  }
}

async function cmdCleanup(flags) {
  const { statePath, state } = loadState(flags);
  const killed = [];
  for (const [label, pid] of [
    ['chrome', state.chromePid],
    ['folio', state.folioPid],
  ]) {
    if (pid && isPidAlive(pid)) {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        try {
          process.kill(pid, 'SIGTERM');
        } catch {
          // ignore
        }
      }
      killed.push({ label, pid });
    }
  }
  if (killed.length > 0) {
    await waitUntil(() => !isPidAlive(state.folioPid) && !isPidAlive(state.chromePid), {
      timeout: 2000,
      interval: 50,
      label: 'Folio and Chrome to exit',
    }).catch(() => {});
  }
  for (const [, pid] of [
    ['chrome', state.chromePid],
    ['folio', state.folioPid],
  ]) {
    if (pid && isPidAlive(pid)) {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // ignore
        }
      }
    }
  }
  if (state.runDir && state.runDir.startsWith(path.join(os.tmpdir(), 'folio-verify-'))) {
    fs.rmSync(state.runDir, { recursive: true, force: true });
  }
  if (fs.existsSync(DEFAULT_STATE_POINTER)) {
    const ptr = fs.readFileSync(DEFAULT_STATE_POINTER, 'utf8').trim();
    if (ptr === statePath) fs.rmSync(DEFAULT_STATE_POINTER, { force: true });
  }
  console.log(JSON.stringify({ ok: true, killed, removedRunDir: state.runDir }, null, 2));
}

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const cmd = positional[0];
  try {
    if (cmd === 'launch') await cmdLaunch(flags);
    else if (cmd === 'doctor') await cmdDoctor(flags);
    else if (cmd === 'api') await cmdApi(positional.slice(1), flags);
    else if (cmd === 'browser') await cmdBrowser(positional.slice(1), flags);
    else if (cmd === 'audit-ui') await cmdBrowser(['audit-ui', ...positional.slice(1)], flags);
    else if (cmd === 'cleanup') await cmdCleanup(flags);
    else {
      console.error('Usage: control-folio.mjs <launch|doctor|api|browser|cleanup> [options]');
      process.exit(2);
    }
  } catch (err) {
    console.error(`ERROR: ${err.message}`);
    process.exit(1);
  }
}

main();
