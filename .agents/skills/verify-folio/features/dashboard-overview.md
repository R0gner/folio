# Dashboard Overview

The Portfolio Overview displays top-level KPIs (Total Value, Total Gain, TTWROR, IRR, Cash), an interactive ECharts performance chart with Return (%)/Value mode and timeframe pills, an allocation donut, and a Top Holdings snapshot across Desktop and Mobile in Dark and Light modes. It also covers the app shell (sidebar, drawer, PWA).

## Sub-features

- `overview-kpis` renders Total Value (with valuation date when `dayChange` is zero) and a symmetrical 2×2/4-col grid of `Total Gain` (sub-line `Inv. …`), `TTWROR` (`… p.a.`), `IRR (Annualized)` (`DD …` max drawdown) and `Cash` (`Div. …`), formatted via `Intl.NumberFormat`.
- `overview-hero-performance` combines Total Value, 4 period KPIs, the period-baseline green/red Performance chart (defaulting to `Value` mode and `Max` timeframe, `origin: baseline` area fill), and inline `1M`–`Max` timeframe pills directly below the chart in one cohesive Hero Performance module (with 2-row Portrait / 1-row Landscape Fullscreen modal).
- `overview-performance-chart` switches between `Value` (default) and `Return (%)` modes, supports 200ms long-press touch-scrubbing on Mobile, compact currency Y-axis ticks, and a fullscreen modal (button `Fullscreen chart`, closed with `Close fullscreen`; the modal repeats the `Value` / `Return (%)` buttons).
- `overview-allocation-donut` defaults to the best-populated taxonomy (`Wertpapierart` / `Asset` / `Anlagekategorien` or highest classified) with the current-level total centered inside the Donut ring, multi-level drill-down, and an inline taxonomy switcher persisted per file in `localStorage`.
- `overview-navigation-and-pwa` uses a collapsible sidebar on Desktop (`>=768px`, toggle fixed top-left; collapse animates width and fades labels while icons stay put; the Folio brand glides into the top bar while collapsed) and a slide-out hamburger sidebar drawer on Mobile (`<768px`, no bottom nav; button `Open navigation menu` opens the `Mobile navigation` dialog). The sidebar has two groups (`Portfolio`: Overview, Holdings, Transactions, Accounts & Depots, Watchlist; `Analysis`: Allocation, Dividends, Trades) and a pinned footer (`Alerts`, `Log`, `Settings`). The top bar holds only the filters, `Import` and `Refresh EoD quotes`; theme, language and default currency live in Settings ([`settings.md`](settings.md)). It serves auto-updating PWA assets (`/manifest.webmanifest`, `/sw.js`, PNG icons).

## How to get to it (user POV)

- Open `/` in the browser (default landing route).
- Choose `Overview` in the desktop sidebar or mobile slide-out sidebar drawer.
- Query `GET /api/v1/files/{id}/overview` and `GET /api/v1/files/{id}/performance`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true` with `filesLoaded >= 1`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Overview (Desktop Dark).** Open `/` at `1440x900`. Run `$CTRL browser open / --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Portfolio Overview"` (on phones the compact top bar title `"Overview"`), `themeClass` is `"dark"`, `canvasCount` is `2`, `brokenCanvasCount` is `0`, and `errors` is `[]`.
- **Switch timeframe.** `Max` is the default, so prove the switch: `$CTRL browser click --role button --name "1Y"`, then `--name "Max"`. The pills sit in the `Timeframe` group with `aria-pressed`; under `Max` the KPIs show the full history (`TTWROR -3.08%`, `IRR (Annualized) -0.53%`, `Div. €882.59`).
- **Chart mode and fullscreen.** Click `Return (%)`, then `Value`; click `Fullscreen chart` and close it with `Close fullscreen`.
- **Custom period.** Click `Custom period`: a `Period` sheet opens with `Edit` and `New period`; `GET /api/v1/files/sample/reporting-periods` returns HTTP `200` with `periods`.
- **Theme and locale.** Switched in Settings → General; drive them as described in [`settings.md`](settings.md), then re-open `/` and check `themeClass` / `heading` (`"Portfolio-Übersicht"` in German).
- **Verify Mobile 375x812.** Re-open `/` at `375x812`. Run `$CTRL browser open / --viewport 375x812` and `$CTRL browser audit`, then click `Open navigation menu` (drawer `Mobile navigation` lists the same groups and footer). `viewport.width` is `375`, `horizontalOverflow` is `false`, `brokenCanvasCount` is `0`, and `errors` is `[]`.
- **Verify API backing.** Run `$CTRL api GET /api/v1/files/sample/overview` and `$CTRL api GET /api/v1/files/sample/performance`. Both return HTTP `200`: `/overview` has `kpis.totalValue` (`16308.78` EUR), `kpis.dividends` (`882.59`) and `allocation` (no series); `/performance` has `series.length > 0` and `kpis.endValue` (`16308.78`).
- **Proof.** Capture ARIA snapshot and screenshot: `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/overview.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/overview.png"`.

