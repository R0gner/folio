# EoD Quote Update, Auth, and File-Watcher Reload

Folio supports manual and scheduled End-of-Day quote refreshes backed by atomic conflict-guarded saves (`mtime` + SHA-256 guard, `.tmp` -> `fsync` -> atomic rename), automatic file-watcher reload on external edits, and optional password / Bearer token authentication.

## Sub-features

- `eod-quote-refresh` triggers an EoD refresh (ECB rates first, then every security feed) via the `Refresh EoD quotes` button or `POST /api/v1/files/{id}/quotes/refresh`. The label stays `Refresh EoD quotes` so the header never jumps; the state shows in the icon (spinner while busy, green check `Quotes updated`, amber warning `Quotes: N failed` when `failedSecurities > 0`) and in the tooltip. Only a failed request (HTTP error, offline: the request is aborted as soon as the browser is offline) changes the label, to `Refresh failed` in red with the error as tooltip. Icon only below `xl`, same accessible name; the result is also announced in a `role=status` region. Shown disabled (tooltip names the reason) in read-only and demo mode, like Import. A refresh that saves new prices is a normal write: pre-write snapshot (`/activity` Backups) and an activity entry `Prices updated` with the number of securities; one without new prices writes nothing. The nightly run saves without a snapshot (the daily backup covers it) and only adds the activity entry (source `scheduler`). `skippedSecurities` counts every security the refresh did not fetch (retired, no/manual feed, missing credentials; the latter also in `missingCredentials`). The nightly run is opt-in (`FOLIO_QUOTE_REFRESH_ENABLED`, hour `FOLIO_QUOTE_REFRESH_HOUR_UTC`, default 22).
- `file-watcher-auto-reload` detects external content changes to `*.xml` / `*.portfolio` in `FOLIO_DATA_DIR` (debounced), reloads the portfolio under a write lock, and increments `revision` in `GET /api/v1/files`. Unchanged content (same SHA-256, e.g. a bare `touch` or an edit reverted before its reload ran) is not reloaded, only its new mtime is adopted so later writes pass the guard; added files appear and deleted files disappear from the list.
- `ui-revision-sync` an open UI polls `GET /files` every 15 s (and on window focus); when a file's `revision` moves (another tab, REST/MCP agent, external edit) every cached query of that file is marked stale: the open page refetches at once, other pages on their next visit. A new file appears in the file switcher (or leaves the welcome screen) the same way, a removed file drops out.
- `auth-password-and-bearer` enforces auth when `AUTH_MODE=password` (password in `FOLIO_PASSWORD`) or any `FOLIO_API_TOKENS` is set: `401` unauthenticated, `POST /api/v1/auth/login` sets the HTTP-only `folio_session` cookie, `Authorization: Bearer <token>`, `POST /api/v1/auth/logout`. The UI shows the `Sign in to Folio` screen (`Password` field, `Sign in`) and a `Sign out` button in the top bar. Tokens without `AUTH_MODE=password` (`authMode: "token"` in `/auth/status`) is an API/MCP-only instance: the UI shows only `This instance is only reachable with an API token`, `/auth/login` answers 401, and the startup log has a WARN line. When the session ends while the app is open (expired or revoked), the same screen is titled `Session expired`. A 5xx from login (e.g. `AUTH_MODE=password` without `FOLIO_PASSWORD`, also logged as WARN at startup) shows `Sign-in is unavailable…`, not `Invalid password`.

## How to get to it (user POV)

