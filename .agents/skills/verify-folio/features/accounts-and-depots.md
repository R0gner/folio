# Accounts & Depots

The Accounts & Depots view lists every cash account with its current balance and every depot with its current market value, and opens a read-only statement per item: bookings with a running balance for accounts, current positions plus bookings for depots. It is meant for reconciling Folio against real broker accounts and for a quick "where is how much" look. Editing lives in the separate data-maintenance view.

## Sub-features

- `accounts-list` groups items into Cash accounts and Depots with section totals (`cashTotal`, `securitiesTotal`), active items always sorted alphabetically before retired ones, retired items hidden behind the `Active | All` segmented control, negative balances in red.
- `account-statement` shows balance, as-of date, a balance-over-time chart in the account's own currency (with `TimeframeBar` and red segments for overdrawn balances, backed by `GET /performance?filter=<uuid>&currency=<accountCurrency>`), and bookings (newest first) with signed amount and running balance; the newest booking's balance equals the account balance.
- `depot-statement` shows depot value, reference account, a value-over-time chart comparing market value and invested capital (with `TimeframeBar`, backed by `GET /performance?filter=<uuid>`), positions (shares, latest price, value, weight) and bookings with signed share deltas.
- `statement-paging` loads 50 bookings at a time and fetches the next page automatically while scrolling.
- `menu` (⋯ in the top bar, phones: in the ⋯ sheet) offers `New transaction` (when an item is open) and `Manage accounts & depots` (`/data/accounts`) and `Manage grouped accounts` (`/data/accounts/filters`), followed after a separator by direct shortcuts `New account` (`/data/accounts/new-account`) and `New depot` (`/data/accounts/new-depot`), each opening the maintenance view (see `data-maintenance.md`, hidden in read-only and demo mode), plus `Download statement as CSV` while an item is open (`GET /api/v1/files/{id}/export/csv?kind=account&uuid=<uuid>`, available in read-only mode too). The statement itself has no edit controls.
- `accounts-maintenance` (`/data/accounts`, deep links `/data/accounts/new-account`, `/data/accounts/new-depot`, `/data/accounts/{uuid}`, `/data/accounts/account/{uuid}`, `/data/accounts/depot/{uuid}`) renders one page header ("Manage accounts & depots" with `Back`, `New depot` and `New account`; phones: the round `+` for the open tab) over a two-column accordion layout (Accounts left, Depots right from `1024 px`; stacked on `768–1023 px`; `PageTabs` `Cash accounts | Depots` on phones `< 768 px`). Active items appear first (sorted alphabetically), retired items sit in a collapsible `Inactive cash accounts` / `Inactive depots` section below (collapsed by default unless a deep-linked retired item is opened). The list totals line up with the amounts of the rows, also on phones. Expanding a row keeps its name and amount and reveals the form (name, currency or reference account, optional note, active switch) with proactive lock hints when `transactionCount > 0` or an account is referenced by a depot, plus `Delete` (`ConfirmDialog tone="danger"`), `Discard` once something changed, and `Save` (without a name disabled, with `Missing: Name` beside it).
- `grouped-accounts` (`/data/accounts/filters`, `/data/accounts/filters/new`, `/data/accounts/filters/{uuid}`) edits PP's grouped accounts: left the groups in the order of the filter (drag the handle, arrow keys on it, or tap it for up/down), right `Name` (empty = the names of its members), every depot and account with a checkbox, and the share in percent of the ticked ones (default 100; 0.01 to 100, two decimals). From 1024 px side by side, below as two screens. A group with deleted accounts says so and keeps those entries. `New group` creates one, `Delete` asks first.
- `layout` is a side-by-side split from 1024px (first active account auto-selected; the divider `Adjust width`, `role=separator`, drags the list between 220 and 640 px, in a narrow window only as far as the statement keeps 360 px, and is remembered per device); an id that does not exist says so and offers `To the list`; below that the list (`/accounts`) and statement (`/accounts/:uuid`) are separate screens: phones get the back button in the top bar, tablets a `Back` above the statement.

## How to get to it (user POV)

