# Accounts & Depots

The Accounts & Depots view lists every cash account with its current balance and every depot with its current market value, and opens a read-only statement per item: bookings with a running balance for accounts, current positions plus bookings for depots. It is meant for reconciling Folio against real broker accounts and for a quick "where is how much" look. Editing lives in the separate data-maintenance view.

## Sub-features

- `accounts-list` groups items into Cash accounts and Depots with section totals (`cashTotal`, `securitiesTotal`), retired items hidden behind the `Active | All` segmented control, negative balances in red.
- `account-statement` shows balance, as-of date, and bookings (newest first) with signed amount and running balance; the newest booking's balance equals the account balance.
- `depot-statement` shows depot value, reference account, positions (shares, latest price, value, weight) and bookings with signed share deltas.
- `statement-paging` loads 50 bookings at a time and fetches the next page automatically while scrolling.
- `menu` (⋯ in the top bar, phones: in the ⋯ sheet) offers `New transaction` and `Edit account` / `Edit depot` for the open item plus `New account` / `New depot` (the phone sheet lists only the last two when no item is open), each opening the maintenance mask (see `data-maintenance.md`); hidden in read-only and demo mode. The statement itself has no edit controls.
- `layout` is a side-by-side split from 1024px (first active account auto-selected; the divider `Adjust width`, `role=separator`, drags the list between 220 and 640 px and is remembered per device); below that the list (`/accounts`) and statement (`/accounts/:uuid`) are separate screens, phones get the header back button.

## How to get to it (user POV)

- Choose `Accounts & Depots` / `Konten & Depots` in the sidebar or mobile menu (route `/accounts`, item route `/accounts/{uuid}`).
- API: `GET /api/v1/files/{id}/accounts`, `GET /api/v1/files/{id}/accounts/{uuid}/ledger?limit=50&offset=0`.
- API (write): `PATCH /api/v1/files/{id}/accounts/{uuid}` with `{"retired": true|false}`.
- MCP: `folio_get_ledger`.

## Driving it with control-folio

Preconditions:

- Folio is launched via `control-folio launch` against a disposable fixture copy and `control-folio doctor` reports `ok: true`.
- Headless Chrome is running via `control-folio browser start`.

- **Open on desktop.** Run `$CTRL browser open /accounts --viewport 1440x900` and `$CTRL browser audit`. URL becomes `/accounts/{first active account uuid}`, `heading` is `"Accounts & Depots"`, `horizontalOverflow` is `false`, `errors` is `[]`.
- **Open a depot.** Click the list button whose name starts with `Brokerage Account` (the row has no `Open …` label; its name is its text). A `Positions` card and a `Bookings` card render; position values sum to the depot value (`12163.4`, ledger `positions[].marketValue` vs. `balanceInReportingCurrency`).
- **Mobile 375x812.** Run `$CTRL browser open /accounts --viewport 375x812`, click the list button whose name starts with `Deposit Account` (URL `/accounts/<uuid>`, the large pane title `h2` reads `"Deposit Account"`; `audit`'s `heading` stays `"Accounts & Depots"` because the faded top-bar title is the first `h1`), then the header `Back` button (URL back to `/accounts`). Statement and list are separate screens, `horizontalOverflow` is `false`.
- **API consistency.** Run `$CTRL api GET "/api/v1/files/sample/accounts/<accountUuid>/ledger?limit=5"`. HTTP `200`, `kind: "ACCOUNT"`, `balance` equals the account's `balance` from `/accounts`, `entries[0].balance === balance`, no `note` contains `[ref:`; with `?asOf=2020-01-01` no entry is dated after that day.
- **Toggle active.** The active flag lives in the mask: open ⋯ → Edit account (`$CTRL browser click --name "Actions"` on desktop), the mask opens at `/data/accounts/<uuid>`; switch `Active` off, `Save`. The `Inactive` badge appears on the statement, the item disappears from the list under `Active` (back under `All`), `GET /accounts` shows `retired: true` and `activeCashTotal` drops by its balance while `cashTotal` stays. Re-activate it afterwards (mask or `account.update` `retired: false`).
- **Unknown item.** `$CTRL api GET "/api/v1/files/sample/accounts/nope/ledger"` returns HTTP `404`.
- **Proof.** Capture `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/accounts.aria.txt"` and `$CTRL browser screenshot --path "$EVIDENCE_DIR/accounts.png"`.

## Gotchas

- Below `xl` (1280 px) the statement hides Details (and Shares on depots) and the depot positions hide Shares and Price, so Amount, Balance, Market Value and Weight stay in view; the booking sheet and the security page show the hidden values.
- The view ignores the global depot filter on purpose; it always shows every item.
- The header totals and the section sums follow `Active | All`: under `Active` they leave retired items out (`activeCashTotal` / `activeSecuritiesTotal` from the backend), so the visible rows add up; under `All` they equal the Overview's cash and securities values.
- Bookings dated in the future are included, so the newest running balance can differ from the as-of balance in that case. With an explicit `asOf` (API/MCP only) the entries stop at that day and the depot positions are as of that day.
- Notes show without Folio's `[ref:…]` marker; the API returns it separately as `externalId`.
- A retired item opened by URL stays visible in the list even when `Active` is selected; the other retired items stay hidden.
- Under `Active` with no active item left, desktop opens nothing and the list shows the no-active hint (it no longer jumps to a retired item).
- `sample.xml` has no retired account or depot; retire one in the mask first to see `Active | All` filtering.
- Back from a statement on phones restores the list's scroll position (`useScrollRestoration`); the header summary line wraps on phones instead of cutting the depot total.
- Account/depot write errors carry stable codes translated by the UI (`account-exists`, `depot-exists`, `account-currency-locked`, `account-has-transactions`, `account-is-reference`, `depot-has-transactions`, `account-in-plan`, `invalid-input`); `detail` stays English for API/MCP agents.
