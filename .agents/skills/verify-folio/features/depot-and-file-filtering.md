# Depot, Currency, and Multi-File Filtering

Global controls let a user scope all KPIs, charts, holdings, dividends, and transactions to a single depot or cash account (`ClientFilter`) and/or one taxonomy category (`ClientClassificationFilter`), set the reporting currency (default in Settings → General: the common currencies plus those of the file; the API takes any currency PP can convert), and switch portfolio files when more than one file is present in `FOLIO_DATA_DIR`.

## Sub-features

- `filter-by-depot` scopes Overview, Holdings, Performance, Dividends, and Transactions to one depot UUID via PP `PortfolioClientFilter`.
- `filter-by-account` scopes views to a single cash account UUID via PP `AccountClientFilter`.
- `filter-by-group` offers, like PP, each active depot also with its reference account (`Brokerage + Cash`) and the file's grouped accounts under `Grouped accounts`, in the header select, the phone's filter sheet and the settings of a dashboard or tile. The API takes PP's grouped accounts (`GET /files/{id}/client-filters`, each depot and account with an ownership share) and any union of depots and accounts (`?filter=<uuid>,<uuid>`), calculated by `PortfolioClientFilter` with weights.
- `filter-by-category` narrows every view to the securities (and cash accounts) of the selected taxonomy categories (OR within a taxonomy, AND across taxonomies, partial weights multiplied), picked in a sheet and applied with `Apply` (`Reset` clears the draft); combinable with a depot/account (`?filter=<depotUuid>,<taxonomyId>:<categoryId>`).
- `currency-conversion` converts all monetary figures on the backend using PP FX rates.
- `multi-file-switcher` renders a file selector in the header only when `files.length > 1`.
- `filter-persistence` keeps the chosen file across reloads (`localStorage` `folio.fileId`) and the reporting currency per file (`folio.currency`); depot/account and category filters are session state and reset to all on reload and on file switch.

## How to get to it (user POV)

- Desktop: use the `Accounts & depots` select (placeholder `All Accounts & Depots`; groups `Depots`, `Grouped accounts`, `Accounts`; its tooltip has the full name), the category button (only when the file has taxonomies; named after its visible text: `All categories`, `Category: <label>` once applied, `<first> +N` for several; opens a `Category` sheet with a collapsible taxonomy tree, `Search category`, `Reset` and `Apply`, the path to the current choice expanded), and (when >1 file exists) the `Portfolio file` select in the top header. Which controls the header shows depends on the page (`topBarScope` in `lib/routes.ts`): analysis pages (`/`, `/holdings`, `/performance`, `/transactions`, `/accounts` with its detail pages, `/taxonomies`, `/dividends`, `/trades`, the list `/plans`, dashboards without a filter of their own) show file switcher, filters, `Import` and `Refresh quotes`; other pages of a file (e.g. `/securities/:uuid`, `/watchlists`, a savings plan, the masks under `/data`) show the file switcher, `Import` and `Refresh quotes` but no filters; app pages (`/settings`, `/activity`, notices) show none of them.
- Mobile (`375x812`): tap `Filters` in the top bar (named `Filters (active)` while a filter is set). The sheet lists the filters (file when >1, Accounts & depots, Category) with their current value and a bottom `Reset` (depot + category; only on analysis pages, detail pages list just the file row). Each row opens a level in the same sheet: `Back` top left discards, `Reset` resets the draft (not on the file level), `Apply` applies and returns. No nested sheets or popups.
- Reporting currency: Settings → General → Reports.
- API: pass `?filter=<uuid>`, `?filter=<taxonomyId>:<categoryId>`, `?currency=USD`, or target `/api/v1/files/{id}/*`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` (add `--multi-file` to test the multi-file switcher) and `control-folio doctor` reports `ok: true`.

- **List depots and accounts.** Run `$CTRL api GET /api/v1/files/sample/accounts`. Returns HTTP `200` with `portfolios` (2 depots in `sample.xml`) and `accounts` (4 cash accounts).
- **Filter Overview by depot UUID.** Copy the first depot UUID from `/accounts` and run `$CTRL api GET "/api/v1/files/sample/overview?filter=<depotUuid>"`. Returns HTTP `200` with `filter: "<depotUuid>"` and `kpis.totalValue` strictly less than the unfiltered portfolio total (`12163.4` vs `16308.78` EUR).
- **Filter Overview by cash account UUID.** Copy the first account UUID and run `$CTRL api GET "/api/v1/files/sample/overview?filter=<accountUuid>"`. Returns HTTP `200` with `kpis.totalValue` matching that account's balance (`593.87` EUR).
- **Filter by category.** `sample.xml` ships PP taxonomies (`assetclasses` = Anlagekategorien, `regions`, ...; ids from `GET /api/v1/files/sample/taxonomies`). Run `$CTRL api GET "/api/v1/files/sample/holdings?filter=assetclasses:COMMODITY"`: HTTP `200` with only `iShares Diversified Commodity Swap UCITS ETF`. `assetclasses:COMMODITY,assetclasses:DEBT` returns both securities (OR), `assetclasses:EQUITY,regions:R20` only the intersection (AND), `<depotUuid>,assetclasses:COMMODITY` combines depot and category.
- **Grouped accounts.** Launch with `--scenario client-filters`. `GET /files/client-filters/client-filters` lists five groups; `?filter=<uuid of "Half of the joint accounts">` gives half the `kpis.totalValue` of `?filter=<Joint Depot>,<Joint Cash>`. `Only deleted accounts` has `usable: false` and as filter returns `400` `filter-not-found`. In the UI pick `Half of the joint accounts` (`€17,482.32`); `Only deleted accounts` is not offered. On Transactions a notice says that the amounts are the full ones; not with the group `Own` (100 %).
- **Invalid filters.** `?filter=unknown` returns HTTP `400` with `code: filter-not-found` and `params.uuid`; `?filter=assetallocation:$unassigned$` returns HTTP `400` with `code: filter-category-not-found` and `params.id`.
- **Switch reporting currency to USD.** Run `$CTRL api GET "/api/v1/files/sample/overview?currency=USD"`. Returns HTTP `200` with `currency: "USD"` and converted `kpis.totalValue` (`17672.19`).
- **Verify multi-file switcher visibility.** Launch with `$CTRL launch --run-id multi --multi-file`, run `$CTRL api GET /api/v1/files` (returns `files.length === 2`), open `/` at `1440x900`, and capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/multi-file.aria.txt"`. Confirm the `Portfolio file` combobox is present in the header when 2 files exist (also on detail pages, not on `/settings`) (ids `sample`, `second-portfolio`) and absent when only 1 file exists.
- **Desktop filters in the UI.** `$CTRL browser select --name "Accounts & depots" --option "Brokerage Account"`: Total Value becomes `€12,163.40` and the overview request carries `filter=<depotUuid>`. `$CTRL browser click --role button --name "All categories"`, `--name "Expand Anlagekategorien"`, `--name "Rohstoffe"`, `--name "Apply"`: the trigger shows `Rohstoffe` (accessible name `Category: Rohstoffe`), requests carry `filter=assetclasses%3ACOMMODITY`; with the depot still set Total Value is `€1,398.48` (API `?filter=<depotUuid>,assetclasses:COMMODITY`). `$CTRL browser select --name "Portfolio file" --option "second-portfolio.xml"`, then reopen `/`: the file stays, depot and category are back to all.
- **Mobile filter sheet.** At `375x812` click `Filters`: the `Filters` dialog lists `Portfolio file …`, `Accounts & depots …`, `Category …` and `Reset`. Click the `Accounts & depots` row, then `Brokerage Account` (radio) and `Apply`: the trigger becomes `Filters (active)`.

