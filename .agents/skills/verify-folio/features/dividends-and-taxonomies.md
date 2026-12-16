# Dividends and Taxonomies

Dividends displays total dividends, taxes paid, net earnings, a monthly/annual ECharts bar chart, and a per-security breakdown table (aggregate rows: a tap opens the security page with the `Dividends` tab selected and scrolled into view; `/dividends/:uuid` redirects there). Taxonomies displays a selector over all Portfolio Performance taxonomies with a Donut/Over Time/Treemap chart toggle; the donut is the focus (full-width card) and an optional category tree can be shown next to it.

## Sub-features

- `dividends-summary-and-chart` shows KPI cards (`Total Dividends`, `Taxes Paid`, `Net Earnings`), the `Timeframe` pill group in the page header, an inline legend (`Dividends`, plus `Interest` only when the period has interest), and switches the `Dividend Income` chart between `Monthly` and `Annual`.
- `dividends-security-breakdown` renders a compact sortable table (`Security`, `Payments`, `Last Payment`, `Gross`; sortable column headers on Desktop, a card list on Mobile). Every row is one click target (a link named after the security) that opens `/securities/:uuid?tab=dividends`; there is no separate name link and no in-place payments sub-table.
- `taxonomies-selector-and-charts` shares the selected smart-default taxonomy with Overview, switches between all defined taxonomies (5 in `sample.xml`), toggles between `Donut`, `Over Time` (Stacked Area Chart via `GET /api/v1/files/{id}/taxonomies/{taxonomyId}/history`), and `Treemap` visualizations, and supports multi-level Donut drill-down (category -> sub-categories -> individual assigned `positions`). The way back is the `Allocation breadcrumb` (root + clickable ancestors); there is no Back button (German label `Pfad der Aufteilung`). Switching the taxonomy resets the drill path. A position slice or legend row opens its security page. The taxonomy picker is the `Taxonomy` combobox, the chart toggle the `Chart type` group (choice kept in sessionStorage `folio.taxonomies.view`).
- `taxonomies-donut-labels` (shared `DonutChart` default, also the Holdings donut): whenever the chart container is at least 560 × 360 px (desktop), the donut shows persistent outside labels (name + actual weight) with leader lines; slices under ~4° and labels that would still collide keep the tooltip only. The ring is rotated so the longest run of thin slices (< 5 %) sits at 9 o'clock. The drill-down legend below lists every entry in two columns (top to bottom), scrollable. Phones keep the unlabeled ring + one-column legend; in the Donut view the page fills exactly the screen height (`useFillViewport`), so only the legend scrolls (no page scroll, no scroll-in-scroll).
- `donut-linked-legend` (Allocation, Overview allocation card, Holdings donut view): no floating tooltip; the slice under the mouse, or under the finger during a long-press (200 ms) scrub around the ring, shows name, value and weight in the donut center, and the page does not scroll while scrubbing. Hovering a legend row (desktop) or long-press scrubbing up/down the legend (phone) emphasizes its slice; the slice under the pointer highlights its row (scrolled into view inside the legend). A short tap on the ring or a row still opens it (drill-down / security page); releasing a scrub opens nothing.
- `taxonomies-category-tree` is hidden by default; the `Kategorien`/`Categories` icon button (aria-pressed, persisted in localStorage `folio.taxonomies.tree`) shows a browse-only collapsible tree of every category (actual weight, dimmed when not held, the `Nicht zugeordnet` row at the end only once). Desktop: a resizable right pane (`SplitView`, width kept in localStorage `folio.split.taxonomyTree`, 360 px initially, 260-640 px), scrolls inside (below the chart between 768 and 1024 px). Phones (< 768 px): the button opens the tree in a tall bottom sheet instead.

## How to get to it (user POV)

