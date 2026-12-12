# Holdings and Instrument Detail

Holdings displays all currently open security positions with a segmented `List | Donut` toggle (persisted in `sessionStorage`), search, and Mobile + Desktop sort controls (`Market Value`, `Weight`, `Return %`, `Gain`, `Name` + Asc/Desc). Selecting any holding opens its Instrument Detail view at `/securities/:uuid` while keeping the originating navigation tab highlighted and restoring the exact scroll position on Back.

## Sub-features

- `holdings-view-toggle` switches cleanly between `List` (default) and `Donut` (prominent `Positions Allocation` donut with current-level total centered inside the ring, `400px` tall on Desktop, + interactive breakdown) without stacking both redundantly.
- `holdings-sort-and-search` supports live search, sortable Desktop table headers with purple `text-accent` active sort arrows (mobile sort dropdown hidden on Desktop via `md:hidden`), and Mobile sort selector (`Market Value`, `Weight`, `Return %`, `Gain`, `Name` + Asc/Desc), persisted in `sessionStorage`.
- `holdings-list-desktop-and-mobile` renders a sortable TanStack Table on Desktop and a dense hairline-divided list (`>= 44px` full-row click targets, zero horizontal overflow) on Mobile (`375x812`).
- `instrument-detail` renders at canonical `/securities/:uuid` (with `/holdings/:uuid` alias) for any security (position KPIs only while held, the activity card only with history, `?tab=transactions|trades|dividends` selects a tab and scrolls to it; activity rows open a booking detail sheet), displays a persistent sticky `←` Back button in the mobile top bar, shows the Security Name large in the content (`PageHeader`) and fades it compactly into the top bar (mobile and desktop) once the large title has scrolled away (the mobile bar stays empty while the page loads, so the title never flashes in and out on open), shows the daily change percentage without a "since" tag (its tooltip names the previous price's date), restores exact `window.scrollY` on Back navigation, shows period-baseline green/red price history (`origin: baseline`) with inline timeframe pills, `▲ Buy` / `▼ Sell` trade markers placed at the execution price (`grossPricePerShare`, PP gross price per share in the quote currency; the value axis widens to include them, falling back to the close when a booking has none) + scrub-snapped trade tooltips + responsive Portrait/Landscape Fullscreen modal, renders a per-security FIFO `Trades` table right above `Instrument Transactions`, and displays Instrument Transactions as a compact single-line sortable table (`Date`, `Type`, `Depot`, `Account`, `Shares`, `Fees`, `Taxes`, `Amount`) on Desktop (`hidden md:block`) and a 2-line list on Mobile.
- `detail-load-speed` (shared): pressing a holding, watchlist or dividend row starts loading the security page (`usePrefetchSecurity` on pointerdown); the page paints header, KPIs and the first 50 activity rows before the chart draws (`EChart` sets its option after the first paint); further rows appear on scroll (no button); thousands of trade markers draw as one batch.
- `list-header` (shared): a `ListHeader` row above the list shows the count ("3 von 12" while searching/filtering); the search icon turns it into a field with ✕, the sort label (e.g. "Marktwert ↓") opens a sort sheet on phones (tap the active field again to flip), and the sliders icon opens a filter sheet (chips, "Zurücksetzen"/"Fertig"; side panel on desktop) where the list has filters.

## How to get to it (user POV)

- Choose `Holdings` in the desktop sidebar or mobile bottom nav (route `/holdings`).
- Click any holding row (Desktop) or holding card (Mobile) to navigate to `/holdings/:uuid`.
- API: `GET /api/v1/files/{id}/holdings` and `GET /api/v1/files/{id}/instruments/{uuid}`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Holdings (Desktop).** Run `$CTRL browser open /holdings --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Holdings"`, `errors` is `[]`, `horizontalOverflow` is `false`.
- **Search holdings.** Filter by name or ticker: `$CTRL browser fill --placeholder "Search" --value "MSCI"`. Table narrows to matching MSCI ETFs.
- **Open Instrument Detail.** Navigate to the first holding's detail route (e.g. `$CTRL browser open /holdings/99b9419f-8c70-422e-8e8e-05eadb4507ec --viewport 1440x900`) and run `$CTRL browser audit`. `heading` is `"iShares Core Euro Government Bond UCITS ETF (Dist)"` with `errors: []`.
- **Verify Mobile 375x812 cards.** Run `$CTRL browser open /holdings --viewport 375x812` and `$CTRL browser audit`. `viewport.width` is `375`, `horizontalOverflow` is `false`, `errors` is `[]`.
- **Verify API backing.** Run `$CTRL api GET /api/v1/files/sample/holdings` (HTTP `200`, `10` open holdings) and `$CTRL api GET /api/v1/files/sample/instruments/99b9419f-8c70-422e-8e8e-05eadb4507ec` (HTTP `200`, `position` and `11` transactions).
- **Proof.** Capture `$CTRL browser screenshot --path "$EVIDENCE_DIR/holdings-mobile.png"` and `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/holdings.aria.txt"`.

## Gotchas

- Load speed with a long history: add a few thousand synthetic BUY/SELL bookings to one security of a disposable copy via `POST /changes` (`transactions.create`, at most ~400 per request or the body is rejected as too large). The security page must open in about a second on a phone viewport at 4x CPU throttling, and the activity list must start with 50 rows that grow on scroll.

- The Instrument Detail frontend route is `/holdings/:uuid` (while the REST endpoint is `/api/v1/files/{id}/instruments/{uuid}`). Navigating to `/instruments/:uuid` in the browser redirects to `/`.
- In `fixtures/sample.xml`, historical security quotes end in late 2018 (`latestPriceDate: 2018-12-19`), so `GET /api/v1/files/sample/instruments/{uuid}` with the default 1-year window returns `prices: []` unless `?from=2015-01-01` is supplied.
