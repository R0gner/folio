# Trades

The Trades view displays Portfolio Performance's native FIFO-matched open and closed trades (`TradeCollector`) with KPI summary stats (Total P&L, Open/Closed counts, Win Rate, Avg. Duration), status filtering (`Open` / `Closed` chips; none or both = all; API `status=all|open|closed`), search, and sortable columns on both Desktop and Mobile. The same reusable `TradesTable` also renders security-specific trades on `/securities/:uuid`.

## Sub-features

- `trades-summary-kpis` renders `Total P&L`, `Open / Closed`, `Win Rate` and `Avg. Duration`, computed by the backend for the current status/depot filter (with `Closed` selected the cards show `0 / N` and the closed-only P&L).
- `trades-filter-and-sort` filters by status (`Open`/`Closed` chips in the filter sheet), text search (security name, ticker or depot; placeholder `Search security or depot…`), and global depot/currency filters, and sorts deterministically via `sortBy` / `sortDir` (purple `text-accent` active sort arrows on Desktop, compact sort bar on Mobile), persisted in `sessionStorage` on `/trades` (`folio.trades.status|search|sort`; the security page keeps them only in memory).
- `trades-navigation-and-scroll` opens a trade detail sheet (every field) on a row tap (Desktop and Mobile, event row); its `Zum Wertpapier` / `To security` button opens `/securities/:uuid` and Back restores `/trades` + exact scroll position (app-wide restoration in `AppShell`, not page-local).
- `trades-warnings`: securities PP's `TradeCollector` gives up on (sold or transferred out more than held) are missing from the list and KPIs like in PP; an amber `Trades incomplete` / `Trades unvollständig` notice above the list names each one (`Amazon.com Inc.: sold more than held`, DE `mehr verkauft als im Bestand`; for transfers `transferred out more than held` / `mehr ausgebucht als im Bestand`).
- `security-detail-trades` renders matched FIFO trades for a single security in the `Trades (N)` tab of the activity card on `/securities/:uuid` (tabs `Transactions (N)` (default) | `Trades (N)` | `Dividends (N)`, tablist labelled `Instrument Transactions`).
- `list-header` (shared): a `ListHeader` row above the list shows the count ("3 of 12" / "3 von 12" while searching/filtering); on phones the search icon turns the row into a field with ✕, from `md` the search field sits inline next to filter and view switch (✕ `Clear search`, Esc clears), so a search and a filter combine and the filter's active dot stays visible; the sort label (e.g. "Marktwert ↓") opens a sort sheet on phones (tap the active field again to flip), and the sliders icon opens a filter sheet (button `Filter list`, `Filter list (1 active)` once a filter is set; `<button aria-pressed>` chips, `Reset`/`Done` (DE "Zurücksetzen"/"Fertig"); side panel on desktop) where the list has filters.

## How to get to it (user POV)

- Choose `Trades` in the desktop sidebar or mobile slide-out sidebar drawer (route `/trades`).
- Open any Security Detail page (`/securities/:uuid`) and switch to its `Trades (N)` tab.
- API: `GET /api/v1/files/{id}/trades?status=all&sortBy=entryDate&sortDir=desc&security=<uuid>`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Trades (Desktop).** Run `$CTRL browser open /trades --viewport 1440x900` and `$CTRL audit-ui`. `findingsCount` is `0`, `contrastIssueCount` is `0`, and the sortable `<table>` displays matched FIFO trades with a purple `text-accent` active sort arrow.
- **Filter by status.** `$CTRL browser click --role button --name "Filter list"`, then `--name "Closed"` (chip), then `--name "Done"`. Only closed trades remain (sample: 3, KPI `Open / Closed` reads `0 / 3`). There is no standalone `Open`/`All` button outside the sheet.
- **Verify Mobile 375x812.** Open `/trades` at `375x812` via the mobile slide-out sidebar drawer and run `$CTRL browser audit`. `viewport.width` is `375`, `horizontalOverflow` is `false`, `errors` is `[]`.
- **Verify Security Detail Trades.** Open `/securities/4fcafd74-6fe9-4699-8fe7-8ec44136392e` (`Bitcoin` in `sample.xml`, which has both open and closed trades). `$CTRL browser click --role tab --name "Trades"` (matches `Trades (4)`): the table lists 3 closed trades and 1 open one.
- **Verify API backing.** Run `$CTRL api GET "/api/v1/files/sample/trades?status=all&sortBy=profitLoss&sortDir=desc"`. Returns HTTP `200` with `summary` (sample: 13 trades, 10 open / 3 closed) and sorted `trades` array; `status=bogus` is `400` naming the allowed values.
- **Proof.** Capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/trades.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/trades.png"`.

## Gotchas

- Below `xl` (1280 px) the trades table hides Start, End, Duration, Shares and Entry (all in the trade sheet), so Exit / Current, P&L and IRR stay in view; the security column truncates. With the sidebar expanded at 768 px IRR can still sit behind the inner scroll, marked by a soft shadow on the right edge.
- Win Rate counts only closed trades with a result: wins / (wins + losses); the `W / L` line counts the same trades. Open and break-even trades are left out; with none decided the card shows `—` in a neutral colour.
- A trade's `id` is built from the security, depot, dates and the UUIDs of its first (and, when closed, last) booking, so it survives a restart of the same file.
- `TradeCollector` warnings are returned in `warnings` (`{securityUuid, securityName, reason}`) rather than failing the request. Repro: SELL 25 Amazon (20 held) via `POST /changes`. A sale of a security that was never held is not a collector error in PP (it shows as an open trade); Holdings marks that position `Negative shares` instead.
- In `fixtures/sample.xml`, `Bitcoin` is the only security with closed FIFO trades (3 closed + 1 open); all other trades in `sample.xml` are open.
