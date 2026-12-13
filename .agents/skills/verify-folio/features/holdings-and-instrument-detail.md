# Holdings and Instrument Detail

Holdings displays all currently open security positions with icon buttons `List` / `Donut` in the `View` group (persisted in `sessionStorage`); in List mode it adds search and sort (`Market Value`, `Weight`, `Return %`, `Gain / Loss`, `Security` + Asc/Desc). Selecting any holding opens its Instrument Detail view at `/securities/:uuid` while keeping the originating navigation tab highlighted and restoring the exact scroll position on Back.

## Sub-features

- `holdings-cash-rows` (like PP's statement of assets): the header figure is `Total value` / `Gesamtwert` (securities + cash, same as Overview); the list ends with one row per cash account (wallet icon, `Cash · EUR` / `Bargeld · EUR`, value in the reporting currency, weight) that opens the account page (`/accounts/:uuid`); the donut has a grey non-clickable `Cash` / `Bargeld` slice. Weights of securities and cash add up to 100 %.
- `holdings-problem-markers`: a position PP flags is marked in the row, never dropped: `Negative shares` / `Negativer Bestand` (red badge, shares in red) when a depot sold more than it held, `No quote` / `Kein Kurs` (amber badge, price `—`, no gain %) for a security without any quote (PP still values it from its bookings). The security page shows the same badges (`Kein Kurs` under the price, `Negativer Bestand` next to the ticker).
- `holdings-view-toggle` switches cleanly between `List` (default) and `Donut` (prominent `Positions Allocation` donut, 260/320/400 px tall by breakpoint, top 10 positions plus a non-clickable `Other` slice and the `Cash` slice, + interactive breakdown; search and sort only exist in List mode) without stacking both redundantly.
- `holdings-sort-and-search` the `Search` icon button opens the field `Search by name, ticker, or ISIN…` (matches name, ticker, ISIN, WKN; ✕ `Close search`); Desktop sorts via table headers (also Price, Shares, Cost Basis), phones via the `Sort: <field>` button that opens a sort sheet (`Market Value`, `Weight`, `Return %`, `Gain / Loss`, `Security`); both persisted in `sessionStorage`.
- `holdings-list-desktop-and-mobile` renders a sortable TanStack Table on Desktop and a dense hairline-divided list (`>= 44px` full-row click targets, zero horizontal overflow) on Mobile (`375x812`).
- `instrument-detail` renders at canonical `/securities/:uuid` (with `/holdings/:uuid` alias) for any security (position KPIs only while held, the activity card only with history, `?tab=transactions|trades|dividends` selects a tab and scrolls to it; activity rows open a booking detail sheet), displays a persistent sticky `←` Back button in the mobile top bar, shows the Security Name large in the content (`PageHeader`) and fades it compactly into the top bar (mobile and desktop) once the large title has scrolled away (the mobile bar stays empty while the page loads, so the title never flashes in and out on open), shows the daily change percentage without a "since" tag (its tooltip names the previous price's date), restores exact `window.scrollY` on Back navigation, shows period-baseline green/red price history (`origin: baseline`) with inline timeframe pills, `▲ Buy` / `▼ Sell` trade markers placed at the execution price (`grossPricePerShare`, PP gross price per share in the quote currency; the value axis widens to include them, falling back to the close when a booking has none) + scrub-snapped trade tooltips + responsive Portrait/Landscape Fullscreen modal, has a `Fullscreen chart` button (`Close fullscreen`), the `Add to watchlist` star, a `Position Summary` (Market Value, Unrealized or Realized Gain, Cost Basis with Ø price, Dividends with IRR), and one activity card with tabs (`Instrument Transactions` tablist: `Transactions N`, `Trades N` (per-security FIFO trades), `Dividends N`); Transactions are a compact single-line sortable table (`Date`, `Type`, `Depot`, `Account`, `Shares`, `Fees`, `Taxes`, `Amount`) on Desktop (`hidden md:block`) and a 2-line list on Mobile.
- `detail-load-speed` (shared): pressing a holding, watchlist or dividend row starts loading the security page (`usePrefetchSecurity` on pointerdown); the page paints header, KPIs and the first 50 activity rows before the chart draws (`EChart` sets its option after the first paint); further rows appear on scroll (no button); thousands of trade markers draw as one batch.
- `list-header` (shared): a `ListHeader` row above the list shows the count ("3 of 12" / "3 von 12" while searching/filtering); the search icon turns it into a field with ✕, the sort label (e.g. "Market Value ↓") opens a sort sheet on phones (tap the active field again to flip), and the `Filter list` icon opens a filter sheet (chips, `Reset`/`Done`; side panel on desktop) where the list has filters (Holdings has none).

## How to get to it (user POV)

- Choose `Holdings` in the desktop sidebar (group `Portfolio`) or the mobile navigation (route `/holdings`).
- Click any holding row (Desktop) or card (Mobile; each is a link named after the security) to navigate to `/securities/:uuid` (`/holdings/:uuid` still works as an alias).
- API: `GET /api/v1/files/{id}/holdings` (`filter`, `asOf`/`to`, `currency`, `includeZero`) and `GET /api/v1/files/{id}/instruments/{uuid}` (`filter`, `from`, `to`, `currency`).

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Holdings (Desktop).** Run `$CTRL browser open /holdings --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Holdings"`, `errors` is `[]`, `horizontalOverflow` is `false`.
- **Toggle Donut.** `$CTRL browser click --role button --name "Donut"` -> `canvasCount: 1`; `$CTRL browser click --role button --name "List"` returns to the table.
- **Search holdings.** `$CTRL browser click --role button --name "Search"`, then `$CTRL browser fill --placeholder "Search by name, ticker, or ISIN…" --value "MSCI"`. The list narrows to the 4 MSCI ETFs (the search term persists for the session).
- **Open Instrument Detail.** `$CTRL browser click --role link --name "iShares MSCI North America UCITS ETF"` -> URL `/securities/daab10fd-c3fb-4430-a368-0ce0cdf551c8`, `heading` is the security name, `errors: []`. The ARIA snapshot shows `Add to watchlist`, `Fullscreen chart`, and tabs `Transactions 21`, `Trades 1`, `Dividends 20`. Click `--role tab --name "Trades"`, then `--role button --name "Fullscreen chart"` and `"Close fullscreen"`.
- **Alias route.** `$CTRL browser open /holdings/99b9419f-8c70-422e-8e8e-05eadb4507ec --viewport 1440x900` -> `heading` `"iShares Core Euro Government Bond UCITS ETF (Dist)"`; `/instruments/<uuid>` redirects to `/`.
- **Verify Mobile 375x812 cards.** Run `$CTRL browser open /holdings --viewport 375x812` and `$CTRL browser audit`. `viewport.width` is `375`, `horizontalOverflow` is `false`, `errors` is `[]`. Tap a card (`--role link --name "iShares MSCI EM UCITS ETF (Dist)"`) -> `/securities/<uuid>`; `$CTRL browser click --role button --name "Back"` returns to `/holdings`.
- **Verify API backing.** Run `$CTRL api GET /api/v1/files/sample/holdings` (HTTP `200`, `10` open holdings) and `$CTRL api GET /api/v1/files/sample/instruments/99b9419f-8c70-422e-8e8e-05eadb4507ec` (HTTP `200`, `position` and `11` transactions).
- **Proof.** Capture `$CTRL browser screenshot --path "$EVIDENCE_DIR/holdings-mobile.png"` and `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/holdings.aria.txt"`.

## Gotchas

- Per-share prices (holdings price, Ø purchase price, security page price, execution price in sheets and chart tooltips, watchlist) show 2 to 4 decimals like PP (`€0.0001`, `€12.345`); amounts stay at 2.
- While the total value is ≤ 0 (heavily overdrawn account) every weight shows `—` (API `weight: null`) instead of `0.0 %`.
- Repro for the markers on a disposable copy of `sample.xml`: `instrument.deletePrices` on Amazon (`3cfa101b-…`) gives `No quote`; a SELL of 12 Mercedes (`15b10f6f-…`, 10 held) gives `Negative shares` (Mercedes keeps a `latest` price element, so `deletePrices` alone does not remove its quote).
- Holdings value all bookings: their interval starts the day before the file's first booking, so a buy on that very day keeps its purchase cost (PP values an interval's start day after its bookings).
- The security page's `Position Summary` (market value, gain, cost basis, dividends, IRR) always covers all time up to today and equals the Holdings row; the timeframe pills only change the price chart and the `Transactions`/`Dividends` lists (`Trades` are always all time).
- The price chart's time axis runs to the last buy/sell in the window: a trade after the last quote (or before the first) gets a marker at its execution price right of the line's end; a window with bookings but no quote shows only the markers. `No prices in this period.` appears only when there is neither.
- Load speed with a long history: add a few thousand synthetic BUY/SELL bookings to one security of a disposable copy via `POST /changes` (`transactions.create`, at most ~400 per request or the body is rejected as too large). The security page must open in about a second on a phone viewport at 4x CPU throttling, and the activity list must start with 50 rows that grow on scroll.

- Indices (PP securities without currency, e.g. `Dax` in `sample.xml`) open normally and show prices as plain numbers without a currency sign.
- The price card says `No prices in this period.` when the window holds neither a quote nor a buy/sell; a single quote is drawn as a dot.
- Empty lists say `No holdings yet.` (Holdings, Overview top holdings) when no search or global filter is active, `No holdings match your filter.` otherwise; Transactions and Trades follow the same rule.
- The Instrument Detail frontend route is `/securities/:uuid` (alias `/holdings/:uuid`), while the REST endpoint is `/api/v1/files/{id}/instruments/{uuid}`. Navigating to `/instruments/:uuid` in the browser redirects to `/`.
- `browser audit` on a phone-sized security page reports the nav title (e.g. `Holdings`) as `heading`, not the security name.
- On phones the list header controls (sort label, search, filter, `List`/`Donut`, the open search field and `Close search`), the watchlist star, `Fullscreen chart` and the timeframe pills are 44 px tap targets.
- In `fixtures/sample.xml`, historical security quotes end in late 2018 (`latestPriceDate: 2018-12-19`), so `GET /api/v1/files/sample/instruments/{uuid}` with the default 1-year window returns `prices: []` (no price chart canvas on the detail page); for `99b9419f-…` even `?from=2015-01-01` returned only 1 price on 2026-12-13.
- An unknown security uuid (`/securities/<uuid>`, also via `/dividends/<uuid>`) shows the translated `errors.instrument-not-found` text and no Retry: query errors with a 4xx status (except 401/408/409/429) hide Retry everywhere.
- A double click or double tap on a row opens the security once (one history entry; Back returns to the list). `PagedList` row presses and `useOpenSecurity` drop a repeat press within 500 ms (`useRepeatGuard`).
- Page tabs on narrow phones (320 px) share the width equally and truncate their labels; icon and count stay visible.
- KPI figures that do not fit their card (very large amounts, e.g. JPY) wrap onto a second line instead of hiding digits behind an ellipsis.
