# Watchlists

`/watchlists` shows Portfolio Performance's watchlists (read and written through the operation core: `GET /watchlists`, `POST /changes` with `watchlist.create|update|delete`, source `web-ui`).

## Sub-features

- `watchlist-list` shows the selected watchlist (choice persisted locally) as object rows: name, ticker/ISIN, latest price with date, change against the previous price; a row opens `/securities/:uuid`.
- `watchlist-manage` creates (`Neue Watchlist`, also from the selector), renames and deletes (two-step confirm) watchlists; hidden in read-only/demo mode.
- `watchlist-add` opens a bottom sheet to search the file's active securities and add them with one tap each (sheet stays open).
- `watchlist-star` on the security page: star (filled when listed) opens a sheet with one switch per watchlist; with no watchlist it offers to create "Watchlist" with this security. Removing entries happens here, rows stay single-action.

## How to get to it (user POV)

- Choose `Watchlist` in the sidebar or the mobile drawer; or tap the star next to the ISIN on any security page.

## Driving it with control-folio

- On a disposable copy (`/tmp/folio-verify-*`), open `/watchlists` at `375x812`: empty state with `Neue Watchlist`. Create `Ideen`, add two securities via `Hinzufügen`; the section shows `2 Wertpapiere`, `GET /api/v1/files/{id}/watchlists` lists both with `latestPrice`, and `/activity` shows `WATCHLIST_CREATED` / `WATCHLIST_UPDATED`.
- Tap a row: the security page opens, its star is filled; toggling the switch off removes the entry.

## Gotchas

- PP watchlists have no id; they are addressed by name (unique, case-insensitive). Renaming changes the key the page persists, the page follows the new name.
- Only securities already in the file can be added; adding a new security (online search + `instrument.create`) is not in the UI yet.
