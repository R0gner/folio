# Watchlists

`/watchlists` shows Portfolio Performance's watchlists (read and written through the operation core: `GET /watchlists`, `POST /changes` with `watchlist.create|update|delete`, source `web-ui`).

## Sub-features

- `watchlist-layout` from 1024 px: the watchlists on the left (name, count; the open one highlighted), the open list on the right with its name as a large pane title and the count under it. Below 1024 px only the open list shows; the chevron next to its name (`Watchlist wechseln`) opens a bottom sheet with every list (check on the open one) and `Neue Watchlist`. The choice is persisted locally.
- `watchlist-list` entries as object rows: name, ticker/ISIN, then the list's own columns; a row opens `/securities/:uuid`. Phones show the first two columns on the card (first large, second small).
- `watchlist-columns` (top bar ⋯ `Spalten anpassen`; dialog on desktop, bottom sheet on phones): shown columns in order (drag the grip or focus it and use the arrow keys, ✕ hides), chips per group (`Kurs`; `Kursänderung` 1T 1W 1M 3M 6M YTD 1J 3J 5J; a tap shows/hides, new ones go to the end), `Standard` restores Kurs + 1T, `Übernehmen` writes `watchlist.update columns`. Stored per watchlist in the file (configuration set `folio-watchlist-columns`); renaming carries it along, deleting removes it.
- `watchlist-sort` column heads sort (numbers largest first, name A–Z), a second click flips, a third returns to the list's own order (session).
- `watchlist-manage` top bar ⋯: `Umbenennen` (the pane title becomes a field; Enter saves, Escape cancels), `Watchlist löschen` (confirm dialog), `Neue Watchlist` (dialog; also in the switcher sheet and the empty state). Hidden in read-only/demo mode; the star on a security page likewise disabled.
- `watchlist-add` `Wertpapier hinzufügen` (accent button next to the title from 768 px; round + button bottom right on phones) opens a search over the file's active securities (bottom sheet on phones, fixed-width dialog from 768 px); one tap adds one and it stays open; the results load further while scrolling (50 at a time).
- `watchlist-remove` removes an entry right on the list: swipe the card left on phones (red bin behind it) or the bin on row hover on desktop (always visible on touch screens, `pointer: coarse`); the row disappears, a snackbar offers `Rückgängig` for 5 s (the + button hides meanwhile), and only then `watchlist.update remove` is written (leaving the page commits it; a reload or closing the tab inside the 5 s sends it as a keepalive request).
- `watchlist-change` change columns: 1T = against the previous price (the security page shows the same value as `ggü. <date>`), 1W … 5J = against the last price that long before the latest price, YTD = against the last price of the previous year; the tooltip names the reference date; empty without a price that old.
- `watchlist-star` on the security page: star (filled when listed) opens a sheet with one switch per watchlist; with no watchlist it offers to create "Watchlist" with this security. Also a way to remove entries.

## How to get to it (user POV)

- Choose `Watchlist` in the sidebar or the mobile drawer; or tap the star next to the ISIN on any security page.

## Driving it with control-folio

- On a disposable copy (`/tmp/folio-verify-*`), open `/watchlists` at `375x812`: empty state with `Neue Watchlist`. Create `Ideen`, add two securities via the + button; the pane shows `2 Wertpapiere`, `GET /api/v1/files/{id}/watchlists` lists both with `latestPrice` and `changes`, and `/activity` shows `WATCHLIST_CREATED` / `WATCHLIST_UPDATED`.
- ⋯ → `Spalten anpassen`: tap `1J`, drag it above `Kurs`, `Übernehmen`; the card shows the 1J change large, and `columns` in the API reads `["change:1Y","price","change:1D"]`. Rename the list via ⋯ → `Umbenennen`: the columns stay. At `1440x900` the list pane shows both lists; clicking one opens it.
- Tap a row: the security page opens, its star is filled; toggling the switch off removes the entry.

## Gotchas

- A failed write (e.g. the list was deleted in another tab) refetches the watchlists, so the page falls back to the first remaining list and shows the error inline.
- PP watchlists have no id; they are addressed by name (unique, case-insensitive). Renaming changes the key the page persists, the page follows the new name.
- Indices without currency (sample `Indices` watchlist) show their price without a currency sign.
- Only securities already in the file can be added; adding a new security (online search + `instrument.create`) is not in the UI yet.
- A double click on a row's bin removes only that row (the next row slides under the pointer; the repeat press within 500 ms is dropped). Double click or double Enter on Save in the New/Edit dialog sends one request: Enter submits through the Save button.
- Very long watchlist names: the left pane truncates them, the pane title wraps (two lines at most), the switcher sheet truncates.
- Columns are Folio's view setting in the file: a list renamed in PP desktop loses them (defaults show); a list deleted outside Folio leaves its entry, which a new list of that name does not inherit (`watchlist.create` drops it).
- The fixtures' quotes end on a fixed date: with stale quotes YTD is empty (no price after the previous year's end), the other periods count back from the latest price.