## Gotchas

- Timeframe pills are `1M`, `YTD`, `1Y`, `3Y`, `5Y`, `Max` plus a 7th pill (calendar icon, `aria-label` "Custom period") that opens the file's custom reporting periods (`GET /reporting-periods`, PP's `reporting-periods` settings shared with PP desktop): pick one, add one (`reportingPeriod.add`) or remove via `Edit`. The choice persists per device (`localStorage` `folio.timeframe`); a custom period passes PP's interval start (the day before) as `from`. A selected period removed elsewhere (another tab, an agent) falls back to `Max` once the period list refetches (see `ui-revision-sync`).

- `fixtures/sample.xml` contains historical prices and transactions primarily from 2013–2024, so `1Y` and shorter show a flat `0.00%` line. The default timeframe is `Max` (unless `folio.timeframe` in `localStorage` says otherwise); use it to verify the multi-year curve and non-zero TTWROR/IRR.
- On Mobile (`375x812`), the depot and category filters live in the `Filters` sheet; theme, language and currency are only in Settings.
- Keyboard and screen readers (shared primitives, every page): closing any sheet, dialog, the mobile drawer or the fullscreen chart returns focus to what opened it (row, button, menu trigger), also without a Radix `trigger`; the drawer and fullscreen chart move focus inside and keep Tab there. `PageTabs` are one Tab stop with Left/Right/Home/End; sortable table heads carry `aria-sort`; clickable rows show an accent outline on keyboard focus; a `busy` button stays focused (`aria-disabled`). `<html lang>` follows the UI language, the nav link of the current page (or of a detail page's origin) has `aria-current="page"`, a "Skip to content" link is the first Tab stop (visible on focus, moves focus to `<main id="folio-main">`), then the desktop brand. Focused controls scroll to below the sticky top bar and page tabs (`scroll-padding-top` on `<html>`), `PageTabs` show a focus ring and have names like "Trades (1)", and a `Switch` stays focused while its change saves (`aria-disabled`).
- Touch targets and contrast (shared primitives, every page): below `md` (768 px) `Button` (every size), `Input`, `SearchInput`, `SelectTrigger`, `SegmentedControl`, `Switch`, `ListHeader` actions, filter chips, detail-sheet copy buttons and donut legend rows are at least 44 px; desktop keeps the compact sizes. `audit-ui` at `375x812` should report no `touch-target` warning for these. The text tokens `fg-subtle`, `fg-muted`, `positive` and `negative` reach WCAG AA 4.5:1 on `bg`, `surface` and `surface-hover` in both themes (`index.css`), so sidebar section labels, sub-lines, hints and P&L chips pass the `contrast` rule.
- Only client routes get the SPA shell: unknown `/api/*` paths are `404` problem+json and missing `/assets/*` files a plain `404`, whatever the `Accept` header. A request Jetty cannot parse (`%zz`) is a `400` problem+json, also in the browser. With the server down, query errors read `errors.unreachable` (`Folio is not reachable…`) instead of `Failed to fetch`.
- A stored `folio.timeframe` with unparsable or inverted `from`/`to` falls back to `Max`. The API answers an inverted range (`from` after `to`) with `400` instead of rewriting it, and `reportingPeriod.add`/`reportingPeriods.set` reject codes the New period form would block (`L0Y0`, `L1Y13`, `D0`, reversed `F`, `Y99999`) with `422 period-invalid`. Removing the last stored period brings back PP's defaults (last 1/2/3 years), as PP desktop does.
- A double click on an allocation legend row drills one level and never opens the position that appears under the pointer (repeat press within 500 ms dropped).
- Formatting (`lib/format.ts`, every page): date-only values (`2024-02-29`) are calendar days and read the same in every browser time zone; "today" for the timeframe pills is the browser's local date. Amounts use the currency's own digits (`¥0`, `€0.00`), shares up to 8 decimals (PP precision), `1 Share` / `2 Shares`. Chart value axes print each tick exactly (`€15.5k`, `€16k`, `0.5%`, `€1.6B` / `1,6 Mrd. €`; a very narrow range shows full values such as `€29,679.5`), so no label repeats. The TTWROR `p.a.` line is clamped like IRR (`> +9,999%`).
- A quick tap on a chart (phone) shows nothing and leaves no tooltip or crosshair behind; only a long-press scrub shows the tooltip.
