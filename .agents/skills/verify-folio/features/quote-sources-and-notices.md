# Quote Sources & Notices

PP core fetches every price; Folio only supplies the credentials some of PP's quote sources need: the Portfolio Performance account (feed `PP`) and API keys (EODHD, Alpha Vantage, Finnhub, Twelve Data, Leeway, Sifting, Quandl, CoinGecko, DivvyDiary). Anything still missing shows up as a persistent notice until it is fixed.

## Sub-features

- `quote-sources-page` (`/quote-sources`): PP account block (status, sign-in in two steps, check, sign out), API key list (warning mark = used but missing, check = stored, masked `••••1234` hint), and where the desktop prefs file lives per OS.
- `prefs-import`: upload of the desktop `name.abuchen.portfolio.ui.prefs` (header button) or the same file in the data dir / `FOLIO_PP_PREFS_FILE`, imported at start when its hash changed. Only known keys are taken; a file without one is rejected (`422`).
- `pp-login`: `POST /quote-sources/pp/login` returns PP's authorize URL (PKCE, PP's own OAuth client); the browser lands on `http://localhost:4996x/success?code&state` (error page), the user pastes that address, Folio replays only `code`/`state` against PP's callback server inside the container. Token: `<dataDir>/quote-sources/pp-token` (PP format). Daily check refreshes the token; a rejected token turns the notice red (`quote-source-expired`).
- `refresh-gate`: quote refresh skips securities whose source lacks credentials (`missingCredentials` in the result) and records per-feed failures for `quote-refresh-failed` notices.
- `alerts` (`/notices`, nav "Alerts"/"Meldungen", bottom group): tabs Warnings (state-derived, rows open a sheet with affected securities in `ErrorDetail`) and Errors (`errorLog`: unexpected failures with stack trace, "Done"/"All done"). Sidebar count is orange, red while errors are open; collapsed sidebar and mobile menu button show a dot.

## How to get to it (user POV)

- Sidebar / mobile menu, bottom group: `Notices` / `Hinweise`, `Quote sources` / `Kursquellen`.
- API: `GET /api/v1/notices`, `GET /api/v1/quote-sources`, `PUT|DELETE /api/v1/quote-sources/{id}/keys`, `POST /api/v1/quote-sources/import-prefs`, `POST /api/v1/quote-sources/pp/{login,login/complete,check,logout}`.
- MCP: `folio_list_notices`.

## Verifying

- Fixture `sample.xml` uses PP sample symbols only (no login needed, no notice). Change one PP ticker (e.g. `IQQY.DE` → `IQQY.XX`) in the disposable copy to see `quote-source-missing:PP` with count 1 and the orange badge.
- Upload a prefs file containing `EOD_HISTORICAL_DATA_API_KEY=x` → `imported: ["EODHISTORICALDATA"]`, the list shows `••••` hint. Never test with real keys in screenshots.
- Never run the PP login against a real account in automated checks.
