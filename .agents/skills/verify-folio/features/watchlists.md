# Watchlists

`/watchlists` shows Portfolio Performance's watchlists (read and written through the operation core: `GET /watchlists`, `POST /changes` with `watchlist.create|update|delete`, source `web-ui`).

## Sub-features

- `watchlist-list` shows the selected watchlist (choice persisted locally) as object rows: name, ticker/ISIN, latest price with date, change against the previous price; a row opens `/securities/:uuid`.
- `watchlist-manage` creates (`Neue Watchlist`, also from the selector), renames and deletes (two-step confirm) watchlists; shown disabled (tooltip with the reason) in read-only/demo mode; the star on a security page likewise.
- `watchlist-remove` removes an entry right on the list: swipe the card left on phones (red bin behind it) or the bin on row hover on desktop (always visible on touch screens such as tablets, `pointer: coarse`); the row disappears, a snackbar offers `Rückgängig` for 5 s, and only then `watchlist.update remove` is written (leaving the page commits it).
- `watchlist-change` labels the change as `1T` (vs. the previous price, usually the previous trading day); the security page shows the same value under the price as `ggü. <date>`.
- `watchlist-add` opens a bottom sheet to search the file's active securities and add them with one tap each (sheet stays open).
- `watchlist-star` on the security page: star (filled when listed) opens a sheet with one switch per watchlist; with no watchlist it offers to create "Watchlist" with this security. Also a way to remove entries.

## How to get to it (user POV)

- Choose `Watchlist` in the sidebar or the mobile drawer; or tap the star next to the ISIN on any security page.

## Driving it with control-folio

- On a disposable copy (`/tmp/folio-verify-*`), open `/watchlists` at `375x812`: empty state with `Neue Watchlist`. Create `Ideen`, add two securities via `Hinzufügen`; the section shows `2 Wertpapiere`, `GET /api/v1/files/{id}/watchlists` lists both with `latestPrice`, and `/activity` shows `WATCHLIST_CREATED` / `WATCHLIST_UPDATED`.
- Tap a row: the security page opens, its star is filled; toggling the switch off removes the entry.

## Gotchas

- A failed write (e.g. the list was deleted in another tab) refetches the watchlists, so the page falls back to the first remaining list and shows the error inline.
- PP watchlists have no id; they are addressed by name (unique, case-insensitive). Renaming changes the key the page persists, the page follows the new name.
- Indices without currency (sample `Indices` watchlist) show their price without a currency sign.
- Only securities already in the file can be added; adding a new security (online search + `instrument.create`) is not in the UI yet.
- A double click on a row's bin removes only that row (the next row slides under the pointer; the repeat press within 500 ms is dropped). Double click or double Enter on Save in the New/Edit dialog sends one request: Enter submits through the Save button.
- Very long watchlist names: the selector trigger truncates (Edit and Add stay on screen at 375 px), the menu is at most 24rem wide with truncated items, and the section title wraps inside the card.
