# Depot, Currency, and Multi-File Filtering

Global controls let a user scope all KPIs, charts, holdings, dividends, and transactions to a single depot or cash account (`ClientFilter`) and/or one taxonomy category (`ClientClassificationFilter`), set the reporting currency (default in Settings → General, any currency PP can convert), and switch portfolio files when more than one file is present in `FOLIO_DATA_DIR`.

## Sub-features

- `filter-by-depot` scopes Overview, Holdings, Performance, Dividends, and Transactions to one depot UUID via PP `PortfolioClientFilter`.
- `filter-by-account` scopes views to a single cash account UUID via PP `AccountClientFilter`.
- `filter-by-category` narrows every view to the securities (and cash accounts) of the selected taxonomy categories (OR within a taxonomy, AND across taxonomies, partial weights multiplied), applied with "Übernehmen" in the picker; combinable with a depot/account (`?filter=<depotUuid>,<taxonomyId>:<categoryId>`).
- `currency-conversion` converts all monetary figures on the backend using PP FX rates.
- `multi-file-switcher` renders a file selector in the header only when `files.length > 1`.

## How to get to it (user POV)

- Desktop: use the `Accounts & depots`, `Category` (only when the file has taxonomies; opens a sheet with a collapsible taxonomy tree and search, the path to the current choice expanded), and (when >1 file exists) file switcher controls in the top header.
- Mobile (`375x812`): tap `Filters` in the top bar. The sheet lists the filters (file when >1, Accounts & depots, Category) with their current value and a bottom `Reset` (depot + category). Each row opens a level in the same sheet: `Back` top left discards, `Reset` resets the draft, `Apply` applies and returns. No nested sheets or popups.
- Reporting currency: Settings → General → Reports.
- API: pass `?filter=<uuid>`, `?currency=USD`, or target `/api/v1/files/{id}/*`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` (add `--multi-file` to test the multi-file switcher) and `control-folio doctor` reports `ok: true`.

- **List depots and accounts.** Run `$CTRL api GET /api/v1/files/sample/accounts`. Returns HTTP `200` with `portfolios` (2 depots in `sample.xml`) and `accounts` (4 cash accounts).
- **Filter Overview by depot UUID.** Copy the first depot UUID from `/accounts` and run `$CTRL api GET "/api/v1/files/sample/overview?filter=<depotUuid>"`. Returns HTTP `200` with `filter: "<depotUuid>"` and `kpis.totalValue` strictly less than the unfiltered portfolio total (`12163.4` vs `16308.78` EUR).
- **Filter Overview by cash account UUID.** Copy the first account UUID and run `$CTRL api GET "/api/v1/files/sample/overview?filter=<accountUuid>"`. Returns HTTP `200` with `kpis.totalValue` matching that account's balance (`593.87` EUR).
- **Filter by category.** Create a taxonomy with a category and assign one held security (`taxonomy.create`, `category.create`, `taxonomy.assign` via `POST /changes` on a disposable copy), then run `$CTRL api GET "/api/v1/files/sample/holdings?filter=<taxonomyId>:<categoryId>"`. Returns HTTP `200` with only that security; `?filter=<depotUuid>,<taxonomyId>:<categoryId>` combines both, two categories of one taxonomy return both securities, categories of two taxonomies only the intersection.
- **Switch reporting currency to USD.** Run `$CTRL api GET "/api/v1/files/sample/overview?currency=USD"`. Returns HTTP `200` with `currency: "USD"` and converted `kpis.totalValue` (`17672.19`).
- **Verify multi-file switcher visibility.** Launch with `$CTRL launch --run-id multi --multi-file`, run `$CTRL api GET /api/v1/files` (returns `files.length === 2`), open `/` at `1440x900`, and capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/multi-file.aria.txt"`. Confirm the file switcher control is present in the header when 2 files exist and absent when only 1 file exists.

## Gotchas

- Category filtering treats buys/sells of the category's securities as transfers in/out (PP semantics), so TTWROR is the pure performance of those securities. The `$unassigned$` pseudo category is not filterable. Category figures exclude taxes (PP strips them) and account-level fees/interest, so the category gains do not add up to the unfiltered gain.

- The File Switcher is intentionally hidden when `FOLIO_DATA_DIR` contains only one portfolio file. Always use `--multi-file` when verifying multi-file switching.
- Currency conversion uses PP Core's embedded FX tables; if a custom currency pair lacks historical FX quotes in a fixture, PP falls back to the nearest available rate.
