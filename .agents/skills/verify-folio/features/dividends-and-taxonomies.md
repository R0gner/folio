# Dividends and Taxonomies

Dividends displays total dividends, taxes paid, net earnings, a monthly/annual ECharts bar chart, and a per-security breakdown table (aggregate rows: a tap opens the security page with the `Dividends` tab selected and scrolled into view; `/dividends/:uuid` redirects there). Taxonomies displays a selector over all Portfolio Performance taxonomies with a Donut/Over Time/Treemap chart toggle; the donut is the focus (full-width card) and an optional category tree can be shown next to it.

## Sub-features

- `dividends-summary-and-chart` shows KPI cards (`Total Dividends`, `Taxes Paid`, `Net Earnings`), sticky timeframe bar (`from`/`to`), inline legend (`Dividends`/`Interest`), and switches between `Monthly` and `Annual` bar chart views.
- `dividends-security-breakdown` renders a compact single-line sortable table (`Security`, `Payments`, `Last Payment`, `Gross`) with purple active sort arrows on Desktop (`hidden md:block`) and full-row click targets on Mobile; clicking the Security Name opens `/securities/:uuid`, while clicking the row drills into `/dividends/:uuid` (in-place sortable payments sub-table on Desktop, full-screen sub-view with sticky `← <Security Name>` on Mobile).
- `taxonomies-selector-and-charts` shares the selected smart-default taxonomy with Overview, switches between all defined taxonomies (5 in `sample.xml`), toggles between `Donut`, `Over Time` (Stacked Area Chart via `GET /api/v1/files/{id}/taxonomies/{taxonomyId}/history`), and `Treemap` visualizations, and supports multi-level Donut drill-down (category -> sub-categories -> individual assigned `positions` with breadcrumb & Back navigation).
- `taxonomies-donut-labels` (desktop >= 1024 px): the donut shows persistent outside labels (name + actual weight) with leader lines; slices under ~4° and labels that would still collide keep the tooltip only. The ring is rotated so the longest run of thin slices (< 5 %) sits at 9 o'clock. The drill-down legend below lists every entry in two columns (top to bottom), scrollable. Phones keep the unlabeled ring + one-column legend; in the Donut view the page fills exactly the screen height (`useFillViewport`), so only the legend scrolls (no page scroll, no scroll-in-scroll).
- `donut-linked-legend` (Allocation, Overview allocation card, Holdings donut view): no floating tooltip; the slice under the mouse, or under the finger during a long-press (200 ms) scrub around the ring, shows name, value and weight in the donut center, and the page does not scroll while scrubbing. Hovering a legend row (desktop) or long-press scrubbing up/down the legend (phone) emphasizes its slice; the slice under the pointer highlights its row (scrolled into view inside the legend). A short tap on the ring or a row still opens it (drill-down / security page); releasing a scrub opens nothing.
- `taxonomies-category-tree` is hidden by default; the `Kategorien`/`Categories` icon button (aria-pressed, persisted in localStorage `folio.taxonomies.tree`) shows a browse-only collapsible tree of every category (actual weight, dimmed when not held, `Nicht zugeordnet` value at the end). Desktop: right column, exactly as tall as the chart card, scrolls inside (below the chart between 768 and 1024 px). Phones (< 768 px): the button opens the tree in a tall bottom sheet instead.

## How to get to it (user POV)

- Choose `Dividends` (`/dividends`) or `Allocation` (`/taxonomies`) in the desktop sidebar or mobile bottom nav.
- API: `GET /api/v1/files/{id}/dividends` and `GET /api/v1/files/{id}/taxonomies`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Dividends (Desktop).** Run `$CTRL browser open /dividends --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Dividends & Earnings"`, `canvasCount` is `1`, `brokenCanvasCount` is `0`, `errors` is `[]`.
- **Switch Dividends to Annual.** Run `$CTRL browser click --role button --name "Annual"` and `$CTRL browser audit`. Chart re-renders with `brokenCanvasCount: 0` and `errors: []`.
- **Open Taxonomies (Desktop).** Run `$CTRL browser open /taxonomies --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Taxonomies & Allocation"`, `canvasCount` is `1`, `brokenCanvasCount` is `0`, `errors` is `[]`.
- **Switch Taxonomies to Treemap.** Run `$CTRL browser click --role button --name "Treemap"` and `$CTRL browser audit`. Treemap canvas renders with `brokenCanvasCount: 0` and `errors: []`.
- **Verify Mobile 375x812.** Open `/dividends` and `/taxonomies` with `--viewport 375x812` and run `$CTRL browser audit` on each. Both report `viewport.width: 375`, `horizontalOverflow: false`, `canvasCount: 1`, `brokenCanvasCount: 0`, and `errors: []`.
- **Verify API backing.** Run `$CTRL api GET /api/v1/files/sample/dividends` (HTTP `200`, `totalDividends: 882.59`, `totalTaxes: 220.61`, `netEarnings: 661.98`, `49` months, `6` years) and `$CTRL api GET /api/v1/files/sample/taxonomies` (HTTP `200`, `5` taxonomies).
- **Proof.** Capture `$CTRL browser screenshot --path "$EVIDENCE_DIR/dividends.png"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/taxonomies.png"`.

## Gotchas

- `fixtures/sample.xml` contains dividend payments from 2019–2024; filtering by a date range outside that span legitimately returns zero bars.
- Negative positions (loan or overdrawn accounts) count like in PP desktop: their category (or `Unassigned`) shows a negative value and weight in red, other categories can exceed 100 %, all add up to 100 % of the net total. The ring draws only positive entries; a small warning line (`Negative Werte nicht im Ring`) appears above the legend when the current level has negative entries.
- Target weights are not shown on the Allocation page (PP defaults every category to 100 %, so they only mean something in rebalancing).
- Taxonomy target weights in `sample.xml` (`Anlagekategorien`) are defined at the root/category level in Portfolio Performance; actual weights sum to 100%.
