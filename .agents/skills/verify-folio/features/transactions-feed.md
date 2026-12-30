# Transactions Feed

The Transactions view provides a searchable, type-filterable, paginated feed of all portfolio and cash account transactions (buys, sells, dividends, deposits, removals, taxes, fees, interest, transfers) across Desktop and Mobile.

## Sub-features

- `transactions-list` renders a smooth infinite-scroll (`useInfiniteQuery` + `600px` background prefetch, zero scroll jump) feed (50 per page) with unified `TransactionBadge` types, dates, security/account names, shares, and amounts in the reporting currency (the sheet shows the booking's own). The table adds `Fees: …` / `Taxes: …` below the amount and the note below the security; phone cards show no fees and taxes.
- `transactions-search-filter-and-sort` filters by text search, transaction type (one chip for every type the API returns except `TRANSFER_IN`, incl. `Interest Charge`, `Tax Refund`, `Fees Refund`; a unit test compares the chips with `docs/openapi.json`), and global depot/account filter, and supports deterministic sorting via `sortBy` and `sortDir` (`asc` | `desc`): the UI offers `date`, `type`, `security`, `account`, `shares`, `amount` (sortable Desktop column headers with `text-accent` active arrows, Mobile sort sheet `Sort: <field>`); from 768 to 1279 px `account` and `shares` cannot be chosen, their columns are hidden there; the API also accepts `fees` and `taxes`; an unknown `sortBy` is `400`. Search, type chips and sort stay for the browser session, also after a reload. A new search, filter or order starts at the first row, also when the list was scrolled down. Demo Mode sorts client-side.
- `transactions-detail-sheet` opens a booking detail sheet (all fields, `To security` when the booking has one, `Edit` when writable) on a row tap; rows hold no links (row name `<security or type> <date>`, e.g. `Deposit Jan 1, 2019`). A dividend shows `Dividend per share` instead of `Price` and its `Ex-date` when it has one; `Source` names where the booking comes from (PP's source, e.g. the imported file; bookings written through the API or MCP without one read `folio-api` / `mcp`; not shown for bookings made in the web UI). Preset `multi-currency`: the USD dividends of `Generic US Dividend Corp.` carry both. `Price` leaves out the fees and taxes listed below it and is in the currency it was paid in, like the mask; a booking of shares paid in another currency than its account also shows `Exchange rate` (`1 USD = 0.9015 EUR`; a transfer between accounts of two currencies does not), so shares × price × rate with fees and taxes gives the amount.
- `transactions-pagination` auto-loads pages via `limit` and `offset` while displaying the true total count (e.g. `102 transactions`; `81 of 102` with the `Dividend` type chip, `4 of 102` while searching `Mercedes`). A page that fails to load shows its error at the end of the list, with Retry unless a retry cannot help; the loaded rows stay.
- `transactions-new` (`⋯` menu -> `New transaction` / `Neue Buchung`, only with write access) opens an empty booking mask.
- `csv-export` (`⋯` menu -> `Download as CSV` / `Als CSV herunterladen`, also available in read-only mode, not in Demo Mode) downloads the transactions left by the global filter, type chips and search via `GET /api/v1/files/{id}/export/csv?kind=transactions` using PP Core's `CSVExporter`.
- `list-header` (shared): a `ListHeader` row above the list shows the count ("3 of 12" / "3 von 12" while searching/filtering); on phones the search icon turns the row into a field with the filter funnel and ✕ (`Close search`), from `md` the search field sits inline next to filter and view switch (✕ `Clear search`, Esc clears), so a search and a filter combine on every width and the filter's active dot stays visible; the sort label (e.g. "Marktwert ↓") opens a sort sheet on phones (tap the active field again to flip), and the funnel icon opens a filter sheet (button `Filter list`, `Filter list (1 active)` once a filter is set; `<button aria-pressed>` chips, `Reset`/`Done` (DE "Zurücksetzen"/"Fertig"); side panel on desktop) where the list has filters.

## How to get to it (user POV)

- Choose `Transactions` (German UI: `Buchungen`, as in PP's German UI; code, API and MCP keep `transaction`) in the desktop sidebar or mobile slide-out drawer (`Mobile navigation`) (route `/transactions`).
- API: `GET /api/v1/files/{id}/transactions?limit=50&offset=0&type=...&search=...`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Transactions (Desktop).** Run `$CTRL browser open /transactions --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Transactions"`, `horizontalOverflow` is `false`, `errors` is `[]`.
- **Search.** `$CTRL browser fill --placeholder "Search security, account, or note" --value "Mercedes"`: count reads `4 of 102`; `$CTRL browser click --role button --name "Clear search"` restores it. Search matches security name, ISIN, the booking's own depot/account (for a transfer only the side it leaves, not the target) and note, not type labels (`DE0007100000` gives `4 of 102`, `dividend` gives `0 of 102`).
- **Type chips.** With `--scenario negative-cash`: `$CTRL browser click --role button --name "Filter list"`, then `--role button --name "Interest Charge"`: count reads `2 of 8`, both rows are interest charges.
- **Sort and sheet.** `$CTRL browser click --role button --name "Date"` flips the sort; `$CTRL browser click --role row --name "Deposit Jan 1, 2019"` opens the sheet with `Edit` (only when the file is writable; absent in demo and read-only mode, launch with `FOLIO_READ_ONLY=true` to see it).
- **Back after a reload.** Scroll until further pages have loaded, open a booking near the end, click `To security`, reload there and go Back: the list loads its pages again and stops at the same booking. Touching the page meanwhile stops it where it is.
- **Back closes sheets.** At `375x812`, open `/`, then `Transactions` in the drawer. Open `Filter list` and go Back: the sheet closes, the URL stays `/transactions` and the list does not move. Open a booking, click `To security` and go Back once: the list is back at its position. Go Back again: `/`.
- **Verify Mobile 375x812.** Run `$CTRL browser open /transactions --viewport 375x812` and `$CTRL browser audit`. `viewport.width` is `375`, `horizontalOverflow` is `false`, `errors` is `[]`.
- **Verify API pagination & count.** Run `$CTRL api GET "/api/v1/files/sample/transactions?limit=5&offset=0"`. Returns HTTP `200` with `totalCount: 102` and `transactions.length === 5`.
- **Verify API type filtering.** Run `$CTRL api GET "/api/v1/files/sample/transactions?type=DIVIDENDS&limit=10"`. Returns HTTP `200` where every item has `type: "DIVIDENDS"`; `sortBy=bogus` is `400`.
- **Proof.** Capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/transactions.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/transactions.png"`.

## Gotchas

- The API response uses `totalCount` and `transactions` (not `total` / `items`).
- Under a depot/account filter the list shows the same bookings (uuid, type) as unfiltered, picked like PP desktop's "All transactions": owner or other side in the filter. A depot filter therefore shows no cash-account dividends, and an account filter lists the buys paid from it (depot side, `accountUuid` = that account). Holdings/Overview use PP's filtered view instead (see `depot-and-file-filtering`).
- A transfer is listed once, as `<from> → <to>` (also on the security page): its `TRANSFER_OUT` leg with the other account/depot as counterparty (PP's `getAllTransactions()`), so the type filter has no `Transfer (Inbound)` chip. `fxRate` of a cash transfer reads back as written (target per source currency).
- With a category filter the list comes from PP's filtered client instead, so amounts can be weighted. A group that counts only a share of an account shows the notice `Transactions show their full amount, even though the group counts only a share.` (see `depot-and-file-filtering`).
- Search, chips and sort survive `browser open`: clear them before checking counts of another file in the same run.
- Notes show without Folio's `[ref:…]` marker; the API returns it as `externalId`. Search still matches the marker.
- Amounts are formatted on the client strictly via `Intl.NumberFormat` according to the active `EN`/`DE` locale; no client-side currency math is performed.
- Between `md` and `xl` (768-1279 px) the table hides its secondary columns Account / Depot and Shares (both in the booking sheet), so Amount stays in view; the Security column takes the remaining width and truncates.
- Back from a mask leaves the list where it was, also at its top, however far the mask was scrolled (`checkScrollAfterMask` in the e2e smoke). Deliveries and depot transfers name no cash account.
- Widening the window from phone to desktop keeps the scroll position (the card list is no longer hidden by CSS before the table renders). On phones the open search field hides the count until something is typed, so the placeholder has room.