- Choose `Accounts & Depots` / `Konten & Depots` in the sidebar or mobile menu (route `/accounts`, item route `/accounts/{uuid}`).
- API: `GET /api/v1/files/{id}/accounts` (account and depot summaries also carry `note` and `transactionCount`), `GET /api/v1/files/{id}/accounts/{uuid}/ledger?limit=50&offset=0`.
- API (write): `PATCH /api/v1/files/{id}/accounts/{uuid}` with `{"retired": true|false}`.
- MCP: `folio_get_ledger`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` against a disposable fixture copy and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open on desktop.** Run `$CTRL browser open /accounts --viewport 1440x900` and `$CTRL browser audit`. URL becomes `/accounts/{first active account uuid}`, `heading` is `"Accounts & Depots"`, `horizontalOverflow` is `false`, `errors` is `[]`.
- **Open a depot.** Click the list button whose name starts with `Brokerage Account` (the row has no `Open …` label; its name is its text). A `Positions` card and a `Transactions` card render; position values sum to the depot value (`12163.4`, ledger `positions[].marketValue` vs. `balanceInReportingCurrency`).
- **Mobile 375x812.** Run `$CTRL browser open /accounts --viewport 375x812`, click the list button whose name starts with `Deposit Account` (URL `/accounts/<uuid>`, the large pane title `h2` reads `"Deposit Account"`; `audit`'s `heading` stays `"Accounts & Depots"` because the faded top-bar title is the first `h1`), then the header `Back` button (URL back to `/accounts`). Statement and list are separate screens, `horizontalOverflow` is `false`.
- **API consistency.** Run `$CTRL api GET "/api/v1/files/sample/accounts/<accountUuid>/ledger?limit=5"`. HTTP `200`, `kind: "ACCOUNT"`, `balance` equals the account's `balance` from `/accounts`, `entries[0].balance === balance`, no `note` contains `[ref:`; with `?asOf=2020-01-01` no entry is dated after that day.
- **Toggle active.** The active flag lives in the maintenance view: open ⋯ → `Manage accounts & depots` (`$CTRL browser click --name "Actions"` on desktop), the accordion view opens at `/data/accounts`; click `Deposit Account` to expand its inline editor, switch `Active` off, and press `Save`. The item moves into the collapsible `Inactive cash accounts` section, `GET /accounts` shows `retired: true` and `activeCashTotal` drops by its balance while `cashTotal` stays; on `/accounts` the item disappears under `Active` (back under `All`, sorted after active items). Re-activate it afterwards (expand `Inactive cash accounts` → row → switch `Active` on → `Save`, or `account.update` `retired: false`).
- **Edit a group.** Launch with `--scenario client-filters`, open ⋯ → `Manage grouped accounts` → `New group`, tick `Joint Depot`, type `25` into `Share of Joint Depot in percent`, press `Create`. The URL becomes `/data/accounts/filters/{uuid}`, the list shows `Joint Depot`, the `Accounts & depots` filter of an analysis page (`/holdings`) offers it (the mask itself has no filter), and `$CTRL api GET /api/v1/files/client-filters/client-filters` lists it with `sharePercent: 25`. Rename it: the `uuid` stays. `Delete` → `Delete` in the dialog returns to the list (`click --name "Delete"` finds the mask's button again; press the dialog's one with `browser eval`).
- **Unknown item.** `$CTRL api GET "/api/v1/files/sample/accounts/nope/ledger"` returns HTTP `404`.
- **Proof.** Capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/accounts.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/accounts.png"`.

## Gotchas

- From 768 px to below `xl` (1280 px) the statement tables hide Details (and Shares on depots) and the depot positions hide Shares and Price, so Amount, Balance, Market Value and Weight stay in view; the booking sheet and the security page show the hidden values.
- The view ignores the global depot filter on purpose and has no filter in its top bar (only the file switcher); it always shows every item.
- The header totals and the section sums follow `Active | All`: under `Active` they leave retired items out (`activeCashTotal` / `activeSecuritiesTotal` from the backend), so the visible rows add up; under `All` they equal the Overview's cash and securities values.
- Bookings dated in the future are included, so the newest running balance can differ from the as-of balance in that case. With an explicit `asOf` (API/MCP only) the entries stop at that day and the depot positions are as of that day.
- Notes show without Folio's `[ref:…]` marker; the API returns it separately as `externalId`.
- A retired item opened by URL stays visible in the list even when `Active` is selected; the other retired items stay hidden.
- Under `Active` with no active item left, desktop opens nothing and the list shows the no-active hint (it no longer jumps to a retired item).
- `sample.xml` has no retired account or depot; retire one in the mask first to see `Active | All` filtering.
- Back from a statement on phones restores the list's scroll position (`useScrollRestoration`); the header summary line wraps on phones instead of cutting the depot total.
- Account/depot write errors carry stable codes translated by the UI (`account-exists`, `depot-exists`, `account-currency-locked`, `account-has-transactions`, `account-is-reference`, `depot-has-transactions`, `account-in-plan`, `invalid-input`); `detail` stays English for API/MCP agents.
