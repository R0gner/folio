# Watchlists

`/watchlists` shows Portfolio Performance's watchlists (read and written through the operation core: `GET /api/v1/files/{id}/watchlists`, `POST /api/v1/files/{id}/changes` with `watchlist.create|update|delete` and body `source: "web-ui"`).

## Sub-features

- `watchlist-layout` from 1024 px: the watchlists on the left (name, count; the open one highlighted), the open list on the right with its name as a large pane title and the count under it. Below 1024 px only the open list shows; the chevron next to its name (`Switch watchlist`) opens the bottom sheet `Watchlists` with every list (check on the open one) and `New watchlist`. The choice is persisted locally.
- `watchlist-list` entries as object rows: name, ticker/ISIN, then the list's own columns; a row opens `/securities/:uuid`. Phones show the first two columns on the card (first large, second small).
- `watchlist-columns` (top bar ⋯ `Customize columns`; dialog `Columns` on desktop, bottom sheet on phones): shown columns in order, rearranged by the handle `Move <column> (arrow keys)`: drag it (the rows stay, a line marks the drop position, the list scrolls along at the edges, Escape cancels), use the arrow keys on it, or tap it for `Move <column> up` / `Move <column> down`; `Hide <column>` removes, chips per group (`Price`; `Price change` 1D 1W 1M 3M 6M YTD 1Y 3Y 5Y; a tap shows/hides, new ones go to the end), `Default` restores Price + 1D, `Apply` writes `watchlist.update columns` (ids `price`, `change:1D` … `change:5Y`). Stored per watchlist in the file (configuration set `folio-watchlist-columns`); renaming carries it along, deleting removes it.
- `watchlist-sort` column heads sort (numbers largest first, name A–Z; `aria-sort` descending), a second click flips (ascending), a third returns to the list's own order (`none`; session). Phones sort through the list header (count on the left, `Sort: Own order` on the right): a sheet with the own order, the name and every shown column; tapping the active one flips it.
- `watchlist-manage` top bar ⋯ (`Actions` on desktop, `More` sheet on phones): `Rename` (the pane title becomes a field with ✓ `Save` / ✕ `Cancel`, the shared `EditableTitle`; Enter saves, Escape cancels), `Delete watchlist` (red; confirm dialog `Delete watchlist?`, text `“<name>” will be deleted. The securities stay in the file.`, buttons `Cancel` / `Delete`), `New watchlist` (dialog `New watchlist` with `Name` → `Create`; also in the switcher sheet and the empty state `No watchlist yet`, where `New watchlist` is the page's `PrimaryAction`: filled header button on desktop, FAB on phones). In read-only/demo mode the ⋯ items are gone and the empty state's `New watchlist` header button stays visible but disabled (tooltip = the write-lock reason, e.g. `Read-only mode is active`; no FAB on phones); the star on a security page likewise disabled.
- `watchlist-add` `Add security` (accent button next to the title from 768 px; round + button bottom right on phones) opens `Add to “<name>”` with a `Search security` field over the file's active securities (bottom sheet on phones, fixed-width dialog from 768 px); one tap adds one and it stays open; the results load further while scrolling (50 at a time). Below them, `Search online for “<text>”` (`Search online` without a text) opens [New security](securities-management.md) with that text and this watchlist preselected; after `Create`, or a tap on a security that is in the file already, the watchlist opens again with the added row highlighted.
- `watchlist-remove` removes an entry right on the list: swipe the card left on phones (red bin behind it; the card carries `Remove from watchlist: <name>` only as `aria-description`) or the bin button `Remove from watchlist: <name>` on row hover on desktop (always visible on touch screens, `pointer: coarse`); the row disappears, a snackbar `<name> removed` offers `Undo` for 5 s (the phone + button hides meanwhile; the desktop `Add security` button stays), and only then `watchlist.update remove` is written (leaving the page commits it; a reload or closing the tab inside the 5 s sends it as a keepalive request).
- `watchlist-change` change columns: 1D = against the previous price (the security page shows the same value with its reference date), 1W … 5Y = against the last price that long before the latest price, YTD = against the last price of the previous year; the tooltip names the reference date; empty without a price that old.
- `watchlist-live` prices and the 1D change use live quotes while the list is open, also for securities not held; the time of the quote stands below the price. A security without one keeps its last close.
- `watchlist-star` on the security page: star (`Add to watchlist`, filled and named `On the watchlist` when listed) opens the sheet `Watchlist` with one switch per watchlist; with no watchlist it offers `Create watchlist “Watchlist” and add`. Also a way to remove entries.

## How to get to it (user POV)

- Choose `Watchlist` in the sidebar or the mobile drawer; or tap the star next to the ISIN on any security page.

## Driving it with control-folio

The sample fixture has two watchlists: `Indices` (Dax, Dow Jones, NASDAQ Composite; no currency) and `Asia` (empty), both with the default columns `["price","change:1D"]`. Sheets, dialogs and Radix menus close when the next `control-folio` command attaches, so open and use them inside one `browser eval` (async IIFE; Radix menu triggers need a `pointerdown` before `click`).

- On a disposable copy (`/tmp/folio-verify-*`), `GET /api/v1/files/sample/watchlists` lists both lists with `columns`, and every entry with `latestPrice` and `changes`.
- Open `/watchlists` at `1440x900`: the list pane (`Indices 3`, `Asia 0`, resizable `Adjust width` divider) and the open list; `audit` clean. At `375x812` only the open list shows; `Switch watchlist` → sheet `Watchlists` → `New watchlist` → `Name` `Ideas` → `Create`: the pane shows `Ideas` / `0 securities`, `GET /audit?limit=1` shows `WATCHLIST_CREATED` with `source: "web-ui"`.
- `Add security` → tap two results: the sheet stays open, `GET …/watchlists` lists both.
- ⋯ (`More`) → `Customize columns`: tap `1Y`, press ArrowUp twice on `Move Price change 1 year (arrow keys)`, `Apply`; `columns` reads `["change:1Y","price","change:1D"]`. Clicking the handle instead and then `Move Price change 1 year up` twice gives the same; every move is announced in the list's `status` element (`Price change 1 year is now at position 1 of 3.`). ⋯ → `Rename` → `Save`: the new name keeps the columns.
- At `1440x900` click `Remove from watchlist: <name>`, then `Undo`: after 6 s the entry is still in the API; without `Undo` it is gone after 5 s. Click the `1D` head three times: descending, ascending, list order.
- Open a row (security page), click `On the watchlist`, switch the list off: the API no longer lists it. ⋯ (`Actions`) → `Delete watchlist` → `Delete`: the list is gone.

## Gotchas

- A failed write (e.g. the list was deleted in another tab) refetches the watchlists, so the page falls back to the first remaining list and shows the error inline.
- PP watchlists have no id; they are addressed by name (unique, case-insensitive). Renaming changes the key the page persists, the page follows the new name.
- Indices without currency (sample `Indices` watchlist) show their price without a currency sign.
- Synthetic `KeyboardEvent('keydown', {key: 'Enter'})` does not submit the rename form (no native implicit submission); click `Save` when driving it.
- A double click on a row's bin removes only that row (the next row slides under the pointer; the repeat press within 500 ms is dropped). Double click or double Enter on Save in the New/Edit dialog sends one request: Enter submits through the Save button.
- Very long watchlist names: the left pane truncates them, the pane title wraps (two lines at most), the switcher sheet truncates.
- Dragging a column handle on a phone never drags the sheet along; swiping down anywhere else at the sheet's top still closes it. Escape during a drag ends the drag only, a second Escape closes the dialog.
- Columns are Folio's view setting in the file: a list renamed in PP desktop loses them (defaults show); a list deleted outside Folio leaves its entry, which a new list of that name does not inherit (`watchlist.create` drops it).
- The fixtures' quotes end on a fixed date: with stale quotes YTD is empty (no price after the previous year's end), the other periods count back from the latest price.
