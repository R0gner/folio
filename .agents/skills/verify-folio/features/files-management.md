# Files Management

The "Files" / "Dateien" mask (`/data/files`) lists the portfolio files in Folio's data folder. No view lists files (the header switcher appears only from two files on), so the mask has its own entry in the "Manage" / "Verwaltung" sidebar section. It is hidden in read-only and demo mode.

## Sub-features

- `files-list` lists files by name with base currency, number of bookings and an accent `Active` / `Aktiv` badge on the currently active portfolio. From 1024 px the list sits left and the editor right; below that, one pane at a time.
- `file-detail` shows counts (securities, accounts, depots, bookings, backups), last modified date, active/inactive status and an `Encrypted` badge. `Switch to` / `Wechseln` (inactive files only) and `Download` / `Herunterladen` live in the `EditorPane` header (stacking below the full-width filename and subtitle on narrow mobile screens, inline on desktop) so they remain usable in read-only and demo mode. The base currency can change only while the file has no bookings (`file.update`).
- `file-unlock`: a password protected file nobody has opened since Folio started shows with a lock and `Locked` / `Gesperrt`; its pane has the field `Password of the file` / `Passwort der Datei`, `Open` / `Öffnen`, `Download` (the file as it is, encrypted) and `Delete` (the same dialog as for other files, without the numbers nobody can read). The same field opens it from the file switcher (desktop: a dialog; phone: the next level of the filter sheet), the `file-locked` alert and the welcome screen. Opening switches to the file and opens it for every browser until Folio restarts. A wrong password shows at the field; after five in a row each further try waits a minute. Works in read-only mode (switcher, alert, deep link). A password set, changed or removed in PP desktop applies at once.
- `file-locked-screen`: when the file used last (this tab's, else the device's) is locked, after a restart of Folio or because its password changed while it was shown, Folio asks for its password on a page of its own instead of showing another file. `Use another file` / `Andere Datei verwenden` lists the others; one tap opens its overview.
- `file-delete` provides a proportional 2-stage safe deletion flow (`DELETE /api/v1/files/{id}`):
  - Empty files (0 bookings, 0 securities, 0 backups/snapshots, no custom per-file rules — default depot and cash account still count as empty) delete through a compact 1-click `ConfirmDialog` (`tone="danger"`, `dangerSolid` confirm, `secondary` cancel) with a summary card.
  - Non-empty files (or files with backups/custom rules) open a responsive `BottomSheet` (centered dialog on desktop, bottom sheet on mobile) with a summary card (`5 cash accounts · 2 depots`, `3 backups · 2 daily`), a one-click `Download first` link, a `<Switch>` (default OFF) to also permanently delete all snapshots, daily backups, and per-file accounting rules, and an exact filename confirmation input gate.
  - With `deleteBackups=false` (default), Folio takes a final `fsync`-backed pre-delete snapshot and archives snapshots, daily backups, and `<fileId>.accounting.md` into `<dataDir>/backups/_deleted/<fileId>-<timestamp>/`. `audit/<fileId>.jsonl` is always kept with a final `FILE_DELETED` entry.
  - Deleting the active file automatically switches to the next remaining file, resets depot/category filters, and clears browser storage/query caches for the deleted file; deleting the last file transitions cleanly to `WelcomeScreen`.
- `file-new` (`/data/files/new`) imports a Portfolio Performance file (`.portfolio`/`.xml`, `POST /files/import`) or creates an empty one with base currency and optional first depot and account atomically (`POST /files` with optional `accountName`/`depotName`, leaving 0 pre-write snapshots). What was typed for an empty file is a draft: it survives Back, `Cancel` discards it. The new file opens.

## How to get to it (user POV)

- Sidebar: `Manage` / `Verwaltung` → `Files` / `Dateien`.
- Deep links: `/data/files/{id}` and `/data/files/new`.

## Driving it with control-folio

Preconditions: Folio is launched via `control-folio launch` on a disposable fixture copy, and the browser is started.

- **Detail.** Open `/data/files/sample --viewport 1440x900`. The counts (including `Backups`) match `GET /files` and `GET /files/sample/backups`. `Download` delivers `sample.xml`. On a second inactive file, `Switch to` activates it and navigates to `/`.
- **New.** Press `New file`, enter `Zweite Datei`, press `Create`. The URL becomes `/data/files/zweite-datei`, the header switcher appears, and the new file is active with one depot and one account.
- **Base currency.** On the new, empty file change `Base currency` to `USD` and save; `GET /files` shows USD. On `sample` the field is disabled.
- **Delete empty file (Stage 1).** On a freshly created empty file (no bookings, no securities, no backups, no custom rules), press `Delete` in the footer: a compact `ConfirmDialog` opens with `Delete file` immediately enabled. Confirming removes the file and switches back to the remaining file with a snackbar confirmation.
- **Delete productive file (Stage 2).** On `sample`, press `Delete` in the footer: the delete dialog shows counts, `Download first`, the backup `<Switch>` (default OFF), and the filename input gate. `Delete permanently` stays disabled until `sample.xml` is typed verbatim. Confirming removes `sample.xml`, archives a final pre-delete snapshot under `backups/_deleted/sample-*/`, appends `FILE_DELETED` to `audit/sample.jsonl`, and transitions to `WelcomeScreen` if no files remain.
- **Locked file.** `backend/build/install/folio-backend/bin/folio-fixtures edge-basic --out <dataDir>/protected.portfolio --password secret` puts one into the running instance. Choose it in the switcher, enter `nope`, then `secret`: the file becomes the active one and `GET /files` has it under `files`, no longer under `locked`. Write the file again with another password: it is locked again. `node frontend/scripts/e2e-smoke.mjs --only /data/files` does this on phone and desktop.
- **Read-only.** With `FOLIO_READ_ONLY=true` the sidebar entry is gone. Deep links show the read-only notice, no import drop zone, no `Delete` button, disabled base currency, while `Switch to` and `Download` in the pane header remain usable. `DELETE /api/v1/files/sample` returns `403 read-only`.

## Gotchas

- Unlocking is not an MCP tool (ADR 0010). While a file is locked its log stays closed, so its backups are listed without what caused them.
- `DELETE /api/v1/files/{id}` is intentionally **not** exposed as an MCP tool to prevent prompt-injected or accidental destruction of an entire portfolio file.
- The file id is derived from the name (`zweite-datei`). Because retained backups move into `backups/_deleted/<fileId>-<timestamp>/`, creating a new file with the same name afterwards starts clean without inheriting archived backups or rules.
