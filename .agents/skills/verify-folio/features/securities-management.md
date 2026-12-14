# Securities Management

The "Securities" / "Wertpapiere" mask (`/data/securities`) is the one place that lists every security of the file, held or not, retired ones included. It has its own entry in the "Manage" / "Verwaltung" sidebar section, because no view shows all securities (holdings show positions only). It is hidden in read-only and demo mode. A security page's ⋯ menu offers `Edit security` / `Wertpapier bearbeiten`, which opens the mask on that security.

## Sub-features

- `securities-list` lists all securities by name, with retired ones last and badged. The list searches name, ISIN, WKN and ticker. From 1024 px the list sits left and the editor right; below that, one pane at a time.
- `security-master` (tab `Master data` / `Stammdaten`) edits name, ISIN, WKN, ticker, currency (the server refuses it once bookings exist), note and the active flag. `New security` creates one with MANUAL quotes. `Delete` removes a security that has no bookings and no savings plan, after a confirmation. Ops: `instrument.create|update|delete`.
- `security-feeds` (tab `Quotes` / `Kurse`, `?tab=quotes`) picks the historical and latest quote feed from PP core's list (`GET /api/v1/quote-feeds`; latest can be "same as historical"). URL-based feeds (HTML table, JSON) get a URL field. `Test` downloads with the unsaved settings and changes nothing (`POST /instruments/test-feed`). Save writes `instrument.update` with `fetchQuotes`.
- `security-prices` lists the stored prices newest first:
  - `Set` adds or overwrites one close (`instrument.setPrices`).
  - The bottom row deletes a date range, or all prices, after a confirmation (`instrument.deletePrices`).
  - `Fetch now` downloads from the feed (`instrument.refreshQuotes`, only for non-manual feeds).
- `security-events` (tab `Events` / `Ereignisse`, `?tab=events`) adds notes and stock splits (`new:old`, recorded only, as in PP's event list). Swiping an event (or the bin on hover) removes it, with `Undo` in a snackbar (`instrument.addEvent|deleteEvent`).

## How to get to it (user POV)

- Sidebar: `Manage` / `Verwaltung` → `Securities` / `Wertpapiere`. The section is collapsed by default; the open page's entry stays visible.
- Security page (`/securities/{uuid}`): ⋯ → `Edit security`.
- Deep links: `/data/securities/{uuid}`, `?tab=quotes|events`, and `/data/securities/new`.

## Driving it with control-folio

Preconditions: Folio is launched via `control-folio launch` on a disposable fixture copy, and the browser is started.

- **List.** Open `/data/securities --viewport 1440x900`. The list shows every fixture security, including indices such as `Dax` that have no holding. Type `NVDA` into the search: only NVIDIA remains.
- **Master data.** Select `NVIDIA Corp.`, change `Ticker` to `NVDA` and press `Save`. `GET /instruments/{uuid}` shows `ticker: "NVDA"`.
- **Price.** On the `Quotes` tab, enter date `2026-12-01` and close `150.5` (EN), then press `Set`. The table's first row is 2026-12-01 / 150.50, and `GET /instruments/{uuid}` lists the price.
- **Event.** On the `Events` tab, enter date `2026-06-01`, type `Note` and text `Test`, then press `Add`. The row appears; removing it shows `Undo`, which restores it.
- **New.** Open `/data/securities/new`, enter Name `Test AG` and ISIN `DE0001234567`, then press `Create`. The URL becomes `/data/securities/{new uuid}`.
- **From the security page.** Open `/securities/{uuid}`, then ⋯ (`Actions`) → `Edit security`. The URL becomes `/data/securities/{uuid}`.
- **Read-only.** With `FOLIO_READ_ONLY=true` the sidebar entry is gone. A deep link shows the read-only notice; there is no Save, no price form and no event form.

## Gotchas

- Feed names come from PP core in the server's language.
- `Test` needs the feed's host to be reachable from the server. Sandboxes without internet report errors there.
- A stock split event only records the split, as PP's event list does. Adjusting holdings and prices is the corporate action wizard (phase 10).
