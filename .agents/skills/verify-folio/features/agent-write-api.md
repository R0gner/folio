# Agent Write API (Operations & Changesets)

Agents and scripts change the Portfolio Performance model through one catalog of named operations, applied as atomic changesets over REST (`POST /api/v1/files/{id}/changes`) or MCP (`folio_apply_changes`). A changeset is previewed on a copy first, then committed with exactly one pre-write snapshot and one audit entry.

## Sub-features

- `operation-catalog` lists every write operation with a generated JSON input schema (`GET /api/v1/operations`, MCP `folio_describe_operations`).
- `changeset-atomic` applies several operations in order, all or nothing; a failing change leaves the file, the live data and the backup list untouched.
- `changeset-temp-refs` binds `ref: "$name"` to the UUID a change produced, usable by later changes in the same changeset.
- `changeset-dry-run` validates and previews on a copy (`dryRun=true`), with no snapshot, save or audit entry.
- `changeset-noop` skips snapshot, save and audit when nothing would change (e.g. all transactions are duplicates).
- `accounts-and-depots-write` creates, renames, retires and deletes cash accounts (`account.*`) and depots (`depot.*`); names are unique per kind, deletes only succeed without transactions.
- `instruments-write` covers securities completely: master data incl. target currency, calendar and latest-quote feed, delete when unused, manual prices (set/delete range), single-security quote refresh, note/split events (`instrument.addEvent`/`deleteEvent`), a real split (`instrument.split` with `date`, `newShares`, `oldShares`, `adjustTransactions`, `adjustPrices`: also rescales bookings and prices like PP's split wizard, audit `SECURITY_SPLIT`; a reverse split that would round a booking to 0 shares is `422`), classification (`instrument.classify`), and a feed test that never writes (`POST /instruments/test-feed`, MCP `folio_test_quote_feed`).
- `transactions-write` covers bookings completely: create (incl. booking time, depot transfer `SECURITY_TRANSFER`, cross-currency `TRANSFER` with `fxRate`), `transaction.update` (either side of a coupled entry; re-booked with a new uuid, omitted fields kept) and delete; the read model shows `externalId`, `fxRate` and the counterparty.
- `taxonomies-write` creates taxonomies (empty or from a PP template), builds and reshapes the category tree (create, rename, recolour, target weight, move, reorder, delete) and assigns securities and cash accounts with weights (`taxonomy.*`, `category.*`).
- `collections-write` manages watchlists and savings plans by name (create, rename, change, delete, `plan.execute` books due executions; Folio itself runs `plan.execute` for plans with `autoGenerate` 30 s after start and then hourly, one changeset per due plan, audit source `savings-plan-auto`, nothing written when nothing is due, never in read-only mode) and custom attributes (types for securities/accounts/depots/plans, values via `attributes.set`); reads at `GET /watchlists`, `/plans`, `/attributes`. Accounts/depots used by a plan cannot be deleted.
- `files-write` creates a new empty file (`POST /api/v1/files`, MCP `folio_create_file`, never overwrites; REST only: optional `accountName`/`depotName` create an initial cash account and a depot referencing it), sets its base currency while empty (`file.update`), downloads any file as stored (`GET /files/{id}/download`) and deletes a file (`DELETE /files/{id}?deleteBackups=&expectedRevision=`, REST only, `409 file-changed` on a stale revision; see `files-management.md`). `GET /files/{id}/backups` also reports `dailyBackupsCount`, `hasCustomAccountingRules` and `auditEntriesCount`. The remaining reports (performance, instrument detail, dividends, taxonomy history) are MCP tools too.
- `import-write` runs PDF and CSV imports as operations (`import.pdf`, `import.csv`), see [`mcp-and-import.md`](mcp-and-import.md).
- `changeset-audit-values` records old and new values of update operations in the audit entry (`changes[].values: [{field, from, to}]`, each value cut to 200 characters); a changeset summary counts only the changes that changed something (`2 changes: …`).
- `changeset-strict-input` rejects unknown input fields and unknown operations with `422` (the unknown-operation message lists every known `op`).

## How to get to it (user POV)

- REST: `GET /api/v1/operations`, `POST /api/v1/files/{id}/changes[?dryRun=true]`.
- MCP: `folio_describe_operations`, `folio_apply_changes` at `POST /mcp`.
- The older resource-style write routes and MCP tools (`POST /transactions`, `folio_create_instrument`, ...) run the same operations.

## Driving it with control-folio

Preconditions:

- Folio is launched against a disposable copy of `fixtures/` via `control-folio launch` and `control-folio doctor` reports `ok: true` with `readOnly: false`.

- **List operations.** `$CTRL api GET /api/v1/operations` returns HTTP `200`, 43 operations, and every `operations[].inputSchema.type === "object"`.
- **Atomic changeset with a ref.** Read a depot UUID from `$CTRL api GET /api/v1/files/sample/accounts`, then `$CTRL api POST /api/v1/files/sample/changes --body '{"changes":[{"op":"instrument.create","ref":"$etf","input":{"name":"Verify ETF"}},{"op":"transactions.create","input":{"transactions":[{"type":"BUY","date":"2026-03-02","amount":100,"shares":1,"securityUuid":"$etf","portfolioUuid":"<depot>","externalId":"verify-1"}]}}]}'`. Expect `200`, non-null `backupId`, `results[0].uuid` equal to the security in `GET /holdings`, and `GET /backups` grown by exactly 1. `GET /audit?limit=1` shows `action: CHANGESET_APPLIED`, `source: "api"` and both operation names.
- **Rollback on failure.** Repeat with `portfolioUuid: "nope"` and a new ISIN: expect `422` with `detail` starting `changes[1] (transactions.create):`, unchanged instrument count and backup count.
- **No-op commit.** Send a `DEPOSIT` with a fixed `externalId` twice: the second response has `changed: false` and `backupId: null`. The same holds for an update that sets values already stored (`account.update` with the current name, `watchlist.update` removing an unlisted security, `reportingPeriods.set` with the current list): no backup, audit entry or revision bump. `instrument.refreshQuotes` previews as changed (the download is unknown) and commits as `changed: false` when no new quotes arrived.
- **Accounts and depots.** `{"changes":[{"op":"account.create","ref":"$cash","input":{"name":"Verify Cash"}},{"op":"depot.create","input":{"name":"Verify Depot","referenceAccountUuid":"$cash"}}]}` returns `200`; `GET /accounts` lists both with the depot's `referenceAccountUuid` equal to the new account. Repeating it returns `409`.
- **Dry run.** The accounts/depots changeset with `?dryRun=true` returns `200` with `dryRun: true`, `backupId: null` and preview UUIDs; `GET /backups` and `GET /audit` are unchanged.
- **Strict input.** `account.create` with an extra field (`"bogus":1`) returns `422` (`Unrecognized field "bogus"`).
- **Securities.** One changeset with `instrument.create` (`ref: "$s"`), `instrument.setPrices` (`{"uuid":"$s","prices":[{"date":"2026-01-02","close":10}]}`) and `instrument.addEvent` (`{"uuid":"$s","date":"2026-01-05","type":"NOTE","details":"hello"}`) and `instrument.split` (`{"uuid":"$s","date":"2026-01-06","newShares":2,"oldShares":1}`) returns `200`; `GET /instruments/<uuid>` shows the `NOTE` and a `STOCK_SPLIT` `2:1` event and the 2026-01-02 price halved to `5`. `instrument.update` of its name then logs `INSTRUMENT_UPDATED` with `changes[0].values = [{"field":"name","from":…,"to":…}]`. `instrument.delete` on a held security returns `422`.
- **MCP.** `$CTRL api POST /mcp --body '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'` lists 35 tools incl. `folio_describe_operations` and `folio_apply_changes` (no `initialize` needed). `tools/call` `folio_apply_changes` with `{"fileId":"sample","changes":[...]}` returns the changeset response as JSON text in `result.content[0].text` (`isError: false`); the audit entry has `source: "mcp"`. Its input schema takes `fileId`, `dryRun`, `source` and `changes`.

## Gotchas

- Never drive writes against a real portfolio directory; use a `control-folio launch` data dir.
- Plan auto-booking has no quick live check against `sample` (no plans); create a plan with `autoGenerate` and a past `start`, relaunch, and look for an audit entry with source `savings-plan-auto` after about 30 s. A plan amount that rounds to 0 is `422` (`amount must be at least 0.01`).
- A no-op apply discards its snapshot, and so does a failed write that never replaced the file: the backup list only grows for writes that changed the file.
- PP's built-in `logo` attribute type has one id for SECURITY, ACCOUNT, DEPOT and PLAN: `attributeType.update`/`delete` on it need `target`, else `422` naming the targets.
- `GET /search/securities` returns at most `limit` (default 50) hits plus `totalCount`; one hit per security with its primary market's `ticker`/`currency` and every listing in `markets`.
- A SELL or `SECURITY_TRANSFER` of more shares than the depot holds is booked like in PP desktop (no `422`); the response's `warnings` then carries `{code: "negative-shares", params: {security, portfolio, shares}, message}` (message e.g. `Security '…' in portfolio '…' has negative shares: -2`), once per newly negative depot position. Other warning codes are `duplicate-transaction` (`externalId`) and `no-new-quotes` (`security`). Write validation errors carry stable problem codes (`account-exists`, `depot-exists`, `taxonomy-exists`, `category-exists` as `409`; `account-has-transactions`, `depot-has-transactions`, `account-is-reference`, `account-in-plan`, `account-currency-locked`, `currency-unknown`, `invalid-input` (unknown input field), `batch-validation-failed` as `422`, ...); the web UI translates `errors.<code>` and `warnings.<code>`.
- Only a changeset with more than one change is audited as `CHANGESET_APPLIED`; a single change keeps its operation's own action (e.g. `ACCOUNT_CREATED`).
- MCP tool failures come back as `isError: true` with text `Error executing <tool>: ...`, not as HTTP `422`.
- Values PP would store differently are `422`, never silently changed: amounts/shares that round to 0 or are too large (shares above ~9.2e10), text with control characters (XML 1.0 forbids them; tab/line breaks are fine), `1`/`0` for booleans, malformed split ratios, unknown references even where the type ignores them, fees on `INTEREST` (PP allows only taxes there), unknown CSV presets.
- `category.create` without `weight` gets what its siblings leave of 100 % (PP desktop's rule), so the first category is 100 %, a second one 0 %.
- A ref can only be bound by a change that yields exactly one UUID (`transactions.create` with several items yields none).
- `$`-prefixed text in other fields (e.g. a note "$5") is only replaced if it equals a ref defined earlier in the same changeset.
- Body errors name the JSON path, never Java types: malformed JSON is `400`, a wrong value/type/unknown field is `422` on every write route (`transactions[1].date: invalid value '2026-13-45', expected a date (YYYY-MM-DD)`). A ref used before the change that defines it is a `422` saying so, not a `404`.