- Choose `Dividends` (`/dividends`) or `Allocation` (`/taxonomies`) in the desktop sidebar (group `Analysis`) or the mobile navigation. `/dividends/:uuid` redirects to the security's Dividends tab.
- Write mode: the header `Actions` (⋯) menu holds `New dividend` on Dividends (opens a new `DIVIDENDS` booking) and `Edit classification` / `New classification` on Allocation; none of them in read-only mode.
- API: `GET /api/v1/files/{id}/dividends` (`filter`, `from`, `to`, `currency`), `GET /api/v1/files/{id}/taxonomies` (`filter`, `asOf`, `currency`) and `GET /api/v1/files/{id}/taxonomies/{taxonomyId}/history` (`filter`, `from`, `to`, `currency`).

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Dividends (Desktop).** Run `$CTRL browser open /dividends --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Dividends & Earnings"`, `canvasCount` is `1`, `brokenCanvasCount` is `0`, `errors` is `[]`.
- **Switch Dividends to Annual.** Run `$CTRL browser click --role button --name "Annual"` and `$CTRL browser audit`. Chart re-renders with `brokenCanvasCount: 0` and `errors: []`.
- **Open a breakdown row.** Run `$CTRL browser click --role link --name "NVIDIA Corp."` and `$CTRL browser audit`. URL is `/securities/22100879-5a9f-4873-a376-8383ed635627?tab=dividends`, `heading` is `"NVIDIA Corp."`.
- **Open Taxonomies (Desktop).** Run `$CTRL browser open /taxonomies --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Allocation"`, `canvasCount` is `1`, `brokenCanvasCount` is `0`, `errors` is `[]`.
- **Pick a taxonomy and switch charts.** Run `$CTRL browser select --name "Taxonomy" --option "Regionen"`, then click `"Over Time"`, `"Treemap"` and `"Donut"` (`--role button`), auditing after each. Every view renders with `canvasCount: 1`, `brokenCanvasCount: 0` and `errors: []`.
- **Show the category tree.** Run `$CTRL browser click --role button --name "Categories"`. On Desktop the button gets `aria-pressed="true"` and localStorage `folio.taxonomies.tree` is `"true"`; at `375x812` the same button opens a bottom sheet (`[role=dialog]`) instead.
- **Verify Mobile 375x812.** Open `/dividends` and `/taxonomies` with `--viewport 375x812` and run `$CTRL browser audit` on each. Both report `viewport.width: 375`, `heading` `"Dividends"` / `"Allocation"` (phones show the short nav title), `horizontalOverflow: false`, `canvasCount: 1`, `brokenCanvasCount: 0`, and `errors: []`.
- **Verify API backing.** Run `$CTRL api GET /api/v1/files/sample/dividends` (HTTP `200`, `totalDividends: 882.59`, `totalTaxes: 220.61`, `netEarnings: 661.98`, `49` months, `6` years) and `$CTRL api GET /api/v1/files/sample/taxonomies` (HTTP `200`, `5` taxonomies).
- **Proof.** Capture `$CTRL browser screenshot --path "$EVIDENCE_DIR/dividends.png"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/taxonomies.png"`.

## Gotchas

- Below `xl` (1280 px) the per-security breakdown hides Last payment (the security's Dividends tab lists every payment, newest first), so the Gross column stays in view; the name truncates.
- The category tree (`role=tree`) is one Tab stop: Up/Down/Home/End move between visible rows, Right expands or enters a category, Left collapses or goes to the parent, Enter/Space toggle; leaf categories are focusable too.
- `fixtures/sample.xml` contains dividend payments from 2019–2024; filtering by a date range outside that span legitimately returns zero bars.
- `Over Time` draws a category with a negative net value (e.g. a loan in `Fremdkapital`) below the zero line with its real value; its last point equals the donut value. The `Treemap` still draws the positive tiles of such a category (group sized by its positive tiles, tooltip shows the real net) and shows `Negative values not shown` / `Negative Werte nicht dargestellt` below when any entry is negative. While the taxonomy total is ≤ 0 every weight shows `—`.
- Negative positions (loan or overdrawn accounts) count like in PP desktop: their category (or `Unassigned`) shows a negative value and weight in red, other categories can exceed 100 %, all add up to 100 % of the net total. The ring draws only positive entries (hovering a negative legend row shows its value and weight in the center); a small warning line (`Negative values not in the ring` / `Negative Werte nicht im Ring`) appears above the legend when the current level has negative entries.
- Target weights are not shown on the Allocation page (PP defaults every category to 100 %, so they only mean something in rebalancing); actual weights sum to 100 %.
- `sample.xml` has no interest bookings, so the `Interest` legend entry and KPI sub-value do not appear with the fixture.
- A double click or double tap on a donut slice or legend row drills one level (the repeat press within 500 ms is dropped instead of hitting the next level's row).
- PP's pseudo category `$unassigned$` arrives as `Unassigned` from every endpoint (`/overview` allocation too, with the fixed color `#94a3b8`); the web UI shows it translated (`Nicht zugeordnet`) in donut, legend, tree, treemap and Over Time. Positions inside a category are ordered by value, then name, so the order is the same after a restart.
- The Dividend Income chart labels months per locale (`Mar 2019` / `März 2019`, last label kept inside the chart) and shows negative interest (`INTEREST_CHARGE`) as its own tooltip row and bar.
- Dividends keeps `Monthly`/`Annual` and the breakdown sort for the session (`folio.dividends.group`, `folio.dividends.sort`), so reload and Back from a security return to the same view.
- The donut legend sizes itself by its own width (container queries): two columns and the per-row value only where they fit, so next to the open category tree (1024–1279 px) names stay readable; the persistent outside slice labels follow the chart's own size, so they appear once the donut is wide enough.
- The `Categories` sheet (phones) closes when the window widens to the desktop layout and does not reopen on the way back; switching the taxonomy in the Treemap draws a fresh chart instead of morphing (no stacked labels).
- Desktop (≥ md): `Over Time` and `Treemap` grow so the page ends at the bottom of the window (`EChart fillViewport`, marked `data-fill-viewport`), clamped to 360-860 px; phones keep their fixed heights. The e2e smoke switches both views on desktop and fails when the chart does not fill.
