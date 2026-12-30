# Folio v0.1 REST API Contract

Base path: `/api/v1`
Content-Type: `application/json; charset=utf-8`
Error Content-Type: `application/problem+json` (RFC 9457)

---

## OpenAPI document and generated types

[`docs/openapi.json`](openapi.json) (OpenAPI 3.1, also served by the running server at `GET /api/v1/openapi.json`) is the machine-readable form of this contract. It is generated from the Java side, never written by hand: each REST route is registered through `ApiRouter` (`backend/src/main/java/dev/folio/api/openapi/`) together with its response record, query and form parameters and request body, and the request/response records are read by reflection. The web UI's `frontend/src/api/generated.ts` is rendered from the same document; `frontend/src/api/types.ts` re-exports it under the UI's names and keeps only UI-side types (query parameter values, timeframes). Regenerate both after changing a route or an API record:

```sh
cd backend && ./gradlew openApi
```

`OpenApiContractTest` (part of `./gradlew test`, CI `Backend`) fails while either file differs from what the code generates, or while an `/api` route is registered without `ApiRouter`. Schema rules: every response field is always present (no omitted keys, except `ProblemDetail`, which omits nulls); a field may be `null` only when its record component is a boxed number/boolean or is marked `@Nullable` (`core/model/Nullable`); `@Doc(allowed = ...)` makes a string field an enum (a TypeScript union). Dates (`LocalDate`) are `format: date` and become the `IsoDate` brand in TypeScript. While tests run, the router rejects a response with `null` in a non-nullable field or a value outside `allowed`, and a handler that reads a parameter or body its route does not declare, so the document cannot silently drift from the code.

---

## 1. Conventions

