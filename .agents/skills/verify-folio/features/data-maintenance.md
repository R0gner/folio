# Data Maintenance

Maintenance masks are the pages that change portfolio data (v0.3). Views stay as they are and only offer the way in through ⋯ menus (AGENTS.md §3.15): the top bar ⋯ on desktop, the entries at the top of the shell's ⋯ sheet (`More` / `Mehr`) on phones, and `Edit` in booking sheets. There is no sidebar entry for a mask that edits what a view already shows; the "Manage" / "Verwaltung" sidebar section (collapsible, collapsed by default) is reserved for masks without a view of their own and stays hidden while empty. All entry points are hidden in read-only and demo mode. Unsaved edits stay per item for the session until Save or Discard.

## Sub-features

- `page-menu` the page's actions in the desktop top bar, from `useEditActions` (`PageActionBar`): all contextual actions sit in one ⋯ menu (`Actions` / `Aktionen`) for a calm header and a consistent entry point across pages. Accounts & Depots offers `New transaction` (for the open item) and `Manage accounts & depots`, followed after a separator by `New account` and `New depot`; Transactions offers `New transaction`; Dividends offers `New dividend` (booking mask preset to type dividend); a security page offers `New transaction` for that security. Phones list the same entries at the top of the `More` sheet.
- `primary-action` Securities and Files (and the Watchlist) exist for editing: their `New …` is a filled accent button in the header from md and a round floating `+` (FAB) bottom right on phones (hidden while an editor is open).
- `top-bar-scope` analysis views show file switcher, account/depot and category filters; security pages, Watchlist and masks only the file switcher, disabled while a mask has unsaved changes (an untouched new form does not count); Settings, Log and Notices show none of these and no Import / Refresh.
- `split-divider` every two-pane layout uses `components/ui/SplitView`: the masks, Accounts & Depots, Watchlist and the Allocation category panel. From 1024 px a handle on the edge between the panes (`Adjust width` / `Breite anpassen`) drags the side pane's width; arrow keys move it, double-click resets it. The width is remembered per view (local storage `folio.mask.listWidth` for all masks, `folio.split.accounts`, `folio.split.watchlists`, `folio.split.taxonomyTree`).
- `select-sheet` every select (`components/ui/Select`) opens as a bottom sheet on phones (below 768 px, page dimmed behind it) and as a dropdown next to its field above.
- `sidebar-section` section headings toggle their entries; the open/closed state is remembered (local storage `folio.nav.closedSections`, default `["data"]`). A closed section still shows the entry of the page that is open.
- `accounts-mask` (`/data/accounts[/{uuid}|/account/{uuid}|/depot/{uuid}|/new-account|/new-depot]`) uses a two-column accordion layout (Accounts left, Depots right from `1024 px`; stacked on `768–1023 px`; `PageTabs` `Cash accounts | Depots` on phones `< 768 px`) under a single `PageHeader variant="detail"` ("Manage accounts & depots" + explicit back link). Active items appear first (sorted alphabetically); retired items sit in a collapsible `Inactive accounts` / `Inactive depots` section below. Inline `+ New account` / `+ New depot` triggers at the top of each list expand an inline creation card (name, currency or reference account, optional note). Clicking any row expands its inline editor (name, currency locked with a lock hint when `transactionCount > 0`, reference account, optional note, active switch, and `Delete` disabled with reason when booked or referenced, opening `ConfirmDialog tone="danger"`). Every save is one changeset (`account.*` / `depot.*` via `POST /changes`, source `web-ui`).
- `security-field` (booking mask and savings plan mask, `Security`) opens a sheet with `Search security` over the file's active securities, a tap picks one. `Search online for “<text>”` below them (`Search online` without a text) opens [New security](securities-management.md); after `Create`, or a tap on a security that is in the file already, the mask is back with everything typed so far and that security selected. Back out of the search changes nothing.
- `bookings-mask` (`/data/transactions/{uuid}`, `/data/transactions/new`) is the editor of one booking, like PP per type: buy, sell, deliveries (depot, security, shares, price, fees, taxes; the total follows shares × price ± fees ± taxes and a typed total adjusts the price), dividends (with an optional `Ex-date`), deposits, removals, interest, fees, taxes and their refunds (account), transfers between accounts (exchange rate when currencies differ) and depot transfers (their amount may stay empty: 0). While `Create`/`Save` is off, the bar names the field that is missing or unreadable (`Missing: Amount`). An existing booking switches type only within its group. Save re-books it under a new UUID (`transaction.update`), keeps its source and ex-date, and returns to where the mask was opened from; Delete removes it with its counter entry and returns; Duplicate opens a new booking with the same values dated today and without the ex-date. PP's warnings (e.g. selling more than held) keep the mask open on the saved booking and show above the form.
- `action-bar` Delete / Duplicate / Discard / Save sit in a bar that is fixed to the screen bottom on phones and sticky at the bottom of the card from 768 px.
- `drafts` edits survive leaving the mask and a reload (session storage `folio.draft.<file>.<kind>.<target>`); `Discard` drops them. A save takes the draft out of the storage as soon as it starts (`draft.save`), so a mask left with Back while it runs and opened again starts empty; a failed save puts the draft back.

## How to get to it (user POV)