- Desktop top bar: click `Refresh EoD quotes`. Mobile: tap `More` (top bar), then `Refresh EoD quotes` (the `Filters` sheet has no refresh).
- Auth login screen: automatically shown at `/` when `AUTH_MODE=password` and the user is unauthenticated.
- API: `POST /api/v1/files/{id}/quotes/refresh`, `GET /api/v1/auth/status`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/files`.

## Driving it with control-folio

Preconditions:

- Folio is launched against a disposable fixture copy via `control-folio launch` (never against a real user directory).

- **Verify password & Bearer auth.** Launch an auth-enabled instance: `$CTRL launch --run-id auth-check --auth-mode password --password secret-pass --api-tokens tok-123`.
  - Run `$CTRL api GET /api/v1/files --state /tmp/folio-verify-auth-check/state.json` -> HTTP `401` (`application/problem+json`).
  - Run `$CTRL api POST /api/v1/auth/login --body '{"password":"secret-pass"}' --state /tmp/folio-verify-auth-check/state.json` -> HTTP `200` with `Set-Cookie: folio_session=...`.
  - Run `$CTRL api POST /api/v1/auth/login --body '{"password":"bad"}' --state ...` -> HTTP `401` (`Invalid credentials`); `$CTRL api GET /api/v1/auth/status --state ...` -> `{"authMode":"password","authenticated":false}`.
  - Run `$CTRL api GET /api/v1/files --token tok-123 --state /tmp/folio-verify-auth-check/state.json` -> HTTP `200` with `files.length >= 1`.
  - UI: `$CTRL browser start --state ...`, `$CTRL browser open / --viewport 1440x900 --state ...` shows heading `Sign in to Folio`. Run `$CTRL browser fill --placeholder "Enter password" --value "secret-pass" --state ...` and `$CTRL browser click --role button --name "Sign in" --state ...` -> heading `Portfolio Overview`; `$CTRL browser click --role button --name "Sign out" --state ...` -> back to `Sign in to Folio`.
  - Clean up: `$CTRL cleanup --state /tmp/folio-verify-auth-check/state.json`.
- **Verify file-watcher auto-reload.** On a running `AUTH_MODE=none` instance, read initial `revision` via `$CTRL api GET /api/v1/files`, change the content of the disposable copy (e.g. `sed -i 's#<name>iShares MSCI North America UCITS ETF</name>#<name>iShares MSCI North America UCITS ETF X</name>#' "$DATA_DIR/sample.xml"`), wait 1.5s for the debounced `WatchService`, and re-run `$CTRL api GET /api/v1/files`. `revision` increments by 1 without restarting the server and the holdings show the new name. A bare `touch` leaves `revision` unchanged (same content hash).
- **Verify EoD refresh endpoint.** Run `$CTRL api POST /api/v1/files/sample/quotes/refresh`. Returns HTTP `200` with `fileId`, `revision`, `updatedSecurities`, `failedSecurities`, `skippedSecurities`, `saved`, `durationMs`, `errors[]`, `missingCredentials`; `saved` is `true` (and `revision` bumps) only when at least one security got new prices; any save writes via sibling `.tmp` + `fsync` + atomic move and never leaves leftover `.folio.tmp` files in `FOLIO_DATA_DIR`.

## Gotchas

- External changes reach an open tab within ~15 s (next files poll) or on focus, not instantly; there is no push channel. A file that no longer parses keeps serving the last loaded state; `/notices` (Alerts) shows a `file-unreadable` warning (`“<file>” cannot be read`) until the file loads again, and writes answer `409 file-unreadable` instead of `file-changed`. Restoring a backup from Folio is refused while the disk file differs from the loaded state, so repair or replace the file on disk.
- ECB exchange rates live outside the portfolio file (like PP's workspace): `<dataDir>/exchange-rates/ecb_exchange_rates.pb`. Without it PP core falls back to one fixed 2015 rate per currency, so a foreign-currency holding's EUR value is wrong. Check the startup log line `ECB exchange rates updated` and that the file exists. On a first start (no file yet) Folio waits for that download (at most 10 s) before it listens, so the first reads already use ECB rates; with the file present the download runs in the background and only recent rates can change. Each update drops cached reports, including ones still being computed while it lands.

- `POST /api/v1/files/{id}/quotes/refresh` makes live outbound HTTP calls to configured Portfolio Performance quote feeds (e.g. Yahoo Finance) unless offline or mocked; in air-gapped environments individual security feeds may report `failed > 0` while still returning a valid HTTP `200` refresh report.
- `control-folio launch` sets `FOLIO_QUOTE_REFRESH_ENABLED=false`, so the nightly scheduler never runs in a verification instance.
- `browser fill --name "Password"` does not find the login field (it has a `<label>`, no `aria-label`); use `--placeholder "Enter password"`.
- In the cloud container all quote/ECB hosts are blocked: expect `updatedSecurities: 0`, `failedSecurities: 15`, `saved: false`, and the button ends on `Quotes: 15 failed`.
- Behind an external auth proxy that answers 401 for data but lets `/api/v1/auth/status` through, the app reloads once and then shows the `Session expired` card (the reload cooldown is 15 s and is not reset by a successful status call).
- Never edit, `touch` or `quotes/refresh` against the repository's `fixtures/` directory directly — always run against the disposable copy created by `control-folio launch` in `/tmp/folio-verify-*`.
- Repeated clicks on Refresh EoD quotes send one request: a `Button` with `busy` drops a repeat press within 500 ms, before `busy` is rendered, and ignores presses while busy.