## Gotchas

- A list of bookings filtered by a group shows the full amounts, as PP desktop does, also when the group counts only a share of the account. All calculated figures use the share.
- A depot/account filter runs the calculations (Overview, Holdings, Performance, Dividends) on PP's `PortfolioClientFilter` view, like PP desktop: a buy paid from an account outside the filter counts as an inbound delivery at the booked value, so cost basis, gain and IRR of such a position can differ from `All` (e.g. `sample.xml`, `Brokerage Account`: positions bought from `Deposit Account`). Without a category filter the Transactions list instead shows the real bookings whose depot/account or other side is the filtered one (PP desktop's "All transactions" rule): same uuids and types as unfiltered, no synthetic rows, so a depot filter shows its buys but no dividends of the cash account.
- `/accounts` and its ledgers always show every depot and account in full, although the header offers the filters there.
- Category filtering treats buys/sells of the category's securities as transfers in/out (PP semantics), so TTWROR is the pure performance of those securities. The `$unassigned$` pseudo category is not filterable. Category figures exclude taxes (PP strips them) and account-level fees/interest, so the category gains do not add up to the unfiltered gain.

- Any other combination of depots and accounts needs a group, as in PP (create one under Accounts & Depots → ⋯ → `Manage grouped accounts`); `?filter=` takes it directly. A dashboard may hold such a combination (stored through the API): its settings then list it by the names of its parts.
- When the selected depot, account or group is retired or deleted (also from another client: the next rejected `400` read refreshes the list), the filter falls back to `All Accounts & Depots`, as a reload does.
- The file switcher is disabled while a mask has unsaved edits (tooltip `Unsaved changes: save or discard them first`; in the mobile sheet the file row is not clickable).
- The selected file is app-wide: after switching to `second-portfolio.xml`, Settings → Rules and every API call the UI makes target that file, so switch back before checking `sample` via the API.
- In demo / read-only mode `Import` and `Refresh quotes` stay visible but disabled, with the reason as tooltip.
- The category sheet's search shows `No category matches your search.` when nothing matches.
- Header selects are Radix selects: open and pick them with `$CTRL browser select` in one step; a plain `click` on the trigger opens a list that closes again when the next command attaches.
- The File Switcher is intentionally hidden when `FOLIO_DATA_DIR` contains only one portfolio file. Always use `--multi-file` when verifying multi-file switching.
- Currency conversion uses PP Core's embedded FX tables; if a custom currency pair lacks historical FX quotes in a fixture, PP falls back to the nearest available rate.
- On a tablet the names in the file, account and category filters shorten when the top bar is full; the buttons after them (`Import`, `Refresh quotes`, `Actions`) always stay on screen.
- Back goes up one level in the phone's `Filters` sheet (`Accounts & depots` → `Filters`), then closes it, then leaves the page. Every sheet also closes when the route changes, and a sheet closes when the window widens to the layout that no longer has its control (`BottomSheet onlyBelow`): `Filters`, `More`, list sort and `Categories` from 768 px, the watchlist switcher from 1024 px.
