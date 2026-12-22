# Dashboards

Dashboards users put together themselves from tiles, next to the fixed `/` overview. Each one is a page of its own (`/dashboards/:id`) with its own entry in the navigation; they are created, renamed, ordered and deleted under `/data/dashboards`. Stored beside the portfolio file (`GET|PUT /api/v1/files/{id}/dashboards`), never in it.

## Sub-features

- `dashboard-nav` navigation section `Dashboards` between `Portfolio` and `Analysis`, one entry per dashboard in the stored order; without dashboards the section is missing.
- `dashboard-view` title, timeframe bar and the tiles. From 1024 px a row has twelve columns (¼, ⅓, ½, ⅔, full), from 768 px two, on phones only two ¼ tiles stand side by side. The order is the same everywhere; the last tile of a half-empty row fills it on phones and tablets. Tiles of a row are equally high. A tile loads once it is near the screen.
- `dashboard-tiles` by subject. Figures: `Key figure` (27 figures). Return and trades: `Performance` (value, return, or return compared with what is chosen on the Overview), `Monthly returns`, `Drawdown`, `Winners and losers`, `Biggest movers` (last day with prices, by amount), `Trades` (latest 3, 5 or 10 closed or open ones; a row opens the trades of the security), `Securities performance` (top 5, 10 or 25; FIFO or moving average), `Calculation`. Holdings and allocation: `Allocation` (by classification, drill-down), `Allocation over time` (share or value), `Largest holdings` (3, 5 or 10; a row opens the security), `Holdings by category` (value, share, gain), `Target and actual` (the category tree of the Rebalancing tab). Earnings and costs: `Earnings chart` (per month, quarter or year, or years compared), `Fees and taxes` (one of the two, per month, quarter or year), `Earnings by security` (the largest 5, 10 or 25), `Payment calendar` (full width only). Prices and plans: `Watchlist` (one list, first 5, 10 or 25), `Savings plans` (amounts per month, next 3, 5 or 10 bookings), `Closing prices` (the securities that need attention, or that there are none; prices kept by hand count from 30 days without a new one: `No price entered since …`). Text: `Heading` (no card), `Note`. They are the sections of the pages, not copies. The arrow in a tile's header opens the page with more. Watchlist, closing prices, heading and note offer no period or filter; trades, biggest movers and target and actual no period. `Holdings by category` and the key figure `Last change` show the last day of a period, so they offer none of their own either (one stored earlier is kept and ignored) and follow that of the dashboard. `Trades` names the depot of a trade where it shows trades of one security from several depots. The tile search also finds `Target and actual` by `Rebalancing`.
- `dashboard-tile-search` `Add tile` lists the tiles by subject; `Search tiles and figures…` also finds the single key figures (`Sharpe ratio`) and adds the tile set up with it.
- `dashboard-live` tiles whose period reaches today count with live quotes; `Total value` shows the time of the newest one. All tiles share the one `/live` request of the page.
- `dashboard-scope` tiles follow the timeframe bar and the top bar's filters. A tile (or the whole dashboard) with a period or filter of its own shows it as a badge in its header; a dashboard with a period of its own has no timeframe bar, one with a filter no filter controls in the top bar.
- `dashboard-more` the arrow in a tile's header (`Open the page for <title>`) opens the page with more on what the tile shows: its classification (also as grouping of `/holdings`), history view, watchlist, open or closed trades, and the period and filter the tile or dashboard fixes, which then are those of the app. The link carries them as search params (`taxonomy`, `view`, `list`, `status`, `period`, `from`, `to`, `filter`); the page takes them over and removes them from the URL. `Biggest movers` leads to `/` with 1D and has no arrow without a course of the day.
- `figure-info` (see `dashboard-overview.md`): first in the controls of a tile's header for the key figures that are explained and for `Performance` (as return), `Monthly returns`, `Winners and losers`, `Securities performance`, `Drawdown` and `Biggest movers`; it follows the figure the tile is set to, also when the tile has a title of its own.
- `dashboard-broken-tile` only the affected tile says so, the others keep working: `The account, depot or category chosen here no longer exists.`, `The classification chosen here no longer exists.`, `The watchlist chosen here no longer exists.`, `This version of Folio does not know this tile. It stays stored.`; a failed request shows `Retry`.
- `dashboard-new` `/data/dashboards/new`: `Name` (prefilled from the choice) and `Start from`: `My overview`, `Key figures`, `Earnings`, `Empty` or `Copy of “<name>”`; `Create` opens the new dashboard, an empty one its edit page.
- `dashboard-manage` `/data/dashboards` (`Dashboards` under `Manage`): the list; the handle `Move <name> (arrow keys)` changes the order, saved at once; a name opens its edit page.
- `dashboard-edit` `/data/dashboards/edit/:id`: the tiles in their order, `Add tile`, `Name, period and filter`, `Save`, `Discard`, `Delete` (dialog `Delete dashboard?`). Nothing changes in the dashboard before `Save`; unsaved changes survive a reload. From 1024 px the settings of what is selected stand beside the tiles; below that they are pages of their own (`…/settings`, `…/add`, `…/tile/:tile`) with `Done`, and Back returns to the tiles, also when the window got narrower or the address was opened directly.
- `dashboard-arrange` a list on phones, from 768 px a grid with the real widths. Drag the handle (`Move <name> (arrow keys)`) by finger, the whole tile by mouse; a line marks the place, Escape cancels, the page scrolls along at the edges. Without dragging: arrow keys on the handle, `Move forward` / `Move back` in the settings, on phones also a tap on the handle.
- `dashboard-tile-settings` the tile itself with real figures on top, then its options, `Title`, `Width on wide screens` (only widths the tile stays readable at), `Timeframe`, `Accounts & depots` and `Category` (each follows the dashboard unless set), its position and `Remove tile` (`Undo` for five seconds).
- `dashboard-conflict` when the dashboards changed elsewhere since the page loaded, saving is refused with `Reload`; what was typed stays. A draft opened again after such a change shows `This was changed elsewhere since you began editing.` with `Reload` / `Save anyway`, like every mask (`draft-conflict` in `data-maintenance.md`).

