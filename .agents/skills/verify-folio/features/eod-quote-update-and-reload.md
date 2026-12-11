# EoD Quote Update, Auth, and File-Watcher Reload

Folio supports manual and scheduled End-of-Day quote refreshes backed by atomic conflict-guarded saves (`mtime` + SHA-256 guard, `.tmp` -> `fsync` -> atomic rename), automatic file-watcher reload on external edits, and optional password / Bearer token authentication.

## Sub-features

- `eod-quote-refresh` triggers an EoD refresh via the header `Refresh EoD quotes` button or `POST /api/v1/files/{id}/quotes/refresh`.
- `file-watcher-auto-reload` detects external edits in `FOLIO_DATA_DIR`, reloads the portfolio under a write lock, and increments `revision` in `GET /api/v1/files`.
- `auth-password-and-bearer` enforces `AUTH_MODE=password` (`401` unauthenticated, `POST /api/v1/auth/login` HTTP-only cookie, `Authorization: Bearer <token>`, `POST /api/v1/auth/logout`).

## How to get to it (user POV)

- Desktop header: click `Refresh EoD quotes` (or Mobile `Filters` drawer).
- Auth login screen: automatically shown at `/` when `AUTH_MODE=password` and the user is unauthenticated.
- API: `POST /api/v1/files/{id}/quotes/refresh`, `GET /api/v1/auth/status`, `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/files`.

## Driving it with control-folio

Preconditions:

- Folio is launched against a disposable fixture copy via `control-folio launch` (never against a real user directory).

- **Verify password & Bearer auth.** Launch an auth-enabled instance: `$CTRL launch --run-id auth-check --auth-mode password --password secret-pass --api-tokens tok-123`.
  - Run `$CTRL api GET /api/v1/files --state /tmp/folio-verify-auth-check/state.json` -> HTTP `401` (`application/problem+json`).
  - Run `$CTRL api POST /api/v1/auth/login --body '{"password":"secret-pass"}' --state /tmp/folio-verify-auth-check/state.json` -> HTTP `200` with `Set-Cookie: folio_session=...`.
  - Run `$CTRL api GET /api/v1/files --token tok-123 --state /tmp/folio-verify-auth-check/state.json` -> HTTP `200` with `files.length >= 1`.
  - Clean up: `$CTRL cleanup --state /tmp/folio-verify-auth-check/state.json`.
- **Verify file-watcher auto-reload.** On a running `AUTH_MODE=none` instance, read initial `revision` via `$CTRL api GET /api/v1/files`, touch the disposable copy (`touch "$DATA_DIR/sample.xml"`), wait 1.5s for the debounced `WatchService`, and re-run `$CTRL api GET /api/v1/files`. `revision` increments cleanly without restarting the server.
- **Verify EoD refresh endpoint.** Run `$CTRL api POST /api/v1/files/sample/quotes/refresh`. Returns HTTP `200` JSON summarizing updated/failed securities; any save writes via sibling `.tmp` + `fsync` + atomic move and never leaves leftover `.folio.tmp` files in `FOLIO_DATA_DIR`.

## Gotchas

- ECB exchange rates live outside the portfolio file (like PP's workspace): `<dataDir>/exchange-rates/ecb_exchange_rates.pb`. Without it PP core falls back to one fixed 2015 rate per currency, so a foreign-currency holding's EUR value is wrong. Check the startup log line `ECB exchange rates updated` and that the file exists.

- `POST /api/v1/files/{id}/quotes/refresh` makes live outbound HTTP calls to configured Portfolio Performance quote feeds (e.g. Yahoo Finance) unless offline or mocked; in air-gapped environments individual security feeds may report `failed > 0` while still returning a valid HTTP `200` refresh report.
- Never run `touch` or `quotes/refresh` against the repository's `fixtures/` directory directly — always run against the disposable copy created by `control-folio launch` in `/tmp/folio-verify-*`.
