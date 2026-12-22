# First start (no portfolio file)

When `FOLIO_DATA_DIR` holds no `*.portfolio` / `*.xml`, the web UI shows a full-screen welcome instead of the app shell (`components/layout/WelcomeScreen.tsx`). The backend starts normally: `GET /files` is empty, every file route answers `404`, MCP `folio_list_files` is empty.

## Sub-features

- `first-start-import` drops (or chooses via `Choose file`) a Portfolio Performance file (`.portfolio` / `.xml`, first file only) onto the `Import a Portfolio Performance file` zone: `POST /api/v1/files/import` copies it into the data folder (name sanitised, e.g. `My Depot (2).xml` -> `My Depot 2.xml`), then the app opens it. An encrypted file asks for its password under the drop zone and goes on with it. Errors (not a PP file, wrong password, name taken, read-only, too large) show inline in the drop-zone card.
- `first-start-create` `Start a new portfolio`: `Name`, `Base currency` (12 currencies, default EUR), optional `Depot` and `Cash account` (prefilled with the localized defaults, e.g. `Depot` / `Cash account` in English, `Depot` / `Konto` in German; empty skips them), `Create` (disabled while the name is blank). `POST /api/v1/files` creates `<Name>.portfolio`, then one changeset `account.create` + `depot.create` with the account as reference account; the app opens the new file.
- `first-start-folder` a file put into the data folder by hand is listed by `GET /files` right away (file watcher); the open welcome screen switches on the next files poll (every 15 s, or at once on window focus). Footer hint: `Files placed in the data directory appear automatically.`

## How to get to it (user POV)

- Start Folio with an empty data directory and open it in the browser (in password mode the login screen comes first).
- API: `GET /api/v1/files`, `POST /api/v1/files/import` (multipart), `POST /api/v1/files`.

## Driving it with control-folio

Preconditions:

- `control-folio launch` always copies the fixtures, so empty the disposable data dir of the running instance: `$CTRL launch --run-id fs1`, then `rm -f /tmp/folio-verify-fs1/data/*.xml /tmp/folio-verify-fs1/data/*.portfolio` and wait ~1.5 s (the watcher drops the file). Use `--state /tmp/folio-verify-fs1/state.json` on every command.

- **Empty state.** `$CTRL api GET /api/v1/files` -> `files: []`; `$CTRL api GET /api/v1/files/sample/overview` -> `404`. `$CTRL browser start`, `$CTRL browser open / --viewport 375x812`, `$CTRL browser snapshot --aria --path <out>`: heading `Welcome to Folio`, button `Choose file`, heading `Start a new portfolio`, textboxes `Name`, `Depot`, `Cash account`, combobox `Base currency`, button `Create` (English browser locale).
- **Create.** `$CTRL browser click --role button --name "Create"` with the defaults -> heading `Portfolio Overview` (at `375x812` that page `h1` is hidden and the visible heading is `Overview` in the top bar); the data dir holds `Portfolio.portfolio`; `$CTRL api GET /api/v1/files/portfolio/accounts` lists depot `Depot` with `referenceAccountUuid` = the uuid of account `Cash account`.
- **Import.** Empty the data dir again (`rm -f .../data/*.portfolio`), reopen `/`. The harness has no file-upload command, so feed the hidden input through `browser eval`: build `window.__b` from `base64 -w0 fixtures/sample.xml` in chunks of ~100 kB (one eval each; a single eval hits the shell's argument limit), then `new File([bytes], 'sample.xml')`, assign it to `input[type=file]` via `DataTransfer` and dispatch `change`. Heading becomes `Portfolio Overview`, `sample.xml` is in the data dir, and `/activity` lists `Imported sample.xml (4 accounts, 2 depots, 15 securities)` from `web-ui`.
- **Cleanup.** `$CTRL cleanup --state /tmp/folio-verify-fs1/state.json`.

## Gotchas

- After a restart a password protected file is locked again (Folio stores no file passwords, except those given in `FOLIO_FILE_PASSWORDS`). When no other file is open, the welcome screen shows its name with a password field above the import card. Is another file open, see `file-locked-screen` in [files-management.md](files-management.md).
- Once one file exists, the welcome screen is gone; further files are added in the Files mask (`/data/files`, `New file`, see `files-management.md`).
- Create is two calls (create file, then changeset): if the changeset fails, the empty file already exists. Pressing Create again with the same name and currency only applies depot/account to that file (no `file-exists`); after a reload or a name change the empty file stays and opens normally.
- File ids keep non-ASCII letters transliterated (`Ölfeld-Ä` -> `oelfeld-ae`, `Café` -> `cafe`); files whose id changed with this rule get their activity log, backups and rules moved to the new id at startup.
- A failing `GET /files` shows an error in the app shell, not the welcome screen.
- A rejected upload's `detail` is just `Not a readable Portfolio Performance file.` (PP's XStream dump goes to the server log); the password-protected message names the uploaded file as picked, not the sanitised target name.
- Parallel `POST /files` (or import) with one name, even differing only in case or format, create exactly one file; the others answer 409 `file-exists`. The final name check and the move into the data folder run as one step. A double click on Create sends one request (Button repeat guard).
- A name typed with its extension (`Depot.portfolio`, `Depot.xml`) creates `Depot.<ext>`; the extension picks the format instead of being doubled.
- While the file list loads, only the neutral splash shows; the shell appears once files are known, so a first start goes straight to the Welcome screen without flashing sidebar and skeleton. Long unbroken words in error cards wrap inside the card.
