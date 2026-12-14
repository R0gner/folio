# Files Management

The "Files" / "Dateien" mask (`/data/files`) lists the portfolio files in Folio's data folder. No view lists files (the header switcher appears only from two files on), so the mask has its own entry in the "Manage" / "Verwaltung" sidebar section. It is hidden in read-only and demo mode.

## Sub-features

- `files-list` lists files by name with base currency, number of bookings and an `Open` badge on the file currently open. From 1024 px the list sits left and the editor right; below that, one pane at a time.
- `file-detail` shows counts (securities, accounts, depots, bookings), last change and an `Encrypted` badge. `Download` saves the file as stored (`GET /api/v1/files/{id}/download`). `Open` switches Folio to that file and goes to the overview. The base currency can change only while the file has no bookings (`file.update`).
- `file-new` (`/data/files/new`) imports a Portfolio Performance file (`.portfolio`/`.xml`, `POST /files/import`) or creates an empty one with base currency and optional first depot and account (`POST /files` + `account.create`/`depot.create`). The new file opens.

## How to get to it (user POV)

- Sidebar: `Manage` / `Verwaltung` → `Files` / `Dateien`.
- Deep links: `/data/files/{id}` and `/data/files/new`.

## Driving it with control-folio

Preconditions: Folio is launched via `control-folio launch` on a disposable fixture copy, and the browser is started.

- **Detail.** Open `/data/files/sample --viewport 1440x900`. The counts match `GET /files`. `Download` delivers `sample.xml`.
- **New.** Press `New file`, enter `Zweite Datei`, press `Create`. The URL becomes `/data/files/zweite-datei`, the header switcher appears, and the new file is open with one depot and one account.
- **Base currency.** On the new, empty file change `Base currency` to `USD` and save; `GET /files` shows USD. On `sample` the field is disabled.
- **Read-only.** With `FOLIO_READ_ONLY=true` the sidebar entry is gone. Deep links show the read-only notice, no import drop zone and a disabled base currency.

## Gotchas

- Closing or removing a file is not in the mask yet (a file leaves Folio when it is removed from the data folder).
- The file id is derived from the name (`zweite-datei`).