- Accounts & Depots (`/accounts`, `/accounts/{uuid}`): ⋯ → `Manage accounts & depots` (opens `/data/accounts`), `New account` (`/data/accounts/new-account`), `New depot` (`/data/accounts/new-depot`), `New transaction` (preselects the open account or depot).
- Transactions (`/transactions`): ⋯ → `New transaction` (`/data/transactions/new`); a row's sheet → `Edit` (`/data/transactions/{uuid}`).
- Security page: ⋯ → `New transaction` (`/data/transactions/new?security={uuid}`); its booking sheets → `Edit`.
- Query parameters of `/data/transactions/new`: `security`, `account`, `depot`, `type`, `from={uuid}` (duplicate).
- API: `POST /api/v1/files/{id}/changes` with `account.create|update|delete`, `depot.create|update|delete`, `transactions.create`, `transaction.update|delete`; `GET /api/v1/files/{id}/transactions/{uuid}` returns one booking as an edit draft.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` against a disposable fixture copy and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **No duplicate entries.** Run `$CTRL browser open / --viewport 1440x900`. The sidebar has no `Manage` section while no management page exists and no second `Accounts & Depots` or `Transactions` entry.
- **Jump-off.** Open `/accounts`, click the top bar button named `Actions`, then `Manage accounts & depots`. URL becomes `/data/accounts`, heading is `"Manage accounts & depots"`.
- **Create an account.** Click `New account` at the top of the Cash accounts card, type `Test Cash` into `Name`, keep `EUR`, press `Create`. The inline creation card closes, the list shows `Test Cash`, `GET /audit?limit=1` shows the changeset with `account.create` (source `web-ui`).
- **Rename and cancel.** Expand `Test Cash`, change `Name` to `Renamed`, click `Cancel`: the row collapses and reopening shows `Test Cash` with `Save` disabled.
- **Delete.** Expand `Test Cash`, click `Delete`, confirm with `Delete` in the dialog. The item disappears and URL returns to `/data/accounts`. Accounts or depots with bookings (or cash accounts referenced by a depot) have `Delete` disabled with a proactive lock hint.
- **New buy.** Open `/data/transactions/new` (English UI). Pick `Security` `NVIDIA Corp.`, `Cash account` `Deposit Account`, type `3` into `Shares`, `100` into `Price (EUR)`, `1.5` into `Fees`: `Total (EUR)` shows `301.5`. Press `Create`: the mask closes (back to where it was opened), Holdings shows 3 more NVIDIA shares.
- **Edit the total.** Open the new booking from `/transactions` (sheet → `Edit`), type `400` into `Total (EUR)`: `Price (EUR)` becomes `132.833333`. `Save` returns to `/transactions`; the row shows 400 (re-booked under a new UUID).
- **Delete.** Open it again, click `Delete`, confirm: the mask closes, the booking and its cash entry are gone.
- **Security from the online search.** The smoke (`npm run e2e -- --only /data/securities`) types shares, searches from `Security` with mocked sources, creates the security and finds the mask with both; Back then leaves the mask, not into the search.
- **Transfer with exchange rate.** New booking, `Type` `Transfer`, `From account` `Deposit Account`, `To account` `Foreign Currency Accounts USD`: an `Exchange rate (USD per EUR)` field appears; type `1.1` and `100` into `Amount (EUR)`, `Create`. The USD account gains $110.
- **From a sheet.** On `/transactions`, open a row, click `Edit` in the sheet: the mask opens on that booking.
- **Phone 375x812.** On `/accounts/{uuid}` tap `More`: the sheet starts with `New transaction`, `Edit account`, … above `Import`. `Edit account` shows only the editor; the header back button returns to the statement. On `/data/transactions/new` scrolled to the end, the `Create` button's bottom stays at the viewport bottom; `horizontalOverflow` is `false`.
- **Read-only.** With `FOLIO_READ_ONLY=true` the ⋯ button does not render and the `More` sheet has no edit entries.
- **Proof.** Capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/data.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/data.png"`.

## Gotchas

- Depots cannot drop their reference account once set (`depot.update` has no "none"); the editor offers `None` only while there is none.
- The currency of an account with bookings is rejected by the server; the error shows above the action bar in the UI language (`errors.account-currency-locked`), not as raw English detail. Post-save warnings above the booking form are translated via `warnings.<code>` (e.g. `negative-shares`, `duplicate-transaction`).
- Saving a booking gives it a new UUID (PP re-books it); links to the old UUID answer 404 afterwards.
- Numbers follow the UI language: `1,5` is 1.5 in German; in English `1.234,5` (the German format) is rejected as not a number and blocks Create. Group separators count only in groups of three before the decimal mark. Drafts are kept per UI language.
- Deliveries of a security in another currency than the depot's reference account show `Exchange rate`; the amount is in the reference account's currency (cash account, else depot reference account, else file currency).
- In read-only or demo mode a mask opened by link shows the reason above the form and has no Save, Delete or Duplicate.
- The security picker lists every security of the file (no search yet).
- Drafts are per browser tab session; another tab does not see them.
- `MaskLayout` shows the read-only Notice on list-only views as well as editors, keeps the desktop split-view editor sticky, renders a tablet (`md..lg`) Back button above the open editor pane, and uses container-query header stacking (`@[34rem]`) plus soft `<wbr />` filename breaks so titles never crush beside action buttons.
- Mobile top-bar controls (`MobileFilterSheet` and More `BottomSheet`) honor `topBarScope` (`analysis` / `object` / `app`), render visible group separators, and never steal focus back when a sheet action navigates to a form with `autoFocus`.
- `Select` marks `#root` `inert` strictly while a menu is open (tracked via `open`/`onOpenChange` on `Select`, never inside `SelectContent`), keeping `#root` interactive when closed; `e2e-smoke.mjs` verifies `#root.inert === false` on every route, real mobile `tap()` navigation through the hamburger drawer, and open/close `Select` `inert` + `aria-hidden-focus` behavior.
