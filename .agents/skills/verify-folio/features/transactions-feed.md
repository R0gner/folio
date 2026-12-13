# Transactions Feed

The Transactions view provides a searchable, type-filterable, paginated feed of all portfolio and cash account transactions (buys, sells, dividends, deposits, removals, taxes, fees, interest, transfers) across Desktop and Mobile.

## Sub-features

- `transactions-list` renders a smooth infinite-scroll (`useInfiniteQuery` + `600px` background prefetch, zero scroll jump) feed with unified `TransactionBadge` types, dates, security/account names, shares, and formatted amounts.
- `transactions-search-filter-and-sort` filters by text search, transaction type (`BUY`, `SELL`, `DIVIDENDS`, `DEPOSIT`, etc.), and global depot/account filter, and supports deterministic sorting via `sortBy` (`date`, `type`, `security`, `account`, `shares`, `amount`, `fees`, `taxes`) and `sortDir` (`asc` | `desc`) through sortable Desktop column headers (with purple active arrows), Mobile sort selector (`md:hidden`), and client-side sorting in Demo Mode.
- `transactions-detail-sheet` opens a booking detail sheet (all fields, `To security` when the booking has one) on a row tap; rows hold no links.
- `transactions-pagination` auto-loads pages via `limit` and `offset` while displaying the true total count (e.g. `102 transactions`; `14 of 102` while a type filter or search is active). A page that fails to load shows its error with Retry at the end of the list; the loaded rows stay.
- `list-header` (shared): a `ListHeader` row above the list shows the count ("3 von 12" while searching/filtering); on phones the search icon turns the row into a field with ✕, from `md` the search field sits inline next to filter and view switch (✕ `Clear search`, Esc clears), so a search and a filter combine and the filter's active dot stays visible; the sort label (e.g. "Marktwert ↓") opens a sort sheet on phones (tap the active field again to flip), and the sliders icon opens a filter sheet (chips, "Zurücksetzen"/"Fertig"; side panel on desktop) where the list has filters.

## How to get to it (user POV)

- Choose `Transactions` (German UI: `Buchungen`, as in PP's German UI; code, API and MCP keep `transaction`) in the desktop sidebar or mobile bottom nav (route `/transactions`).
- API: `GET /api/v1/files/{id}/transactions?limit=50&offset=0&type=...&search=...`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Transactions (Desktop).** Run `$CTRL browser open /transactions --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Transactions"`, `horizontalOverflow` is `false`, `errors` is `[]`.
- **Verify Mobile 375x812.** Run `$CTRL browser open /transactions --viewport 375x812` and `$CTRL browser audit`. `viewport.width` is `375`, `horizontalOverflow` is `false`, `errors` is `[]`.
- **Verify API pagination & count.** Run `$CTRL api GET "/api/v1/files/sample/transactions?limit=5&offset=0"`. Returns HTTP `200` with `totalCount: 102` and `transactions.length === 5`.
- **Verify API type filtering.** Run `$CTRL api GET "/api/v1/files/sample/transactions?type=DIVIDENDS&limit=10"`. Returns HTTP `200` where every item has `type: "DIVIDENDS"`.
- **Proof.** Capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/transactions.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/transactions.png"`.

## Gotchas

- The API response uses `totalCount` and `transactions` (not `total` / `items`).
- Under a depot/account filter the list shows the same bookings (uuid, type) as unfiltered, picked like PP desktop's "All transactions": owner or other side in the filter. A depot filter therefore shows no cash-account dividends, and an account filter lists the buys paid from it (depot side, `accountUuid` = that account). Holdings/Overview use PP's filtered view instead (see `depot-and-file-filtering`).
- A transfer is listed once, as its `TRANSFER_OUT` leg with the other account/depot as counterparty (PP's `getAllTransactions()`), so the type filter has no `Transfer In` chip. `fxRate` of a cash transfer reads back as written (target per source currency).
- Notes show without Folio's `[ref:…]` marker; the API returns it as `externalId`. Search still matches the marker.
- Amounts are formatted on the client strictly via `Intl.NumberFormat` according to the active `EN`/`DE` locale; no client-side currency math is performed.
- Between `md` and `xl` (768-1279 px) the table hides its secondary columns Account / Depot and Shares (both in the booking sheet), so Amount stays in view; the Security column takes the remaining width and truncates.
- Widening the window from phone to desktop keeps the scroll position (the card list is no longer hidden by CSS before the table renders). On phones the open search field hides the count until something is typed, so the placeholder has room.
