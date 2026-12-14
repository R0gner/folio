# Data Maintenance

The data maintenance area holds the full-screen masks that change portfolio data (v0.3). It sits in its own collapsible sidebar section ("Data" / "Datenpflege", collapsed by default) and is hidden in read-only and demo mode. Analysis views carry no edit controls: detail pages offer the mask through the ⋯ menu in the top bar. Each mask shows its list on the left and the editor of the selected item on the right from 768 px; phones show the list, then the editor as its own screen. Unsaved edits stay per item for the session until Save or Discard.

## Sub-features

- `sidebar-section` the "Data" section heading toggles its entries; the open/closed state is remembered (local storage `folio.nav.closedSections`, default `["data"]`). A closed section still shows the entry of the page that is open.
- `page-menu` the ⋯ button in the top bar (`Actions` / `Aktionen`) lists the actions of the object the page shows; account and depot pages offer `Edit` / `Bearbeiten`, which opens `/data/accounts/{uuid}`.
- `accounts-mask` creates cash accounts (name, currency) and depots (name, reference account), edits name, currency (accounts, only while they have no bookings), reference account (depots) and the active flag, deletes items without bookings after a confirmation. Every save is one changeset (`account.*` / `depot.*` via `POST /changes`, source `web-ui`).
- `bookings-mask` lists bookings (newest first, search) and edits one per type like PP: buy, sell, deliveries (depot, security, shares, price, fees, taxes; the total follows shares × price ± fees ± taxes and a typed total adjusts the price), dividends, deposits, removals, interest, fees, taxes and their refunds (account), transfers between accounts (exchange rate when currencies differ) and depot transfers. An existing booking switches type only within its group. Save re-books it under a new UUID (`transaction.update`); Delete removes it with its counter entry; Duplicate opens a new booking with the same values dated today. PP's warnings (e.g. selling more than held) show above the form after saving.
- `booking-jump-off` the booking sheet (Transactions, account statement, security page) has `Edit`, which opens `/data/transactions/{uuid}`; the security page's ⋯ menu has `New transaction`, which opens `/data/transactions/new?security={uuid}`.
- `drafts` edits survive leaving the mask and a reload (session storage `folio.draft.<file>.account.<target>`); `Discard` drops them, a successful save clears them.

## How to get to it (user POV)

- Sidebar or mobile menu: open the `Data` / `Datenpflege` section, then `Transactions` / `Buchungen` (route `/data/transactions`, editor `/data/transactions/{uuid}`, new `/data/transactions/new`, duplicate `/data/transactions/new?from={uuid}`).
- Sidebar or mobile menu: open the `Data` / `Datenpflege` section, then `Accounts & Depots` / `Konten & Depots` (route `/data/accounts`, editor `/data/accounts/{uuid}`, new items `/data/accounts/new-account` and `/data/accounts/new-depot`).
- From an account or depot statement (`/accounts/{uuid}`): top bar ⋯ → `Edit`.
- API: `POST /api/v1/files/{id}/changes` with `account.create|update|delete`, `depot.create|update|delete`; `GET /api/v1/files/{id}/transactions/{uuid}` returns one booking as an edit draft.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` against a disposable fixture copy and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Section collapsed by default.** Run `$CTRL browser open / --viewport 1440x900`. The sidebar shows the `Data` heading (`aria-expanded="false"`) without entries; click it and `Accounts & Depots` appears under it; reload and it stays open.
- **Jump-off.** Open `/accounts`, select `Brokerage Account`, click the top bar button named `Actions`, then `Edit`. URL becomes `/data/accounts/{uuid}`, the editor heading is `"Brokerage Account"`.
- **Create an account.** Click `New account`, type `Test Cash` into `Name`, keep `EUR`, press `Create`. URL becomes `/data/accounts/{new uuid}`, the list shows `Test Cash`, `GET /audit?limit=1` shows the changeset with `account.create` (source `web-ui`).
- **Rename and discard.** Change `Name` to `Renamed`, click `Discard`: the field shows the stored name again and `Save` is disabled.
- **Delete.** On `Test Cash`, click `Delete`, confirm with `Delete` in the dialog. The item disappears, URL becomes `/data/accounts`. Deleting an account with bookings shows the server error inline and changes nothing.
- **New buy.** Open `/data/transactions/new` (English UI). Pick `Security` `NVIDIA Corp.`, `Cash account` `Deposit Account`, type `3` into `Shares`, `100` into `Price (EUR)`, `1.5` into `Fees`: `Total (EUR)` shows `301.5`. Press `Create`: URL becomes `/data/transactions/{uuid}`, the booking is first in the list, Holdings shows 3 more NVIDIA shares.
- **Edit the total.** Type `400` into `Total (EUR)`: `Price (EUR)` becomes `132.833333`. `Save` moves the URL to a new UUID (re-booked); `GET /transactions/{new uuid}` returns `amount: 400`.
- **Delete.** Click `Delete`, confirm: URL becomes `/data/transactions`, the booking and its cash entry are gone.
- **Transfer with exchange rate.** New booking, `Type` `Transfer`, `From account` `Deposit Account`, `To account` `Foreign Currency Accounts USD`: an `Exchange rate (USD per EUR)` field appears; type `1.1` and `100` into `Amount (EUR)`, `Create`. The USD account gains $110.
- **From a sheet.** On `/transactions`, open a row, click `Edit` in the sheet: the mask opens on that booking.
- **Phone 375x812.** Open `/data/accounts`: only the list shows; select an item: only the editor shows, the header back button returns to the list; `horizontalOverflow` is `false`.
- **Read-only.** With `FOLIO_READ_ONLY=true` the `Data` section is gone and the ⋯ button does not render.
- **Proof.** Capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/data.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/data.png"`.

## Gotchas

- Depots cannot drop their reference account once set (`depot.update` has no "none"); the editor offers `None` only while there is none.
- The currency of an account with bookings is rejected by the server; the error shows above the action bar.
- The account statement still has its own Active switch from v0.2.7; the mask's switch writes the same flag.
- Saving a booking gives it a new UUID (PP re-books it); links to the old UUID answer 404 afterwards.
- Numbers follow the UI language: `1,5` is 15 in English and 1.5 in German.
- The security picker lists every security of the file (no search yet).
- Drafts are per browser tab session; another tab does not see them.
