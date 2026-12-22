# Securities Management

The "Securities" / "Wertpapiere" mask (`/data/securities`) is the one place that lists every security of the file, held or not, retired ones included. It has its own entry in the "Manage" / "Verwaltung" sidebar section, because no view shows all securities (holdings show positions only). It is hidden in read-only and demo mode. A security page's ⋯ menu offers `Edit security` / `Wertpapier bearbeiten`, which opens the mask on that security.

## Sub-features

- `securities-list` lists all securities by name, with retired ones last and badged. The list searches name, ISIN, WKN and ticker. From 1024 px the list sits left and the editor right; below that, one pane at a time. The `⋯` menu offers `Download as CSV` (`GET /api/v1/files/{id}/export/csv?kind=securities`); Holdings offers `Download securities as CSV` and each security detail page offers `Download quotes as CSV` (`kind=prices&uuid=<uuid>`), all available in read-only mode too.
- `securities-quote-status`: the third line of a row names the source and the last close, or, in amber, what keeps new prices from coming: old last price, failed download, login or API key needed, no source (`GET /quotes/status`). The list's filter has `Needs attention (n)` / `Braucht Aufmerksamkeit (n)`; it stays on while securities are opened, and Settings → `Quote sources` opens the list with it. Only securities that are held, on a watchlist, in an active savings plan or an exchange rate count; the others show their last price in grey. The `Quotes` tab repeats the problem with the source's answer.
- On phones the editor's four tabs (`Master data`, `Quotes`, `Events`, `Classification` / `Stammdaten`, `Kurse`, `Ereignisse`, `Klassifizierung`) grow to fill the row and become a horizontally scrollable strip when their labels need more room; labels are never truncated, and the active tab scrolls into view.
- `security-master` (tab `Master data` / `Stammdaten`) edits name, ISIN, WKN, ticker, currency (the server refuses it once bookings exist), note and the active flag. `Delete` removes a security that has no bookings and no savings plan, after a confirmation. Ops: `instrument.create|update|delete`.
- `security-new` (`New security`) starts with an online search; every step is a page of its own, so Back goes step by step and never into a finished search:
  - **Search** (`/data/securities/new?q=…`): one field for name, ISIN or ticker, searched from 2 characters. Results appear as soon as the first source answers; rows on screen keep their place while others answer, only an exact ISIN, WKN or ticker match moves to the top. A row shows name, ISIN and type, and `In file` / `In Datei` when the file has it (a tap then opens that security).
  - **Choice** (`/data/securities/new/{key}`): trading venue (hidden when there is only one, more than 5 fold away), quote source with last price, date, number of prices and a small chart (the first usable one with prices is preselected; one that needs a login or key is shown but not selectable; `No quote source` always works), and an optional watchlist. When neither venue nor source states the currency, `Create` stays disabled until one is chosen. When a search source did not answer, a notice names it with `Retry`, and `No quote source` is never preselected then.
  - **Create by hand** (`/data/securities/manual?q=…`): the empty form with MANUAL quotes, with the searched text already in the field it fits.
  - `Create` sends one changeset: `instrument.createFromSearch` (or `instrument.create` by hand), plus `watchlist.update` when a watchlist is chosen.
- `security-feeds` (tab `Quotes` / `Kurse`, `?tab=quotes`) picks the historical and latest quote feed from PP core's list (`GET /api/v1/quote-feeds`; latest can be "same as historical"). URL-based feeds (HTML table, JSON) get a URL field; a feed with settings of its own shows them (JSON: `Path to date` and `Path to close`, the rest under `More settings`; CoinGecko ID, Quandl code, …; `Ticker for live quote` for a separate live source). With fields for both sources each group has its heading, and Save stays off while a required one is empty. Settings are stored under PP's property names. `Test` downloads with the unsaved settings and changes nothing (`POST /instruments/test-feed`), for the closing prices and for a separate live source. Sources whose PP name describes them are translated (`feedNames`, e.g. `Manual` / `Manuell`), the others keep PP's name. Save writes `instrument.update` with `fetchQuotes`.
- `security-find-source` (`Find a matching source` / `Passende Quelle suchen` on the `Quotes` tab, `/data/securities/{uuid}/source`) asks every search source for the security by its ISIN, else its ticker, and shows venue and quote source with last price, chart and `(current source)`, as in `New security`. Only venues in the security's currency are listed, its own first. `Use this source` writes `instrument.setQuoteSource` and goes back to the tab: feed, feed settings and ticker change, stored prices and a separate live source stay, new quotes load in the background. Refused, with nothing changed: no quotes, another currency, or a price more than twice or less than half the last stored close. A security without ISIN and ticker gets a button to its master data instead.
- `security-prices` lists the stored prices newest first:
  - The `Add price` / `Kurs hinzufügen` row adds one close (`instrument.setPrices`). On a date that already has a price, a hint says it will be overwritten and the button reads `Overwrite` / `Überschreiben`.
  - Clicking a close edits it in place: Enter or leaving the field saves, Escape cancels.
  - The bin on a row (swipe on phones) deletes that one price, with `Undo` in a snackbar.
  - The bottom row deletes a date range, or all prices, after a confirmation (`instrument.deletePrices`).
  - `Refresh EoD quotes` / `Kurse aktualisieren` downloads closing prices and the latest quote for this security only, by the same rules as the global button (`instrument.refreshQuotes`, only for non-manual feeds; see `eod-quote-like-pp`).
