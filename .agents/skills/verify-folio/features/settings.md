# Settings

`/settings` (nav `Settings` / `Einstellungen` in the pinned sidebar footer) holds everything that configures the app instead of showing the portfolio. Three page tabs, selected via `?tab=`: `General` (default), `Quote sources` (`quote-sources`) and `Rules` (`rules`).

## Sub-features

- `settings-general-appearance` (section `Appearance`): theme (`System` / `Light` / `Dark` segmented control, label `Theme`; also ⋯ → `Theme` on every page; `System`, the default, follows the device while the page is open) and language (`Deutsch` / `English`, label `Language`). Both are device preferences (localStorage) and apply at once. The sheet from ⋯ is titled `Theme`, like its entry.
- `settings-general-reporting` (section `Reports`): default reporting currency (`Reporting currency` select, hint names the file's base currency); every view converts into it on the backend.
- `settings-quote-sources`: PP account login and API keys, see [`quote-sources-and-notices.md`](quote-sources-and-notices.md).
- `settings-live-quotes` (section `Live quotes` / `Live-Kurse` on the `Quote sources` tab): switch `On` / `Off`, saved at once for all files and devices, and while it is on, the button `N without live quote` opens a sheet with each held security and its reason (`Get live quotes from Yahoo (N)` beside it when Yahoo can help). See [`quote-sources-and-notices.md`](quote-sources-and-notices.md).
- `settings-rules`: the accounting rules Markdown of the selected file (`<dataDir>/<fileId>.accounting.md`, read by agents via `folio_get_accounting_rules` or the MCP resource `folio://files/{fileId}/accounting-rules`; `folio://accounting-rules` only serves global rules / the starter template) with `Preview | Edit` (a `Rules` group) and `Copy`, and while editing or with unsaved changes the bar of every mask (`MaskFooter`: at the bottom, on phones fixed to the screen) with `Discard` (only with unsaved changes) left of `Save` (disabled until the draft differs, never moves); badges `Starter template` / `Custom rules` / `Rules for all files` (from `<dataDir>/accounting-rules.md`; saving creates rules for this file alone) and `Unsaved`. Rules always belong to the selected file; Settings has no file switcher, so choose the file on a portfolio page first. Read-only in Demo Mode / `FOLIO_READ_ONLY=true` (no `Preview | Edit` control and no bar, preview only; the quote-source controls that change something are disabled with the reason as tooltip and their API calls answer `403`; checking a login or key stays available, the Yahoo offer is not shown). An empty text cannot be saved (`Save` disabled, the bar says why). In read-only mode a notice says so and the invitation to edit is left out. After a conflict the badge describes the rules saved elsewhere, the draft stays.

## How to get to it (user POV)

- Desktop sidebar or mobile drawer, pinned footer: `Settings`.
- Direct links: `/settings`, `/settings?tab=quote-sources`, `/settings?tab=rules`; `/quote-sources` redirects to the quote sources tab.
- API: `GET|PUT /api/v1/files/{id}/accounting-rules` (rules); theme, language and currency are client-side only.

## Driving it with control-folio

Preconditions:

- Folio is launched against a disposable copy of `fixtures/` via `control-folio launch`, `control-folio doctor` reports `ok: true`, and headless Chrome runs via `control-folio browser start`.

- **Open Settings.** `$CTRL browser open /settings --viewport 1440x900` and `$CTRL browser audit`. `heading` is `"Settings"`, `errors` is `[]`, and `$CTRL browser snapshot --aria --path "$EVIDENCE_DIR/settings.aria.txt"` lists the tabs `General`, `Quote sources`, `Rules`.
- **Theme.** `$CTRL browser click --role button --name "Light"` (segmented control option, `aria-pressed`), then `$CTRL browser audit`: `themeClass` is `"light"`. Switch back with `"Dark"`. `System` and a device that changes its theme: `./verify e2e --only /settings` (`checkTheme`).
- **Language.** `$CTRL browser click --role button --name "Deutsch"`, then `audit`: `heading` is `"Einstellungen"`. Switch back with `"English"`.
- **Currency.** Choose `USD` in the `Reporting currency` select, open `/`: the Overview totals are in USD (compare `$CTRL api GET "/api/v1/files/sample/overview?currency=USD"`).
- **Rules.** Open `/settings?tab=rules` (badge `Starter template`, API `version: "default"`), `$CTRL browser click --role button --name "Edit"` (`Save` appears, disabled), `$CTRL browser fill --role textbox --name "Rules" --value "# Test rules"` (badge `Unsaved`, `Discard` appears), click `Save`: `Accounting rules saved.`, badge `Custom rules`; `$CTRL api GET /api/v1/files/<selected file>/accounting-rules` returns the new text with `source: "file"` and a hash `version`.
- **Rules conflict (#317).** Open the rules tab in two pages (Playwright: two pages, one context), edit in both, save in A (`Accounting rules saved.`), then save in B: B shows a warning "The rules were changed elsewhere meanwhile." with `Reload` (it says that the text is discarded) and `Save anyway`, the file keeps A's text. `Reload` drops B's draft and shows A's text; a save after that succeeds. `Save anyway` sends no `expectedVersion` and overwrites A's text. API: `PUT` with a stale `expectedVersion` answers `409`, `code: "rules-changed"`, `params.version` = the current version; an edit of the `.md` on disk is a conflict too.
- **Mobile.** Repeat `open` + `audit` at `375x812`: `horizontalOverflow` is `false`, tabs fill the width, do not truncate their labels and swipe.
- **Proof.** `$CTRL browser screenshot --path "$EVIDENCE_DIR/settings-<tab>.png"` per tab.

## Gotchas

- `Rules` names the page tab, the `Preview | Edit` group and the textarea: pass `--role tab` for the page tab and `--role textbox` for the textarea; the group is not clickable itself, click its buttons `Preview` / `Edit`.
- Segmented control options are buttons with `aria-pressed` inside a `group` named after the setting; if a name is ambiguous, check the ARIA snapshot (`$CTRL browser snapshot --aria --path <file>`).
- Theme and language persist per device in localStorage, the reporting currency per device and portfolio file; a fresh headless profile always starts with the defaults.
- An unsaved rules draft (and the Preview/Edit mode) is kept per file in session storage, so switching Settings tabs or pages does not drop it; Save or Discard clears it.
- Every save of the rules is an entry `Accounting rules changed` in the Log.
- The rules preview hides HTML comments (the starter template's per-section notes); Edit shows them.
- Saves carry the rules `version` the draft started from: if another tab or agent saved meanwhile, the save answers `409 rules-changed` and the tab shows `The rules were changed elsewhere meanwhile.` with `Reload` (drops the draft) and `Save anyway` (overwrites). API/MCP clients without `expectedVersion` keep last-write-wins. An edit of the `.md` file on disk moves the version too (it is a content hash; the starter template is `default` in every language).
- A stored reporting currency the file no longer offers, or one the server rejects as unknown (`currency-unknown`, e.g. a hand-edited `XXX`), falls back to the file's base currency; the API never returns totals labelled with a currency it could not convert to.
- Switching tabs replaces the history entry (`?tab=` is for deep links): browser Back leaves Settings from any tab, like every other tabbed page.
- The theme (the saved choice, else the device's) is applied by an inline script in `index.html` before the first paint (class and `theme-color`), so a reload never flashes the other one.
- Until 0.3 the theme was stored on every visit, chosen or not, so a browser that used Folio before starts with its last theme, not with `System`.
- The splash screen of the installed app takes its colour from the web manifest, which knows only one: it stays dark.
