# First start (no portfolio file)

When `FOLIO_DATA_DIR` holds no `*.portfolio` / `*.xml`, the web UI shows a full-screen welcome instead of the app shell (`components/layout/WelcomeScreen.tsx`). The backend starts normally: `GET /files` is empty, every file route answers `404 file-not-found`, MCP `folio_list_files` is empty.

## Sub-features

- `first-start-import` drops (or chooses) a Portfolio Performance file onto the drop zone: `POST /api/v1/files/import` copies it into the data folder, then the app opens it. Errors (not a PP file, encrypted, name taken, read-only) show inline under the drop zone.
- `first-start-create` "Neues Portfolio anlegen": name, base currency, optional depot and cash account (prefilled `Depot` / `Verrechnungskonto`, empty skips them). `POST /api/v1/files`, then one changeset `account.create` + `depot.create` with the account as reference account; the app opens the new file.
- `first-start-folder` a file put into the data folder by hand appears without reload (file watcher; the files query refetches on the next focus/stale cycle).

## How to get to it (user POV)

- Start Folio with an empty data directory and open it in the browser.

## Driving it with control-folio

- Start a disposable container with an empty data dir (`docker run -p 127.0.0.1:8811:8080 -v /tmp/folio-verify-$RUN_ID:/data folio:<tag>`), open `/` at `375x812`: heading `Willkommen bei Folio`, drop zone `Portfolio-Performance-Datei importieren`, form `Neues Portfolio anlegen`.
- Import: set `fixtures/sample.xml` on the hidden file input; the overview of `sample` appears, `/activity` lists `FILE_IMPORTED`, the file is in the data dir.
- Create: in a second empty dir, submit the form with defaults; the overview of `portfolio` appears, `GET /files/portfolio/accounts` lists `Verrechnungskonto` and `Depot` (reference account set).

## Gotchas

- Encrypted files are not taken without their password in `FOLIO_FILE_PASSWORDS` (Folio never stores file passwords itself); the error says how to proceed.
- Once one file exists, the welcome screen is gone; adding a second file from the UI is not offered yet (API/MCP only).
