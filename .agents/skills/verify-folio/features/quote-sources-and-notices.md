# Quote Sources & Notices

PP core fetches every price; Folio only supplies the credentials some of PP's quote sources need: the Portfolio Performance account (feed `PP`) and API keys (EODHD, Alpha Vantage, Finnhub, Twelve Data, Leeway, Sifting, Nasdaq Data Link (Quandl), CoinGecko, DivvyDiary). Anything still missing shows up as a persistent notice until it is fixed.

## Sub-features

- `quote-sources-page` (Settings → `Quote sources`, `/settings?tab=quote-sources`; the old `/quote-sources` redirects there): PP account block (status, sign-in in two steps, check, sign out), API key list (rows are table rows with role `button`, named by provider, a tap opens the key dialog; warning mark = used but missing, check = stored, red mark = stored but rejected, blank = unused; masked `••••1234` hint; the key field is a password input; a failed key check shows `Key rejected` and below it the provider's raw answer, masked, in a small copyable `ErrorDetail`), and where the desktop prefs file lives per OS. The key dialog is a `BottomSheet`: a bottom sheet on phones (swipe down to close unless a save/clear is running) and a centered fixed-width dialog from `md`; its footer holds Cancel + Save and `Remove key` sits below the form in the sheet body.
- `closing-prices` (top of the same tab): where closing prices come from, `Last loaded` with the number of updated and failed securities, `Next download` (or that the nightly one is off), and how many securities get no new prices with `View` to the filtered securities list.
- `live-quotes-switch` (section `Live quotes` on the same tab): says that closing prices come from the source set for each security and are saved, and live quotes are asked for only while Folio is open and never saved. Off: `GET /api/v1/files/{id}/live` answers `off` and all views show closing prices. A row under `Without live quote` opens the security, where `Source for closing prices` and `Source for live quote` are set.
- `live-quotes-yahoo` below that list: `Get live quotes from Yahoo (5)` opens the same sheet as the [overview's offer](dashboard-overview.md), also after `No thanks`. It writes `latestFeed: YAHOO` (`instrument.update`, one change set, undoable by backup); the source of the closing prices stays. A ticker goes to Yahoo only after the confirmation. Left as they are: tickers Yahoo does not know, another currency, or a price more than twice or less than half the last close.
- `prefs-import`: upload of the desktop `name.abuchen.portfolio.ui.prefs` (secondary button `Import PP preferences` in the `Take over from Portfolio Performance` section below the key list; hidden file input, so drive it via the API) or the same file in the data dir / `FOLIO_PP_PREFS_FILE`, imported at start when its hash changed. Only known keys are taken; a file without one is rejected (`422`); a malformed multipart body is `400` (`Malformed multipart/form-data body.`). `PUT /quote-sources/{id}/keys` is all or nothing: one unknown key name rejects the request (`422 quote-source-unknown`) and changes no stored key. Each source has a `version` (a counter per source); the key dialog sends it back as `expectedVersion` (PUT body, `?expectedVersion=` on DELETE), so a key changed elsewhere since answers `409 keys-changed` (dialog: "The keys were changed elsewhere in the meantime." + `Reload`) instead of being overwritten. Without `expectedVersion` the last write wins.
- `pp-login`: `POST /quote-sources/pp/login` returns PP's authorize URL (PKCE, PP's own OAuth client); the browser lands on `http://localhost:4996x/success?code&state` (error page), the user pastes that address, Folio replays only `code`/`state` against PP's callback server inside the container. Token: `<dataDir>/quote-sources/pp-token` (PP format). Daily check refreshes the token; a rejected token turns the notice red (`quote-source-expired`). A failed sign-in shows only the translated sentence (`pp-login-failed`); PP's own reason stays in the server log and in the problem body (`params.reason`, `detail`).
- `refresh-gate`: quote refresh does not ask a historical or latest feed whose source lacks credentials (`missingCredentials` in the result) and records per-feed failures for `quote-refresh-failed` notices.
- `search-source-failed`: a search source with a stored key whose last 3 lookups in a row failed shows up as a warning until a lookup works again or its key changes; sources without a key never do.
- `alerts` (`/notices`, nav "Alerts"/"Meldungen" in the pinned sidebar footer): tabs Warnings (state-derived, rows open a sheet with affected securities in `ErrorDetail`) and Errors (`errorLog`: unexpected failures with stack trace, "Done"/"All done"). Sidebar count is orange, red while errors are open, and is part of the accessible names (`Alerts (1)`; the tabs carry the count as a badge, accessible names `Warnings 1` / `Errors 0`); collapsed sidebar and mobile menu button show a dot. Each affected security of the open file has `Check quote source`, which opens its `Quotes` tab.

## How to get to it (user POV)

- Sidebar / mobile drawer, pinned footer: `Alerts` / `Meldungen` (`/notices`) and `Settings` / `Einstellungen` → tab `Quote sources` / `Kursquellen`.
- A warning row in Alerts links to the quote sources tab when a login or key is missing.
- API: `GET /api/v1/notices`, `GET /api/v1/quote-sources`, `PUT|DELETE /api/v1/quote-sources/{id}/keys`, `POST /api/v1/quote-sources/import-prefs`, `POST /api/v1/quote-sources/pp/{login,login/complete,check,logout}`.
- MCP: `folio_list_notices`.

## Driving it with control-folio

Preconditions:

- Folio is launched against a disposable copy of `fixtures/` via `control-folio launch`, `control-folio doctor` reports `ok: true`, and headless Chrome runs via `control-folio browser start`.

- **No notice on the fixture.** Run `$CTRL api GET /api/v1/notices`. `sample.xml` uses PP sample symbols only, so the list is empty and the sidebar shows no badge.
- **Missing-source notice.** Change one PP ticker (e.g. `IQQY.DE` → `IQQY.XX`) in the disposable copy, wait for the auto-reload, run `$CTRL api GET /api/v1/notices`. It returns `quote-source-missing:PP` with count 1, `items` naming the security and the message `1 security uses Portfolio Performance without a login…`; the row's sheet lists it; `$CTRL browser open /notices --viewport 1440x900` shows it under the `Warnings 1` tab, the sidebar link reads `Alerts (1)`.
- **Prefs import.** Upload a prefs file containing `EOD_HISTORICAL_DATA_API_KEY=x` to `POST /api/v1/quote-sources/import-prefs`. Raw body or multipart field `file` both work. Returns `{"imported": ["EODHISTORICALDATA"], "keys": 1}`; a file without known keys is `422`; open `/settings?tab=quote-sources`, the EODHD row shows `••••1234`.
- **Key dialog.** `$CTRL browser click --role button --name "EODHD"`, `$CTRL browser fill --name "API key" --value "fake-key-9999"`, `$CTRL browser click --role button --name "Save"`; `GET /api/v1/quote-sources` shows hint `••••9999` and a bumped `version`. A `PUT .../keys` with a stale `expectedVersion` is `409`, an unknown source `422 quote-source-unknown`. `grep fake-key <dataDir>/logs/folio.log` finds nothing.
- **Phone key sheet.** Open `/settings?tab=quote-sources` with `--viewport 375x812`, click the `EODHD` row (`$CTRL browser click --role button --name "EODHD"`): the `EODHD` dialog is anchored to the bottom edge (measure after its entrance animation, e.g. `browser eval` awaiting `Promise.all(dialog.getAnimations().map(a => a.finished))`, since headless Chrome leaves it at frame 0 between commands; then `rect.bottom === innerHeight`, `rect.top > 0`, full viewport width) instead of centered; `$CTRL audit-ui` adds no touch-target or overflow findings (only the pre-existing sidebar group warnings). On `1440x900` the same row opens a centered 28rem dialog. Swiping down from the sheet closes it when no save is running.
- **Proof.** `$CTRL browser screenshot --path "$EVIDENCE_DIR/quote-sources.png"` on the quote sources tab and `"$EVIDENCE_DIR/alerts.png"` on `/notices`.

## Gotchas

- `FOLIO_READ_ONLY=true` blocks key save/remove, the prefs import and PP login/logout (`403 read-only`); the buttons show disabled with the reason as tooltip. Key checks stay available.
- A `file-unreadable` warning (portfolio file broken by an external edit) also lands here; it clears itself once the file loads again.

- Never test with real API keys in screenshots.
- Never run the PP login against a real account in automated checks; the login can only be driven up to the authorize URL.
- A double click on Save or Check in the key dialog sends one request; Enter in a key field submits through Save and shares its repeat guard.
- Provider errors often echo the request URL with the key (EODHD `?api_token=`). Every such text (log lines of key checks and refreshes, what PP core prints to the console itself, refresh `errors[]`, notices) is masked to `••••1234` via `QuoteSourceCatalog.redact`; check with `grep` on `<dataDir>/logs/folio.log` that a fake key never appears in full.
- `errors.json` entries without `id` or `type` (hand-edited or damaged file) are dropped on load, so the Errors tab never crashes on them.
- The API key table's status icon has its own column (provider names align with their header); alert hints wrap at word boundaries; the Warnings/Errors lists have no empty header bar.
