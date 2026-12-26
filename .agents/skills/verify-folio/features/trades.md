# Trades

The Trades view displays Portfolio Performance's native FIFO-matched open and closed trades (`TradeCollector`) with KPI summary stats (Total P&L, Open/Closed counts, Win Rate, Avg. Duration), filters (status, result, purchases), groups by security or classification with their sums, search, and sortable columns on both Desktop and Mobile. The same reusable `TradesTable` also renders security-specific trades on `/securities/:uuid`.

## Sub-features

- `trades-summary-kpis` renders `Total P&L`, `Open / Closed`, `Win Rate` and `Avg. Duration` (with the turnover rate of the last 12 months, `4.2% turned over in 12 months`, independent of the list's own filters and search, but within the global depot/currency filter), computed by the backend for the filters and the search (with `Closed` selected the cards show `0 / N` and the closed-only P&L).
- `figure-info` (see `dashboard-overview.md`): info buttons on `Total P&L` (the `Ø +15.18% per trade` below it; when its sign differs from the total it adds `: here a small trade counts as much as a large one`) and `Avg. Duration` (with the turnover rate).
- `trades-filter-and-sort` filters by status (`Open`/`Closed` chips in the filter sheet; none or both = all), result (`Profit`/`Loss`) and purchases (`Combined`, or `Each on its own`: every purchase is a trade), text search (security name, ticker or depot; placeholder `Search security or depot…`), and global depot/currency filters, and sorts deterministically via `sortBy` / `sortDir` (purple `text-accent` active sort arrows on Desktop; on phones `Sort: <field>` opens a sheet with Start, End, P&L, Return %, IRR, Duration and Security), persisted in `sessionStorage` on `/trades` (`folio.trades.status|result|lots|search|sort|expanded`; the security page has only the status filter and the sort, kept in memory until the page is left).
- `trades-duration`: a trade of several purchases shows PP's average time per share as `Ø 17 d` when that is more than a day shorter than the time from start to end; the trade sheet names it `Duration (average per share)`.
- `trades-groups`: the pill `Group` in the page header, as on Holdings, opens the sheet `Group by` with `No grouping`, `Security` and the file's classifications (kept in `localStorage`; the pill then reads `By Security`). The list becomes tinted group rows with number of trades, path of the category, average duration, entry, current value, P&L, return and IRR in the columns of the trades (phone cards: name, number of trades, path, P&L and return). A tap on a group unfolds its trades (`aria-expanded`; all closed at first, open ones stay open on Back). As in PP, a category has the trades of the securities assigned to it directly, so subcategories are groups of their own. A security in several categories is listed in each, `40% in this category` (DE `40 % in dieser Kategorie`); its row shows the whole trade, the group's sums count the share. `Unassigned` is always last. The sort orders groups by their sums and the trades inside; for Start, End and Shares, which have no sum, by each group's first trade. A static demo has no groups.
- `trades-navigation-and-scroll` opens a trade detail sheet (every field) on a row tap (Desktop and Mobile, event row); its `Zum Wertpapier` / `To security` button opens `/securities/:uuid` and Back restores `/trades` + exact scroll position (app-wide restoration in `AppShell`, not page-local).
- `trades-warnings`: securities PP's `TradeCollector` gives up on (sold or transferred out more than held) are missing from the list and KPIs like in PP; an amber `Trades incomplete` / `Trades unvollständig` notice above the list names each one (`Amazon.com Inc.: sold more than held`, DE `mehr verkauft als im Bestand`; for transfers `transferred out more than held` / `mehr ausgebucht als im Bestand`).
- `security-detail-trades` renders matched FIFO trades for a single security in the `Trades (N)` tab of the activity card on `/securities/:uuid` (tabs `Transactions (N)` (default) | `Trades (N)` | `Dividends (N)`, tablist labelled `Instrument Transactions`).
- `list-header` (shared): a `ListHeader` row above the list shows the count ("3 of 12" / "3 von 12" while searching/filtering); on phones the search icon turns the row into a field with the filter funnel and ✕ (`Close search`), from `md` the search field sits inline next to filter and view switch (✕ `Clear search`, Esc clears), so a search and a filter combine on every width and the filter's active dot stays visible; the sort label (e.g. "Marktwert ↓") opens a sort sheet on phones (tap the active field again to flip), and the funnel icon opens a filter sheet (button `Filter list`, `Filter list (1 active)` once a filter is set; `<button aria-pressed>` chips, `Reset`/`Done` (DE "Zurücksetzen"/"Fertig"); side panel on desktop) where the list has filters. A search kept from the last visit stays open on phones without taking the focus.

## How to get to it (user POV)

- Choose `Trades` in the desktop sidebar or mobile slide-out sidebar drawer (route `/trades`). `/trades?status=open` or `?status=closed` (link of the dashboard tile) sets the status filter and drops the parameter from the URL.
- Open any Security Detail page (`/securities/:uuid`) and switch to its `Trades (N)` tab.
- API: `GET /api/v1/files/{id}/trades?status=all&sortBy=entryDate&sortDir=desc&security=<uuid>`, also with `result=all|profit|loss`, `search`, `lots=combined|separate` and `groupBy=security|<taxonomyId>` (unknown id: `404` `taxonomy-not-found`).

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open Trades (Desktop).** Run `$CTRL browser open /trades --viewport 1440x900` and `$CTRL audit-ui`. `findingsCount` is `0`, `contrastIssueCount` is `0`, and the sortable `<table>` displays matched FIFO trades with a purple `text-accent` active sort arrow.
- **Filter by status.** `$CTRL browser click --role button --name "Filter list"`, then `--name "Closed"` (chip), then `--name "Done"`. Only closed trades remain (sample: 3, KPI `Open / Closed` reads `0 / 3`). There is no standalone `Open`/`All` button outside the sheet.
- **Group.** `$CTRL browser click --role button --name "Group"`, then `--role option --name "Security"`: every row is a security with `aria-expanded="false"`. A click on `Bitcoin` lists its 4 trades (sample). `--scenario taxonomies-deep` grouped by `Asset Allocation (deep)` has a security that is `50% in this category`. The sums of all groups add up to `Total P&L`.
- **Verify Mobile 375x812.** Open `/trades` at `375x812` via the mobile slide-out sidebar drawer and run `$CTRL browser audit`. `viewport.width` is `375`, `horizontalOverflow` is `false`, `errors` is `[]`.
- **Verify Security Detail Trades.** Open `/securities/4fcafd74-6fe9-4699-8fe7-8ec44136392e` (`Bitcoin` in `sample.xml`, which has both open and closed trades). `$CTRL browser click --role tab --name "Trades"` (its name is `Trades 4`; phones hide the count): the table lists 3 closed trades and 1 open one.
- **Verify API backing.** Run `$CTRL api GET "/api/v1/files/sample/trades?status=all&sortBy=profitLoss&sortDir=desc"`. Returns HTTP `200` with `summary` (sample: 13 trades, 10 open / 3 closed) and sorted `trades` array; `status=bogus` is `400` naming the allowed values.
- **Proof.** Capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/trades.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/trades.png"`.

## Gotchas

- Below `xl` (1280 px) the trades table hides End, Duration, Shares and Entry (all in the trade sheet), so Start, Exit / Current, P&L and IRR stay in view; the security column truncates.
- Win Rate counts only closed trades with a result: wins / (wins + losses); the `W / L` line counts the same trades. Open and break-even trades are left out; with none decided the card shows `—` in a neutral colour.
- A trade's `id` is built from the security, depot, dates and a number among the trades that share them, so it survives a restart of the same file. Never from booking UUIDs: PP splits a lot sold in parts into copies with a new UUID on every call.
- `TradeCollector` warnings are returned in `warnings` (`{securityUuid, securityName, reason}`) rather than failing the request. Repro: SELL 25 Amazon (20 held) via `POST /changes`. A sale of a security that was never held is not a collector error in PP (it shows as an open trade); Holdings marks that position `Negative shares` instead.
- In `fixtures/sample.xml`, `Bitcoin` is the only security with closed FIFO trades (3 closed + 1 open); all other trades in `sample.xml` are open.
