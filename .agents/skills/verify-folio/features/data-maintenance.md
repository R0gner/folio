# Data Maintenance

Maintenance masks are the pages that change portfolio data (v0.3). Views stay as they are and only offer the way in through ⋯ menus (AGENTS.md §3.15): the top bar ⋯ on desktop, the entries at the top of the shell's ⋯ sheet (`More` / `Mehr`) on phones, and `Edit` in booking sheets. There is no sidebar entry for a mask that edits what a view already shows; the "Manage" / "Verwaltung" sidebar section (collapsible, collapsed by default) is reserved for masks without a view of their own and stays hidden while empty. All entry points are hidden in read-only and demo mode. Unsaved edits stay per item for the session until Save or Discard.

## Sub-features

- `page-menu` the page's actions in the desktop top bar, from `useEditActions` (`PageActionBar`): all contextual actions sit in one ⋯ menu (`Actions` / `Aktionen`) for a calm header and a consistent entry point across pages. Accounts & Depots offers `New transaction`, `Edit account` / `Edit depot` for the open item, then `New account`, `New depot`; Transactions offers `New transaction`; Dividends offers `New dividend` (booking mask preset to type dividend); a security page offers `New transaction` for that security. Phones list the same entries at the top of the `More` sheet.
- `primary-action` Securities, Savings plans and Files (and the Watchlist) exist for editing: their `New …` is a filled accent button in the header from md and a round floating `+` (FAB) bottom right on phones (hidden while an editor is open).
- `top-bar-scope` analysis views show file switcher, account/depot and category filters; security pages, Watchlist and masks only the file switcher, disabled while a mask has unsaved changes; Settings, Log and Notices show none of these and no Import / Refresh.
- `split-divider` every two-pane layout uses `components/ui/SplitView`: the masks, Accounts & Depots, Watchlist and the Allocation category panel. From 1024 px a handle on the edge between the panes (`Adjust width` / `Breite anpassen`) drags the side pane's width; arrow keys move it, double-click resets it. The width is remembered per view (local storage `folio.mask.listWidth` for all masks, `folio.split.accounts`, `folio.split.watchlists`, `folio.split.taxonomyTree`).
- `select-sheet` every select (`components/ui/Select`) opens as a bottom sheet on phones (below 768 px, page dimmed behind it) and as a dropdown next to its field above.
- `sidebar-section` section headings toggle their entries; the open/closed state is remembered (local storage `folio.nav.closedSections`, default `["data"]`). A closed section still shows the entry of the page that is open.
- `accounts-mask` (`/data/accounts[/{uuid}|/new-account|/new-depot]`, list left and editor right from 1024 px; below 1024 px on phones and portrait tablets `MaskLayout` unmounts the collection header while an item is open so only the editor pane title renders) creates cash accounts (name, currency) and depots (name, reference account) via two `secondary` header buttons, edits name, currency (accounts, only while they have no bookings), reference account (depots) and the active flag, deletes items without bookings after a confirmation. Every save is one changeset (`account.*` / `depot.*` via `POST /changes`, source `web-ui`).
- `bookings-mask` (`/data/transactions/{uuid}`, `/data/transactions/new`) is the editor of one booking, like PP per type: buy, sell, deliveries (depot, security, shares, price, fees, taxes; the total follows shares × price ± fees ± taxes and a typed total adjusts the price), dividends, deposits, removals, interest, fees, taxes and their refunds (account), transfers between accounts (exchange rate when currencies differ) and depot transfers. An existing booking switches type only within its group. Save re-books it under a new UUID (`transaction.update`) and returns to where the mask was opened from; Delete removes it with its counter entry and returns; Duplicate opens a new booking with the same values dated today. PP's warnings (e.g. selling more than held) keep the mask open on the saved booking and show above the form.
- `action-bar` Delete / Duplicate / Discard / Save sit in a bar that is fixed to the screen bottom on phones and sticky at the bottom of the card from 768 px.
- `drafts` edits survive leaving the mask and a reload (session storage `folio.draft.<file>.<kind>.<target>`); `Discard` drops them, a successful save clears them.

## How to get to it (user POV)

- Accounts & Depots (`/accounts/{uuid}`): ⋯ → `Edit account` / `Edit depot` (opens `/data/accounts/{uuid}`), `New account`, `New depot`, `New transaction` (preselects the account or depot).
- Transactions (`/transactions`): ⋯ → `New transaction` (`/data/transactions/new`); a row's sheet → `Edit` (`/data/transactions/{uuid}`).
- Security page: ⋯ → `New transaction` (`/data/transactions/new?security={uuid}`); its booking sheets → `Edit`.
- Query parameters of `/data/transactions/new`: `security`, `account`, `depot`, `type`, `from={uuid}` (duplicate).
- API: `POST /api/v1/files/{id}/changes` with `account.create|update|delete`, `depot.create|update|delete`, `transactions.create`, `transaction.update|delete`; `GET /api/v1/files/{id}/transactions/{uuid}` returns one booking as an edit draft.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` against a disposable fixture copy and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **No duplicate entries.** Run `$CTRL browser open / --viewport 1440x900`. The sidebar has no `Manage` section while no management page exists and no second `Accounts & Depots` or `Transactions` entry.
- **Jump-off.** Open `/accounts`, select `Brokerage Account`, click the top bar button named `Actions`, then `Edit depot`. URL becomes `/data/accounts/{uuid}`, the editor heading is `"Brokerage Account"`.
- **Create an account.** Click `New account`, type `Test Cash` into `Name`, keep `EUR`, press `Create`. URL becomes `/data/accounts/{new uuid}`, the list shows `Test Cash`, `GET /audit?limit=1` shows the changeset with `account.create` (source `web-ui`).
- **Rename and discard.** Change `Name` to `Renamed`, click `Discard`: the field shows the stored name again and `Save` is disabled.
- **Delete.** On `Test Cash`, click `Delete`, confirm with `Delete` in the dialog. The item disappears, URL becomes `/data/accounts`. Deleting an account with bookings shows the server error inline and changes nothing.
- **New buy.** Open `/data/transactions/new` (English UI). Pick `Security` `NVIDIA Corp.`, `Cash account` `Deposit Account`, type `3` into `Shares`, `100` into `Price (EUR)`, `1.5` into `Fees`: `Total (EUR)` shows `301.5`. Press `Create`: the mask closes (back to where it was opened), Holdings shows 3 more NVIDIA shares.
- **Edit the total.** Open the new booking from `/transactions` (sheet → `Edit`), type `400` into `Total (EUR)`: `Price (EUR)` becomes `132.833333`. `Save` returns to `/transactions`; the row shows 400 (re-booked under a new UUID).
- **Delete.** Open it again, click `Delete`, confirm: the mask closes, the booking and its cash entry are gone.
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