- `security-events` (tab `Events` / `Ereignisse`, `?tab=events`) adds notes and stock splits (`new:old`). A split with `Adjust holdings and prices` on (default) works like PP's split wizard after a confirmation: shares of every booking and every price (latest quote included) before the date are converted and the event is recorded (`instrument.split`); switched off, the split is only recorded. The ratio needs two different positive sides; a decimal comma is sent as a point. A delete range with `From` after `To` cannot be confirmed. Swiping an event (or the bin on hover) removes it, with `Undo` in a snackbar (`instrument.addEvent|deleteEvent`).

## How to get to it (user POV)

- Sidebar: `Manage` / `Verwaltung` → `Securities` / `Wertpapiere`. The section is collapsed by default; the open page's entry stays visible.
- Security page (`/securities/{uuid}`): ⋯ → `Edit security`.
- Deep links: `/data/securities/{uuid}`, `?tab=quotes|events`, `/data/securities/{uuid}/source`, `/data/securities/new` and `/data/securities/manual`.
- Watchlist: `Add security` → `Search online for “…”`; the new security lands on that watchlist and the watchlist opens again.
- Booking and savings plan mask: `Security` → `Search online for “…”`; import: a row under `Not in this file yet`. Both come back with the security.

## Driving it with control-folio

Preconditions: Folio is launched via `control-folio launch` on a disposable fixture copy, and the browser is started.

- **List.** Open `/data/securities --viewport 1440x900`. The list shows every fixture security, including indices such as `Dax` that have no holding. Type `NVDA` into the search: only NVIDIA remains.
- **Phone tabs.** Open `/data/securities/{uuid}` at `390x844` in English and at `375x812` in German: every tab label is readable (no ellipsis; `span.scrollWidth <= span.clientWidth`), the strip scrolls horizontally if it overflows, and tapping `Classification` / `Klassifizierung` selects it and keeps it in view.
- **Master data.** Select `NVIDIA Corp.`, change `Ticker` to `NVDA` and press `Save`. `GET /instruments/{uuid}` shows `ticker: "NVDA"`.
- **Price.** On the `Quotes` tab, enter date `2026-12-01` and close `150.5` (EN), then press `Add`. The table's first row is 2026-12-01 / 150.50, and `GET /instruments/{uuid}` lists the price.
- **Event.** On the `Events` tab, enter date `2026-06-01`, type `Note` and text `Test`, then press `Add`. The row appears; removing it shows `Undo`, which restores it.
- **Split.** On the `Events` tab of a held security, enter a date after its last booking, type `Stock split`, ratio `2:1`, press `Apply split` and confirm. `GET /holdings` shows twice the shares at half the price and the same market value.
- **New, by hand.** Open `/data/securities/new`, press `Create by hand`, enter Name `Test AG` and ISIN `DE0001234567`, then press `Create`. The URL becomes `/data/securities/{new uuid}`; Back leads to the list.
- **New, by search.** The sources are on the internet, so the smoke (`npm run e2e -- --only /data/securities`) drives it with the answers in `frontend/scripts/search-fixtures.mjs`. With internet access: type `Bayer`, open a result, compare the preselected venue and source, press `Create`.
- **JSON source.** Serve `{"data":[{"d":"17.12.2026","c":37.9},{"d":"18.12.2026","c":38.04}]}` on a local port. In the `Quotes` tab choose `JSON`, enter the URL, `$.data[*].d`, `$.data[*].c` and under `More settings` the date format `dd.MM.yyyy`; `Test` finds 2 quotes. Save, reload: the values are still there, and the file has the properties `GENERIC-JSON-DATE` and `GENERIC-JSON-CLOSE`.
- **Quote status.** `sample.xml` has old prices: the rows of held and watched securities are amber, the rest is grey. Open the filter, choose `Needs attention`: only the amber ones stay. Settings → `Quote sources` shows the same number.
- **Find a source.** Open a security's `Quotes` tab and press `Find a matching source`; the smoke does it with mocked answers (`npm run e2e -- --only /data/securities`). With internet access: Mercedes-Benz in `sample.xml` lists XETRA first with `Portfolio Performance (current source)`; pick `Yahoo Finance`, press `Use this source`. The tab shows `Yahoo Finance`, the close of 2022-02-01 is still in the price table, and newer closes appear after some seconds.
- **From the security page.** Open `/securities/{uuid}`, then ⋯ (`Actions`) → `Edit security`. The URL becomes `/data/securities/{uuid}`.
- **Read-only.** With `FOLIO_READ_ONLY=true` the sidebar entry is gone. A deep link shows the read-only notice; there is no Save, no price form and no event form, and `New security` shows only the notice, no search.

## Gotchas

- Feed names come from PP core in the server's language.
- `Test` needs the feed's host to be reachable from the server. Sandboxes without internet report errors there.
- `Undo` after a split goes through the backups: the event row's removal only deletes the event, not the conversion.
