# Dashboard Overview

The Portfolio Overview displays top-level KPIs (Total Value, Total Gain, TTWROR, IRR, Cash), an interactive ECharts performance chart with Return (%)/Value mode and timeframe pills, an allocation donut, and a Top Holdings snapshot across Desktop and Mobile in Dark and Light modes.

## Sub-features

- `overview-kpis` renders Total Value (with valuation date when `dayChange` is zero) and a symmetrical 2×2/4-col grid of Total Gain, TTWROR, IRR, and Cash formatted via `Intl.NumberFormat`.
- `overview-hero-performance` combines Total Value, 4 period KPIs, the period-baseline green/red Performance chart (defaulting to `Value` mode and `Max` timeframe, `origin: baseline` area fill), and inline `1M`–`Max` timeframe pills directly below the chart in one cohesive Hero Performance module (with 2-row Portrait / 1-row Landscape Fullscreen modal).
- `overview-performance-chart` switches between `Return (%)` and `Value` modes, supports 200ms long-press touch-scrubbing on Mobile, compact currency Y-axis ticks, and a fullscreen modal (`Maximize2`).
- `overview-allocation-donut` defaults to the best-populated taxonomy (`Wertpapierart` / `Asset` / `Anlagekategorien` or highest classified) with the current-level total centered inside the Donut ring, multi-level drill-down, and an inline taxonomy switcher persisted per file in `localStorage`.
- `overview-navigation-and-pwa` uses a collapsible sidebar on Desktop (`>=768px`, toggle fixed top-left; collapse animates width and fades labels while icons stay put; the Folio brand glides into the top bar while collapsed) and a slide-out hamburger sidebar drawer on Mobile (`<768px`, no bottom nav), toggles Dark/Light mode and EN/DE localization, and serves auto-updating PWA assets (`/manifest.webmanifest`, `/sw.js`, PNG icons).

## How to get to it (user POV)

- Open `/` in the browser (default landing route).
- Choose `Overview` in the desktop sidebar or mobile slide-out sidebar drawer.
- Query `GET /api/v1/files/{id}/overview` and `GET /api/v1/files/{id}/performance`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true` with `filesLoaded >= 1`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Overview (Desktop Dark).** Open `/` at `1440x900`. Run `$CTRL browser open / --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Portfolio Overview"`, `themeClass` is `"dark"`, `canvasCount` is `2`, `brokenCanvasCount` is `0`, and `errors` is `[]`.
- **Switch timeframe to Max.** Click the `Max` pill so historical `sample.xml` performance is plotted. Run `$CTRL browser click --role button --name "Max"`. KPIs update to non-zero historical values (e.g. `TTWROR -3.08%`, `Total Dividends: €882.59`).
- **Toggle Light Mode.** Click `Light mode`. Run `$CTRL browser click --role button --name "Light mode"` and `$CTRL browser audit`. `themeClass` becomes `"light"` with `errors: []`. Switch back via `$CTRL browser click --role button --name "Dark mode"`.
- **Toggle German locale.** Click `DE`. Run `$CTRL browser click --role button --name "DE"` and `$CTRL browser audit`. `heading` becomes `"Portfolio-Übersicht"`. Return to English via `$CTRL browser click --role button --name "EN"`.
- **Verify Mobile 375x812.** Re-open `/` at `375x812`. Run `$CTRL browser open / --viewport 375x812` and `$CTRL browser audit`. `viewport.width` is `375`, `horizontalOverflow` is `false`, `brokenCanvasCount` is `0`, and `errors` is `[]`.
- **Verify API backing.** Run `$CTRL api GET /api/v1/files/sample/overview` and `$CTRL api GET /api/v1/files/sample/performance`. Both return HTTP `200` with `kpis.totalValue` (`16308.78` EUR) and `series.length > 0`.
- **Proof.** Capture ARIA snapshot and screenshot: `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/overview.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/overview.png"`.

## Gotchas

- Timeframe pills are `1M`, `YTD`, `1Y`, `3Y`, `5Y`, `Max` plus a 7th pill (calendar icon, `aria-label` "Custom period") that opens the file's custom reporting periods (`GET /reporting-periods`, PP's `reporting-periods` settings shared with PP desktop): pick one, add one (`reportingPeriod.add`) or remove via `Edit`. The choice persists per device (`localStorage` `folio.timeframe`); a custom period passes PP's interval start (the day before) as `from`.

- `fixtures/sample.xml` contains historical prices and transactions primarily from 2013–2024; the default `1Y` timeframe shows a flat `0.00%` line. Click `Max` to verify the multi-year performance curve and non-zero TTWROR/IRR.
- On Mobile (`375x812`), the theme toggle, language toggle, depot filter, and currency selector live inside the `Filters` drawer rather than the top bar; click `--role button --name "Filters"` first.