- **Monetary amounts:** Decimal numbers in major currency units (e.g. `12345.67` for EUR). The active reporting currency is always included as `currency` (ISO 4217, e.g. `"EUR"`, `"USD"`).
- **Shares & unit prices:** Decimal numbers with full PP precision (shares up to 8 decimal places, unit prices up to 4–8 decimal places).
- **Rates & ratios (`ttwror`, `irr`, `volatility`, `maxDrawdown`, `unrealizedGainPct`, `weight`, `yieldOnCost`):** Expressed as **fractions** (`0.0723` = `7.23%`), rounded to 8 decimal places. `null` when mathematically undefined for the interval; a `weight` (share of a total) is `null` while that total is not positive.
- **Numbers in request bodies:** a numeric string (`"amount": "12"`) is accepted like the number (Jackson's default coercion); anything else that is not a number is `422`.
- **Dates & timestamps:** Dates use ISO 8601 `YYYY-MM-DD`. Timestamps use ISO 8601 UTC `YYYY-MM-DDTHH:mm:ssZ`.
- **Common query parameters** (on `/api/v1/files/{id}/*` read endpoints):
  - `filter`: `"all"` (default) or a comma-separated list of tokens.
    - **Depots and accounts:** the UUID of a depot, a cash account or one of PP's grouped accounts (`GET /files/{id}/client-filters`), looked up in this order. Several are the union of their bookings, calculated by PP's `PortfolioClientFilter`: `"<depotUuid>,<accountUuid>"` is PP's "depot + reference account". Only a group counts a depot or account with a share below 100 %; an element named more than once counts with its highest share.
    - **Categories:** `<taxonomyId>:<categoryId>` (PP template category ids repeat across taxonomies) narrows the depots and accounts to the securities and cash accounts assigned to that category (PP's `ClientClassificationFilter`, partial weights respected, buys/sells count as transfers in/out of the category). Categories of the same taxonomy combine with OR, different taxonomies with AND (a security's weights multiply). Like PP's classification view, category results exclude taxes and account-level fees/interest not tied to a selected security.
    - **Errors (`400`):** an unknown UUID, or a group none of whose depots and accounts exist any more → `code: filter-not-found` (`params.uuid`); an unknown category → `code: filter-category-not-found` (`params.id`).
  - `from`: Start of the period `YYYY-MM-DD`. Every report follows PP: the period is valued from the close of this day and its bookings count from the next day on, so the year 2026 is `from=2025-12-31&to=2026-12-31` and a booking on `from` is in no figure, breakdown or booking list of the report. Only the lists of bookings, `GET /transactions` and the CSV export, include `from`. Optional; without it the period is all time ("Max"): it starts the day before the earliest booking in the filter, because PP values a period from the close of its start day and the first day's gain (purchase price vs. close) would otherwise drop out. Responses echo that start as `from`.
  - `to`: End date `YYYY-MM-DD` (inclusive). Optional; defaults to today. `from` after `to` is `400` (never rewritten).
  - `currency`: 3-letter ISO 4217 reporting currency (e.g. `EUR`, `USD`, case-insensitive). Optional; defaults to the portfolio file's `baseCurrency`. Not three letters → `400`; a code Portfolio Performance does not know (`ZZZ`, `XXX`) → `400` with `code: currency-unknown` (`params.currency`), never unconverted totals.
  - `limit` / `offset` on paged lists: integers within the documented range, otherwise `400` (never clamped).
  - The MCP read tools apply exactly these rules to their arguments, with the same messages (`isError: true`); numbers may be sent as JSON numbers or numeric strings.

---

## 2. Authentication

Controlled by `AUTH_MODE` (`none` default, or `password`) and optional `FOLIO_API_TOKENS` (comma-separated static Bearer tokens).

- When `AUTH_MODE=none`: All `/api/v1/*` endpoints are accessible without credentials.
- When `AUTH_MODE=password`:
  - `GET /api/v1/health`, `GET /api/v1/auth/status`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout` are public.
  - All other `/api/v1/*` endpoints require either:
    - A valid `folio_session` HTTP-only cookie (obtained via `POST /api/v1/auth/login`), OR
    - An `Authorization: Bearer <token>` header matching one of `FOLIO_API_TOKENS` (the scheme name is case-insensitive: `bearer` works too).
  - Unauthenticated requests receive `401 Unauthorized` (RFC 9457 Problem JSON).
- When `FOLIO_API_TOKENS` is set without `AUTH_MODE=password`, every non-public endpoint needs a Bearer token and a browser cannot sign in: `GET /auth/status` reports `authMode: "token"`, `POST /auth/login` answers `401`, the web UI shows "only reachable with an API token", and the server logs a WARN line at startup.
- `FOLIO_CORS_ORIGINS` (comma-separated) lists browser origins that get CORS headers. A request from any other origin is answered normally but without CORS headers (the browser withholds it); a mutating request from a foreign origin is `403 forbidden-origin`.

### `GET /api/v1/auth/status`
`authMode`: `none`, `password` or `token` (API tokens only, see above).
```json
{
  "authMode": "none",
  "authenticated": true
}
```

### `POST /api/v1/auth/login`
Request:
```json
{
  "password": "secret"
}
```
Response (`200 OK`, sets `Set-Cookie: folio_session=...; HttpOnly; SameSite=Lax; Path=/`):
```json
{
  "authenticated": true
}
```

### `POST /api/v1/auth/logout`
Response (`200 OK`, clears `folio_session` cookie):
```json
{
  "authenticated": false
}
```

---

## 3. Error Format (RFC 9457)

All `4xx`/`5xx` responses return `Content-Type: application/problem+json`:
```json
{
  "type": "https://folio.local/problems/not-found",
  "title": "Portfolio file not found",
  "status": 404,
  "detail": "No portfolio file with id 'unknown' is registered.",
  "instance": "/api/v1/files/unknown/overview",
  "code": "file-not-found",
  "params": { "file": "unknown" }
}
```

`code` + `params` are present for errors a user can see (`core/ErrorCode`); clients translate them (the web UI uses `errors.<code>`). `detail` is always English and never contains Java class names, parser dumps or server paths.

- Every path under `/api/` answers with a problem body, whatever the `Accept` header: unknown routes are `404` (`not-found`), a request target Jetty cannot parse (e.g. `%zz`, `%00`) is `400`, a body over the server's 1 MB request limit is `413` (`code: request-too-large`). The web UI's SPA fallback serves `index.html` only for other paths; a missing `/assets/*` file is a plain `404`.
- Not-found errors for entities carry a code: `file-not-found` (`file`), `account-not-found`, `instrument-not-found`, `transaction-not-found` (`uuid`), `taxonomy-not-found` (`id`), `backup-not-found`, `watchlist-not-found`, `client-filter-not-found` (`uuid`). A `filter` naming an unknown depot or account is `400` with `filter-not-found` (`uuid`), one naming an unknown category `400` with `filter-category-not-found` (`id`, as sent), because the request is wrong, not the addressed resource (`POST /reconcile` with an unknown `portfolioUuid`: `422`, same code).
- Write validation errors carry stable codes too: duplicate names `account-exists` / `depot-exists` (409, `params.name`), deleting accounts or depots with transactions `account-has-transactions` / `depot-has-transactions` (422, `params.name`), changing the currency of an account with transactions `account-currency-locked` (422, `params.name`), deleting a depot's reference account `account-is-reference` (422, `params.name`, `params.depot`), deleting an account or depot used by a savings plan `account-in-plan` (422, `params.name`, `params.plan`), duplicate bookings `duplicate-transaction` (409), batch validation `batch-validation-failed` (422), and malformed values in write bodies `invalid-input` (422). The security search and creating from it use `instrument-exists` (409, `params.name` and `params.uuid` of the security that is already there; also for a duplicate ISIN of any other instrument write), `search-offer-invalid` (422), `search-currency-required` (422, `params.name`), `search-currency-mismatch` (422, `params.name`, `params.currency`, `params.expected`), `search-hit-not-found` (404, `params.key`), `search-offer-gone` (404, `params.source`) and `search-source-unavailable` (503, `params.source`).
- JSON body errors: malformed JSON, an empty body or a literal `null` is `400`, as is a malformed `multipart/form-data` upload; well-formed JSON with a wrong value, type or unknown field is `422` (`code: invalid-input`), with the JSON path of the value (`transactions[1].date: invalid value '2026-13-45', expected a date (YYYY-MM-DD)`, `Unrecognized field "bogus".`).
- Unexpected `500`s carry `code: internal-error` (or `storage-failed` when the data folder could not be read or written) and a generic `detail`; the raw exception goes to the server log and the notices' `errorLog`.

Standard problem types:
- `bad-request` (400)
- `unauthorized` (401)
- `read-only` (403 — `FOLIO_READ_ONLY=true` blocks all mutating endpoints, including quote-source keys, the PP preferences import, the PP login/logout and marking errors as done)
- `not-found` (404)
- `conflict` (409 — e.g. optimistic `mtime`/hash conflict during save, duplicate transaction/ISIN, or codes `rules-changed` / `keys-changed` / `dashboards-changed`: a settings write whose `expectedVersion` is no longer current, see "Settings versions")
- `unprocessable-entity` (422 — batch transaction validation error; atomic abort with zero mutation)
- `locked` (423 — the file is password protected and not open)
- `too-many-attempts` (429 — too many wrong passwords in a row)
- `internal-error` (500)

---

## 4. System & File Discovery Endpoints

### `GET /api/v1/health`
```json
{
  "status": "ok",
  "version": "0.2.1",
  "ppCoreVersion": "0.91.0",
  "authMode": "none",
  "readOnly": false,
  "filesLoaded": 1
}
```

### `GET /api/v1/files`
Lists all discovered `.portfolio` and `.xml` files in `FOLIO_DATA_DIR`.

- `id`: the file name without extension in lower case; German umlauts are transliterated (`ä` → `ae`, `ß` → `ss`), other diacritics stripped (`é` → `e`), any other run of characters outside `a-z0-9_-` becomes `-` (`Ölfeld-Ä.xml` → `oelfeld-ae`); a clash gets `-2`, `-3`, ... Ids that changed with this rule (non-ASCII names used to drop the letters) get their audit log, snapshots, daily backups and accounting rules moved to the new id once at startup (logged); `FOLIO_FILE_PASSWORDS` still accepts the old id.
- `revision`: a per-process counter, not stored. It starts at 1 when Folio loads the file and grows with every write or reload, so after a restart it starts at 1 again. A file that is deleted and comes back under the same id counts on from its last revision. Compare revisions for inequality, never with "greater than" across restarts.
```json
{
  "files": [
    {
      "id": "sample",
      "name": "sample.xml",
      "baseCurrency": "EUR",
      "revision": 1,
      "lastModified": "2026-12-09T19:00:00Z",
      "securitiesCount": 14,
      "accountsCount": 2,
      "portfoliosCount": 1,
      "transactionsCount": 420,
      "encrypted": false
    }
  ],
  "locked": [{ "id": "private", "name": "Private.portfolio" }]
}
```
`locked`: password protected files that are not open (no matching `FOLIO_FILE_PASSWORDS` entry, nobody entered the password since Folio started, or the password was changed outside Folio). Such a file can be downloaded (still encrypted), deleted, and its backups listed (`trigger` is `null` then: the log names what is in the file). Every other request for it is `423` with `file-locked` (`name`).

### `POST /api/v1/files/{id}/unlock`
Opens a locked file with `{ "password": "..." }` and returns its summary. It is then open for every client until Folio restarts; Folio keeps the password in memory to save the file with it, and never writes or logs it (ADR 0010). Wrong password → `422 file-password-wrong`; after five in a row every further try has to wait a minute, `429 file-password-attempts` (`seconds`). A file that is already open is returned as it is. Works in read-only mode. Not available over MCP.

### `POST /api/v1/files`
Creates a new, empty file in `FOLIO_DATA_DIR` and loads it. Body: `name` (file name without extension,
1-80 letters/digits/space/`_`/`-`/`.`), optional `baseCurrency` (default `EUR`), `format` (`portfolio` =
PP compressed binary, default; or `xml`), `source`. A name ending in `.portfolio` or `.xml` is taken
without the extension, which then sets the format (`422` if it contradicts `format`). Never overwrites: a file with the same name
(case-insensitive) answers `409`. Returns `201` with the file summary as in `GET /files` (its `id` is
the new file id). Audited as `FILE_CREATED`. MCP: `folio_create_file`. Build the file up with
`POST /files/{id}/changes`; `file.update` can still change the base currency while it has no transactions.

### `POST /api/v1/files/import`
Copies an existing Portfolio Performance file into `FOLIO_DATA_DIR` and loads it (the web UI's first-start
screen uses it). Multipart, one field `file` (`*.portfolio` or `*.xml`, at most 200 MB), optional `source`.
The name is kept, minus characters outside letters/digits/space/`_`/`-`/`.`. The upload is loaded once
before it lands in the folder, so a broken file never appears there: not a PP file → `422 file-invalid`;
encrypted, without the form field `password` or a matching `FOLIO_FILE_PASSWORDS` entry → `422 file-encrypted`, with a wrong
one → `422 file-password-wrong`; too large →
`422 file-too-large`; same name (case-insensitive) → `409 file-exists`. Returns `201` with the file summary
as in `GET /files`. Audited as `FILE_IMPORTED`.

### `GET /api/v1/files/{id}/download`
The file exactly as stored on disk (`Content-Disposition: attachment`), read under the file's read lock
so a concurrent save is never half-way. Encrypted files stay encrypted, and a locked one can be downloaded too.

### `GET /api/v1/files/{id}/export/csv`
Exports portfolio data as UTF-8 CSV using Portfolio Performance Core's `CSVExporter` (`Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment`, `Cache-Control: no-store`). Available in read-only mode too.

Query params:
- `kind` (required): one of `transactions`, `account`, `securities`, `prices`.
- `transactions`: exports matching transactions with optional `filter`, `from`, `to`, `type`, `securityUuid`, `search` (same semantics as `GET /transactions`).
- `account`: requires `uuid` (cash account or depot UUID; `404 account-not-found` if unknown), optional `from`, `to`.
- `securities`: exports security master data; optional `includeRetired` (boolean, default `true`).
- `prices`: requires `uuid` (security UUID; `404 instrument-not-found` if unknown); exports historical closing prices.

### `GET /api/v1/files/{id}/export/taxonomies`
Classifications in the JSON format of PP desktop (`application/json`, `Content-Disposition: attachment`, `Cache-Control: no-store`), written by PP Core's `TaxonomyJSONExporter`: name, colour, categories and the securities and accounts assigned to them, but no target weights. Available in read-only mode too. MCP: `folio_export_taxonomies`. Import with the operation `taxonomy.import`.

Query params:
- `taxonomyId`: one classification as an object (`404 taxonomy-not-found` if unknown). Omitted: an array of all, which PP desktop imports as well.

### `DELETE /api/v1/files/{id}`
Deletes a portfolio file from `FOLIO_DATA_DIR` and unregisters it. Blocked in read-only mode (`403 read-only`). Intentionally **not** exposed over MCP.

Query params:
- `deleteBackups` (boolean, default `false`): when `false`, Folio first creates a final `fsync`-backed pre-delete snapshot of the current on-disk file and moves `backups/<id>/`, daily `.backups/<id>-YYYY-MM-DD.<ext>`, `<id>.accounting.md`, `dashboards/<id>.json` (as `<id>.dashboards.json`), `benchmarks/<id>.json` (as `<id>.benchmarks.json`) and `live-quotes/files/<id>.json` (as `<id>.live-quotes.json`) into `<dataDir>/backups/_deleted/<id>-<yyyyMMddTHHmmssZ>/` so a later recreated file of the same name starts clean while the deleted state stays recoverable; when `true`, deletes all snapshots, daily backups, `<id>.accounting.md`, `dashboards/<id>.json`, `benchmarks/<id>.json` and `live-quotes/files/<id>.json`.
- `expectedRevision` (integer ≥ 1, optional; the web UI always sends it, except for a locked file, which has none): fails with `409 file-changed` if the file moved on. Also verifies the optimistic mtime/SHA-256 guard (`409 file-changed` / `409 file-missing`, allowing deletion of a known unreadable file whose on-disk SHA has not changed again).
- `source` (audit label, default `api`; the web UI sends `web-ui`).

`audit/<id>.jsonl` is **always kept** as a forensic trail with a final `FILE_DELETED` entry (`file.delete`). Per-file quote refresh failures in `quote-sources/state.json` are cleared.

Response (`200 OK`):
```json
{
  "fileId": "test",
  "fileName": "test.portfolio",
  "deletedBackups": false,
  "deletedSnapshotsCount": 0,
  "deletedDailyBackupsCount": 0,
  "keptBackupsCount": 1,
  "preDeleteSnapshotId": "20261215T220000000Z-a1b2c3d4.portfolio",
  "deletedAccountingRules": false,
  "deletedAuditLog": false
}
```

---

## 5. Accounts & Portfolios (Depots)

### `GET /api/v1/files/{id}/accounts`
Query params: `asOf` (or `to`), `currency`.

Returns all depots (portfolios) and cash accounts for populating the global filter selector and account summaries.
```json
{
  "fileId": "sample",
  "currency": "EUR",
  "asOf": "2026-12-09",
  "cashTotal": 3420.15,
  "securitiesTotal": 124500.50,
  "activeCashTotal": 3420.15,
  "activeSecuritiesTotal": 124500.50,
  "portfolios": [
    {
      "uuid": "8c5d0b4f-...",
      "name": "Depot",
      "referenceAccountUuid": "3f1e2a9c-...",
      "retired": false,
      "marketValue": 124500.50,
      "positionsCount": 8,
      "note": null,
      "transactionCount": 48
    }
  ],
  "accounts": [
    {
      "uuid": "3f1e2a9c-...",
      "name": "Verrechnungskonto",
      "currency": "EUR",
      "retired": false,
      "balance": 3420.15,
      "balanceInReportingCurrency": 3420.15,
      "note": null,
      "transactionCount": 112
    }
  ]
}
```

`cashTotal` is the sum of all cash accounts converted to `currency`; `securitiesTotal` is the market value of all depots. `activeCashTotal` / `activeSecuritiesTotal` are the same sums over the active (not retired) accounts and depots only, the totals of the web UI's "Active" view.

### `GET /api/v1/files/{id}/accounts/{uuid}/ledger`
Query params: `asOf`, `currency`, `limit` (1–1000, default 100), `offset`.

Read-only statement of one cash account or depot, as Portfolio Performance's account/depot views show it. Independent of the global `filter`. Unknown UUID → `404`. Entries are newest first; with `asOf` only the bookings up to and including that day (so the newest entry's `balance` equals `balance`). MCP: `folio_get_ledger`.

- `kind: "ACCOUNT"`: `balance` in the account `currency` (plus `balanceInReportingCurrency`); each entry's `amount` is signed (inflow positive, per PP's credit/debit type) and `balance` is the running account balance after that booking. `positions` is empty.
- `kind: "PORTFOLIO"`: `balance` is the depot market value in the reporting currency; `positions` holds the content as of `asOf` (default today: shares, price (`null` without a quote), `marketValue`, `weight` within the depot); each entry carries the gross `amount`, signed `shares` (outbound negative) and `balance: null`.
- `counterpartyName` / `counterpartyUuid` name the other side of a cross entry (the depot of a buy, the other account of a transfer).
- `note` is the user's note; `externalId` the `[ref:…]` marker stored with it (as in the transactions list).

```json
{
  "fileId": "sample", "uuid": "3f1e2a9c-...", "kind": "ACCOUNT", "name": "Verrechnungskonto",
  "currency": "EUR", "reportingCurrency": "EUR", "asOf": "2026-12-11", "retired": false, "note": null,
  "balance": 3420.15, "balanceInReportingCurrency": 3420.15,
  "referenceAccountUuid": null, "referenceAccountName": null, "positions": [],
  "totalCount": 112, "limit": 50, "offset": 0,
  "entries": [
    { "uuid": "...", "date": "2026-12-03", "dateTime": "2026-12-03T18:00Z", "type": "BUY",
      "amount": -1010.0, "currency": "EUR", "balance": 3420.15, "shares": 10.0, "fees": 1.0, "taxes": 0.0,
      "securityUuid": "...", "securityName": "Example AG", "counterpartyUuid": "8c5d0b4f-...",
      "counterpartyName": "Depot", "note": null, "externalId": null }
  ]
}
```

### `PATCH /api/v1/files/{id}/accounts/{uuid}`
Body: `{ "retired": true | false, "name": "...", "note": "...", "referenceAccountUuid": "...", "source": "web-ui" }` (every field optional, at least one required; `referenceAccountUuid` only for depots). Runs `account.update` or `depot.update` (section 17) depending on the UUID: write lock, pre-write backup, atomic save, audit action `ACCOUNT_UPDATED`. `404` for an unknown UUID, `409` for a duplicate name, `422` for an empty patch, `403` in read-only mode. Creating and deleting accounts and depots goes through `POST /changes`.

```json
{ "fileId": "sample", "revision": 4, "backupId": "...", "uuid": "8c5d0b4f-...", "kind": "PORTFOLIO", "name": "Depot", "retired": true }
```

---

## 6. Overview Dashboard

### `GET /api/v1/files/{id}/overview`
Query params: `filter`, `from`, `to`, `currency`.

Aggregates top-level KPIs and an allocation summary for the Overview dashboard.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2018-01-01",
  "to": "2026-12-09",
  "kpis": {
    "totalValue": 127920.65,
    "securitiesValue": 124500.50,
    "cashValue": 3420.15,
    "investedCapital": 95000.00,
    "absoluteChange": 14320.65,
    "netTransfers": 6000.00,
    "absoluteGain": 32920.65,
    "unrealizedGain": 29500.50,
    "realizedGain": 1200.00,
    "dividends": 2450.15,
    "interest": 120.00,
    "taxes": 350.00,
    "fees": 0.00,
    "ttwror": 0.4125,
    "ttwrorAnnualized": 0.0785,
    "irr": 0.0812,
    "maxDrawdown": -0.2415,
    "volatility": 0.1432,
    "turnoverRate": 0.0815,
    "dayChange": 412.30,
    "dayChangePct": 0.0032,
    "dayChangeDate": "2026-12-09"
  },
  "allocation": {
    "taxonomyId": "asset-classes",
    "taxonomyName": "Asset Classes",
    "slices": [
      {
        "id": "equity",
        "name": "Equity",
        "color": "#4f46e5",
        "value": 98500.50,
        "weight": 0.770012
      },
      {
        "id": "cash",
        "name": "Cash",
        "color": "#10b981",
        "value": 29420.15,
        "weight": 0.229988
      }
    ]
  }
}
```
`turnoverRate` is PP's turnover rate: the smaller one of the period's purchases and sales, divided by the average total value; `null` when that average is not above 0.

`dayChange` / `dayChangePct` are the change of the day `dayChangeDate` against the day before, without deposits, removals and deliveries. `dayChangeDate` is the newest day not after `to` (and not after today) on which a security held at that day's close has a price (closing price or stored latest quote): at weekends, on exchange holidays and before today's quotes arrive it is the last trading day, with a security quoted every day it is that day. It does not depend on `from`. When nothing is held at `to`, or no held security has a price, `dayChangeDate` and `dayChangePct` are `null` and `dayChange` is `0`.

*Note:* If the file has no taxonomies, `allocation` falls back to grouping top holdings + `"Cash"` with `taxonomyId: null` and `taxonomyName: "Holdings"`.

---

## 7. Holdings

### `GET /api/v1/files/{id}/holdings`
Query params: `filter`, `to` (or `asOf`), `currency`, `includeZero` / `includeClosed` (boolean, default `false` — either alias includes closed positions with `shares == 0`), `groupBy` (id of a classification from `GET /taxonomies`; unknown: `404 taxonomy-not-found`).

With `groupBy` the report also has `grouping` (else `null`): the same positions by the classification's top-level categories, like PP's statement of assets grouped by a taxonomy. `groups` follow the order of the classification, `$unassigned$` comes last, categories without a position are left out. Each has `value`, `weight`, `costBasis`, `unrealizedGain`, `unrealizedGainPct` (gain against cost), `cashValue`, `cashWeight`, `holdings` and `cashAccounts`. A position assigned to several categories is in each of them with its part of shares, value, cost and gain, and `parts` (by uuid, `0.6` = 60 %) names that part; prices and returns stay those of the whole position. Assignments above 100 % count in full, as in PP, so the groups then exceed `totalValue`; `overAssigned` names those positions. Cost and gain follow the same part as the value (PP spreads its gain so that the parts add up to the whole, which then does not fit the value). Closed positions are listed where they are assigned.

Like PP's statement of assets, `totalValue` = `securitiesValue` + `cashValue`, and every `weight` (holdings, `cashAccounts`, `cashWeight`) is a share of `totalValue`, so they add up to 1. While `totalValue` is not positive every weight is `null` (no meaningful share). PP states are reported, not hidden:
- **Negative position** (a depot sold or transferred out more shares than it held): the security stays in the list with its negative `shares` and PP's (negative) `marketValue`, `closed: false`, and `negativeShares: true` (set whenever one depot holds negative shares of it, PP's consistency check).
- **No quote** (no price at all, or only zero prices): PP still values the position from its bookings, so `marketValue` stays PP's value, but `currentPrice`, `currentPriceDate` and `unrealizedGainPct` are `null` (the UI shows "No quote").

`risk` is the risk of the position since its first booking, like `ttwror`, with the fields of `risk` in section 9; `null` without a quote.

```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "asOf": "2026-12-09",
  "totalValue": 127920.65,
  "securitiesValue": 124500.50,
  "cashValue": 3420.15,
  "cashWeight": 0.0267365,
  "holdings": [
    {
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "isin": "IE00B1YZSC51",
      "wkn": "A0MZWQ",
      "ticker": "IQQY.DE",
      "securityCurrency": "EUR",
      "shares": 450.0,
      "currentPrice": 32.15,
      "currentPriceDate": "2026-12-08",
      "marketValue": 14467.50,
      "costBasis": 10200.00,
      "averagePurchasePrice": 22.6667,
      "unrealizedGain": 4267.50,
      "unrealizedGainPct": 0.41838235,
      "realizedGain": 0.0,
      "totalGain": 5112.70,
      "totalGainPct": 0.5012451,
      "ttwror": 0.4412,
      "irr": 0.0891,
      "closed": false,
      "weight": 0.11309746,
      "dividendsTotal": 845.20,
      "retired": false,
      "negativeShares": false,
      "risk": {
        "maxDrawdown": -0.2134, "maxDrawdownHigh": "2025-02-18", "maxDrawdownLow": "2025-04-09", "maxDrawdownRecovered": "2025-07-03",
        "longestDrawdown": { "from": "2025-02-18", "to": "2025-07-03", "days": 135, "open": false },
        "volatility": 0.2611, "volatilityAnnualized": 0.1523, "semiVolatility": 0.1874
      }
    }
  ],
  "cashAccounts": [
    {
      "accountUuid": "3f1e2a9c-...",
      "name": "Verrechnungskonto",
      "accountCurrency": "EUR",
      "balance": 3420.15,
      "valueInReportingCurrency": 3420.15,
      "weight": 0.0267365
    }
  ]
}
```

---

## 8. Performance & Timeseries

### `GET /api/v1/files/{id}/performance`
Query params: `filter`, `from`, `to`, `currency`, `benchmarks`.

```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2025-12-09",
  "to": "2026-12-09",
  "kpis": {
    "startValue": 105200.00,
    "endValue": 127920.65,
    "netTransfers": 12000.00,
    "absoluteGain": 10720.65,
    "ttwror": 0.0984,
    "ttwrorAnnualized": 0.0984,
    "irr": 0.1012,
    "volatility": 0.1285,
    "maxDrawdown": -0.0842,
    "maxDrawdownFrom": "2026-03-10",
    "maxDrawdownTo": "2026-04-02"
  },
  "series": [
    {
      "date": "2025-12-09",
      "totalValue": 105200.00,
      "investedCapital": 83000.00,
      "accumulatedReturn": 0.0,
      "delta": 0.0,
      "netTransfer": 0.0
    },
    {
      "date": "2025-12-10",
      "totalValue": 105620.40,
      "investedCapital": 83000.00,
      "accumulatedReturn": 0.0039962,
      "delta": 420.40,
      "netTransfer": 0.0
    }
  ],
  "cashflows": [
    {
      "date": "2026-03-15",
      "netAmount": 1000.00,
      "items": [
        {
          "type": "DEPOSIT",
          "label": "Verrechnungskonto",
          "amount": 1000.00
        }
      ]
    }
  ],
  "benchmarks": [
    { "id": "c770a389-...", "kind": "SECURITY", "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)", "lastDate": "2025-12-10", "values": [0.0, 0.00212] }
  ]
}
```
*Note:* `netTransfers` sums the transfers after `from`: flows booked on `from` itself are already part of `startValue` (PP values the start day after its bookings), so `endValue - startValue - netTransfers == absoluteGain`. `cashflows` contains only dates after `from` up to `to` that have non-zero net transferals (`PerformanceIndex.getTransferals()`), respecting `filter` and `currency`. `items` lists the underlying `DEPOSIT`, `REMOVAL`, `DELIVERY_INBOUND`, and `DELIVERY_OUTBOUND` events on that date with signed `amount` (+ inflow, - outflow).

`benchmarks` (query) names up to three lines to compare with, comma-separated; more, or an unknown one (`benchmark-not-found`), is a `400`. All are PP's own series in the report currency:

| `id` | `kind` | Line |
|---|---|---|
| uuid of a security | `SECURITY` | what the security alone would have returned (buy and hold) |
| `all` | `PORTFOLIO` | the whole portfolio (`name` is empty) |
| uuid of a depot | `DEPOT` | the depot |
| `<depotUuid>:with-account` | `DEPOT_WITH_ACCOUNT` | the depot with its current reference account |
| uuid of a cash account | `ACCOUNT` | the account |
| uuid of a grouped account | `GROUP` | the group with its shares |
| `<taxonomyId>:<categoryId>` | `CATEGORY` | the category with its sub-categories and weights |

A part of the portfolio does not depend on `filter`, which only sets the main line and, without `from`, the start of the period. `values` matches `series` point by point and is `null` before the first and after the last price (`lastDate`); for a part of the portfolio before its first and after its last day with a value or a booking. A security whose prices start later joins the portfolio's line on that day, as in PP. Without prices or holdings in the period every value and `lastDate` are `null`. Inflation is a security with the feed `EUROSTATHICP`.

### `GET /api/v1/files/{id}/performance/calculation`
Query params: `filter`, `from`, `to`, `currency`.

How the initial value became the final value, PP's "Performance calculation" (FIFO, taxes included). `lines` always come in this order: `INITIAL_VALUE`, `CAPITAL_GAINS` (unrealized), `REALIZED_CAPITAL_GAINS`, `EARNINGS`, `FEES`, `TAXES`, `CURRENCY_GAINS` (cash in other currencies), `TRANSFERS`, optionally `DIFFERENCE`, `FINAL_VALUE`.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2025-12-09",
  "to": "2026-12-09",
  "absoluteGain": 10720.65,
  "lines": [
    { "type": "INITIAL_VALUE", "amount": 105200.00, "items": [
      { "kind": "SECURITY", "uuid": "c770a389-...", "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)", "amount": 101780.00, "currencyGain": null, "bookings": [] },
      { "kind": "ACCOUNT", "uuid": "3f1e2a9c-...", "name": "Verrechnungskonto", "amount": 3420.00, "currencyGain": null, "bookings": [] }
    ] },
    { "type": "FEES", "amount": -12.00, "items": [
      { "kind": "OTHER", "uuid": null, "name": null, "amount": -12.00, "currencyGain": null, "bookings": [
        { "date": "2026-03-31", "type": "FEES", "accountName": "Verrechnungskonto", "securityName": null, "amount": -12.00 }
      ] }
    ] }
  ]
}
```
- Amounts are signed by what they do to the value (fees, taxes and removals negative), so all lines before `FINAL_VALUE` add up to it exactly, and the lines from `CAPITAL_GAINS` to `CURRENCY_GAINS` add up to `absoluteGain` (the same figure as in `/performance`). The `items` of a line add up to the line.
- `DIFFERENCE` only appears when PP's own figures leave a gap: every converted booking is rounded, a trade in a foreign currency may carry another exchange rate than the day's, or more shares were sold than held. PP desktop does not show it.
- `items[].kind`: `SECURITY` and `ACCOUNT` (with `uuid` and `name`), `CURRENCY` (`name` is the code), and `INTEREST`, `OTHER` (fees or taxes of no security), `DEPOSITS`, `REMOVALS`, which list their `bookings`, newest first. Deliveries count as deposits and removals.
- `currencyGain` is the part of a capital gain that comes from the exchange rate.

### `GET /api/v1/files/{id}/performance/monthly`
Query params: `filter`, `from`, `to`, `currency`.

Returns (TTWROR) per calendar month and year, the figures of PP's performance heatmap. The first and last month of the period count in full, so `from` / `to` in the answer are the close of the month before the first one and the end of the last one (never after today).
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2025-10-31",
  "to": "2026-12-09",
  "years": [
    { "year": 2025, "months": [null, null, null, null, null, null, null, null, null, null, 0.0124, -0.0071], "total": 0.0052 },
    { "year": 2026, "months": [0.0213, -0.0342, -0.0105, 0.0287, 0.0119, 0.0044, 0.0162, -0.0093, 0.0078, 0.0191, 0.0106, 0.0021], "total": 0.0823 }
  ]
}
```
`months` always has 12 entries, January first; `null` marks a month outside the period or before the first holding (PP shows 0 % there). `total` is the return over the year's months in the list. Without any holding `years` is empty.

### `GET /api/v1/files/{id}/performance/contributors`
Query params: `filter`, `from`, `to`, `currency`.

What each security added to the period's result, best first: every security held or booked in the period, sold ones included.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2025-12-09",
  "to": "2026-12-09",
  "totalGain": 10720.65,
  "securitiesGain": 10655.40,
  "otherGain": 65.25,
  "contributors": [
    { "securityUuid": "c770a389-...", "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)", "gain": 1830.20, "ttwror": 0.1244, "closed": false }
  ]
}
```
`gain` is PP's delta of the security: price gains, realized gains and dividends minus its fees and taxes. `closed` means no shares are left at `to`. `totalGain` equals `kpis.absoluteGain` of `/performance`; `otherGain` is the rest, earned by no security (interest, account fees and taxes, currency gains on cash; also the gap `/performance/calculation` lists as `DIFFERENCE`), so `securitiesGain + otherGain == totalGain`.

### `GET /api/v1/files/{id}/performance/risk`
Query params: `filter`, `from`, `to`, `currency`.

The figures of PP's risk widgets and its drawdown chart, measured on the accumulated return, so deposits and removals do not count.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2023-01-01",
  "to": "2025-12-31",
  "figures": {
    "maxDrawdown": -0.1136719, "maxDrawdownHigh": "2024-06-18", "maxDrawdownLow": "2024-07-30", "maxDrawdownRecovered": "2024-10-16",
    "longestDrawdown": { "from": "2024-12-04", "to": "2025-07-04", "days": 212, "open": false },
    "longestRecovery": { "from": "2025-03-03", "to": "2025-07-04", "days": 123, "open": false },
    "currentDrawdown": -0.0263933, "lastHigh": "2025-11-05", "lastHighReturn": 0.62538,
    "highestValue": 15668.75, "highestValueDate": "2025-11-05", "belowHighestValue": -0.0263933,
    "volatility": 0.17424641, "volatilityAnnualized": 0.10013867, "semiVolatility": 0.12409973,
    "sharpeRatio": 1.6521105, "riskFreeRate": 0.0
  },
  "series": [ { "date": "2023-01-01", "drawdown": 0.0 } ]
}
```
- Drawdowns are negative fractions; `series` has one entry per day of the period, 0 at a high.
- `longestDrawdown` runs from a high to the next higher one, `longestRecovery` from a low to the next high; `open` = still going on at `to`. Both, and the `maxDrawdown*` dates, are `null` without any loss. `maxDrawdownRecovered` is `null` until the old high is reached again.
- `currentDrawdown` is the last value of `series`. PP's widget shows 0 % instead when the return never was above 0 in the period.
- `volatility` and `semiVolatility` cover the length of the period (PP's "Volatility"), `volatilityAnnualized` one year. They and `sharpeRatio` are `null` with fewer than two trading days to measure.
- `sharpeRatio` = (IRR − `riskFreeRate`) / `volatilityAnnualized`. `riskFreeRate` is stored in the portfolio file (`file.update riskFreeRate`, or the file's settings in PP desktop), 0 when it has none.
- `highestValue` is the largest total value in the period, deposits included: PP's "All Time High" widget. `belowHighestValue` is the distance of the last total value to it, so a removal counts too (unlike `currentDrawdown`); `null` while the value never was above 0.
- Without any holding in the period every figure except `riskFreeRate` is `null` and `series` is empty.

### `GET /api/v1/files/{id}/performance/wealth`
Query params: `filter`, `from`, `to`, `currency`.

The series of PP's statement of assets chart, one value per day. MCP: `folio_get_wealth`.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2025-12-09",
  "to": "2026-12-09",
  "dates": ["2025-12-09", "2025-12-10"],
  "totalValue": [105200.00, 105620.40],
  "investedCapital": [105200.00, 105200.00],
  "gain": [0.00, 420.40],
  "earnings": [0.00, 12.50],
  "fees": [0.00, 0.00],
  "taxes": [0.00, 3.30]
}
```
- Every list has one entry per day of `dates`, which ends today at the latest. All of them are empty without any holding in the period.
- `investedCapital` is PP's invested capital of the period: the value on the first day plus deposits minus removals since. `/performance` has the other one, `series[].investedCapital`, counted since the first booking. `gain` is `totalValue` minus `investedCapital` (PP's delta).
- `earnings` (dividends and interest before taxes, minus interest charges), `fees` and `taxes` (refunds subtracted) are running totals; fees and taxes paid are positive. As in all reports, bookings of the first day belong to the initial value.
- The last entries match `/performance/calculation`: `totalValue` = `FINAL_VALUE`, `investedCapital` = `INITIAL_VALUE` + `TRANSFERS`, `earnings` = `EARNINGS`, `fees` = −`FEES`, `taxes` = −`TAXES`, `gain` = `absoluteGain` + `DIFFERENCE`.

### `GET /api/v1/files/{id}/performance/securities`
Query params: `filter`, `from`, `to`, `currency`, `prices`, `costMethod` (`fifo` default, as in PP, or `moving_average`).

Full performance, capital-gains, cost and dividend table per security in a period — PP's "Performance → Securities" (`LazySecurityPerformanceSnapshot`), including positions sold during the period (`closed: true`), sorted by `totalGain` descending.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2019-03-12",
  "to": "2021-08-17",
  "costMethod": "fifo",
  "securities": [
    {
      "securityUuid": "c770a389-...",
      "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "isin": "IE00B1YZSC51",
      "ticker": "EUNK.DE",
      "securityCurrency": "EUR",
      "retired": false,
      "closed": false,
      "shares": 25,
      "currentPrice": 28.45,
      "currentPriceDate": "2021-08-17",
      "marketValue": 711.25,
      "costBasis": 600.00,
      "averagePurchasePrice": 24.00,
      "totalGain": 136.25,
      "totalGainPct": 0.2271,
      "ttwror": 0.2412,
      "ttwrorAnnualized": 0.0951,
      "irr": 0.1120,
      "unrealizedGain": 111.25,
      "realizedGain": 0.00,
      "holdingsGain": 111.25,
      "holdingsGainPct": 0.1854,
      "dividends": 25.00,
      "fees": 2.50,
      "taxes": 6.50,
      "dividendYieldOnCost": 0.0417,
      "dividendYieldOnMarketValue": 0.0351,
      "dividendYieldPerYear": 0.0210,
      "dividendPaymentsCount": 4,
      "lastDividendDate": "2021-06-15",
      "dividendPeriodicity": "QUARTERLY"
    }
  ]
}
```
- `costBasis`, `averagePurchasePrice`, `unrealizedGain`, `realizedGain`, `holdingsGain`, `holdingsGainPct` and `dividendYieldOnCost` follow `costMethod` (`fifo` or `moving_average`).
- `unrealizedGain` and `realizedGain` are PP's period capital gains (`getUnrealizedCapitalGains` / `getRealizedCapitalGains`, taxes/fees excluded because `fees` and `taxes` are reported separately); `holdingsGain` is cumulative gain on shares still held (`marketValue - costBasis`, PP's `getCapitalGainsOnHoldings`).
- `dividendYieldOnCost` is PP's `getTotalRateOfReturnDiv(costMethod)` (`dividends / costBasis`); `dividendYieldOnMarketValue` is `dividends / marketValue`; both are `null` when `closed` or the denominator is not positive. `dividendYieldPerYear` is PP's `getRateOfReturnPerYear()`, `null` when `dividendPaymentsCount == 0`. `dividendPeriodicity` is PP's `Periodicity` enum (`NONE`, `ANNUAL`, `SEMIANNUAL`, `QUARTERLY`, `MONTHLY`, `IRREGULAR`, `INDEFINITE`, `UNKNOWN`).

---

## 9. Instrument Detail

### `GET /api/v1/files/{id}/instruments/{uuid}`
Query params: `filter`, `from`, `to`, `currency`.

```json
{
  "fileId": "sample",
  "currency": "EUR",
  "security": {
    "uuid": "c770a389-0a84-442c-ad85-2a58c3066924",
    "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
    "isin": "IE00B1YZSC51",
    "wkn": "A0MZWQ",
    "ticker": "IQQY.DE",
    "currency": "EUR",
    "targetCurrency": null,
    "feed": "PP",
    "feedName": "Portfolio Performance",
    "latestFeed": null,
    "latestFeedName": null,
    "calendar": "default",
    "note": null,
    "retired": false,
    "latestPrice": 32.15,
    "latestPriceDate": "2026-12-08"
  },
  "position": {
    "shares": 450.0,
    "marketValue": 14467.50,
    "costBasis": 10200.00,
    "averagePurchasePrice": 22.6667,
    "averagePurchasePriceInSecurityCurrency": 22.6667,
    "unrealizedGain": 4267.50,
    "unrealizedGainPct": 0.41838235,
    "realizedGain": 0.0,
    "dividendsTotal": 845.20,
    "irr": 0.0891,
    "ttwror": 0.4412
  },
  "prices": [
    { "date": "2025-12-09", "close": 29.40 },
    { "date": "2025-12-10", "close": 29.55 }
  ],
  "allTimeRange": { "high": 34.10, "highDate": "2026-08-21", "low": 14.02, "lowDate": "2020-03-18", "fromHigh": -0.05718475 },
  "periodRange": { "high": 34.10, "highDate": "2026-08-21", "low": 28.90, "lowDate": "2026-01-14", "fromHigh": -0.05718475 },
  "risk": {
    "maxDrawdown": -0.0812, "maxDrawdownHigh": "2026-02-27", "maxDrawdownLow": "2026-04-07", "maxDrawdownRecovered": null,
    "longestDrawdown": { "from": "2026-02-27", "to": "2026-12-09", "days": 285, "open": true },
    "volatility": 0.1187, "volatilityAnnualized": 0.1192, "semiVolatility": 0.0853
  },
  "quoteCompleteness": {
    "from": "2020-01-02", "to": "2026-12-08", "expected": 1772, "present": 1769, "missing": 3,
    "gaps": [ { "from": "2024-01-12", "to": "2024-01-16", "days": 3 } ]
  },
  "transactions": [
    {
      "uuid": "tx-uuid-1",
      "date": "2025-01-15",
      "dateTime": "2025-01-15T00:00:00Z",
      "type": "BUY",
      "amount": 1500.00,
      "currency": "EUR",
      "shares": 50.0,
      "price": 30.00,
      "paidPrice": 30.00,
      "paidPriceCurrency": "EUR",
      "fxRate": null,
      "grossPricePerShare": 30.00,
      "fees": 0.0,
      "taxes": 0.0,
      "portfolioName": "Depot",
      "accountName": "Verrechnungskonto",
      "counterpartyName": null,
      "note": null
    }
  ]
}
```

`position` always covers all time up to today (like Holdings: cost basis = purchase cost); `from`/`to` only select `prices` (from the start day on, the value the period starts from; the latest quote ends the list like PP's price chart, and without `from` a security that has no bookings gets its whole history) and `transactions` (from the day after it). `price` is the gross value per share in the transaction currency, `paidPrice` the same in the currency it was paid in (`paidPriceCurrency`): for a booking with an exchange rate the security's, as PP shows it (`getGrossPricePerShare`). Both leave out fees and taxes, so `shares` × `paidPrice` × `fxRate` (1 without one) plus or minus `fees` and `taxes` is `amount`. `fxRate` is in transaction currency per unit of `paidPriceCurrency`. `grossPricePerShare` is the execution price as PP shows it (gross value per share, fees and taxes excluded, forex unit honored) in the security's quote currency; it is set for depot bookings with shares (buy, sell, deliveries) and `null` otherwise. The price chart places trade markers at it. `counterpartyName` is the other depot of a transfer (`TRANSFER_OUT`: the target), else `null`. `security.currency` is `null` for securities without currency (PP indices such as `Dax`); their detail loads like any other (`grossPricePerShare` stays `null`).

`allTimeRange` and `periodRange` are the highest and lowest price ever and in the period, up to `to`, in the security's quote currency, as PP's columns "All-time high" and "Quote range" count them: the latest quote is included, the price of the start day is not. `fromHigh` is the distance of the last price to the high as a ratio (0 at the high). `null` without prices. `GET /performance/securities` carries both per security.

`risk` has PP's risk columns for the holding in the period, measured on its return, so purchases and sales do not count. The fields mean the same as in `/performance/risk`. `null` when the security was not held in the period (a watched one, or only a dividend after the sale) or has no quote.

`quoteCompleteness` is PP's data quality of the stored quotes, always over the whole history: `expected` = `present` + `missing` days by the trading calendar of the security, and in `gaps` the stretches without a quote, oldest first, with their number of trading `days`. Unlike PP it does not count the running day, and it ends with the last stored quote for a security that is inactive or has no quote source, as PP does for manual quotes. `null` without stored quotes.

### `GET /api/v1/files/{id}/security-prices`
Query params: `asOf` / `to` (default today), `prices`.

`fileId`, `asOf` and in `securities[]` every security of the file, held or not, with the fields of a watchlist entry (section 17): latest price, `changes[]` per period, `allTimeRange` and `limit`. The lists of holdings and securities load it only while one of its columns is shown.

---

## 10. Dividends & Earnings

### `GET /api/v1/files/{id}/dividends`
Query params: `filter`, `from`, `to`, `currency`.

`calendar.years[].cumulative` is the running gross total from January to each month (`null` after the month of `to`), so years compare as lines. `bySecurity[].years` splits the dividends of a security by year (newest first) and month (`null` without a payment).
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "from": "2018-01-01",
  "to": "2026-12-09",
  "totalDividends": 2450.15,
  "totalInterest": 120.00,
  "totalTaxes": 350.00,
  "netEarnings": 2220.15,
  "byMonth": [
    {
      "year": 2025,
      "month": 1,
      "yearMonth": "2025-01",
      "dividends": 85.40,
      "interest": 10.00,
      "taxes": 12.50,
      "net": 82.90,
      "paymentsCount": 3
    }
  ],
  "byQuarter": [
    {
      "year": 2025,
      "quarter": 1,
      "yearQuarter": "2025-Q1",
      "dividends": 260.00,
      "interest": 30.00,
      "taxes": 38.00,
      "net": 252.00,
      "paymentsCount": 7
    }
  ],
  "byYear": [
    {
      "year": 2025,
      "dividends": 1120.50,
      "interest": 120.00,
      "taxes": 180.00,
      "net": 1060.50,
      "paymentsCount": 28
    }
  ],
  "calendar": {
    "years": [
      {
        "year": 2025,
        "months": [
          { "month": 1, "gross": 95.40, "dividends": 85.40, "interest": 10.00, "taxes": 12.50, "net": 82.90, "paymentsCount": 3 }
        ],
        "gross": 1240.50,
        "net": 1060.50,
        "paymentsCount": 28,
        "cumulative": [95.40, 180.80, 266.20]
      }
    ],
    "monthTotals": [
      { "month": 1, "gross": 95.40, "dividends": 85.40, "interest": 10.00, "taxes": 12.50, "net": 82.90, "paymentsCount": 3 }
    ],
    "grandGross": 1240.50,
    "grandNet": 1060.50,
    "grandCount": 28
  },
  "bySecurity": [
    {
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "isin": "IE00B1YZSC51",
      "totalAmount": 845.20,
      "paymentsCount": 16,
      "lastPaymentDate": "2026-09-15",
      "years": [{ "year": 2026, "gross": 150.20, "months": [null, null, 48.10, null, null, 52.00, null, null, 50.10, null, null, null] }]
    }
  ],
  "byAccount": [
    {
      "accountUuid": "3f1e2a9c-...",
      "name": "Verrechnungskonto",
      "dividends": 2450.15,
      "interest": 120.00,
      "totalAmount": 2570.15,
      "taxes": 350.00,
      "netAmount": 2220.15,
      "paymentsCount": 42,
      "lastPaymentDate": "2026-09-15"
    }
  ],
  "payments": [
    {
      "uuid": "tx-uuid-div-1",
      "date": "2026-09-15",
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "securityName": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "accountUuid": "3f1e2a9c-...",
      "accountName": "Verrechnungskonto",
      "type": "DIVIDENDS",
      "grossAmount": 72.50,
      "taxes": 10.20,
      "netAmount": 62.30,
      "currency": "EUR",
      "shares": 450.0
    }
  ]
}
```

`byMonth`, `byQuarter` and `byYear` run without gaps from the first to the last period with a booking: a period without one is listed with zeros. The same holds for fees and taxes.

### `GET /api/v1/files/{id}/fees` and `GET /api/v1/files/{id}/taxes`
Query params: `filter`, `from`, `to`, `currency`.

Returns fees (`kind: "FEES"`) or taxes (`kind: "TAXES"`) with refunds (`FEES_REFUND` / `TAX_REFUND`) subtracted, matching Portfolio Performance Core's `ClientPerformanceSnapshot` (account bookings, earning fee/tax units, and portfolio transaction fee/tax units): `totalPaid`, `totalRefunds`, `netTotal`, `byMonth`, `byQuarter`, `byYear`, `calendar`, `bySecurity`, and `byAccount` (accounts and depots).

---

## 11. Taxonomies

### `GET /api/v1/files/{id}/taxonomies`
Query params: `filter`, `to` (or `asOf`), `currency`.

Returns all taxonomies in the portfolio file with hierarchical category allocations computed via `GroupByTaxonomy`.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "asOf": "2026-12-09",
  "taxonomies": [
    {
      "id": "f4c1a2b3-...",
      "name": "Asset Classes",
      "totalValue": 127920.65,
      "unassignedValue": 0.0,
      "overAssigned": [],
      "categories": [
        {
          "id": "cat-uuid-1",
          "name": "Equity",
          "color": "#4f46e5",
          "targetWeight": 0.70,
          "actualValue": 98500.50,
          "actualWeight": 0.770012,
          "children": [
            {
              "id": "cat-uuid-1a",
              "name": "Developed Markets",
              "color": "#6366f1",
              "targetWeight": 0.50,
              "actualValue": 74500.00,
              "actualWeight": 0.582392,
              "children": [],
              "items": [
                {
                  "kind": "SECURITY",
                  "uuid": "c770a389-0a84-442c-ad85-2a58c3066924",
                  "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
                  "value": 14467.50,
                  "weight": 0.113097
                }
              ],
              "positions": [
                {
                  "id": "c770a389-0a84-442c-ad85-2a58c3066924",
                  "uuid": "c770a389-0a84-442c-ad85-2a58c3066924",
                  "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
                  "ticker": "IQQY.DE",
                  "type": "security",
                  "marketValue": 14467.50,
                  "weight": 0.113097
                }
              ]
            }
          ],
          "items": [],
          "positions": []
        }
      ]
    }
  ]
}
```
*Note:* `positions` lists all securities (`type: "security"`) and accounts (`type: "account"`) directly assigned to that category node (sorted descending by `marketValue`, in the active reporting `currency`, respecting `filter`). Multi-level taxonomies populate `children` (with their own `actualValue` and `positions`) as well as any direct `positions` at every level, including the `Unassigned` (`"$unassigned$"`) node when present. Like PP's taxonomy view, negative positions (loans, overdrawn accounts) count with their negative value, so top-level `actualWeight`s (including `Unassigned`, which can itself be negative) add up to 1 of the net `totalValue`; a single category can then exceed 100 %. `overAssigned` names the positions assigned to more than 100 % in total. As in PP they count in every category with the full assigned part, so the categories then add up to more than `totalValue` (empty list: they add up).

### `GET /api/v1/files/{id}/taxonomies/{taxonomyId}/rebalancing`
Query params: `filter`, `to` (or `asOf`), `currency`, `amountToInvest` (reporting currency, at most 2 decimals, negative to withdraw, default 0), `includeNotHeld` (default `true`). MCP: `folio_get_rebalancing`.

Target against actual value of every category, and what to buy or sell to get there, like PP's rebalancing view. The amounts per security come from PP's solver (`Rebalancer`). Nothing is booked. An unknown taxonomy is `404 taxonomy-not-found`.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "asOf": "2026-12-09",
  "taxonomyId": "f4c1a2b3-...",
  "taxonomyName": "Asset Classes",
  "totalValue": 30000.0,
  "unassignedValue": 0.0,
  "overAssigned": [],
  "amountToInvest": 0.0,
  "weightsComplete": true,
  "partlyAssigned": false,
  "categories": [
    { "id": "cat-uuid-1", "name": "Equity", "color": "#4f46e5", "targetWeight": 0.5, "actualWeight": 0.66666667, "targetValue": 15000.0, "actualValue": 20000.0, "change": -5000.0, "weightsComplete": true, "children": [] }
  ],
  "positions": [
    { "kind": "SECURITY", "uuid": "c770a389-...", "name": "World ETF", "categories": ["Equity"], "value": 20000.0, "included": true, "change": -5000.0, "changeShares": -50.0, "moreThanHeld": false, "exact": true, "ambiguous": false }
  ]
}
```
- `totalValue` is the value of everything assigned; `unassignedValue` is left out of the targets and is the same as in `/taxonomies`. Something assigned to more than 100 % counts in `totalValue` with more than its value, as in PP; `overAssigned` names it.
- `targetWeight` and `actualWeight` are shares of the parent category. Securities assigned to a category beside its sub-categories are taken off before the rest is shared out, so `targetValue` can differ from `targetWeight` × the parent's target.
- `change` is target minus actual: positive = buy, negative = sell. The amounts of the categories are independent of whether a security can move them.
- `weightsComplete: false`: the weights of the (sub-)categories do not add up to 100 %, so the amounts do not cancel out.
- `partlyAssigned: true`: the changes of `positions` do not add up to `amountToInvest`, and one of them is for a position assigned to less or more than 100 %. A change is for the whole position, but only its assigned part counts for the categories.
- `positions` has one entry per security or cash account, buys first; what is neither held nor to be traded is left out. `included: false` is PP's "used for rebalancing" switched off: the position keeps its value and the others make up for it.
- `amountToInvest` is spread over `positions` on top of what the targets ask for, so their changes add up to it as far as the targets can be met. As in PP, `categories` and `totalValue` do not include it.
- `includeNotHeld=false` changes only `positions`: securities and accounts without a holding get no amount, in a category that has to shrink as in one that has to grow. If a category has to grow and nothing in it is held, all of it that is not retired takes part; if everything is, its amount goes to the other categories like that of an excluded one (`exact: false`). PP always spreads the amounts over everything assigned, which is the default here. Folio's own page sends `false`.
- `moreThanHeld: true`: a sell or withdrawal is larger than the position; PP's solver knows no limits. The amount is not cut.
- `exact: false`: the targets cannot all be met, the amounts are the closest solution. `ambiguous: true`: several distributions meet the targets, for example two funds in one category; PP picks an even one.

### `GET /api/v1/files/{id}/taxonomies/{taxonomyId}/history`
Query params: `filter`, `from`, `to`, `currency`.

Returns historical category valuations for a single taxonomy over the requested date range (downsampled to at most 140 evenly spaced dates including `from` and `to`, computed via PP's `ClientSnapshot` + `GroupByTaxonomy`). Includes an `Unassigned` (`"$unassigned$"`) series only if non-zero at any sampled date. `values` aligns 1:1 with `dates`. Values are the real net values, negative ones included (a category with a loan or an overdrawn account), so the last point equals `actualValue` from `GET /taxonomies`. `weights` holds the share of the net total on the same date as a ratio (`null` while that total is zero or negative).
```json
{
  "fileId": "sample",
  "filter": "all",
  "taxonomyId": "f4c1a2b3-...",
  "taxonomyName": "Asset Classes",
  "currency": "EUR",
  "from": "2019-01-01",
  "to": "2026-12-09",
  "dates": ["2019-01-01", "2019-01-22", "2026-12-09"],
  "categories": [
    {
      "id": "cat-uuid-1",
      "name": "Equity",
      "color": "#4f46e5",
      "values": [12000.00, 12450.50, 98500.50],
      "weights": [0.8, 0.8084, 0.77]
    },
    {
      "id": "cat-uuid-2",
      "name": "Cash",
      "color": "#10b981",
      "values": [3000.00, 2950.00, 29420.15],
      "weights": [0.2, 0.1916, 0.23]
    }
  ]
}
```

---

## 12. Transactions

### `GET /api/v1/files/{id}/transactions`
Query params:
- `filter`: see [Common query parameters](#1-conventions)
- `from`, `to`: date range `YYYY-MM-DD`
- `currency`: reporting currency
- `type`: comma-separated transaction types (e.g. `BUY,SELL,DIVIDENDS,DEPOSIT,REMOVAL,DELIVERY_INBOUND,DELIVERY_OUTBOUND,INTEREST,FEES,TAXES,TRANSFER_IN,TRANSFER_OUT`)
- `securityUuid`: filter by instrument UUID
- `plan`: name of a savings plan; only the bookings it created (`400 plan-not-found` for an unknown name; not combinable with a category filter)
- `search`: case-insensitive substring match against security name, ISIN, account/portfolio name, or note
- `sortBy`: sort column — `date` (default), `type`, `security`, `account`, `shares`, `amount`, `fees`, `taxes` (unknown value returns `400 bad-request`)
- `sortDir`: sort direction — `desc` (default) or `asc` (unknown value returns `400 bad-request`)
- `limit`: integer (default `100`, max `1000`)
- `offset`: integer (default `0`)

Returns transactions sorted across the full filtered result set before pagination (with `dateTime` descending + `uuid` as deterministic tie-breakers).

A `filter` of depots, accounts or grouped accounts lists the real bookings with their full amounts, whatever share a group counts, like PP desktop's "All transactions" view: those whose depot/account or whose other side (the cash account of a buy, the other account of a transfer) is the filtered one, with the same `uuid`, `type` and fields as in the unfiltered list. (PP's filtered client, which Overview, Holdings and the other calculations use, turns bookings that cross the filter boundary into synthetic deliveries/deposits; the list does not show those.) Only a filter with categories lists PP's filtered, weighted copies.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "totalCount": 420,
  "limit": 100,
  "offset": 0,
  "transactions": [
    {
      "uuid": "tx-uuid-1",
      "date": "2026-11-15",
      "dateTime": "2026-11-15T00:00:00Z",
      "source": "PORTFOLIO",
      "type": "BUY",
      "amount": 1500.00,
      "currency": "EUR",
      "amountInReportingCurrency": 1500.00,
      "shares": 50.0,
      "price": 29.97,
      "paidPrice": 29.97,
      "paidPriceCurrency": "EUR",
      "fees": 1.50,
      "taxes": 0.0,
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "securityName": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "securityIsin": "IE00B1YZSC51",
      "portfolioUuid": "8c5d0b4f-...",
      "portfolioName": "Depot",
      "accountUuid": "3f1e2a9c-...",
      "accountName": "Verrechnungskonto",
      "note": "Monthly savings plan",
      "externalId": null,
      "fxRate": null,
      "crossTransactionUuid": "acc-side-uuid",
      "counterpartyUuid": "3f1e2a9c-...",
      "counterpartyName": "Verrechnungskonto",
      "exDate": null,
      "bookingSource": "contract-note.pdf"
    }
  ]
}
```
`price`, `paidPrice` and `paidPriceCurrency` are those of the bookings of a security (section on the security above).
`exDate` is the ex-dividend date of a dividend; `bookingSource` says where the booking comes from (PP's "source", e.g. the
imported file). Account statements and the bookings of a security carry both, too.
`note` is the user's note; `externalId` is the `[ref:…]` marker stored with it in the PP note (not part of `note`).
`accountUuid` / `accountName` name the cash account a booking moves money on; they are `null` for deliveries and depot
transfers, which move none.
`crossTransactionUuid` / `counterpartyUuid` / `counterpartyName` describe the other side of a coupled entry
(cash side of a buy, other account of a transfer, other depot of a security transfer). Both uuids can be
passed to `transaction.update` and `transaction.delete`. Buys and sells are listed once (depot side, with
`accountUuid` = the cash account they were booked on); transfers are listed once, as their `TRANSFER_OUT`
leg, like PP's `Client.getAllTransactions()`. `fxRate` of a cash transfer between currencies is in the write
convention (target currency per 1 unit of source currency); for every other type it is the `GROSS_VALUE` rate.

---

## 13. Trades (Matched FIFO Trades)

### `GET /api/v1/files/{id}/trades`
Query params:
- `filter`: `"all"` (default) | portfolio UUID | account UUID (respects `ClientFilter`)
- `currency`: 3-letter ISO-4217 reporting currency (optional; default file's `baseCurrency`)
- `status`: `"all"` (default) | `"open"` | `"closed"` (invalid returns `400 bad-request`)
- `result`: `"all"` (default) | `"profit"` | `"loss"` (open trades too; a break-even trade is neither)
- `search`: text in the name or ticker of the security or the name of the depot, case-insensitive
- `security`: optional security UUID to filter trades for a single instrument
- `lots`: `"combined"` (default) | `"separate"`: every purchase is a trade of its own (PP's "Show each acquisition as a separate trade")
- `groupBy`: `"security"` or the id of a taxonomy (unknown: `404 taxonomy-not-found`): also returns `groups`
- `sortBy`: `"entryDate"` (default) | `"exitDate"` | `"security"` | `"shares"` | `"entryValue"` | `"exitValue"` | `"profitLoss"` | `"returnPct"` | `"irr"` | `"holdingPeriodDays"` (invalid returns `400 bad-request`)
- `sortDir`: `"desc"` (default) | `"asc"` (invalid returns `400 bad-request`)

Computes matched FIFO trades directly via Portfolio Performance's native `TradeCollector`. `summary` reflects the filtered trades (after all parameters above); `unfilteredTrades` counts them before `status`, `result` and `search`. `winningTrades` / `losingTrades` count closed trades with a gain / loss (open and break-even trades have no result); `winRate` = wins / (wins + losses), `null` without any. Per-security collector exceptions are reported in `warnings` rather than failing the whole request: `{securityUuid, securityName, reason}` with PP's reason (`NO_HOLDINGS_FOR_SELL`, `MISSING_HOLDINGS_FOR_SELL`, `NO_HOLDINGS_FOR_TRANSFER`, `MISSING_HOLDINGS_FOR_TRANSFER`: a sale or transfer out of more shares than held). PP then has no trades for that security, so it is missing from `trades` and `summary`; the web UI shows these warnings above the list. A trade's `id` is built from the security, depot, dates and a number among the trades that share them, so it stays the same across reloads of an unchanged file.

`groups` is `null` without `groupBy`. The groups and their sums are those of PP's trades view (`TradesGroupedByTaxonomy`): a category holds the trades of the securities assigned to it directly, a security with several categories counts in each with its share (`weight`), and the rest is in `$unassigned$`. `returnPct` = profit or loss / entry value, `irr` runs over the cash flows of all trades of the group. `path` names the categories above it. Groups follow `sortBy` by their own sums (by `entryDate`, `exitDate` and `shares`: in the order of their first trade), `$unassigned$` always comes last.

```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "status": "all",
  "summary": {
    "totalTrades": 14,
    "openTrades": 10,
    "closedTrades": 4,
    "winningTrades": 3,
    "losingTrades": 1,
    "winRate": 0.75,
    "totalProfitLoss": 1245.60,
    "averageReturnPct": 0.084215,
    "averageHoldingPeriodDays": 412.5
  },
  "unfilteredTrades": 14,
  "trades": [
    {
      "id": "c770a389-0a84-442c-ad85-2a58c3066924:8c5d0b4f-...:2019-01-15:open:1",
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "securityName": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "ticker": "IQQY.DE",
      "portfolioName": "Depot",
      "status": "OPEN",
      "shares": 45.0,
      "entryDate": "2019-01-15",
      "exitDate": null,
      "holdingPeriodDays": 1240,
      "entryValue": 1000.00,
      "exitValue": 1250.00,
      "profitLoss": 250.00,
      "returnPct": 0.25,
      "irr": 0.0682,
      "currency": "EUR"
    }
  ],
  "groups": [
    {
      "id": "6d5c0b1e-...", "name": "Europe", "path": ["Equity", "Developed Markets"],
      "entryValue": 600.00, "exitValue": 750.00, "profitLoss": 150.00, "returnPct": 0.25, "irr": 0.0682,
      "averageHoldingPeriodDays": 1240,
      "trades": [{ "tradeId": "c770a389-0a84-442c-ad85-2a58c3066924:8c5d0b4f-...:2019-01-15:open:1", "weight": 0.6 }]
    }
  ],
  "warnings": []
}
```

---

## 14. Quote Refresh (EoD)

### `GET /api/v1/files/{id}/quotes/status`
Which securities get closing prices, and what keeps the others from it.
```json
{ "fileId": "sample", "lastRefresh": { "at": "2026-12-21T22:00:09Z", "updated": 11, "failed": 1 }, "nextRefresh": "2026-12-22T22:00:00Z",
  "securities": [{ "uuid": "...", "feed": "PP", "feedName": "Portfolio Performance (built-in)", "lastDate": "2026-12-21", "state": "current", "error": null, "needsAttention": false }] }
```
- `lastRefresh`: the last download of every security, nightly or by `POST /quotes/refresh`; `null` before the first one. `nextRefresh` is `null` when the nightly download is off (`FOLIO_QUOTE_REFRESH_ENABLED`) or Folio is read-only.
- `securities`: every one that is not retired. `state`: `current`, `stale` (last price older than 7 days, or than three times the usual distance of a source with rarer prices), `error` (the last download failed and the last price is more than 4 days old; `error` says why), `needs-login` / `needs-key` (not asked without it), `manual` (entered by hand), `manual-old` (entered by hand, the last one 30 days ago or more), `no-source` (neither source nor prices).
- `needsAttention`: every state except `current` and `manual`, but only for securities whose prices somebody needs: held today, on a watchlist, in an active savings plan (not `DORMANT`), or an exchange rate. Sold ones stay `false`.

### `POST /api/v1/files/{id}/quotes/refresh`
Triggers an on-demand End-of-Day quote refresh for all non-retired securities in the file using Portfolio Performance's configured `QuoteFeed` providers. Like PP desktop's price update, it loads per security the closing prices (`feed`) and the latest quote (`latestFeed`, or `feed` when unset), so a stored intraday price does not outlive the close of its day; `instrument.refreshQuotes` and `fetchQuotes` do the same for one security. Up to 10 sources (feed, or host of a page) are asked at the same time, each one request after the other, Yahoo and the PP quote service up to 4 at once. A source that reports its rate limit is not asked again in this refresh; its remaining securities fail with that error, other sources go on. The download holds no lock: reads and writes of the file go on, and only storing the prices locks it. A security that was deleted, retired or got other quote settings or prices in the meantime keeps what it has and counts as skipped; the next refresh covers it. A second refresh of the same file waits for the first. The ECB exchange rates load meanwhile, and the response waits for them; if that fails, the stored rates stay and it is no error. Closing prices are added to the stored ones (only the newest stored one is overwritten) unless the feed asks PP to replace the series, e.g. Eurostat HICP once after a rebase: then the stored series gives way to the new one and the audit `summary` names the security. An answer that is empty, or has errors where the feed replaces, deletes nothing; a stored latest quote newer than the last close is never replaced by an older one. A refresh that brings new prices is a normal write (one changeset through the operation core): pre-write snapshot, atomic save with optimistic `mtime`/hash guard, `revision` bump, cache invalidation and an audit entry `QUOTES_REFRESHED` (`changes[0].op: "quotes.refresh"`, `count` = updated securities). A refresh without new prices writes nothing (no snapshot, no audit, `saved: false`). Optional query `source` is recorded in the audit entry (default `api`; MCP `folio_refresh_quotes` records `mcp`). The automatic nightly refresh (`FOLIO_QUOTE_REFRESH_ENABLED`) saves without a pre-write snapshot (the daily backup is its restore point) and writes only the audit entry (`source: "scheduler"`).

Response (`200 OK`):
```json
{
  "fileId": "sample",
  "revision": 2,
  "updatedSecurities": 6,
  "failedSecurities": 0,
  "skippedSecurities": 2,
  "saved": true,
  "durationMs": 1420,
  "errors": [],
  "missingCredentials": 0
}
```
`updatedSecurities` counts securities with a new closing price or latest quote. `skippedSecurities` counts every security the refresh did not fetch: retired ones, ones without a feed or with the manual feed, ones whose quote source has no API key / PP login in Folio, and ones edited during the download. `missingCredentials` counts securities somebody needs prices for (as `needsAttention` in the quote status) with such a source for either feed; that source is not asked and appears in the notices, the other feed still loads. A security with a failed feed counts in `failedSecurities`, also when it brought some prices or the other feed did. Error texts in `errors[]` (and in the log and notices) have stored API keys masked (`••••1234`).

### `GET /api/v1/files/{id}/live`
Value and change of the last trading day with live quotes. Query: `filter`, `currency` (as for the overview), `securities` (comma-separated uuids to load besides the held ones, e.g. of a watchlist), `focus` (uuid of the one security whose quote is loaded every minute). Unknown uuids are ignored. The answer comes at once with the quotes there are; only this request makes Folio load any, so the first answer usually says `refreshing`.

```json
{
  "fileId": "sample", "filter": "all", "currency": "EUR",
  "version": 1718356500123, "status": "live", "nextPollSeconds": 300,
  "day": "2024-06-14", "quotedAt": "2024-06-14T09:15:00Z",
  "totalValue": 10450.0, "dayChange": 40.0, "dayChangePct": 0.00384246, "hasCurve": true,
  "quotes": [{ "securityUuid": "...", "price": 104.0, "currency": "EUR", "changePct": 0.04, "date": "2024-06-14", "quotedAt": "2024-06-14T09:15:00Z", "feedId": "YAHOO", "hasCurve": true }],
  "gaps": [{ "securityUuid": "...", "name": "Some fund", "reason": "end-of-day-only" }]
}
```
- `status`: `refreshing` (ask again after `nextPollSeconds`), `live`, `closed` (every quote is from a market that is closed now), `unavailable` (no live quote; the values are those of the closing prices), `off` (switched off in the settings; no source is asked and the values are those of the closing prices). It is always `200`, also offline.
- `version` changes whenever a value computed with live quotes can have changed; `0` without a live quote.
- `quotedAt` is the time of the quote as the source states it, often 15 minutes old; `null` where it states only a day.
- `dayChange` is computed like in the overview.
- `gaps[].reason`: `manual`, `end-of-day-only`, `needs-login`, `needs-key`, `needs-plan` (the PP plan has no latest quotes), `no-quote`, `closes-missing` (the close before the quote could not be loaded), `rate-limited`, `error`. Such a security counts with its last stored price.
- **Reports with the same quotes:** `prices=live` on `overview`, `holdings`, `performance` (also `/calculation`, `/monthly`, `/contributors`, `/securities`, `/risk`), `instruments/{uuid}`, `accounts`, `taxonomies` (also `/history`), `watchlists` and `trades`, and as an argument of their MCP tools. It is the same report, valued with the quotes `/live` has loaded; it loads none itself, and without any it equals `prices=stored` (default). Ask again when `version` has changed. `performance/contributors?from=<day before day>&to=<day>&prices=live` splits `dayChange` by security, the rest is `otherGain`.
- Quotes live in memory only: no revision, no save, no activity entry ([ADR 0008](adr/0008-live-quotes.md)). MCP: `folio_get_live_quotes`.

### `GET /api/v1/files/{id}/live/yahoo-offer`, `POST /api/v1/files/{id}/live/yahoo-offer`
Held securities whose sources have closing prices only and that Yahoo Finance could give a live quote. `answered` says whether somebody accepted or declined before; the web UI asks once on the overview and then only keeps the offer in the settings.
```json
{ "fileId": "sample", "answered": false,
  "securities": [{ "securityUuid": "...", "name": "Some ETF", "ticker": "ABC.DE", "feed": "PP", "source": "Portfolio Performance (built-in)", "reason": "end-of-day-only" }] }
```
`reason`: `end-of-day-only`, `needs-plan`. While live quotes are off, `securities` is empty.

`POST` with `{ "securityUuids": ["..."] }` asks Yahoo once per ticker and stores Yahoo as the source of the latest quote (`latestFeed`, as in PP desktop) for those it knows; `feed`, the source of the closing prices, stays. An empty list declines. Uuids that are not offered are ignored.
```json
{ "fileId": "sample", "switched": ["..."], "refused": [{ "securityUuid": "...", "name": "Other ETF", "ticker": "XYZ.TG", "reason": "no-quote" }] }
```
`refused[].reason`: `no-quote` (unknown ticker), `other-currency`, `price-differs` (more than twice or less than half the last close of the last 30 days: probably another security), `rate-limited`, `error`. If nothing was switched because Yahoo did not answer, the offer stays unanswered. `403` in read-only mode. The answer is kept in `<dataDir>/live-quotes/files/<fileId>.json`. Agents do the same per security with `instrument.update` and `latestFeed`.

### `GET /api/v1/files/{id}/live/day`
How the selection got to the day's change. Query: `filter`, `currency`. Values the quotes `/live` has loaded and loads none itself; ask again when `version` in `/live` changed.
```json
{ "fileId": "sample", "filter": "all", "currency": "EUR", "version": 1718356500123, "day": "2024-06-14", "previousValue": 10410.0,
  "points": [{ "time": "2024-06-14T07:00:00Z", "value": 10421.5, "change": 11.5, "changePct": 0.0011047 }],
  "withoutCurve": [{ "securityUuid": "...", "name": "Some coin" }] }
```
- PP values every point with the price each security had at that minute; before its first trade that is the close of the day before. Steps of five minutes, longer ones for a day around the clock. The last point is the value of now and has the figures of `/live`.
- `previousValue` is the value without the day's change: that of the day before plus the deposits and removals of the day. PP books by day, so a purchase of today counts for the whole course.
- `withoutCurve`: securities whose source states only its newest price. They count with it all day.
- `points` is empty when no held security has a course (`hasCurve` in `/live`). Today only Yahoo Finance states one.

### `GET /api/v1/files/{id}/live/securities/{uuid}`
The day of one security: `quote` (as in `/live`), `previousClose`, `high`, `low`, `opensAt`, `closesAt` and `bars` (`{ "time", "price" }`, one per minute with a trade). `high` and `low` are what the source states, widened where `bars` or the price of the quote go beyond it. It loads the quote like `/live` with this security as `focus`; `quote` is `null` until there is one. `404 instrument-not-found` for an unknown security.

### `GET /api/v1/live-settings`, `PUT /api/v1/live-settings`
Whether Folio loads live quotes, for all files: `{ "enabled": true }` (default). `PUT` takes the same body; the last write wins, there is no `version`. `422` without `enabled`, `403` in read-only mode. Kept in `<dataDir>/live-quotes/settings.json`; a file Folio cannot read counts as off, so it never asks a source against the user's wish.

### Settings versions
Settings stored beside the portfolios carry a `version` (opaque string) on every read: accounting rules
(`GET /files/{id}/accounting-rules`, a hash of the rules in effect, `default` for the starter template), the
dashboards of a file (`GET /files/{id}/dashboards`, `0` while there are none) and each quote source's keys
(`GET /quote-sources`, `sources[].version`, a counter per source). A write may send it back as
`expectedVersion`; when the setting changed since (another tab, an agent, for rules and dashboards also an edit on disk), the write
changes nothing and answers `409` with `code: "rules-changed"`, `"dashboards-changed"` or `"keys-changed"` and `params.version` = the current
version. Without `expectedVersion` a write replaces whatever is stored (as before). Every settings write is all or
nothing and replaces its file atomically (`.tmp` -> `fsync` -> `ATOMIC_MOVE`).

### Quote sources (credentials, instance-wide)
PP core fetches all prices; Folio only hands it credentials, stored in `<dataDir>/quote-sources/state.json` (API keys) and `<dataDir>/quote-sources/pp-token` (PP refresh token, PP's own format), both mode `600`. Keys are never returned, only a masked `hint` (`••••1234`).

| Method & path | Body | Result |
|---|---|---|
| `GET /api/v1/quote-sources` | | `{sources[{id,name,kind:"account"\|"api_key",required,ready,keys[{key,set,hint}],securities,helpUrl,lastCheck,version}], ppAccount{loggedIn,expired,email,plan,lastCheckAt,lastCheckResult}, prefsFile{path,present,importedAt}}` |
| `PUT /api/v1/quote-sources/{id}/keys` | `{"keys":{"EOD_HISTORICAL_DATA_API_KEY":"..."},"expectedVersion":"3"}` (empty value removes; `expectedVersion` optional, the source's `version` from `GET`) | status; all or nothing: an unknown key name answers `422 quote-source-unknown` and changes no key; a stale `expectedVersion` answers `409 keys-changed`; `403 read-only` under `FOLIO_READ_ONLY` |
| `POST /api/v1/quote-sources/{id}/check` | | status; tries the stored key with one historical fetch for a security on that source (nothing saved) and stores `lastCheck {at, ok, security, error}`. Also runs after every key change/import. A rejected key raises a `quote-key-rejected` notice |
| `DELETE /api/v1/quote-sources/{id}/keys` | optional query `?expectedVersion=<version>` | status; stale version `409 keys-changed`; `403 read-only` under `FOLIO_READ_ONLY` |
| `POST /api/v1/quote-sources/import-prefs` | multipart `file` or raw body: desktop `name.abuchen.portfolio.ui.prefs` | `{imported:[sourceId], keys:n}`; `422` when it holds no known key |
| `POST /api/v1/quote-sources/pp/login` | | `{authorizeUrl}`: open in the browser |
| `POST /api/v1/quote-sources/pp/login/complete` | `{"redirectUrl":"http://localhost:49968/success?code=...&state=..."}` | status; only `code`/`state` are forwarded to PP's callback server inside Folio |
| `POST /api/v1/quote-sources/pp/check` | | status (refreshes the access token now; also runs daily) |
| `POST /api/v1/quote-sources/pp/logout` | | status |

### `GET /api/v1/notices` (UI: "Meldungen" / Alerts)
Two levels, like a log: `notices` are **warnings** computed from the current state (never stored or dismissed): `{id,kind,severity:"warning",count,sourceId,sourceName,detail,action,message,items[{name,detail,fileId,securityUuid}]}` (`items` at most 50). Kinds: `quote-source-missing` (`detail` = `account`|`api_key`, `items` = securities that need the login/key and whose prices count: held, watched, in an active savings plan or an exchange rate), `quote-source-expired`, `quote-key-rejected`, `quote-refresh-failed` (per feed, `items` = affected securities with their error), `quote-feed-discontinued` (PORTFOLIO-REPORT), `search-source-failed` (a source with a stored key failed `count` ≥ 3 searches in a row, `detail` = its last error; gone after the next search that works or a key change), `file-unreadable` (a loaded file changed on disk and no longer parses; `sourceName` = file name, `detail` and `items[0].detail` = the parse error, `items[0].fileId`; Folio keeps serving the last loaded state, writes answer `409 file-unreadable`; gone once the file loads again), `file-locked` (a password protected file that is not open: no prices, no planned bookings, nothing readable until the user enters its password; `sourceName` = file name, `items[0].fileId`). `errorLog` are **errors**: unexpected backend failures (500s, crashes inside PP core, failing background jobs), grouped by place + exception + first frame: `{id,where,type,message,count,firstAt,lastAt,resolved,stackTrace}`, persisted in `<dataDir>/logs/errors.json`, open until marked done, reopened when they recur. Plus `warnings`/`errors` counts. MCP: `folio_list_notices`.

- `POST /api/v1/notices/errors/{id}/resolve` marks one error done; `POST /api/v1/notices/errors/resolve` all. Both return the list.

The log (stdout/stderr) is also written to `<dataDir>/logs/folio.log`, rotated at 5 MB, 5 files kept (`FOLIO_LOG_FILE=false` turns it off).

---

## 15. Write API, Security Search, Reconciliation, Backups & Audit (v0.2.0)

> Every write below runs as a one-operation changeset through the operation core (section 17):
> same validation, dry run, snapshot, atomic save, rollback and audit for all of them.

All mutating endpoints (`POST`/`PATCH`/`DELETE` on portfolio data, backup restore, quote refresh) respect:
- `AUTH_MODE` (same auth rules as read endpoints; `none` allows writes without token, `password` requires session cookie or Bearer token in `FOLIO_API_TOKENS`).
- `FOLIO_READ_ONLY=true` -> immediately returns `403 read-only` (RFC 9457 Problem JSON).
- A file changed outside Folio: `409 file-changed` until the watcher has reloaded it (retry then), or `409 file-unreadable` when the version on disk does not load (repair the file or restore a backup; a retry cannot help).
- Pre-Write Snapshot Backup: every structural write creates 1 snapshot in `<dataDir>/backups/<fileId>/` before applying changes, saves atomically (`mtime` + SHA-256 guard, `.tmp` -> `fsync` -> `ATOMIC_MOVE`), bumps `revision`, invalidates Caffeine caches, and appends an entry to `<dataDir>/audit/<fileId>.jsonl`.

### `POST /api/v1/files/{id}/transactions`
Query params: optional `dryRun=true|false` (overrides/combines with body `dryRun`).

Request:
```json
{
  "dryRun": false,
  "skipDuplicates": true,
  "source": "broker-sync",
  "transactions": [
    {
      "type": "BUY",
      "date": "2026-03-15",
      "amount": 1005.00,
      "currency": "EUR",
      "shares": 10.0,
      "fees": 5.00,
      "taxes": 0.0,
      "fxRate": null,
      "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "portfolioUuid": "8c5d0b4f-...",
      "accountUuid": "3f1e2a9c-...",
      "externalId": "scalable:tx-001",
      "note": "Monthly savings plan"
    },
    {
      "type": "TRANSFER",
      "date": "2026-03-14",
      "amount": 1000.00,
      "currency": "EUR",
      "fromAccountUuid": "giro-uuid",
      "toAccountUuid": "verrechnung-uuid",
      "externalId": "bank:tr-001",
      "note": "Funding"
    }
  ]
}
```
Supported `type` values:
- Coupled portfolio+cash: `BUY`, `SELL` (`BuySellEntry`)
- Portfolio-only: `DELIVERY_INBOUND`, `DELIVERY_OUTBOUND` (`PortfolioTransaction`)
- Account-only: `DEPOSIT`, `REMOVAL`, `DIVIDENDS`, `INTEREST`, `INTEREST_CHARGE`, `TAXES`, `TAX_REFUND`, `FEES`, `FEES_REFUND` (`AccountTransaction`, optional `securityUuid`, `shares`, `taxes`, `fees` — as in PP, `taxes` units are allowed on `DIVIDENDS` and `INTEREST`, `fees` units on `DIVIDENDS` only). `FEES_REFUND` is PP core's name and what reads return; `FEE_REFUND` is accepted as an alias. Type names are case-insensitive; an unknown type is `422` listing the supported ones.
- Every given reference (`portfolioUuid`, `accountUuid`, `securityUuid`, ...) must exist, also where the type does not use it (`422 Unknown portfolioUuid`).
- `amount`, `fees`, `taxes` are stored with 2 decimals, `shares` with 8: a non-zero value that rounds to 0 there, or one too large for PP to store, is `422` instead of being changed. A negative `amount`, `shares`, `fees`, `taxes` or `fxRate` is `422` too: the type says which way the money goes.
- Cash transfer: `TRANSFER` (`AccountTransferEntry` with `fromAccountUuid` -> `toAccountUuid`; no `fees`/`taxes`). `amount`/`currency` are in the source account's currency. Between accounts of different currencies `fxRate` is required (target currency per 1 unit of source currency; target amount = `amount × fxRate`).
- Depot transfer: `SECURITY_TRANSFER` (`PortfolioTransferEntry` with `portfolioUuid` -> `toPortfolioUuid`, `securityUuid`, `shares`, `amount` = value moved)

Optional `time` (`HH:mm`) sets the booking time (default midnight). Optional `exDate` is allowed on `DIVIDENDS` only
(`422` elsewhere). Optional `bookingSource` names the booking's origin; without it the request's `source` is stored, `""`
stores none.

**Currency & `fxRate` convention:**
- If `currency` is omitted, it defaults to the booking account's currency (or `client.baseCurrency` when no account applies).
- When `security.currency != transaction.currency`, `fxRate` is required for every type that carries a security (BUY/SELL, deliveries, DIVIDENDS and also FEES, TAXES and their refunds), like PP desktop's exchange rate field; missing it is a `422`. It follows Portfolio Performance's `GROSS_VALUE` convention: **transaction (account) currency per 1 unit of security currency** (`amount ≈ forexAmount × fxRate`; e.g., a EUR account buying a USD stock uses `fxRate ≈ 0.92`, NOT `1.08`). A `fxRate` other than 1 where nothing is converted (both currencies equal, or no security) is a `422`: the amount was probably computed with it.
- `transaction.update` keeps a stored `fxRate` only while its two currencies stay; for another pair it must be sent again (`422` without it). A new account brings its own currency unless `currency` is sent.

**Idempotency & Dry-Run:**
- `externalId` is stored portably in `transaction.note` as `[ref:<externalId>]`. User `note` must not contain `[ref:` (rejected with `422`).
- Duplicates are detected via `[ref:<externalId>]` scan AND PP's `DetectDuplicatesAction`. When a transaction carries a **new, unseen `externalId`**, a PP heuristic match emits a structured `warnings` entry (`{code: "duplicate-transaction", params: {externalId}, message}`) rather than skipping/409 (allowing legitimate same-day partial fills or split savings plans). The same `warnings` shape is returned by `POST /changes` (section 17).
- `dryRun` uses OR logic (`query ?dryRun=true || body.dryRun == true`). All items are validated before mutating anything; any validation error aborts atomically (`422 unprocessable-entity`), and any duplicate with `skipDuplicates=false` aborts atomically (`409 conflict`).

Response (`201 Created` on commit, `200 OK` on `dryRun=true`):
```json
{
  "fileId": "sample",
  "dryRun": false,
  "revision": 2,
  "backupId": "20261210T170000Z-abc12345.xml",
  "created": [
    {
      "index": 0,
      "uuid": "tx-uuid-1",
      "type": "BUY",
      "date": "2026-03-15",
      "amount": 1005.00,
      "currency": "EUR",
      "externalId": "scalable:tx-001"
    }
  ],
  "skippedDuplicates": [],
  "warnings": []
}
```

### `GET /api/v1/files/{id}/transactions/{uuid}`
One stored transaction in the terms of `transactions.create` / `transaction.update` (the booking edit form loads it, changes fields and sends `transaction.update`). Either side of a buy, sell or transfer can be asked for: buys and sells are described from the depot side (`portfolioUuid`, `accountUuid`), transfers from the source side (`fromAccountUuid`/`toAccountUuid`, `portfolioUuid`/`toPortfolioUuid`). `time` is `HH:mm` or `null` for midnight; `fees`, `taxes`, `shares`, `fxRate` are `null` when the booking has none. Unknown UUID: `404 TRANSACTION_NOT_FOUND`.
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "uuid": "tx-uuid-1",
  "type": "BUY",
  "date": "2026-03-15",
  "time": "09:31",
  "amount": 1005.00,
  "currency": "EUR",
  "shares": 4.0,
  "fees": 5.00,
  "taxes": null,
  "fxRate": null,
  "securityUuid": "sec-uuid",
  "portfolioUuid": "depot-uuid",
  "toPortfolioUuid": null,
  "accountUuid": "cash-uuid",
  "fromAccountUuid": null,
  "toAccountUuid": null,
  "externalId": "scalable:tx-001",
  "note": null
}
```

### `DELETE /api/v1/files/{id}/transactions/{uuid}`
Deletes the transaction and its coupled `CrossEntry` (if any) atomically under `writeLock` with a Pre-Write Snapshot and audit entry.
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "deletedUuid": "tx-uuid-1",
  "deletedCrossEntry": true,
  "revision": 3,
  "backupId": "20261210T170100Z-def67890.xml"
}
```

### Security search: `GET /api/v1/files/{id}/search/securities`

One search over the file and all of PP core's search providers. They are asked at the same time, each with its own time limit (5 s), cache (10 minutes) and pause (60 s after a `429`), so a slow or failing one never delays the others.

| Endpoint | Returns |
|---|---|
| `GET /files/{id}/search/securities?q=&answered=&limit=` | `SecuritySearchReport`: what the sources have answered so far. An ISIN may be typed in groups (`DE00 0710 0000`); `query` then returns it without spaces |
| `GET /files/{id}/search/securities/{key}` | `SecurityHitReport`: `hit`, every source asked specifically for it (by ISIN, else by ticker), and `sources`. Listings and offers are complete when every source is `DONE` or `SKIPPED`; what a `FAILED` or `PAUSED` one knows is missing, so ask again instead of taking the hit for one without quotes. `404 search-hit-not-found`; `503 search-source-unavailable` when nothing was found and a source did not answer |
| `GET /files/{id}/search/quote-preview?offer=` | `QuotePreview`: closing prices of the last three months from the offer's feed; saves nothing. Problems of the feed are in `errors` (`200`), a string that is no offer id is `422 search-offer-invalid`. `currency` is the unit the quotes really come in |

**Long poll.** The first request (no `answered`) returns at once: hits of the file, everything still cached, and `sources[].state`. While `complete` is `false`, repeat it with `answered` set to the value just received; it is held back until another source has finished, at the latest when the slowest one runs into its limit (5 s), so no pause between requests is needed. `answered` counts every source that was asked and is no longer `PENDING`. States: `PENDING`, `DONE`, `FAILED` (error or no answer in time; asked again after 30 s), `PAUSED` (rate limit), `SKIPPED` (needs an API key that is not stored).

**Hits.** One per security: sources are merged by ISIN (what a source answers to an ISIN counts as that security even if it states none, as Yahoo does), a hit without ISIN joins the one that lists its ticker, coins are told apart by coin id. Order: securities of the file (`securityUuid` set; same ISIN, else same ticker and currency), then exact ISIN/WKN/ticker, names starting with the query, names with a word starting with it, the rest; within a group bonds and untyped papers come last. Each source contributes its best 50 hits. A `key` stays valid; a hit first known by its ticker (`t~BAYN.DE`) gets its ISIN as key once a source states it, and the old key keeps leading to it.

**Listings.** A listing whose ticker is exactly the query first (ignoring case), then the file's base currency, then its subunit (pence for a pound file), then PP's exchange order. `currency` is `null` when no source states it: Yahoo's search does not, and PP desktop would then silently store the file's base currency. A coin is offered in the base currency, EUR and USD.

**Currency.** A security must have the currency its quotes come in, or every value is wrong: London quotes in pence (`GBX`, a hundredth of `GBP`), Johannesburg in cents (`ZAC`). Where a feed says something else than the listing, `quote-preview` and `instrument.createFromSearch` go by the feed; only between `GBP` and `GBX` PP converts the quotes to the listing's currency. Show and send `preview.currency`, and the listing's only without a preview.

**Offers.** PP's quote service when a PP account is signed in, then feeds that need neither account nor key, then feeds with a stored key, blocked ones last (`NEEDS_LOGIN`, `NEEDS_KEY`). `live` says whether the feed also has live quotes for that ticker, not only closing prices. An offer id is opaque and needs no server state: it still works after a restart. It is used for the preview and for the operations `instrument.createFromSearch` and `instrument.setQuoteSource` (section 17). For a security of the file use the key `s~{uuid}`: the sources are asked by its ISIN, else its ticker.

```json
{
  "fileId": "sample", "query": "bayer", "complete": false, "answered": 1,
  "sources": [
    { "id": "PP", "name": "Portfolio Performance", "state": "DONE", "hits": 50 },
    { "id": "YAHOO", "name": "Yahoo Finance", "state": "PENDING", "hits": 0 },
    { "id": "TWELVEDATA", "name": "Twelve Data", "state": "SKIPPED", "hits": 0 }
  ],
  "results": [
    {
      "key": "DE000BAY0017", "securityUuid": null, "name": "BAYER AG-REG", "isin": "DE000BAY0017", "wkn": null, "type": "SHARE",
      "listings": [
        { "ticker": "BAYN.DE", "currency": "EUR", "exchange": "XETR", "exchangeName": "XETRA",
          "offers": [{ "id": "WzEs…", "feed": "PP", "feedName": "Portfolio Performance", "state": "NEEDS_LOGIN", "live": true }] }
      ]
    }
  ],
  "totalCount": 50
}
```

MCP: `folio_search_securities` (below) finds the hit, `folio_get_search_hit` and `folio_preview_quotes` are the two endpoints above, `folio_apply_changes` creates it.

### `GET /api/v1/search/securities?q=<query>&limit=50`
The same search without a file and in one call: waits until every source has answered or timed out (5 s at most). A `q` that is empty after trimming (spaces, control characters such as `%00`) or longer than 200 characters is `422`. `limit` (default 50, max 1000) caps `results`; `totalCount` is the number of hits before the cap. One hit per security: `ticker`, `currency` and `exchange` are the primary market (the first of PP's exchange order), `feed` a feed that serves that ticker, usable ones first, `markets[]` lists every listing (`ticker`, `currency`, `exchange`; `currency` is `null` when no source states it). `key` leads to the full hit (above). MCP `folio_search_securities` takes the same `limit`.
Response (`200 OK`):
```json
{
  "query": "IE00B4L5Y983",
  "results": [
    {
      "key": "IE00B4L5Y983",
      "name": "iShares Core MSCI World UCITS ETF USD (Acc)",
      "isin": "IE00B4L5Y983",
      "wkn": "A0RPWH",
      "ticker": "EUNL.DE",
      "currency": "EUR",
      "feed": "YAHOO",
      "feedUrl": null,
      "exchange": "XETRA",
      "source": "Yahoo Finance",
      "markets": [{ "ticker": "EUNL.DE", "currency": "EUR", "exchange": "XETRA" }]
    }
  ],
  "totalCount": 1
}
```

### `POST /api/v1/files/{id}/instruments`
Creates a new security (rejects a duplicate ISIN with `409 instrument-exists`; optional `fetchQuotes: true` runs EoD feed immediately).
Request:
```json
{
  "name": "iShares Core MSCI World UCITS ETF",
  "isin": "IE00B4L5Y983",
  "wkn": "A0RPWH",
  "ticker": "EUNL.DE",
  "currency": "EUR",
  "feed": "YAHOO",
  "feedUrl": null,
  "note": null,
  "fetchQuotes": false,
  "source": "broker-sync"
}
```
Response (`201 Created`): `{ "fileId", "revision", "backupId", "quotesFetched", "security": { ...SecurityInfo } }`.

### `PATCH /api/v1/files/{id}/instruments/{uuid}`
Updates non-null metadata fields (`name`, `isin`, `wkn`, `ticker`, `currency`, `feed`, `feedUrl`, `note`, `retired`, optional `fetchQuotes`).
Response (`200 OK`): `{ "fileId", "revision", "backupId", "quotesFetched", "security": { ...SecurityInfo } }`.

### `GET /api/v1/quote-feeds`
Every quote feed of PP core: `{ "feeds": [{ "id", "name", "urlBased", "live", "settings": [{ "name", "use", "required", "options" }] }] }`.
`settings` is what the feed needs besides ticker and URL. PP keeps it in the security's feed properties and `name` is PP's own
property name, so PP desktop reads and edits the same values. `use` says when the feed reads it: `HISTORICAL` (as `feed`), `LATEST`
(as a separate `latestFeed`) or `BOTH`. Without a `required` one the feed returns nothing; `options` are the only values it
knows (empty = free text).

| Feed | Settings |
|---|---|
| `GENERIC-JSON` | `GENERIC-JSON-DATE`*, `-CLOSE`* (JSONPath), `-DATE-FORMAT`, `-DATE-TIMEZONE`, `-DATE-LOCALE`, `-FACTOR`, `-HIGH`, `-LOW`, `-VOLUME`; for a separate latest quote the same names with the suffix `-LATEST` |
| `COINGECKO` | `COINGECKOCOINID` |
| `QUANDL-DATASETS` | `QUANDLCODE`*, `QUANDLCLOSE` |
| `MFAPI` | `SCHEMECODE`* |
| `SIFTING` | `SIFTINGASSETCLASS` |
| any feed that asks by ticker | `TICKER-SYMBOL-LATEST`: another ticker for the latest quote |

### `POST /api/v1/files/{id}/instruments/test-feed`
Tries a quote feed configuration without saving anything (MCP: `folio_test_quote_feed`). Body: optional
`uuid` of an existing security plus overrides `feed`, `feedUrl`, `latestFeed`, `latestFeedUrl`, `feedProperties`, `ticker`, `isin`, `wkn`, `currency`.
Response: `{ "feed", "priceCount", "firstDate", "lastDate", "lastPrices": [{ "date", "close" }], "errors": [], "latest": { "feed", "price": { "date", "close" }, "errors": [] }, "historyDiffers": { "date", "stored", "offered" } }`.
`latest` is `null` unless the security has a feed of its own for the latest quote; its `price` is `null` when that feed has none.
`historyDiffers` is `null` unless the closes of the existing security clearly differ (more than 5 % on at least half of the newest five common days before today)
from the stored ones, e.g. after another factor. Like PP, a refresh adds new days and overwrites the last stored one only, so the series would get a jump;
`instrument.update` with `fetchQuotes` returns the same field in its result, and `instrument.refreshQuotes` with `replaceHistory` loads the history again.
`422` for an unknown feed or property, and when both feeds are `MANUAL`.

### `PUT /api/v1/files/{id}/instruments/{uuid}/taxonomies`
Query params: optional `dryRun=true|false` (OR-combined with body `dryRun`).

Replaces the security's classification assignments in each targeted taxonomy (supports single 100% assignment or multi-category split weights summing `<= 10000`, where `10000 = 100%`). Enforces `FOLIO_READ_ONLY` (`403`), creates 1 Pre-Write Snapshot Backup on commit, saves atomically (`mtime` + SHA-256 guard), bumps `revision`, invalidates caches, and logs `TAXONOMY_ASSIGNED`.
Request:
```json
{
  "dryRun": false,
  "source": "mcp",
  "assignments": [
    { "taxonomyId": "f4c1a2b3-...", "categoryId": "cat-uuid-1", "weight": 10000 }
  ]
}
```
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "securityUuid": "c770a389-0a84-442c-ad85-2a58c3066924",
  "dryRun": false,
  "revision": 3,
  "backupId": "20261210T190000Z-abc12345.xml",
  "assigned": [
    { "taxonomyId": "f4c1a2b3-...", "taxonomyName": "Asset Classes", "categoryId": "cat-uuid-1", "categoryPath": "Equity", "weight": 10000 }
  ]
}
```

### `POST /api/v1/files/{id}/reconcile`
Compares broker-reported holdings & cash balances against Folio's exact computed holdings & account balances.
Request:
```json
{
  "portfolioUuid": null,
  "accountUuid": null,
  "asOf": null,
  "holdings": [
    { "isin": "IE00B1YZSC51", "ticker": "IQQY.DE", "shares": 450.0 }
  ],
  "cashBalances": [
    { "accountUuid": "3f1e2a9c-...", "balance": 3420.15, "currency": "EUR" }
  ],
  "shareTolerance": 0.0001,
  "cashTolerance": 0.01
}
```
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "asOf": "2026-12-10",
  "reconciled": true,
  "shareTolerance": 0.0001,
  "cashTolerance": 0.01,
  "holdingMatches": [
    { "isin": "IE00B1YZSC51", "securityUuid": "...", "name": "...", "brokerShares": 450.0, "folioShares": 450.0, "diff": 0.0 }
  ],
  "holdingDiscrepancies": [],
  "missingInFolio": [],
  "missingAtBroker": [],
  "cashMatches": [
    { "accountUuid": "3f1e2a9c-...", "name": "Verrechnungskonto", "currency": "EUR", "brokerBalance": 3420.15, "folioBalance": 3420.15, "diff": 0.0 }
  ],
  "cashDiscrepancies": []
}
```

### `GET /api/v1/files/{id}/backups`
Lists Pre-Write Snapshot Backups in `<dataDir>/backups/<fileId>/`, newest first. Retention is tiered (newest `FOLIO_WRITE_BACKUP_KEEP` plus one hourly/daily/weekly anchor each holding the state before the first write of its period), so a burst of writes never evicts older restore points (ADR 0001).
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "backups": [
    {
      "backupId": "20261210T170000Z-abc12345.xml",
      "createdAt": "2026-12-10T17:00:00Z",
      "sizeBytes": 493912,
      "sha256": "...",
      "trigger": { "timestamp": "2026-12-10T17:00:00.120Z", "action": "ACCOUNT_CREATED", "...": "audit entry" }
    }
  ],
  "dailyBackupsCount": 3,
  "hasCustomAccountingRules": true,
  "auditEntriesCount": 14
}
```
`createdAt` is the snapshot time encoded in `backupId`. `trigger` is the audit entry of the write that took the snapshot (same shape as in `GET /audit`), `null` when the log no longer holds it. A write that saves nothing (no-op, or a save that failed and was rolled back) leaves no snapshot behind. `dailyBackupsCount`, `hasCustomAccountingRules`, and `auditEntriesCount` summarize the remaining per-file sidecars without adding disk I/O to the polled `GET /files` list.

### `POST /api/v1/files/{id}/backups/{backupId}/restore`
Query params: `source` (audit label, default `api`; the web UI sends `web-ui`).

Strictly validates `backupId` (no path traversal), takes a pre-restore safety snapshot, atomically restores the backup under `writeLock`, reloads `Client`, bumps `revision`, invalidates caches, and records a `BACKUP_RESTORED` audit entry (its `backupId` is the pre-restore snapshot; `changes[0]` is `{ "op": "backup.restore", "target": "<restored backupId>" }`).
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "restoredBackupId": "20261210T170000Z-abc12345.xml",
  "preRestoreBackupId": "20261210T170500Z-99887766.xml",
  "revision": 4
}
```

### `GET /api/v1/files/{id}/audit?limit=50&offset=0`
Returns entries from `<dataDir>/audit/<fileId>.jsonl`, newest first, one page at a time (`limit` 1..500, default 50; `offset` entries to skip). `totalCount` counts every entry, so a client pages until `offset + entries.length == totalCount`.
Each entry carries `changes`: one item per applied operation (`op`, `target` display name, `fields` whose value changed for update operations, `count` of touched items such as prices or transactions, English `summary`, `values` = `[{field, from, to}]` with old and new value per changed field for update operations (`instrument`, `account`, `depot`, `watchlist` (`added`/`removed` security names, `columns`), `taxonomy`, `category`, `plan`, `attributeType`; values cut to 200 characters). Older entries logged without `operations` (`ACCOUNTING_RULES_UPDATED`, `ACCOUNT_UPDATED`, `PDF_IMPORTED`, `TAXONOMY_ASSIGNED`, ...) get one change for the operation they stand for, `diff` = line diff for text documents: `ACCOUNTING_RULES_UPDATED` has one change `rules.save` whose `diff` lists changed lines prefixed `+ ` / `- ` with two context lines, `…` for skipped stretches). Entries written before this field existed are rebuilt from `operations` + the joined summary when both line up, otherwise `changes` is empty.
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "entries": [
    {
      "timestamp": "2026-12-10T17:00:00Z",
      "action": "TRANSACTIONS_CREATED",
      "summary": "Created 1 transaction(s) (skipped 0 duplicates)",
      "backupId": "20261210T170000Z-abc12345.xml",
      "transactionUuids": ["tx-uuid-1"],
      "source": "broker-sync"
    }
  ],
  "offset": 0,
  "totalCount": 1
}
```

### `GET /api/v1/files/{id}/accounting-rules`
Query params: `lang` (`en` [default] | `de`).

Reads `<dataDir>/<fileId>.accounting.md` (`source: "file"`) or `<dataDir>/accounting-rules.md` (`source: "global"`), falling back to Folio's neutral 10-category Markdown starter template in the requested `lang` (`source: "default"`, `custom: false`) without writing to disk. When `custom: true`, returns the user's saved file as-is.
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "custom": false,
  "source": "default",
  "content": "# Portfolio Accounting Rules (Starter Template)\n...",
  "markdown": "# Portfolio Accounting Rules (Starter Template)\n...",
  "version": "default"
}
```
*Note:* `markdown` mirrors `content` for backward compatibility. `version` identifies the rules in effect for the file (a hash of the file or global document, so an edit of the `.md` on disk changes it too; `default` for the starter template in any language).

### `PUT /api/v1/files/{id}/accounting-rules`
Saves custom accounting rules byte for byte (REST and MCP alike), atomically (`.tmp` -> `fsync` -> `ATOMIC_MOVE` + parent dir fsync; concurrent saves run one after the other). Optional `expectedVersion` (the `version` the edit started from): when the file's active rules have another version by now, nothing is saved and the answer is `409 rules-changed` with `params.version` = the current version (the web UI then offers "reload" / "save anyway"); without it the last write wins. MCP `folio_save_accounting_rules` takes the same optional `expectedVersion` and an optional `source` (audit actor label, default `mcp`). Respects `FOLIO_READ_ONLY` (`403 read-only`), and records an `ACCOUNTING_RULES_UPDATED` audit entry.
Request:
```json
{
  "content": "# My Portfolio Accounting Rules\n...",
  "scope": "file",
  "expectedVersion": "default"
}
```
(`scope`: `"file"` [default -> `<dataDir>/<fileId>.accounting.md`] or `"global"` [-> `<dataDir>/accounting-rules.md`]).
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "custom": true,
  "source": "file",
  "content": "# My Portfolio Accounting Rules\n...",
  "markdown": "# My Portfolio Accounting Rules\n...",
  "version": "3f2a9c1d7e5b4a60"
}
```

### `GET /api/v1/files/{id}/benchmarks`
What the web UI compares the performance with: `{ "fileId": "sample", "benchmarks": [{ "id": "c770a389-...", "kind": "SECURITY", "name": "..." }] }` (ids and kinds as in `GET /performance`),
in the order chosen, without what was deleted since. Kept in `<dataDir>/benchmarks/<fileId>.json`, not in the portfolio file, so all devices show the same.

### `PUT /api/v1/files/{id}/benchmarks`
Replaces the choice: `{ "ids": ["c770a389-...", "all"] }`, up to three, answers like the `GET`. An empty list compares with nothing.
The last write wins; there is no `version`. No audit entry, no new revision. `422` for an unknown id (`benchmark-not-found`) or more than three, `403` in read-only mode.

### `GET /api/v1/files/{id}/dashboards`
The dashboards users build in the web UI, in display order (ADR 0007). They live in `<dataDir>/dashboards/<fileId>.json`,
not in the portfolio file; PP's own dashboards are neither read nor changed.
Response (`200 OK`):
```json
{
  "fileId": "sample",
  "version": "9c1d7e5b4a603f2a",
  "dashboards": [
    {
      "id": "3f0c9a52-6f0e-4a55-9a6e-0b1f5f1f7d10",
      "name": "My figures",
      "period": null,
      "filter": null,
      "widgets": [
        { "id": "1", "type": "kpi", "width": 3, "title": null, "period": "Y2024", "filter": null, "options": { "metric": "ttwror" } },
        { "id": "2", "type": "performance", "width": 8, "title": null, "period": null, "filter": null, "options": { "mode": "value" } }
      ]
    }
  ],
  "periods": [
    { "code": "Y2024", "type": "YEAR", "params": { "year": 2024 }, "from": "2023-12-31", "to": "2024-12-31" }
  ]
}
```
- `width`: 3, 4, 6, 8 or 12 of twelve columns.
- `period`: `null` follows (widget -> dashboard -> app), else a preset (`1M`, `3M`, `YTD`, `1Y`, `3Y`, `5Y`, `MAX`) or a PP
  period code (see `reportingPeriod.add`). `periods` holds the dates of every PP code in use, as of today.
- `filter`: `null` follows, else the text of the `filter` query parameter. It replaces the app's filter.
- `type` and `options` belong to the web UI. They are stored as sent, also when unknown.
- `version` is `"0"` while nothing is stored. A document that cannot be read answers `503 dashboards-unreadable`.

### `PUT /api/v1/files/{id}/dashboards`
Replaces all dashboards of the file: `{ "expectedVersion": "9c1d7e5b4a603f2a", "dashboards": [...] }`, answers like the `GET`.
A dashboard without `id` is new and gets one. Optional `expectedVersion`: when the stored version is another one by now,
nothing is saved (`409 dashboards-changed`, see "Settings versions"). Limits (`422`): 30 dashboards, 60 widgets each, names and
titles up to 60 characters, 12 options per widget, 2,000 characters per value. Respects `FOLIO_READ_ONLY` (`403 read-only`).
No audit entry and no new file revision, because the portfolio's data does not change.

### `GET /api/v1/files/{id}/instruments`
Query params: `includeRetired` (boolean, default `true`).

Returns full metadata for all securities in the portfolio (quote feeds, URLs, price counts, taxonomy classifications) so AI agents and tools can inspect exact provider & taxonomy conventions.
```json
{
  "fileId": "sample",
  "instruments": [
    {
      "uuid": "c770a389-0a84-442c-ad85-2a58c3066924",
      "name": "iShares Core MSCI Europe UCITS ETF EUR (Dist)",
      "isin": "IE00B1YZSC51",
      "wkn": "A0MZWQ",
      "ticker": "IQQY.DE",
      "currency": "EUR",
      "feed": "PP",
      "feedUrl": null,
      "latestFeed": null,
      "latestFeedUrl": null,
      "feedProperties": {},
      "retired": false,
      "note": null,
      "priceCount": 1420,
      "latestPriceDate": "2026-12-08",
      "taxonomies": [
        { "taxonomyName": "Asset Classes", "categoryPath": "Equity / Developed Markets" }
      ]
    }
  ]
}
```

---

## 16. PDF & CSV Import and Streamable HTTP MCP Server (v0.2.1)

### `POST /api/v1/files/{id}/import/pdf`
Content-Type: `multipart/form-data`
- Form file field: `files` (one or more `.pdf` files; also accepts single `file` field)
- Query or form params:
  - `dryRun`: boolean (default `true`; OR-combined between query and form)
  - `portfolioUuid`: optional target depot UUID (defaults to first active portfolio)
  - `accountUuid`: optional target cash account UUID for bookings in its currency; see `accounts` below
  - `skipDuplicates`: boolean (default `true`)
  - `items`: optional, comma-separated `items[].id` of a dry run. Imports exactly these, also duplicates, and ignores
    `skipDuplicates`; an empty value imports none; missing means every item
  - `targets`: optional JSON array `[{"document","bank","portfolioUuid","accountUuids"}]` for documents that go elsewhere:
    `document` is `files[].document`, `bank` is `files[].extractorLabel` of a dry run. The entry naming the document counts,
    then the one naming its bank, then `portfolioUuid`/`accountUuid`. Not a JSON array: `400`
  - `securities`: optional JSON array `[{"key","securityUuid"}]`: books on a security of the file instead of creating the
    one with this `newSecurities[].key`. A key the documents do not have is ignored, an unknown `securityUuid` is `422`
  - `convertToDelivery`: boolean (default `false`), books purchases and sales as deliveries, without a cash account
  - `removeDividends`: boolean (default `false`), adds a withdrawal of the same amount to every dividend
  - `importNotes`: boolean (default `true`), keeps the notes of the documents
  - `source`: optional audit actor label (default `"pdf-import"`)
  - `stream`: boolean (default `false`, dry run only). Answers `application/x-ndjson`: one line
    `{"type":"file","progress":{"index","done","total","file":ImportFileResult}}` per document as soon as it
    is analyzed (completion order), then `{"type":"result","response":ImportResponse}`. An error after the
    first line arrives as `{"type":"error","problem":ProblemDetail}`; earlier errors are normal problem responses.

Every document is analyzed by its own `PDFImportAssistant` (documents in parallel); a security the
portfolio does not know yet is created once per import, however many documents mention it.
Runs Portfolio Performance's native `PDFImportAssistant` (100+ bank extractors) + `DetectDuplicatesAction`.
- On `dryRun=true`: returns `200 OK` with zero mutation to live `Client`, disk, backups, or audit log.
- On `dryRun=false`: enforces `FOLIO_READ_ONLY`, takes 1 Pre-Write Snapshot Backup, inserts non-duplicate items via PP's `InsertAction` under `writeLock`, saves atomically (`mtime` + SHA-256 guard, rollback/poison on failure), bumps `revision`, invalidates Caffeine caches, and appends an audit entry.

Response (`200 OK` on `dryRun=true`, `201 Created` on `dryRun=false`):
```json
{
  "fileId": "sample",
  "dryRun": true,
  "revision": 1,
  "backupId": null,
  "importedCount": 0,
  "skippedDuplicates": 1,
  "files": [
    {
      "document": "9f2c41d07b3e",
      "filename": "scalable-buy-2026-03.pdf",
      "extractorLabel": "Baader Bank / Scalable Capital",
      "csvType": null,
      "itemCount": 2,
      "errors": [],
      "problems": [],
      "portfolioUuid": "…",
      "accounts": [{ "currency": "EUR", "accountUuid": "…" }]
    }
  ],
  "items": [
    {
      "id": "9f2c41d07b3e-1",
      "index": 0,
      "filename": "scalable-buy-2026-03.pdf",
      "type": "BUY",
      "date": "2026-03-15",
      "securityName": "iShares Core MSCI World UCITS ETF",
      "isin": "IE00B4L5Y983",
      "ticker": "EUNL.DE",
      "newSecurity": false,
      "newSecurityKey": null,
      "shares": 10.0,
      "amount": 1005.00,
      "fees": 0.99,
      "taxes": 0.0,
      "currency": "EUR",
      "importable": true,
      "duplicate": false,
      "duplicateReason": null,
      "duplicateOf": null,
      "sameDocumentAs": null,
      "warnings": [],
      "portfolioUuid": "…",
      "accountUuid": "…",
      "missingTarget": null
    }
  ],
  "newSecurities": []
}
```

`itemCount` counts the bookings of the file, not the securities it brings along. `errors` are PP's messages for a file or rows it could not read; such rows are left out. `problems` has the same entries in the same order for display: `code` (`unsupported`, `unreadable`, `missing-field`, `missing-security`, `invalid-value`, `broken-quotes`, `other`), for a CSV row its `line`, the `field` (PP's code: `date`, `value`, `shares`, ...) and the refused `value`, and PP's English `message`. `csvType` (`account-transaction`, `portfolio-transaction`, ...) is set when PP's general CSV importer read the file, whose `extractorLabel` is only the name of that row type; `csv` then says how it was read (see the CSV import), else it is `null`.

`newSecurity` marks items whose security the file does not have (PP looks for the ISIN, ticker, WKN and name): booking them creates it from the document's data. Create it before (`instrument.create`, `instrument.createFromSearch`) with the item's ISIN and the import books on that one, or name any security of the file in `securities`.

`newSecurities` lists each of them once, in the order of the items: `{key, name, isin, wkn, ticker, currency, securityUuid}`. `key` is the same in every document and import, and `items[].newSecurityKey` refers to it. With an entry in `securities` the item has `newSecurity: false` and `securityUuid` names the chosen one. Its currency must fit: PP refuses the booking otherwise (`importable: false`). The choice is not stored in the file, so the next import has to send it again.

A booking goes to an account in its own currency: the one given for it, else the depot's reference account, else the first active account in that currency. `files[].accounts` lists that account for every currency of the document, `null` when there is none. An item's `portfolioUuid` and `accountUuid` say where it goes (`null`: it needs none; an account or depot named by a CSV row comes first). `missingTarget` (`account`, `depot`) marks items without a possible target; they are not `importable`.

`id` names an item by the content of its document and its position in it, so it stays the same when other files join or leave the batch. `importable` is `false` when PP reports an error for the item, as in its import review (`warnings` has PP's message), when `missingTarget` is set, and for `sameDocumentAs`. Such items are never booked; naming one in `items`, or an id the documents do not have, is `422` `import-preview-outdated` and imports nothing. A new security is created only when an imported booking needs it.

`duplicate` marks items PP recognises as already booked (`duplicateReason` is PP's message); they are skipped while `skipDuplicates` is on. `duplicateOf` names the booking of the file: `{ownerUuid, ownerName, date}`, the depot of a purchase, sale or delivery, else the cash account. PP looks for a purchase in its cash account too, so the booking can be in another depot than `portfolioUuid`; one of a savings plan can be up to a few days older. `null` for new items and for `sameDocumentAs`. A file byte-identical to an earlier file of the same request carries `sameDocumentAs` (the earlier file name, `duplicateReason` "Same document as ...") on every item: those items are `duplicate` and never booked, whatever `skipDuplicates` says.

### `POST /api/v1/files/{id}/import/csv`
Content-Type: `multipart/form-data`
- Form file field: `file` (single `.csv` file; also accepts `files`)
- Query or form params:
  - `preset`: optional (`auto` [default], `traderepublic`, `xtb`, `generic`, or a PP built-in CSV
    configuration matched by a part of its label, e.g. `scalable`, `comdirect`, or the name of a saved template); an unknown preset is `422`
    and the message lists the valid ones
  - `dryRun`: boolean (default `true`)
  - `portfolioUuid`: optional target depot UUID
  - `accountUuid`: optional target cash account UUID
  - `skipDuplicates`: boolean (default `true`)
  - `items`: optional, comma-separated `items[].id` of a dry run. Imports exactly these, also duplicates, and ignores
    `skipDuplicates`; an empty value imports none; missing means every item
  - `targets`, `securities`, `convertToDelivery`, `removeDividends`, `importNotes`: as for PDF
  - `source`: optional audit actor label (default `"csv-import"`)
  - `mapping`: optional JSON (`CsvMapping`), how to read the file: `kind`, `delimiter`, `skipLines`, `header`, `columns[]`
    (`index`, `name`, `field`, `format`), `types[]` (`value`, `type`; `type: null` leaves these rows out). What is left out
    is found out from the file; with `columns`, a column that is not listed is ignored. Goes before `preset`'s templates.
    JSON that cannot be read is `400`, an unknown field, format or type `422`
  - `numberFormat`: optional, `1.234,56` (decimal comma) or `1,234.56` (decimal point); overrides the
    detection below for every amount column. Any other value is `422`.
  - `language`: optional UI language tag (`de`, `en`, ...); only a tie-breaker, see below. The web UI sends its language.

How a file is read, in this order: `mapping`; with `auto` or `generic` a saved template whose columns are all in the file's header (the one with the most columns); with `auto` the Trade Republic and XTB extractors, then PP's built-in configurations; else detection. Detection finds the separator (`,`, `;`, `|`, tab), the header line within the first 30 lines, and the encoding (UTF-8, UTF-16, Windows-1252). A column gets its field by PP's own name for it in any of PP's languages, else by what brokers often call it, else by its values. An amount is never guessed from its values, as it may be a balance or a price. Rows shorter than the header count as having empty cells. A quote in the wrong place (`"b"x`) counts as text and ends neither the file nor another row; only when the row then has another number of columns is it left out as `broken-quotes`. `skipLines` and the `line` of a problem count the lines of the file, empty ones included. A file without any content is `422` `csv-empty`.

`files[].csv` is the result: `template` (the saved template or PP configuration that fits), `kind` (`account-transaction`, `portfolio-transaction`), `delimiter`, `skipLines`, `header`, `columns[]` (`index`, `name`, `field`, `format`, `formatChosen`, `guessed`, `formats`, `samples`), `types[]` (`value`, `count`, `type`, `guessed`), `fields[]` (`code`, `required`) and `missing` (required fields without a column; then there are no items and no error per row). More than one of a date column's `formats` means the days are ambiguous (`01/02/2025`): the first is used unless `formatChosen`. `complete: false` means something is missing, guessed or ambiguous, so look at it before the import; the import itself does not refuse it.

Amount columns of PP's CSV importer (`generic`, `auto` fallback, PP configurations; shares, value, fees,
taxes, exchange rate, ...) are parsed with one of PP's own amount formats, chosen per column in this order:
`numberFormat`; the column's values (`1.234,56`, `12,5` → decimal comma; `1,234.56`, `12.5` → decimal point);
the file's other amount columns, when every value of the column is ambiguous (`1.234`) or the column
contradicts itself; the decimal separator of `language`; PP's guess from the server locale. The Trade Republic
and XTB extractors parse their own formats and ignore both parameters.
A value counts only when it is a number as a whole: a currency sign or code, a sign on either side, brackets for a
negative amount and thousands separators in their places (`.` or `,`, space, apostrophe) are fine. Anything else (`12a4,00`,
`12-4,00`, `1,2,3`) leaves its row out with the problem `invalid-value`. So does a currency PP does not know (`EURO`, `usd`), which PP itself
would take for the base currency; an empty cell still means the base currency.

Returns the exact same JSON response schema as `POST /api/v1/files/{id}/import/pdf` (`ImportResponse`).
Rows PP cannot read (impossible date, an amount that is no number) are reported in `files[].errors` ("Line N: ..."), never as HTTP 500 or a shifted date.

### `GET /api/v1/csv-templates`, `PUT` and `DELETE /api/v1/csv-templates/{name}`
Saved column mappings for CSV files, shared by all files and users of the server (`csv-templates.json` in the data directory). All three answer `{templates: [{name}]}`, the newest first. `PUT` takes a `CsvMapping` with at least one column that has a field, and replaces a template of the same name (any case). `422` for a name over 80 characters or one of Folio's presets, and for more than 100 templates. Deleting one that is not there changes nothing. `403` in read-only mode.

### `POST /mcp` (Streamable HTTP MCP Server — JSON-RPC 2.0)
- Protocol versions: `2025-03-26` / `2024-11-05`, stateless `application/json` responses (`GET`/`DELETE /mcp` return `405 Method Not Allowed`).
- Enforces `AuthMiddleware`, `enforceSameOrAllowedOrigin`, and `FOLIO_READ_ONLY` on mutating tools.
- JSON-RPC: only a message without an `id` member is a notification (`202`, no body); `"id": null` is a request and gets an answer. `tools/call` with a missing or unknown tool `name` is a JSON-RPC error `-32602`, as is an unknown file id, resource or prompt; failures of a known tool are a result with `isError: true`. The request body is limited to 1 MB like every JSON body: a larger one is error `-32600` "Request too large" (import bigger CSV/PDF files with the REST multipart upload).
- Supported methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`, `resources/list`, `resources/read`, `prompts/list`, `prompts/get`.
- Tools: `folio_list_files`, `folio_list_accounts`, `folio_get_ledger`, `folio_list_holdings`, `folio_get_overview`, `folio_get_live_quotes`, `folio_list_transactions`, `folio_list_trades`, `folio_list_instruments`, `folio_list_taxonomies`, `folio_get_performance`, `folio_get_performance_calculation`, `folio_get_monthly_returns`, `folio_list_contributors`, `folio_list_security_performance`, `folio_get_instrument`, `folio_list_dividends`, `folio_list_fees`, `folio_list_taxes`, `folio_get_rebalancing`, `folio_get_taxonomy_history`, `folio_export_taxonomies`, `folio_list_watchlists`, `folio_list_reporting_periods`, `folio_list_client_filters`, `folio_list_plans`, `folio_list_attributes`, `folio_search_securities`, `folio_get_search_hit`, `folio_preview_quotes`, `folio_list_backups`, `folio_get_audit_log`, `folio_get_accounting_rules`, `folio_save_accounting_rules`, `folio_create_instrument`, `folio_update_instrument`, `folio_assign_taxonomies`, `folio_create_transactions`, `folio_delete_transaction`, `folio_reconcile_portfolio`, `folio_test_quote_feed`, `folio_describe_operations`, `folio_apply_changes`, `folio_create_file`, `folio_refresh_quotes`, `folio_list_notices`, `folio_restore_backup`. PDF/CSV imports run over MCP as `import.pdf` / `import.csv` changes in `folio_apply_changes` (file bytes base64). `tools/list` is authoritative and lists every argument a tool reads (read tools: the query parameters of their REST twin, `type` also as an array); write tool schemas are generated from the operation input records.
- Resources: `folio://accounting-rules` (global rules saved with `scope: "global"`, else the starter template), `folio://files/{id}/accounting-rules` (the rules a file uses: file scope, then global, then the template; the web UI saves file scope).
- `folio_get_audit_log` takes `limit` and `offset` like `GET /audit`.
- Prompts: `folio-broker-sync` (args: optional `fileId`, `broker`).

## 17. Operations & Changesets (operation core)

Every write is a named operation from one catalog (`core/ops/OperationCatalog`). REST and MCP reach
all of them; the input schemas are generated from the Java input records. See ADR 0002.

### `GET /api/v1/operations`
Lists every operation with `name`, `description` and `inputSchema` (JSON Schema).

### `POST /api/v1/files/{id}/changes`
Applies changes in order, atomically: all succeed or nothing is written. Query `dryRun=true` (or body
`dryRun: true`) validates and previews on a copy of the file without writing.

Request:
```json
{
  "dryRun": false,
  "source": "openclaw",
  "changes": [
    { "op": "instrument.create", "ref": "$etf", "input": { "name": "MSCI World", "isin": "IE00B4L5Y983" } },
    { "op": "transactions.create", "input": { "transactions": [
      { "type": "BUY", "date": "2026-03-02", "amount": 1000, "shares": 10,
        "securityUuid": "$etf", "portfolioUuid": "…", "externalId": "t212:abc" } ] } }
  ]
}
```

- `ref` (optional, `$name`): later changes may use `$name` wherever a UUID is expected; it resolves to
  the UUID the change created or changed. A change that yields no single UUID cannot carry a ref.
- `input` is deserialized strictly: unknown fields are rejected with `422`.

Response `200`:
```json
{
  "fileId": "sample", "dryRun": false, "revision": 7, "backupId": "20260302T101500000Z-1a2b3c4d.xml",
  "changed": true,
  "results": [
    { "index": 0, "op": "instrument.create", "ref": "$etf", "uuid": "…", "changed": true, "result": { "security": { } } },
    { "index": 1, "op": "transactions.create", "ref": null, "uuid": "…", "changed": true, "result": { "created": [ ] } }
  ],
  "warnings": []
}
```

- `warnings`: non-fatal findings as structured objects `{code, params, message}`. `code` + `params` let the
  web UI translate `warnings.<code>`; `message` is the English fallback for agents and logs. Codes:
  `negative-shares` (`security`, `portfolio`, `shares` as a number; a sale or depot transfer of more shares than the depot
  holds is booked like PP desktop, no `422`, and reported once per newly negative position, e.g.
  `Security 'X' in portfolio 'Y' has negative shares: -2`), `duplicate-transaction` (`externalId`; a new
  `externalId` booking that PP's duplicate heuristic matches is booked with a warning), `no-new-quotes`
  (`security`; `instrument.refreshQuotes` found nothing new).
- One pre-write snapshot (`backupId`) and one audit entry per changeset (`action` is the operation's
  own action for a single change, `CHANGESET_APPLIED` otherwise; `operations` lists the names).
- `changed: false` (e.g. every transaction a duplicate, an update whose values are already set, a
  watchlist `remove` of a security that is not listed): nothing is written, `backupId` is `null`,
  `revision` is unchanged and no audit entry is added. Update operations list the fields that changed
  in the audit entry's `changes[].fields`. A dry run cannot know what a quote download returns, so
  `instrument.refreshQuotes` (and `fetchQuotes`) preview as `changed: true`; the commit then reports
  `changed: false` and writes nothing when no new quotes arrived.
- Inputs are strict JSON: booleans must be `true`/`false` (not `1`/`0`), and text must not contain control
  characters other than tab and line breaks (XML 1.0 cannot store them, so an `.xml` file would break);
  both are `422` naming the field. This holds for every write route and MCP tool.
- Errors: `422` invalid input (multi-change messages start with `changes[i] (op): `; a `$ref` used
  before the change that defines it is `ref '$x' is used before the change that defines it.`), `404` unknown
  entity, `409` duplicate or external file modification, `403` read-only, `503` poisoned file.

### Operation catalog

| Operation | Input (see `GET /api/v1/operations` for the schema) |
|---|---|
| `file.update` | `baseCurrency` (only while the file has no transactions), `riskFreeRate` (ratio per year greater than -1 and at most 1, `0.02` = 2 %; the client property PP desktop uses for its Sharpe ratio) |
| `account.create` | `name` (unique), `currency` (default base currency), `note` |
| `account.update` | `uuid`, `name`, `currency` (only without transactions), `note`, `retired` |
| `account.delete` | `uuid` (only without transactions and when no depot references it) |
| `depot.create` | `name` (unique), `referenceAccountUuid`, `note` |
| `depot.update` | `uuid`, `name`, `referenceAccountUuid`, `note`, `retired` |
| `depot.delete` | `uuid` (only without transactions) |
| `instrument.create` | `name`, `isin`, `wkn`, `ticker`, `currency`, `targetCurrency`, `calendar`, `feed`, `feedUrl`, `latestFeed`, `latestFeedUrl`, `feedProperties` (settings of the feed by PP property name, see `GET /quote-feeds`; an unknown name is refused), `note`, `fetchQuotes` |
| `instrument.createFromSearch` | `offer` (offer id of a search hit, section 15), `currency` (the unit the quotes come in, as `quote-preview` states it; required when the listing states none, any other currency is refused; left out, the security gets that unit), optional `name` (default: as the offer's source writes it, which can differ from the hit's `name`), `isin`, `wkn` (default: the hit's), `note`, `manualQuotes` (`true` = feed `MANUAL`). PP's own search result creates the security, so feed, feed URL and feed properties are what PP desktop stores. The offer is looked up before any lock is taken; the historical quotes load in the background after the commit and arrive with a later revision (`result.quotesPending`). Errors: `422 search-offer-invalid`, `search-currency-required`, `search-currency-mismatch`; `409 instrument-exists`; `404 search-offer-gone`; `503 search-source-unavailable` |
| `instrument.setQuoteSource` | `uuid`, `offer` (offer id from `GET /search/securities/s~{uuid}`, section 15). The security takes over feed, feed URL, feed properties and ticker of the offer; name, ISIN, WKN, currency and stored prices stay, and so does a `latestFeed` of its own (it keeps asking for the ticker it knew). Nothing is changed when the new quotes would not continue the stored ones: `422 quote-source-empty` (no quotes), `search-currency-mismatch`, `quote-source-price-differs` (more than twice or less than half the last close, compared within 30 days). New quotes load in the background afterwards (`result.quotesPending`). Other errors as for `instrument.createFromSearch` |
| `instrument.update` | `uuid` + any field of `instrument.create`, `retired` (empty string clears optional text fields; `feedProperties` not named stay, an empty value removes one) |
| `instrument.delete` | `uuid` (only without transactions and savings plans) |
| `instrument.setPrices` | `uuid`, `prices[]` (`date`, `close`), insert or overwrite |
| `instrument.deletePrices` | `uuid`, optional `from` / `to` (both omitted = all) |
| `instrument.refreshQuotes` | `uuid` (download closing prices and the latest quote from the security's feeds now, see section 14), optional `replaceHistory` (`true` = load the whole history and store it in place of the closing prices there are; days the feed does not have are dropped, and nothing changes when it answers with an error or without prices) |
| `instrument.addEvent` | `uuid`, `date`, `type` (`STOCK_SPLIT`, `NOTE`), `details` (a split needs the ratio new:old shares, e.g. `2:1`) |
| `instrument.split` | `uuid`, `date` (ex-date), `newShares`, `oldShares`, optional `adjustTransactions`, `adjustPrices` (both default true): converts the shares of bookings and the prices before the ex-date like PP's split wizard and records the `STOCK_SPLIT` event; a ratio that leaves a booking with 0 shares is refused |
| `instrument.deleteEvent` | `uuid`, `date`, `type`, optional `details` (needed only when events with different details match; of identical events one is deleted) |
| `instrument.classify` | `uuid`, `assignments[]` (`taxonomyId`, `categoryId`, `weight`) |
| `transactions.create` | `skipDuplicates`, `transactions[]` (as in `POST /transactions`) |
| `transaction.update` | `uuid` (either side of a coupled entry) + any field of a create item; omitted fields keep their value (`exDate` and `bookingSource` included; `""` removes them). Re-booked with full validation, gets a **new** uuid (`result.previousUuid`, `result.uuid`) |
| `transaction.delete` | `uuid` (either side; the coupled entry goes with it) |
| `taxonomy.create` | `name` (unique), optional `template` (PP template id: `assetclasses`, `industry-gics`, `industry-gics-1st-level`, `industry-simple`, `kommer`, `regions`, `regions-msci`, `security-type`); result lists all categories with ids |
| `taxonomy.update` | `id`, `name` |
| `taxonomy.delete` | `id` (tree and assignments) |
| `taxonomy.copy` | `id`, `name` (unique); categories, target weights, assignments and the rebalancing switches, with new ids, at the end of the list |
| `taxonomy.import` | `json` (text of one classification in PP's JSON format, not the array of several), `taxonomyId` (omitted = create a new one, `name` defaults to the one in the file and must be unique), `keepNames` (existing names and notes stay, default `false`), `deleteMissing` (delete categories and assignments the file does not list and take over its order, default `false`). Runs PP's importer; the result has `changes[]` (`kind`, `action`, `path`, `values[]`, `vehicle`, `weightBefore`, `weight`) and `notes[]` (`code`, `message`, `params`: what was left out or is ambiguous). With `dryRun` it is a preview. New categories get target weight 0. Another file is `422 taxonomy-file-invalid` |
| `taxonomy.reorder` | `ids` (every taxonomy once, in display order) |
| `taxonomy.setRebalancing` | `taxonomyId`, `vehicles[]` (`uuid` of an assigned security or cash account, `used`). PP's "Used for rebalancing": `false` = no trade is suggested, the value still counts; holds for all categories of the taxonomy |
| `category.create` | `taxonomyId`, `parentId` (omitted = top level), `name` (unique among siblings), `color` (`#RRGGBB`), `note`, `weight` (target within parent, 0..10000; default what the siblings leave of 10000, as in PP), `position` |
| `category.update` | `taxonomyId`, `id` + any of `name`, `color`, `note`, `weight`, `parentId` (move; taxonomy id = top level), `position` |
| `category.delete` | `taxonomyId`, `id` (sub-categories go with it; their securities/accounts become unassigned) |
| `category.reorder` | `taxonomyId`, `parentId` (omitted = top level), `ids` (every direct sub-category once, in display order); assignments beside them keep their places |
| `category.sort` | `taxonomyId`, `parentId` (omitted = top level), `by` (`NAME` or `VALUE`: today's value of the whole file, largest first), `recursive` (default `true`). PP's "Sort by type, name / actual value": sub-categories first, then the assignments |
| `taxonomy.assign` | `taxonomyId`, `assignments[]` (`uuid` of a security or cash account, `categories[]` of `categoryId` + `weight` 1..10000, default 10000). Replaces that security's/account's categories in this taxonomy; empty list unassigns |
| `watchlist.create` | `name` (unique; watchlists are addressed by name and a `ref` binds to it), `securityUuids[]`, `columns[]` |
| `watchlist.update` | `name`, `newName`, `securityUuids[]` (replace), `add[]`, `remove[]`, `columns[]` (table columns in order: `price`, `allTimeHigh`, `limit`, `limitDistance`, `change:1D`, `change:1W`, `change:1M`, `change:3M`, `change:6M`, `change:YTD`, `change:1Y`, `change:3Y`, `change:5Y`; stored in the file's settings as configuration set `folio-watchlist-columns`, one entry per list, carried along by rename and removed by delete; PP desktop ignores it) |
| `watchlist.delete` | `name` |
| `reportingPeriod.add` | `code` (PP period code, e.g. `L1Y6` last 1 year 6 months, `D30`, `T20` trading days, `S2020-03-01` since, `F2024-01-01_2024-12-31`, `Y2023`, `X` YTD, `M`/`W`/`Q` current, `A`/`B`/`C`/`Z` previous week/month/quarter/year, `P`/`E` previous (trading) day); no-op if listed. Codes that describe no usable period are `422 period-invalid`, the same rules as the web UI form: years+months > 0 with years 0–100 and months 0–11, days 1–36500, `F` from on or before to, `Y` 1901–9999 (also for `reportingPeriods.set`; `remove` accepts any listed code). Stored in the file's `reporting-periods` settings, shared with PP desktop. While the file holds none, PP's defaults (last 1, 2, 3 years) are listed and stored with the first change |
| `reportingPeriod.remove` | `code` |
| `reportingPeriods.set` | `codes[]` (whole list in display order) |
| `clientFilter.create` | `name` (empty = the names of its depots and accounts, as in PP), `elements[]` (at least one: `uuid` of a depot or cash account, `sharePercent` 0.01 to 100 with at most two decimals, default 100). PP's grouped accounts |
| `clientFilter.update` | `uuid`, `name`, `elements[]` (replaces the list). The uuid stays, because PP dashboards and stored filters refer to it; a rename leaves the contents as PP wrote them, and entries whose depot or account is gone stay in the group |
| `clientFilter.delete` | `uuid` (depots and accounts stay; PP dashboards that refer to the group show everything) |
| `clientFilter.reorder` | `uuids[]` (every group exactly once) |
| `plan.create` | `name` (unique; plans are addressed by name), `type` (`PURCHASE_OR_DELIVERY`, `DEPOSIT`, `REMOVAL`, `INTEREST`), `securityUuid`, `portfolioUuid`, `accountUuid`, `start`, `intervalMonths` (1..12) or `intervalWeeks` (1..52), `amount`, `fees` (security plans only: PP books cash plans without fees, so other types answer `422 plan-fees-unsupported`, `params.name`), `taxes` (every type), `autoGenerate`, `note` |
| `plan.update` | `name`, `newName` + any field of `plan.create` except `type` (`accountUuid: ""` removes the account; a cash plan that already has `fees` keeps them until they are set to 0) |
| `plan.delete` | `name` (booked transactions stay) |
| `plan.execute` | `name`: books every execution due up to today (no-op when nothing is due; also books plans whose security is inactive, matching PP). Folio runs it on its own, shortly after start and then hourly, for every plan with `autoGenerate` (source `savings-plan-auto`; never in read-only mode) |
| `attributeType.create` | `name` (unique per target), `columnLabel`, `target` (`SECURITY`, `ACCOUNT`, `DEPOT`, `PLAN`), `kind` (`TEXT`, `NUMBER`, `AMOUNT`, `PERCENT` as fraction, `PERCENT_PLAIN` (5 = 5%), `SHARES`, `PRICE`, `LIMIT_PRICE` (string, e.g. `>= 120.5`; `>`, `>=`, `<`, `<=`), `DATE`, `BOOLEAN`, `LINK` (URL or `[label](URL)`)) |
| `attributeType.update` | `id`, `target` (optional: `SECURITY`, `ACCOUNT`, `DEPOT`, `PLAN`), `name`, `columnLabel`. PP's built-in `logo` uses one id for several targets: an id that exists for more than one target needs `target`, else `422` naming the targets |
| `attributeType.delete` | `id`, `target` (as in update; its values are removed everywhere) |
| `attributes.set` | `uuid` (security, cash account, depot) or `plan` (name), `values` (type id → value, `null` removes) |
| `import.pdf` | `files[]` (`filename`, base64 `bytes`), `portfolioUuid`, `accountUuid`, `skipDuplicates`, `items`, `targets[]`, `securities[]`, `convertToDelivery`, `removeDividends`, `importNotes` |
| `import.csv` | `file`, `preset`, `mapping`, `numberFormat`, `language`, `portfolioUuid`, `accountUuid`, `skipDuplicates`, `items`, `targets[]`, `securities[]`, `convertToDelivery`, `removeDividends`, `importNotes` |

Refs are also substituted in object keys, so `attributes.set` can use `{"values": {"$ter": 0.002}}`.

Read models for these: `GET /api/v1/files/{id}/reporting-periods` (`stored` false while PP defaults are shown; `periods[]` of `code`, `type`, `params`, `from`, `to` as of today, `from` being PP's exclusive interval start, so passing it on reproduces PP desktop; MCP `folio_list_reporting_periods`), `GET /api/v1/files/{id}/watchlists` (each list: `name`, `columns` (defaults `price`, `change:1D` until set), `securities`; each entry: `uuid`, `name`, `isin`, `ticker`, `currency`, `latestPrice`, `latestPriceDate`, `changePct` as a ratio against the price before the latest, `previousPriceDate`, `changes[]` of `period` (`1D` = against the previous price; `1W` … `5Y` = against the last price on or before that span before the latest price's date; `YTD` = against the last price of the previous year), `pct` and `since` (the reference price's date), `null` without a price that old; price fields `null` without prices; `allTimeRange` as in `GET /instruments/{uuid}`; `limit` = the limit price of the security that is reached or else the closest one, as in `GET /attributes`). `GET /instruments/{uuid}` carries the same `changePct` / `previousPriceDate` in `security`, `GET /api/v1/files/{id}/plans`
(interval, amounts, `lastExecution`, `nextExecution`, `transactionCount`), `GET /api/v1/files/{id}/plans/overview` (below) and
`GET /api/v1/files/{id}/attributes` (`types[]` with `kind`/`target`/`writable`, `values[]` per entity, `limits[]` = every limit price of a security with `operator`, `price`, `distance` to it from the latest price as a ratio (`null` without a price) and `reached`, both as PP computes them); MCP
`folio_list_watchlists`, `folio_list_plans`, `folio_list_attributes`. Attribute types of kinds Folio cannot
write (images: PP's logo) are listed with `writable: false`.

### `GET /api/v1/files/{id}/plans/overview`
Query params: `filter` (plans whose depot or cash account is one of the filtered ones or in a filtered group, with their full amounts; with categories, plans whose security is in them), `currency`.
```json
{
  "fileId": "sample",
  "filter": "all",
  "currency": "EUR",
  "totals": [{ "type": "PURCHASE_OR_DELIVERY", "monthlyAmount": 942.79, "planCount": 5 }],
  "plans": [
    {
      "plan": { "name": "Monthly World ETF", "type": "PURCHASE_OR_DELIVERY", "amount": 250.0, "currency": "EUR", "intervalMonths": 1, "lastExecution": "2025-12-15", "nextExecution": "2026-01-15", "transactionCount": 24 },
      "portfolioName": "Plan Depot",
      "accountName": "Plan Cash",
      "status": "UPCOMING",
      "monthlyAmount": 250.0,
      "bookedTotal": 6000.0,
      "bookedTotalInReportingCurrency": 6000.0
    }
  ]
}
```
- `plan` has the fields of `GET /plans` (shortened above). Dates and bookings come from PP core.
- `status`: `UPCOMING`, `DUE` (next execution today or up to one interval ago) or `DORMANT` (more than one interval overdue). PP cannot pause a plan, so an abandoned one stays in the file; dormant plans are listed last and do not count into `totals`.
- `monthlyAmount` is Folio's own figure, PP has none: amount / n for every n months, amount × 365.25 / 7 / 12 / n for every n weeks, converted at today's rate. `null` when the plan has no currency.
- `bookedTotal` adds up the plan's bookings in its currency, `bookedTotalInReportingCurrency` each at the rate of its day. It is not the invested capital: sales and deleted bookings are not taken into account.
- `totals` has one entry per type and is not added up further: a deposit usually pays for a purchase.
- MCP: `folio_list_plans` with `overview: true`.

MCP: `folio_describe_operations` (optional `op`) returns the same catalog; `folio_apply_changes`
takes `fileId`, `dryRun`, `source` and `changes` exactly like the REST body (default source `mcp`).
