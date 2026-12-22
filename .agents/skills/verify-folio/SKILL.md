---
name: verify-folio
description: "Live end-to-end verification skill for Folio (Hosted Portfolio Performance) covering its Web UI (Desktop 1440x900 & Mobile 375x812, Dark & Light Mode, EN & DE), REST API (/api/v1/*), auth modes, and atomic file persistence against disposable fixture copies. Use whenever proving a v0.1+ user-facing change or auditing the Feature Map."
---

# Verify Folio

Folio exposes two user-facing surfaces served from a single Java 21 / Javalin 6 process:
- **Primary surface:** React 19 PWA Web UI (`frontend/dist/` served at `/`), responsive across Desktop (`1440x900`) and Mobile (`375x812`) in Dark and Light modes and `EN`/`DE` locales.
- **Secondary surface:** REST API (`/api/v1/*`) backed by unmodified Portfolio Performance Core (`name.abuchen.portfolio`).

All verification runs through the self-contained, zero-dependency Node 22 + Chrome CDP harness at `.agents/skills/verify-folio/scripts/control-folio.mjs` (referred to below as `control-folio`). Never drive a user's real portfolio directory or an instance you did not launch.

```bash
CTRL=.agents/skills/verify-folio/scripts/control-folio.mjs
```

## Prerequisites

- Backend distribution built once: `cd backend && ./gradlew installDist` (produces `backend/build/install/folio-backend/bin/folio-backend` with 50 signature-stripped PP Core JARs, plus `bin/folio-fixtures` for `--scenario`).
- Frontend bundle built once: `cd frontend && npm ci && npm run build` (produces `frontend/dist/`).
- Runtime tools on PATH: Java 21 (`JAVA_HOME` or `~/.local/jdks/jdk-21`), Node 22+, a Chrome/Chromium binary (`CHROME_BIN`, `google-chrome`/`chromium`, `/opt/pw-browsers/chromium`, or the Playwright browser cache). `./verify e2e` serializes runs per host with `flock` when available.

## Launch

Start an isolated Folio instance against a disposable copy of `fixtures/` on a free ephemeral port:

```bash
$CTRL launch --run-id verify-$(date +%s)
```

Options:
- `--port <port>`: pin a specific loopback port (default: ephemeral free port).
- `--auth-mode password --password <pw> --api-tokens <tok>`: test authenticated mode and Bearer tokens.
- `--multi-file`: copy `fixtures/sample.xml` twice (`sample.xml` and `second-portfolio.xml`) so the header File Switcher is visible.
- `--scenario <preset>[,<preset>...] [--seed N]`: instead of copying `fixtures/`, generate the named folio-fixtures presets (`edge-basic`, `multi-currency`, `retired`, `oversell`, `negative-cash`, `unicode`, `taxonomies-deep`, `plans`, `client-filters`, `large`, `huge`, `empty`) into the data dir, one file per preset (file id = preset name). Use them for edge cases instead of building data through the write API; presets and sizes are listed in [fixtures/README.md](../../../fixtures/README.md). Two presets also show the File Switcher. `--amount-factor N` multiplies every amount and share count (prices, ids and texts stay the same), so two instances differ only where an amount shows.

Launch copies `fixtures/*.xml` and `fixtures/*.portfolio` into `/tmp/folio-verify-<runId>/data`, sets `FOLIO_DATA_DIR` and `FOLIO_STATIC_DIR=frontend/dist`, starts `folio-backend`, waits until `GET /api/v1/health` returns `200 {"status":"ok",...}`, and writes `/tmp/folio-verify-<runId>/state.json` (also recorded in `/tmp/folio-verify-latest.state`).

Start the headless Chrome CDP browser attached to the same run:

```bash
$CTRL browser start
```

Multiple runs can execute side-by-side without colliding by passing `--run-id <id>` on `launch` and `--state /tmp/folio-verify-<id>/state.json` on every subsequent command.

For a broad regression sweep before driving single features, `./verify e2e [--scenario <presets> --all-files]` launches its own instance the same way and checks every route on phone/desktop in light/dark for console errors, failed API calls and axe violations (`frontend/scripts/e2e-smoke.mjs`).

## Doctor

Run this read-only health check before driving any feature (and whenever anything looks unexpected):

```bash
$CTRL doctor
```

Doctor verifies:
1. The exact `folioPid` from `state.json` is alive.
2. `GET /api/v1/health` returns `200` with `status: "ok"`, `version`, `ppCoreVersion`, and `filesLoaded >= 1`.
3. `GET /` serves the built SPA (`<div id="root">`).
4. In `AUTH_MODE=none`, `GET /api/v1/files` returns at least one loaded portfolio file.

If `doctor` exits non-zero, do not drive the instance; inspect `/tmp/folio-verify-<runId>/folio.log`, clean up, and fix the base issue first.

## Drive

Every user-facing feature has a maintained recipe in `.agents/skills/verify-folio/features/<feature-id>.md`. Start from the [Feature Map index](features/README.md).