## How to get to it (user POV)

- ⋯ → `New dashboard` on the overview or a dashboard; ⋯ → `Edit dashboard` on a dashboard; `Manage` → `Dashboards`.
- URLs `/dashboards/:id`, `/data/dashboards`, `/data/dashboards/new`, `/data/dashboards/edit/:id`.

## Driving it with control-folio

Preconditions: a disposable instance (`$CTRL launch --run-id <id> --multi-file`), no dashboards yet.

- **Create:** on `/` open ⋯ (`Actions`, phones `More`) → `New dashboard` → `Create`. The page `My overview` opens with four key figures, chart, allocation and holdings; `GET /api/v1/files/sample/dashboards` lists it with 7 widgets; the navigation shows `Dashboards` → `My overview`.
- **Scope:** press `1Y`: every tile changes. `PUT` a widget with `"period": "Y2024"`: its header shows the badge `2024` and it no longer follows the bar.
- **Order:** with two dashboards on `/data/dashboards`, press ArrowUp on the second handle: the navigation and `GET …/dashboards` show the new order.
- **Rename and delete:** ⋯ → `Edit dashboard`, change `Name`, `Save`: page title and navigation entry change. `Delete` → `Delete`: the entry is gone, the list opens.
- **Arrange:** on the edit page drag the fourth tile to the front, press ArrowDown on its handle, `Save`: dashboard and `GET …/dashboards` show the new order. `./verify e2e` drags by touch and mouse at 375, 768 and 1280 px.
- **Set up a tile:** open `TTWROR`, set `Timeframe` to `1 year`: the preview changes at once and gets the badge `1Y`; `Done`, `Save`.
- **Add and remove:** `Add tile` → `Largest holdings` appends it and opens its settings; `Remove tile` → `Undo` brings it back.
- **Find a figure:** `Add tile`, search `sharpe`, tap `Sharpe ratio`: a key figure tile with that figure is added.
- **Missing depot:** `PUT` a widget with `"filter": "gone"`: only this tile shows the message and `Edit dashboard`.
- **Other file:** on a dashboard switch the portfolio file: Folio goes to `/`.

## Gotchas

- Dashboards belong to one portfolio file; a second file has its own.
- Without write access (read-only, demo) dashboards show, but ⋯ and `Manage` → `Dashboards` are missing; the edit URLs show the reason and every control is disabled.
- An unknown id leads to `/`.
- The server does not check widget types or options; a typo in a `PUT` shows as an unknown tile or falls back to the option's default.