Core harness commands:
- **Navigate & set viewport:** `$CTRL browser open / --viewport 1440x900` (or `375x812` for Mobile). Viewport is persisted in `state.json` across subsequent commands, and the browser window takes its size, so a phone sheet stays open between two commands.
- **Click by ARIA role & accessible name:** `$CTRL browser click --role button --name "Max"`; a menu trigger (`aria-haspopup="menu"`, e.g. the top bar `"Actions"` ⋯ button) gets a pointerdown first, so `click --name "Actions"` followed by `click --name "<menu item>"` works (roles: `button`, `link`, `tab`, `combobox`, `textbox`, `row`, `switch`, `radio`, `option`, `treeitem`, `checkbox`)
- **Pick from a select (Radix or native):** `$CTRL browser select --name "Accounts & depots" --option "Brokerage Account"` opens the combobox and picks the option in one step (a separate `click` on the trigger closes again when the next command attaches).
- **Fill an input by label/placeholder:** `$CTRL browser fill --placeholder "Search" --value "iShares"`
- **Audit page health:** `$CTRL browser audit` — returns JSON with `errors` (console/page errors), `horizontalOverflow` (`scrollWidth > innerWidth + 1`), `canvasCount`, `brokenCanvasCount`, `themeClass`, and the first visible `h1`/`h2` as `heading`.
- **Automated UI Quality Audit (`audit-ui`, Tarn-inspired):** `$CTRL audit-ui` (or `$CTRL browser audit-ui --min-touch 44`) — runs automated checks for horizontal overflow with culprit detection, zero broken canvases, console/runtime errors, tooltip z-index vs. drawer/bottom-nav non-overlap, tap-target sizes (`>= 44x44px`) on phones and touch screens (`pointer: coarse`; emulate a touch tablet with `browser open <path> --viewport 1024x768 --touch on`, `--touch off` to go back), and alpha-composited WCAG AA text contrast (`>= 4.5:1` normal / `>= 3.0:1` large) in both Dark & Light modes. See [docs/design-system.md](../../../docs/design-system.md) and the 4-tier living gallery at `/dev/components` (`?tab=foundations|primitives|patterns|templates`) for token, button, overlay, and mask header contracts.
- **Call REST API:** `$CTRL api GET /api/v1/files/sample/overview?currency=USD` (supports `--token <tok>`, `--cookie <c>`, `--body <json>`).

Stable handles (see `frontend/src/lib/routes.ts` and `frontend/src/i18n/en.json` when in doubt):
- Sidebar group `Portfolio`: `"Overview"`, `"Holdings"`, `"Transactions"`, `"Accounts & Depots"`, `"Watchlist"`. Group `Analysis`: `"Performance"`, `"Allocation"`, `"Income & costs"`, `"Trades"`, `"Savings plans"`. Group `Manage` (collapsed): `"Securities"`, `"Classifications"`, `"Dashboards"`, `"Files"`, `"Log"`. Pinned footer: `"Alerts"`, `"Settings"`.
- Top bar (Desktop): `"Accounts & depots"` filter, `"Category"` filter (only with taxonomies), file switcher (only with >1 file), `"Import"`, `"Refresh quotes"`. Mobile: `"Filters"` opens the filter sheet.
- Settings (`/settings`): tabs `"General"` (theme, language, reporting currency), `"Quote sources"`, `"Rules"`.
- Overview chart controls: `"Return (%)"`, `"Value"`, `"1M"`, `"YTD"`, `"1Y"`, `"3Y"`, `"5Y"`, `"Max"`, `"Custom period"`.

## Evidence

Store captured proof artifacts outside `/tmp/folio-verify-*` so cleanup never deletes them (for example under `artifacts/verify-folio/<runId>/` or your agent's brain/evidence directory):

```bash
EVIDENCE_DIR=/tmp/folio-proof-$(date +%s)
$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/overview.aria.txt"
$CTRL browser screenshot --path "$EVIDENCE_DIR/overview.png"
```

Proof standards:
- Exercise the real user path (browser click/navigation or public REST endpoint), never internal setters or mock state.
- Capture both the action and the resulting observable state (`audit` output + ARIA snapshot + screenshot for UI; HTTP status + key response fields for API).
- On UI views, require `errors: []`, `brokenCanvasCount: 0`, and `horizontalOverflow: false` on both `1440x900` and `375x812`.
- Never weaken a check to make it pass; document fixture or precondition gaps under the feature's `## Gotchas`.

## Cleanup

Always tear down the instance you started — even after a failed run:

```bash
$CTRL cleanup
```

Cleanup sends `SIGTERM` (and `SIGKILL` fallback) **only** to the exact `folioPid` and `chromePid` recorded in `state.json`, and removes `/tmp/folio-verify-<runId>/`. It never kills by process name and never touches captured evidence outside `/tmp/folio-verify-<runId>/`.

## Helpers

- `.agents/skills/verify-folio/scripts/control-folio.mjs` (executable): zero-dependency Node 22 CLI implementing `launch`, `doctor`, `api`, `browser` (`start`, `open`, `click`, `select`, `fill`, `snapshot`, `screenshot`, `audit`, `eval`), and `cleanup`. Invoke directly (`./.agents/skills/verify-folio/scripts/control-folio.mjs <cmd>`).
